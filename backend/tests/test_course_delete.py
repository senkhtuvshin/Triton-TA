"""
Deleting a course removes everything saved for it, for that user only.

Before this fix, deleting a course kept its homework mistakes, and in Supabase
mode also its calendar events. If the database delete failed, the server still
said it worked and the course vanished from the list, leaving data with no way
to retry. Each test runs in both storage modes (local files and Supabase,
the latter against the in-memory fake).
"""
import pytest

from helpers import as_user, chat, sources, upload, user_uuid
from services.user_storage import course_file, write_json

COURSE = "hius_146"


@pytest.fixture(params=["local", "supabase"])
def storage(request, fake_supabase, monkeypatch):
    if request.param == "local":
        import services.supabase_service as s
        monkeypatch.setattr(s, "use_supabase", lambda user: False)
    return request.param


def fill_course(client, user: str):
    """Give `user` one of everything a course can hold."""
    h = as_user(user)
    assert client.post("/api/courses", headers=h, json={"id": COURSE, "code": "HIUS 146", "name": ""}).status_code == 201
    upload(client, user, COURSE, f"{user}_notes.pdf", f"{user} notes about the 1992 uprising.")
    assert client.post(f"/api/calendar/events/{COURSE}", headers=h, json={
        "title": f"{user} essay", "type": "ASSIGNMENT", "due_date": "2026-12-11", "weight": 20, "description": "",
    }).status_code in (200, 201)
    assert client.post(f"/api/homework-errors/{COURSE}", headers=h,
                       json={"homework_id": "HW1", "problem": "2", "topic": "Reconstruction"}).status_code == 200
    # a syllabus file, as a syllabus upload would leave behind
    write_json(course_file(user_uuid(user), "syllabi", COURSE), {"course_id": COURSE, "events": []})


def what_user_has(client, user: str) -> dict:
    h = as_user(user)
    return {
        "listed": any(c["id"] == COURSE for c in client.get("/api/courses", headers=h).json()["courses"]),
        "events": len(client.get(f"/api/calendar/events/{COURSE}", headers=h).json()["events"]),
        "mistakes": len(client.get(f"/api/homework-errors/{COURSE}", headers=h).json()["errors"]),
        "documents": len(client.get("/api/documents", params={"course_id": COURSE}, headers=h).json()["documents"]),
    }


def test_delete_removes_everything_for_that_user(client, llm, storage):
    fill_course(client, "alice")
    assert what_user_has(client, "alice") == {"listed": True, "events": 1, "mistakes": 1, "documents": 1}

    assert client.delete(f"/api/courses/{COURSE}", headers=as_user("alice")).status_code == 200

    assert what_user_has(client, "alice") == {"listed": False, "events": 0, "mistakes": 0, "documents": 0}
    import os
    assert not os.path.exists(course_file(user_uuid("alice"), "syllabi", COURSE))
    # the notes are gone from search too
    assert sources(chat(client, "alice", COURSE, "What happened in the 1992 uprising?")) == []


def test_another_users_course_with_the_same_id_is_untouched(client, llm, storage):
    fill_course(client, "alice")
    fill_course(client, "bob")

    client.delete(f"/api/courses/{COURSE}", headers=as_user("alice"))

    assert what_user_has(client, "bob") == {"listed": True, "events": 1, "mistakes": 1, "documents": 1}
    assert "bob_notes.pdf" in [s["file"] for s in sources(chat(client, "bob", COURSE, "What happened in 1992?"))]


def test_adding_the_course_again_starts_empty(client, llm, storage):
    fill_course(client, "alice")
    client.delete(f"/api/courses/{COURSE}", headers=as_user("alice"))

    client.post("/api/courses", headers=as_user("alice"), json={"id": COURSE, "code": "HIUS 146", "name": ""})

    assert what_user_has(client, "alice") == {"listed": True, "events": 0, "mistakes": 0, "documents": 0}


def test_a_failed_delete_says_so_keeps_the_course_and_can_be_retried(client, llm, fake_supabase):
    fill_course(client, "alice")

    fake_supabase.fail = True
    res = client.delete(f"/api/courses/{COURSE}", headers=as_user("alice"))
    assert res.status_code == 503
    assert "try again" in res.json()["detail"]

    fake_supabase.fail = False
    assert what_user_has(client, "alice")["listed"] is True      # still there to retry
    assert client.delete(f"/api/courses/{COURSE}", headers=as_user("alice")).status_code == 200
    assert what_user_has(client, "alice") == {"listed": False, "events": 0, "mistakes": 0, "documents": 0}


def test_deleting_twice_is_harmless(client, llm, storage):
    fill_course(client, "alice")
    assert client.delete(f"/api/courses/{COURSE}", headers=as_user("alice")).status_code == 200
    assert client.delete(f"/api/courses/{COURSE}", headers=as_user("alice")).status_code == 200
