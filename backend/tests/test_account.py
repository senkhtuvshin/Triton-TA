"""
Sign-up with an invite code, account deletion, and per-person usage limits
(Phase 2 of docs/PILOT_PLAN.md). Supabase mode, against the in-memory fake.
"""
from __future__ import annotations

import pytest

from helpers import as_user, chat, upload, user_uuid

COURSE = "cse29"


@pytest.fixture
def hosted(client, fake_supabase, monkeypatch):
    import routers.account as account
    account._attempts.clear()
    monkeypatch.delenv("SIGNUPS", raising=False)            # default: open
    monkeypatch.setenv("INVITE_CODES", "GDG-PILOT, second-code")
    monkeypatch.delenv("ALLOWED_EMAIL_DOMAINS", raising=False)
    return fake_supabase


@pytest.fixture
def invite_only(hosted, monkeypatch):
    monkeypatch.setenv("SIGNUPS", "invite")
    return hosted


def signup(client, email="new@ucsd.edu", password="correct horse", code="gdg-pilot", ip="1.2.3.4"):
    return client.post("/api/signup", json={"email": email, "password": password, "invite_code": code},
                       headers={"X-Forwarded-For": ip})


# ── Sign-up ──────────────────────────────────────────────────────────────────

def test_sign_up_attempts_are_rate_limited_even_when_open(client, hosted):
    for i in range(10):
        signup(client, email=f"bot{i}@x.com", ip="7.7.7.7")
    assert signup(client, email="bot99@x.com", ip="7.7.7.7").status_code == 429


def test_sign_up_is_open_by_default_with_no_code(client, hosted):
    assert client.get("/api/signup").json() == {"open": True, "invite_required": False}
    res = signup(client, code="")
    assert res.status_code == 201, res.text
    [user] = hosted.auth.admin.users.values()
    assert user["email_confirm"] is True                # no confirmation email needed


@pytest.mark.parametrize("mode", ["closed", "typo"])
def test_closed_or_misspelled_mode_means_no_sign_ups(client, hosted, monkeypatch, mode):
    monkeypatch.setenv("SIGNUPS", mode)
    assert client.get("/api/signup").json()["open"] is False
    assert signup(client).status_code == 403
    assert hosted.auth.admin.users == {}


def test_a_valid_invite_code_creates_a_confirmed_account(client, invite_only):
    hosted = invite_only
    assert client.get("/api/signup").json() == {"open": True, "invite_required": True}
    res = signup(client, code="  GDG-pilot ")            # spaces and case don't matter
    assert res.status_code == 201, res.text

    [user] = hosted.auth.admin.users.values()
    assert user["email"] == "new@ucsd.edu"
    assert user["email_confirm"] is True                # no confirmation email needed
    assert [e["kind"] for e in hosted.tables["usage_events"]] == ["signed_up"]


@pytest.mark.parametrize("code", ["wrong", "", "gdg-pilo", "gdg-pilot-extra"])
def test_a_wrong_invite_code_is_refused(client, invite_only, code):
    hosted = invite_only
    res = signup(client, code=code)
    assert res.status_code == 403
    assert hosted.auth.admin.users == {}


def test_invite_mode_with_no_codes_lets_nobody_in(client, invite_only, monkeypatch):
    monkeypatch.setenv("INVITE_CODES", "")
    assert signup(client).status_code == 403


def test_email_domain_can_be_restricted(client, hosted, monkeypatch):
    monkeypatch.setenv("ALLOWED_EMAIL_DOMAINS", "ucsd.edu")
    assert signup(client, email="someone@gmail.com").status_code == 422
    assert signup(client, email="someone@UCSD.edu").status_code == 201


def test_short_password_and_bad_email_are_refused(client, hosted):
    assert signup(client, password="short").status_code == 422
    assert signup(client, email="not-an-email").status_code == 422
    assert hosted.auth.admin.users == {}


def test_signing_up_twice_says_to_sign_in(client, hosted):
    assert signup(client).status_code == 201
    res = signup(client)
    assert res.status_code == 409 and "Sign in" in res.json()["detail"]


def test_guessing_codes_is_rate_limited_per_address(client, invite_only):
    for _ in range(10):
        assert signup(client, code="guess", ip="9.9.9.9").status_code == 403
    assert signup(client, code="gdg-pilot", ip="9.9.9.9").status_code == 429   # even the right code, for now
    assert signup(client, code="gdg-pilot", ip="8.8.8.8").status_code == 201   # other people aren't affected


def test_a_database_outage_during_sign_up_is_reported(client, hosted):
    hosted.fail = True
    assert signup(client).status_code == 503


# ── Delete my account ────────────────────────────────────────────────────────

def fill(client, name):
    h = as_user(name)
    assert client.post("/api/courses", headers=h, json={"id": COURSE, "code": "CSE 29", "name": ""}).status_code == 201
    upload(client, name, COURSE, f"{name}.pdf", f"{name} notes about structs.")
    client.post(f"/api/calendar/events/{COURSE}", headers=h, json={
        "title": f"{name} lab", "type": "ASSIGNMENT", "due_date": "2027-01-15", "weight": 5, "description": ""})
    client.post(f"/api/homework-errors/{COURSE}", headers=h, json={"homework_id": "PA1", "problem": "1", "topic": "Pointers"})


