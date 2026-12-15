"""
Ownership in LOCAL storage mode: Bob can't read, overwrite or delete Alice's data.

The first four tests were strict-xfail "known bug" tests until Step 3 fixed them;
their markers were removed once each one passed.
The positive control (Alice retrieves her own document) is in test_api_behavior.py.
"""
import json

from helpers import as_user, chat, documents, sources, upload

ALICE_DOC = "ZEBRA-7731 Alice's private notes on linked list reversal."


# ── Formerly known bugs ─────────────────────────────────────────────────────

def test_other_user_cannot_retrieve_alice_document(client, llm):
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)

    events = chat(client, "bob", "cse12", "What does ZEBRA-7731 say?")

    assert "alice_hw1.pdf" not in [s["file"] for s in sources(events)]
    assert "ZEBRA-7731" not in llm.last_prompt      # retrieved excerpts
    assert "alice_hw1.pdf" not in llm.last_prompt   # uploaded-documents list


def test_same_filename_from_two_users_does_not_overwrite(client, llm):
    upload(client, "alice", "cse12", "hw1.pdf", "ALPHA-1111 Alice's answer to problem one.")
    upload(client, "bob", "cse12", "hw1.pdf", "BRAVO-2222 Bob's answer to problem one.")

    chat(client, "alice", "cse12", "ALPHA-1111 problem one")
    assert "ALPHA-1111" in llm.last_prompt
    assert "BRAVO-2222" not in llm.last_prompt

    chat(client, "bob", "cse12", "BRAVO-2222 problem one")
    assert "BRAVO-2222" in llm.last_prompt
    assert "ALPHA-1111" not in llm.last_prompt


def test_reupload_shorter_document_leaves_no_stale_chunks(client, llm):
    upload(client, "alice", "cse12", "notes.pdf",
           "ONE-aaaa first section.\n\nTWO-bbbb second section.\n\nTHREE-cccc third section.")
    upload(client, "alice", "cse12", "notes.pdf", "ONE-aaaa revised first section.")

    chat(client, "alice", "cse12", "THREE-cccc third section")

    assert "THREE-cccc" not in llm.last_prompt
    assert "TWO-bbbb" not in llm.last_prompt
    assert "revised first section" in llm.last_prompt          # new version is there
    assert [d["chunks_indexed"] for d in documents(client, "alice", "cse12")] == [1]


def test_deleting_course_removes_its_indexed_documents(client, llm):
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)

    res = client.delete("/api/courses/cse12", headers=as_user("alice"))
    assert res.status_code == 200
    assert res.json()["documents_removed"] is True

    assert documents(client, "alice", "cse12") == []
    chat(client, "alice", "cse12", "What does ZEBRA-7731 say?")
    assert "ZEBRA-7731" not in llm.last_prompt


# ── Documents ───────────────────────────────────────────────────────────────

def test_bob_cannot_list_alice_documents(client):
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)
    assert documents(client, "bob", "cse12") == []
    assert documents(client, "bob") == []


def test_bob_deleting_same_course_id_leaves_alice_untouched(client, llm):
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)
    client.post("/api/courses", headers=as_user("alice"), json={"id": "cse12", "code": "CSE 12"})

    assert client.delete("/api/courses/cse12", headers=as_user("bob")).status_code == 200

    assert [d["file_name"] for d in documents(client, "alice", "cse12")] == ["alice_hw1.pdf"]
    assert [c["id"] for c in client.get("/api/courses", headers=as_user("alice")).json()["courses"]] == ["cse12"]
    chat(client, "alice", "cse12", "What does ZEBRA-7731 say?")
    assert "ZEBRA-7731" in llm.last_prompt


def test_bob_rescan_cannot_read_alice_documents(client):
    upload(client, "alice", "cse12", "alice_syllabus.pdf", "Midterm on May 1. ZEBRA-7731.")
    res = client.post("/api/calendar/rescan/cse12", headers=as_user("bob"))
    assert res.status_code == 404           # Bob has nothing indexed for cse12


# ── Calendar ────────────────────────────────────────────────────────────────

def _alice_event(client) -> dict:
    res = client.post("/api/calendar/events/cse12", headers=as_user("alice"),
                      json={"title": "Alice midterm", "type": "EXAM", "due_date": "2099-05-01"})
    assert res.status_code == 200, res.text
    return res.json()


def _titles(client, user):
    return [e["title"] for e in client.get("/api/calendar/events/cse12", headers=as_user(user)).json()["events"]]


def test_bob_cannot_see_alice_events(client):
    _alice_event(client)
    assert _titles(client, "alice") == ["Alice midterm"]
    assert _titles(client, "bob") == []


