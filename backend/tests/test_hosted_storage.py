"""
The hosted version keeps everything in Supabase (migrations_v6_hosted_storage.sql),
so the server can run without permanent disk storage. These tests use the
in-memory Supabase fake and check that:

* course lists, uploaded notes and the notes search all work from the database;
* nothing at all is written to the server's data folder;
* one student's notes never appear in another student's search, even with the
  same course id.
"""
from __future__ import annotations

import os

import pytest

from helpers import as_user, chat, sources, upload, user_uuid

COURSE = "math20c"


@pytest.fixture
def hosted(client, fake_supabase, data_dir):
    return fake_supabase


def files_under(folder: str) -> list[str]:
    found = []
    for root, _dirs, files in os.walk(folder):
        found += [os.path.relpath(os.path.join(root, f), folder) for f in files]
    return found


def add_course(client, user, cid=COURSE, code="MATH 20C"):
    res = client.post("/api/courses", headers=as_user(user), json={"id": cid, "code": code, "name": ""})
    assert res.status_code == 201, res.text


def courses(client, user):
    res = client.get("/api/courses", headers=as_user(user))
    assert res.status_code == 200, res.text
    return [c["id"] for c in res.json()["courses"]]


def test_course_list_lives_in_the_database_in_order(client, hosted):
    add_course(client, "alice", "math20c", "MATH 20C")
    add_course(client, "alice", "cse12", "CSE 12")
    add_course(client, "alice", "math20c", "MATH 20C")      # adding again is a no-op

    assert courses(client, "alice") == ["math20c", "cse12"]
    rows = hosted.tables["courses"]
    assert {(r["user_id"], r["course_id"]) for r in rows} == {
        (user_uuid("alice"), "math20c"), (user_uuid("alice"), "cse12"),
    }
    assert courses(client, "bob") == []


def test_notes_are_searched_from_the_database(client, hosted, llm):
    add_course(client, "alice")
    assert upload(client, "alice", COURSE, "chain_rule.pdf",
                  "The chain rule along a curve: dz/dt equals fx times dx/dt plus fy times dy/dt.").status_code == 200

    stored = hosted.tables["document_chunks"]
    assert stored and all(r["user_id"] == user_uuid("alice") and r["course_id"] == COURSE for r in stored)

    found = sources(chat(client, "alice", COURSE, "How does the chain rule work along a curve?"))
    assert [s["file"] for s in found] == ["chain_rule.pdf"]
    assert any(call[0] == "rpc:match_document_chunks" for call in hosted.log)


def test_nothing_is_written_to_the_servers_disk(client, hosted, data_dir, llm):
    add_course(client, "alice")
    upload(client, "alice", COURSE, "notes.pdf", "Gradients point in the direction of steepest increase.")
    chat(client, "alice", COURSE, "What does the gradient tell me?")
    client.post(f"/api/calendar/events/{COURSE}", headers=as_user("alice"), json={
        "title": "Homework 6", "type": "ASSIGNMENT", "due_date": "2027-02-12", "weight": 5, "description": "",
    })
    client.post(f"/api/homework-errors/{COURSE}", headers=as_user("alice"),
                json={"homework_id": "HW4", "problem": "3", "topic": "Chain Rule"})
    client.get(f"/api/syllabus/{COURSE}", headers=as_user("alice"))

    assert files_under(data_dir) == []


def test_another_students_notes_never_show_up(client, hosted, llm):
    add_course(client, "alice")
    add_course(client, "bob")
    upload(client, "alice", COURSE, "alice_secret.pdf", "Alice private notes on Lagrange multipliers.")

    found = sources(chat(client, "bob", COURSE, "Explain Lagrange multipliers"))
    assert found == []
    assert all(r["user_id"] == user_uuid("alice") for r in hosted.tables["document_chunks"])


def test_reuploading_a_file_replaces_its_passages(client, hosted):
    add_course(client, "alice")
    upload(client, "alice", COURSE, "notes.pdf", "\n\n".join(f"Paragraph {i} about partial derivatives." for i in range(5)))
    first = len(hosted.tables["document_chunks"])
    upload(client, "alice", COURSE, "notes.pdf", "Short second version.")

    rows = hosted.tables["document_chunks"]
    assert first > 1 and len(rows) == 1
    assert rows[0]["text"].startswith("Short second version")


def test_deleting_a_course_removes_its_passages_and_list_entry(client, hosted):
    add_course(client, "alice")
    add_course(client, "alice", "cse12", "CSE 12")
    upload(client, "alice", COURSE, "notes.pdf", "Notes about level curves.")
    upload(client, "alice", "cse12", "lists.pdf", "Notes about linked lists.")

    res = client.delete(f"/api/courses/{COURSE}", headers=as_user("alice"))
    assert res.status_code == 200, res.text
    assert res.json()["documents_removed"] is True

    assert courses(client, "alice") == ["cse12"]
    assert {r["course_id"] for r in hosted.tables["document_chunks"]} == {"cse12"}


def test_a_database_outage_is_reported_not_hidden(client, hosted):
    add_course(client, "alice")
    hosted.fail = True
    assert client.get("/api/courses", headers=as_user("alice")).status_code == 503
