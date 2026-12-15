"""
Regression: importing a Canvas Assignments page.

Reproduces the HIUS 146 report (Canvas course 78140): Units 1-5 due Oct 2,
Oct 16, Oct 30, Nov 20 and Dec 4 at 11:59 pm, a take-home final due Dec 11
at 2:30 pm, and "Available until" dates (Dec 6, Dec 12) that must never become
due dates. The old path flattened the page into text and let the LLM pair
dates with titles. The structured import must keep each assignment's own due
date and time, and repeat imports must update rather than duplicate.

The timestamps are what Canvas's API returns: UTC instants. 11:59 pm Pacific
on Oct 2 is 06:59Z on Oct 3, so a UTC date would be one day off.
"""
import pytest

from helpers import as_user

PT = "America/Los_Angeles"
CANVAS = [
    # id, title, due_at (UTC), lock_at / "Available until" (UTC)
    ("900001", "Unit 1 Reflections and Comments", "2026-10-03T06:59:00Z", "2026-12-07T07:59:00Z"),
    ("900002", "Unit 2 Reflections and Comments", "2026-10-17T06:59:00Z", "2026-12-07T07:59:00Z"),
    ("900003", "Unit 3 Reflections and Comments", "2026-10-31T06:59:00Z", "2026-12-13T07:59:00Z"),
    ("900004", "Unit 4 Reflections and Comments", "2026-11-21T07:59:00Z", "2026-12-13T07:59:00Z"),
    ("900005", "Unit 5 Reflections and Comments", "2026-12-05T07:59:00Z", "2026-12-13T07:59:00Z"),
    ("900006", "Take-Home Final Exam",            "2026-12-11T22:30:00Z", None),
    ("900007", "Participation (no due date)",      None,                   "2026-12-13T07:59:00Z"),
]
EXPECTED = {   # title -> (local due date, local due time) as shown on Canvas
    "Unit 1 Reflections and Comments": ("2026-10-02", "23:59"),
    "Unit 2 Reflections and Comments": ("2026-10-16", "23:59"),
    "Unit 3 Reflections and Comments": ("2026-10-30", "23:59"),
    "Unit 4 Reflections and Comments": ("2026-11-20", "23:59"),
    "Unit 5 Reflections and Comments": ("2026-12-04", "23:59"),
    "Take-Home Final Exam":            ("2026-12-11", "14:30"),
}


def payload(rows=CANVAS, course="hius_146", duplicate_rows=True):
    items = [{"canvas_assignment_id": i, "title": t, "due_at": d, "lock_at": l} for i, t, d, l in rows]
    if duplicate_rows:   # the same assignment sent twice must still be one event
        items += items[:2]
    return {"course_id": course, "canvas_host": "canvas.ucsd.edu", "canvas_course_id": "78140",
            "timezone": PT, "assignments": items}


def events(client, user, course="hius_146"):
    return client.get(f"/api/calendar/events/{course}", headers=as_user(user)).json()["events"]


def check_dates(evs):
    got = {e["title"]: (e["due_date"], e["due_at"][11:16]) for e in evs}
    assert got == EXPECTED
    for e in evs:
        assert e["timezone"] == PT
        # "Available until" is kept as a note only, never as a date
        assert e["due_date"] not in ("2026-12-06", "2026-12-12")
    final = next(e for e in evs if e["title"] == "Take-Home Final Exam")
    assert final["type"] == "EXAM" and "2:30 PM PST" in final["description"]
    unit1 = next(e for e in evs if e["title"].startswith("Unit 1"))
    assert "Due Fri Oct 2, 2026 11:59 PM PDT" in unit1["description"]
    assert "Available until Sun Dec 6, 2026 11:59 PM PST" in unit1["description"]


@pytest.fixture(params=["local", "supabase"])
def storage(request, fake_supabase, monkeypatch):
    if request.param == "local":
        import services.supabase_service as s
        monkeypatch.setattr(s, "use_supabase", lambda user: False)
    return request.param


def test_due_dates_times_and_available_until_kept_apart(client, storage, fake_supabase):
    res = client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload())
    assert res.status_code == 200, res.text
    body = res.json()
    assert (body["created"], body["updated"], body["skipped_no_due_date"]) == (6, 0, 1)
    check_dates(events(client, "alice"))
    stored = fake_supabase.tables.get("assignments", [])
    assert len(stored) == (6 if storage == "supabase" else 0)   # the right store was used


def test_repeat_import_updates_same_events(client, storage):
    client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload())
    first = {e["external_id"]: e["id"] for e in events(client, "alice")}

    again = client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload()).json()
    assert (again["created"], again["updated"], again["unchanged"]) == (0, 0, 6)

    # The instructor moves Unit 4 to Nov 22 at 5 pm and renames it.
    moved = [(i, "Unit 4 Reflections (extended)" if i == "900004" else t,
              "2026-11-23T01:00:00Z" if i == "900004" else d, l) for i, t, d, l in CANVAS]
    third = client.post("/api/calendar/import/canvas", headers=as_user("alice"),
                        json=payload(moved)).json()
    assert (third["created"], third["updated"], third["unchanged"]) == (0, 1, 5)

    evs = events(client, "alice")
    assert {e["external_id"]: e["id"] for e in evs} == first        # same rows, no copies
    unit4 = next(e for e in evs if e["external_id"].endswith(":900004"))
    assert (unit4["title"], unit4["due_date"], unit4["due_at"][11:16]) == \
        ("Unit 4 Reflections (extended)", "2026-11-22", "17:00")


def test_import_is_per_user_and_per_course(client, storage):
    client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload())
    assert events(client, "bob") == []
    assert events(client, "alice", "cse12") == []

    # Bob importing the same Canvas course creates his own events, leaving Alice's alone
    bob = client.post("/api/calendar/import/canvas", headers=as_user("bob"), json=payload()).json()
    assert bob["created"] == 6
    assert len(events(client, "alice")) == 6 and len(events(client, "bob")) == 6


def test_completed_flag_survives_reimport(client, storage):
    client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload())
    ev = next(e for e in events(client, "alice") if e["title"].startswith("Unit 1"))
    client.patch(f"/api/calendar/events/{ev['id']}/complete", headers=as_user("alice"), json={"completed": True})
    client.post("/api/calendar/import/canvas", headers=as_user("alice"), json=payload())
    ev = next(e for e in events(client, "alice") if e["id"] == ev["id"])
    assert ev["completed"] is True


@pytest.mark.parametrize("change, detail", [
    ({"timezone": "Mars/Base"}, "time zone"),
    ({"canvas_course_id": "78140/../1"}, "course id"),
    ({"assignments": [{"canvas_assignment_id": "1", "title": "x", "due_at": "2026-10-02T23:59:00"}]}, "offset"),
])
def test_bad_input_is_rejected(client, change, detail):
    res = client.post("/api/calendar/import/canvas", headers=as_user("alice"), json={**payload(), **change})
    assert res.status_code == 422 and detail in res.text


def test_requires_sign_in(client):
    assert client.post("/api/calendar/import/canvas", json=payload()).status_code == 401