def test_bob_cannot_complete_or_delete_alice_event(client):
    event = _alice_event(client)

    toggle = client.patch(f"/api/calendar/events/{event['id']}/complete",
                          headers=as_user("bob"), json={"completed": True})
    delete = client.delete(f"/api/calendar/events/{event['id']}", headers=as_user("bob"))
    assert (toggle.status_code, delete.status_code) == (404, 404)

    alice_events = client.get("/api/calendar/events/cse12", headers=as_user("alice")).json()["events"]
    assert [(e["title"], e["completed"]) for e in alice_events] == [("Alice midterm", False)]


def test_alice_can_complete_and_delete_own_event(client):
    event = _alice_event(client)
    toggle = client.patch(f"/api/calendar/events/{event['id']}/complete",
                          headers=as_user("alice"), json={"completed": True})
    assert toggle.status_code == 200 and toggle.json()["completed"] is True
    assert client.delete(f"/api/calendar/events/{event['id']}", headers=as_user("alice")).status_code == 200
    assert _titles(client, "alice") == []


# ── Homework errors ─────────────────────────────────────────────────────────

def _alice_error(client) -> dict:
    res = client.post("/api/homework-errors/cse12", headers=as_user("alice"),
                      json={"homework_id": "PA1", "problem": "2", "topic": "linked_lists",
                            "user_id": "bob-should-be-ignored"})
    assert res.status_code == 200, res.text
    return res.json()


def test_bob_cannot_read_alice_errors(client):
    _alice_error(client)
    assert client.get("/api/homework-errors/cse12", headers=as_user("bob")).json()["errors"] == []
    assert client.get("/api/trending-topics/cse12", headers=as_user("bob")).json()["trending"] == []
    assert len(client.get("/api/homework-errors/cse12", headers=as_user("alice")).json()["errors"]) == 1


def test_bob_cannot_update_or_deep_dive_alice_error(client):
    err = _alice_error(client)

    status = client.patch(f"/api/homework-errors/cse12/{err['id']}/status",
                          headers=as_user("bob"), json={"status": "mastered"})
    legacy = client.patch("/api/homework-errors/cse12", headers=as_user("bob"),
                          json={"error_id": err["id"], "resolved": True})
    dive = client.post(f"/api/homework-errors/cse12/{err['id']}/deep-dive", headers=as_user("bob"))
    assert (status.status_code, legacy.status_code, dive.status_code) == (404, 404, 404)

    alice_errors = client.get("/api/homework-errors/cse12", headers=as_user("alice")).json()["errors"]
    assert alice_errors[0]["status"] == "unresolved"


def test_alice_errors_do_not_shape_bob_chat(client, llm):
    _alice_error(client)
    chat(client, "alice", "cse12", "Help with linked lists")
    assert "PA1" in llm.last_prompt                 # control: Alice's own history is used
    chat(client, "bob", "cse12", "Help with linked lists")
    assert "PA1" not in llm.last_prompt


# ── Courses, syllabus, legacy data ──────────────────────────────────────────

def test_course_lists_are_per_user(client):
    client.post("/api/courses", headers=as_user("alice"), json={"id": "math_18", "code": "MATH 18"})
    assert client.get("/api/courses", headers=as_user("bob")).json()["courses"] == []


def test_syllabus_is_per_user(client, data_dir):
    from helpers import user_uuid
    path = data_dir / "users" / user_uuid("alice") / "syllabi" / "cse12_syllabus.json"
    path.parent.mkdir(parents=True)
    path.write_text(json.dumps({"events": [{"id": "m1", "type": "midterm", "title": "Alice MT",
                                            "date": "2099-01-01", "topics_covered": []}]}))
    alice = client.get("/api/syllabus/cse12", headers=as_user("alice")).json()
    bob = client.get("/api/syllabus/cse12", headers=as_user("bob")).json()
    assert alice["next_exam"]["exam_title"] == "Alice MT"
    assert bob["next_exam"] is None and bob["all_events"] == []


def test_legacy_unowned_files_are_not_given_to_signed_in_users(client, data_dir):
    """Files written by older versions directly under data/ have no owner and stay invisible."""
    (data_dir / "courses.json").write_text(json.dumps({"courses": [{"id": "cse12", "code": "CSE 12"}]}))
    (data_dir / "calendar").mkdir()
    (data_dir / "calendar" / "cse12_events.json").write_text(json.dumps(
        {"events": [{"id": "cal_1", "title": "Legacy exam", "type": "EXAM", "due_date": "2099-01-01"}]}))

    assert client.get("/api/courses", headers=as_user("alice")).json()["courses"] == []
    assert _titles(client, "alice") == []
    assert (data_dir / "calendar" / "cse12_events.json").exists()      # left untouched
