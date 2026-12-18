"""
The sample quarter (data/seed/sample_quarter.json) and the script that loads it.

The data is made up and used for screenshots and the demo. These tests check
that it is internally sensible, that loading it gives the account exactly that
data in both storage modes, that reloading is safe, and that the loader refuses
to run against anything but the test project.
"""
import importlib.util
import os
import re
from datetime import date, datetime

import pytest

from helpers import as_user, chat, sources, user_uuid
from services.auth import User

SCRIPT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "scripts", "seed_sample_quarter.py")


@pytest.fixture
def seeder(tmp_path, monkeypatch):
    """Import the script without letting it read a real .env file."""
    empty = tmp_path / "empty.env"
    empty.write_text("")
    monkeypatch.setenv("TRITON_ENV_FILE", str(empty))
    spec = importlib.util.spec_from_file_location("seed_sample_quarter", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


@pytest.fixture(params=["local", "supabase"])
def storage(request, fake_supabase, monkeypatch):
    if request.param == "local":
        import services.supabase_service as s
        monkeypatch.setattr(s, "use_supabase", lambda user: False)
    return request.param


# ── the data itself ─────────────────────────────────────────────────────────

def test_sample_data_is_sensible(seeder):
    data = seeder.load_sample()
    assert data["quarter"] == "Winter 2027"
    assert [c["id"] for c in data["courses"]] == ["cse12", "math20c", "hius_146", "cogs_9"]
    preview = date.fromisoformat(data["preview_today"])
    for c in data["courses"]:
        assert re.fullmatch(r"[a-z0-9_]{1,40}", c["id"])
        assert c["notes"]["text"].strip() and c["notes"]["file_name"].endswith(".pdf")
        for e in c["events"]:
            assert e["type"] in {"EXAM", "ASSIGNMENT", "QUIZ", "LECTURE", "OFFICE_HOURS"}
            day = date.fromisoformat(e["due_date"])
            assert date(2027, 1, 4) <= day <= date(2027, 3, 19), e["title"]       # Winter 2027, week 1 to finals
            assert datetime.fromisoformat(e["due_at"]).date() == day             # the exact time matches the date
            if e["completed"]:
                assert day <= preview, f"{e['title']} is marked done before it's due"
        for m in c["mistakes"]:
            assert m["status"] in {"unresolved", "reviewing", "mastered"}
            assert m["topic"].strip()


# ── loading it ──────────────────────────────────────────────────────────────

def counts(client, user="alice"):
    h = as_user(user)
    out = {}
    for cid in ["cse12", "math20c", "hius_146", "cogs_9"]:
        out[cid] = (
            len(client.get(f"/api/calendar/events/{cid}", headers=h).json()["events"]),
            len(client.get(f"/api/homework-errors/{cid}", headers=h).json()["errors"]),
            len(client.get("/api/documents", params={"course_id": cid}, headers=h).json()["documents"]),
        )
    return out


EXPECTED = {"cse12": (11, 3, 1), "math20c": (12, 3, 1), "hius_146": (6, 1, 1), "cogs_9": (11, 2, 1)}


def test_loading_gives_the_account_exactly_the_sample_quarter(client, llm, storage, seeder):
    result = seeder.seed(User(id=user_uuid("alice")), seeder.load_sample())

    assert result == {"courses": 4, "events": 40, "mistakes": 9, "notes": 4}
    assert counts(client) == EXPECTED
    courses = client.get("/api/courses", headers=as_user("alice")).json()["courses"]
    assert [c["code"] for c in courses] == ["CSE 12", "MATH 20C", "HIUS 146", "COGS 9"]
    # the notes are searchable, so chat answers can cite them
    assert "cse12_week5_notes.pdf" in [s["file"] for s in sources(chat(client, "alice", "cse12", "How do I remove the head of a linked list?"))]


def test_reloading_replaces_instead_of_duplicating_and_keeps_other_courses(client, llm, storage, seeder):
    client.post("/api/courses", headers=as_user("alice"), json={"id": "phil_1", "code": "PHIL 1", "name": ""})
    data = seeder.load_sample()
    user = User(id=user_uuid("alice"))
    seeder.seed(user, data)
    seeder.seed(user, data)

    assert counts(client) == EXPECTED
    codes = [c["code"] for c in client.get("/api/courses", headers=as_user("alice")).json()["courses"]]
    assert codes == ["CSE 12", "MATH 20C", "HIUS 146", "COGS 9", "PHIL 1"]


def test_loading_one_account_never_touches_another(client, llm, storage, seeder):
    seeder.seed(User(id=user_uuid("alice")), seeder.load_sample())
    assert all(v == (0, 0, 0) for v in counts(client, "bob").values())


def test_mid_quarter_preview_shows_the_cse12_midterm_tomorrow(client, llm, storage, seeder, monkeypatch):
    data = seeder.load_sample()
    seeder.seed(User(id=user_uuid("alice")), data)
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", data["preview_today"])

    exam = client.get("/api/syllabus/cse12", headers=as_user("alice")).json()["next_exam"]
    assert (exam["exam_title"], exam["days_remaining"]) == ("Midterm exam", 1)


# ── safety ──────────────────────────────────────────────────────────────────

def test_refuses_any_project_but_the_test_project(seeder, monkeypatch):
    monkeypatch.setenv("TRITON_TEST_PROJECT_REF", "abcdefghijklmnopqrst")
    monkeypatch.setenv("SUPABASE_URL", "https://someotherproject1234.supabase.co")
    with pytest.raises(seeder.SeedError, match="test project"):
        seeder.check_test_project()

    monkeypatch.delenv("TRITON_TEST_PROJECT_REF")
    with pytest.raises(seeder.SeedError):
        seeder.check_test_project()


def test_refuses_real_looking_accounts(seeder):
    with pytest.raises(seeder.SeedError, match="example.com"):
        seeder.find_user_id("someone@ucsd.edu")
