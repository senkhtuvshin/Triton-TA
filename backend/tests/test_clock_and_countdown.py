"""
The preview date, and the "Next exam" countdown.

Bug found while building the sample data: the countdown (the menu's "Next
exam" box) read only locally stored calendar events and mistakes, so in
Supabase mode it always said there was no upcoming exam, even with a final on
the calendar. Both storage modes are checked here.
"""
import datetime as dt

import pytest

from helpers import as_user
from services import clock

COURSE = "hius_146"


@pytest.fixture(params=["local", "supabase"])
def storage(request, fake_supabase, monkeypatch):
    if request.param == "local":
        import services.supabase_service as s
        monkeypatch.setattr(s, "use_supabase", lambda user: False)
    return request.param


# ── preview date ────────────────────────────────────────────────────────────

def test_preview_date_is_used_when_set(monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "2027-02-09")
    assert clock.today() == dt.date(2027, 2, 9)
    assert clock.now_utc().date() == dt.date(2027, 2, 9)


def test_preview_date_is_ignored_in_production(monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "2027-02-09")
    monkeypatch.setenv("APP_ENV", "production")
    assert clock.today() == dt.date.today()


def test_no_preview_means_the_real_date(monkeypatch):
    monkeypatch.delenv("TRITON_PREVIEW_TODAY", raising=False)
    assert clock.today() == dt.date.today()


def test_a_bad_preview_date_fails_loudly(monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "next tuesday")
    with pytest.raises(ValueError):
        clock.today()


# ── next exam ───────────────────────────────────────────────────────────────

def add_event(client, user, title, day, etype="EXAM"):
    res = client.post(f"/api/calendar/events/{COURSE}", headers=as_user(user), json={
        "title": title, "type": etype, "due_date": day, "weight": 30, "description": "",
    })
    assert res.status_code in (200, 201), res.text


def next_exam(client, user):
    return client.get(f"/api/syllabus/{COURSE}", headers=as_user(user)).json()["next_exam"]


def test_next_exam_comes_from_the_calendar_in_both_storage_modes(client, storage, monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "2027-02-09")
    add_event(client, "alice", "Midterm essay", "2027-02-12")
    add_event(client, "alice", "Take-Home Final", "2027-03-17")
    add_event(client, "alice", "Reading response", "2027-02-10", etype="ASSIGNMENT")   # not an exam

    exam = next_exam(client, "alice")
    assert (exam["exam_title"], exam["exam_date"], exam["days_remaining"]) == ("Midterm essay", "2027-02-12", 3)


def test_past_and_completed_exams_are_skipped(client, storage, monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "2027-02-13")
    add_event(client, "alice", "Midterm essay", "2027-02-12")          # yesterday
    add_event(client, "alice", "Take-Home Final", "2027-03-17")
    assert next_exam(client, "alice")["exam_title"] == "Take-Home Final"


def test_no_exams_means_no_countdown(client, storage):
    assert next_exam(client, "alice") is None


def test_another_users_exam_never_shows(client, storage, monkeypatch):
    monkeypatch.setenv("TRITON_PREVIEW_TODAY", "2027-02-09")
    add_event(client, "bob", "Bob's midterm", "2027-02-12")
    assert next_exam(client, "alice") is None
