"""
Behavior that works today and must keep working.

Cross-user isolation lives in test_ownership_local.py / test_supabase_authorization.py
and token handling in test_auth.py. The positive control (an owner retrieving
their own document) stays here so a broken retrieval can never make an isolation
test pass by returning nothing.
"""
from helpers import as_user, chat, sources, upload

ALICE_DOC = "ZEBRA-7731 Alice's private notes on linked list reversal."


def test_health(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_upload_rejects_non_pdf(client):
    res = client.post(
        "/api/upload-pdf",
        headers=as_user("alice"),
        data={"course_id": "cse12", "document_type": "homework"},
        files={"file": ("notes.txt", b"hello", "text/plain")},
    )
    assert res.status_code == 400
    assert "PDF" in res.json()["detail"]


def test_upload_indexes_and_lists_document(client):
    res = upload(client, "alice", "cse12", "alice_hw1.pdf", "First part.\n\nSecond part.")
    assert res.status_code == 200, res.text
    assert res.json()["chunks_indexed"] == 2

    docs = client.get("/api/documents", params={"course_id": "cse12"},
                      headers=as_user("alice")).json()["documents"]
    assert [d["file_name"] for d in docs] == ["alice_hw1.pdf"]


def test_owner_retrieves_own_document(client, llm):
    """Positive control for the cross-user leak test: retrieval itself works."""
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)

    events = chat(client, "alice", "cse12", "What does ZEBRA-7731 say?")

    assert "alice_hw1.pdf" in [s["file"] for s in sources(events)]
    assert "ZEBRA-7731" in llm.last_prompt


def test_chat_stream_shape(client):
    """Text deltas first, then sources, and the stream always ends with done."""
    upload(client, "alice", "cse12", "alice_hw1.pdf", ALICE_DOC)

    events = chat(client, "alice", "cse12", "ZEBRA-7731")
    types = [e["type"] for e in events]

    assert types[0] == "text"
    assert "sources" in types
    assert types[-1] == "done"


def test_chat_without_materials_says_so(client, llm):
    chat(client, "alice", "math20c", "What is a gradient?")
    assert "None of the student's uploaded materials matched" in llm.last_prompt
    assert "general knowledge" not in llm.last_prompt.split("## Retrieved Course Materials")[1].split("##")[0]


def test_reupload_same_file_does_not_duplicate(client):
    """Same user, same file, same content: chunks and registry entry are replaced."""
    for _ in range(2):
        upload(client, "alice", "cse12", "alice_hw1.pdf", "Part A.\n\nPart B.")

    docs = client.get("/api/documents", params={"course_id": "cse12"},
                      headers=as_user("alice")).json()["documents"]
    assert len(docs) == 1


def test_chat_rejects_invalid_course_id(client):
    res = client.post("/api/chat", headers=as_user("alice"),
                      json={"message": "hi", "course_id": "../etc", "conversation_history": []})
    assert res.status_code == 422


def test_upload_rejects_path_like_course_id(client):
    res = upload(client, "alice", "../../etc", "x.pdf", "text")
    assert res.status_code == 422


def test_ingest_rejects_path_like_course_id(client):
    """Used to flow straight into a file path (data/calendar/<course_id>_events.json)."""
    res = client.post("/api/calendar/ingest", headers=as_user("alice"),
                      json={"text": "Midterm May 1", "course_id": "../x"})
    assert res.status_code == 422