def rows_for(db, uid):
    return {t: [r for r in rows if r.get("user_id") == uid] for t, rows in db.tables.items()}


def test_deleting_an_account_removes_everything_and_the_login(client, hosted, llm):
    fill(client, "alice")
    fill(client, "bob")
    alice = user_uuid("alice")
    hosted.auth.admin.users[alice] = {"email": "alice@example.com"}

    res = client.delete("/api/account", headers=as_user("alice"))
    assert res.status_code == 200, res.text

    assert all(rows == [] for rows in rows_for(hosted, alice).values())
    assert alice not in hosted.auth.admin.users
    # Bob is untouched
    bob_rows = rows_for(hosted, user_uuid("bob"))
    for table in ("courses", "document_chunks", "assignments", "homework_errors", "documents_registry"):
        assert bob_rows[table], table


def test_usage_counts_are_kept_but_no_longer_linked_to_the_deleted_person(client, hosted, llm):
    fill(client, "alice")
    before = len(hosted.tables["usage_events"])
    client.delete("/api/account", headers=as_user("alice"))

    events = hosted.tables["usage_events"]
    assert len(events) == before
    assert all(e["user_id"].startswith("deleted-") for e in events)
    assert len({e["user_id"] for e in events}) == 1          # still one (anonymous) person


def test_a_failed_delete_says_so_and_can_be_retried(client, hosted):
    fill(client, "alice")
    hosted.fail = True
    assert client.delete("/api/account", headers=as_user("alice")).status_code == 503
    hosted.fail = False
    assert client.delete("/api/account", headers=as_user("alice")).status_code == 200


def test_deleting_needs_sign_in(client, hosted):
    assert client.delete("/api/account").status_code == 401


# ── Per-person daily limits ──────────────────────────────────────────────────

def test_questions_stop_at_the_daily_limit_with_a_clear_message(client, hosted, llm, monkeypatch):
    monkeypatch.setenv("LIMIT_QUESTIONS_PER_DAY", "3")
    client.post("/api/courses", headers=as_user("alice"), json={"id": COURSE, "code": "CSE 29", "name": ""})
    for _ in range(3):
        chat(client, "alice", COURSE, "What is a struct?")

    res = client.post("/api/chat", headers=as_user("alice"),
                      json={"message": "One more?", "course_id": COURSE, "conversation_history": []})
    assert res.status_code == 429
    assert "limit of 3 questions" in res.json()["detail"]
    # Bob has his own allowance
    chat(client, "bob", COURSE, "What is a struct?")


def test_the_limit_resets_the_next_day(client, hosted, llm, monkeypatch):
    from datetime import datetime, timedelta, timezone
    from services import clock
    monkeypatch.setenv("LIMIT_QUESTIONS_PER_DAY", "1")
    day1 = datetime(2027, 1, 12, 20, 0, tzinfo=timezone.utc)       # Jan 12, noon Pacific
    monkeypatch.setattr(clock, "now_utc", lambda: day1)
    chat(client, "alice", COURSE, "first")
    assert client.post("/api/chat", headers=as_user("alice"),
                       json={"message": "x", "course_id": COURSE, "conversation_history": []}).status_code == 429

    monkeypatch.setattr(clock, "now_utc", lambda: day1 + timedelta(hours=13))   # 1am Pacific, Jan 13
    chat(client, "alice", COURSE, "next day")


def test_an_everyone_limit_backs_up_the_spending_cap(client, hosted, llm, monkeypatch):
    monkeypatch.setenv("LIMIT_QUESTIONS_ALL_USERS_PER_DAY", "2")
    chat(client, "alice", COURSE, "q1")
    chat(client, "bob", COURSE, "q2")
    res = client.post("/api/chat", headers=as_user("carol"),
                      json={"message": "q3", "course_id": COURSE, "conversation_history": []})
    assert res.status_code == 429 and "everyone" in res.json()["detail"]


def test_uploads_are_limited_too(client, hosted, monkeypatch):
    monkeypatch.setenv("LIMIT_UPLOADS_PER_DAY", "1")
    assert upload(client, "alice", COURSE, "a.pdf", "notes").status_code == 200
    assert upload(client, "alice", COURSE, "b.pdf", "more notes").status_code == 429


def test_usage_events_never_contain_content(client, hosted, llm):
    fill(client, "alice")
    chat(client, "alice", COURSE, "My secret question about structs")
    for e in hosted.tables["usage_events"]:
        assert set(e) <= {"id", "user_id", "kind", "amount", "created_at"}
        assert "secret" not in str(e) and "alice.pdf" not in str(e)


def test_local_mode_has_no_limits(client, data_dir, llm, monkeypatch):
    monkeypatch.setenv("LIMIT_QUESTIONS_PER_DAY", "0")
    chat(client, "alice", COURSE, "still works locally")
