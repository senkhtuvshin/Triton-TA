"""
LIVE integration tests against a real Supabase TEST project (not mocked).

Skipped by default; see README "Testing against a Supabase test project".
What they verify that the mocked tests can't:
  * real access tokens from Supabase Auth pass the backend's verification
    (whatever signing method the project uses) and tampered ones fail;
  * the backend's Supabase storage keeps Alice's rows away from Bob in the
    real database;
  * a signed-in user (or the bare anon key) can't read or change rows by
    calling Supabase's REST API directly. With migrations_v4 applied this is
    enforced by table privileges (401/403), so the RLS policies are NOT
    exercised; they are only checked if a project still grants direct access;
  * the pooled trending_topics view is not publicly readable.
"""
import jwt
import pytest
from fastapi.testclient import TestClient

from helpers import fake_parse_and_chunk_pdf


@pytest.fixture
def api(monkeypatch, llm):
    import routers.documents as documents
    monkeypatch.setattr(documents, "parse_and_chunk_pdf", fake_parse_and_chunk_pdf)
    from main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def alice_data(api, bearer, live):
    """One error, one event and one document for Alice, all tagged with this run's tag."""
    tag = live.run_tag
    err = api.post("/api/homework-errors/cse12", headers=bearer("alice"),
                   json={"homework_id": "PA1", "problem": "1", "topic": f"recursion_{tag}"})
    ev = api.post("/api/calendar/events/cse12", headers=bearer("alice"),
                  json={"title": f"Midterm {tag}", "type": "EXAM", "due_date": "2099-05-01"})
    doc = api.post("/api/upload-pdf", headers=bearer("alice"),
                   data={"course_id": "cse12", "document_type": "homework"},
                   files={"file": (f"{tag}.pdf", f"{tag} Alice's private notes.".encode(), "application/pdf")})
    for res in (err, ev, doc):
        assert res.status_code == 200, res.text
    return {"error": err.json(), "event": ev.json(), "file": f"{tag}.pdf"}


# ── Token verification against the real project ────────────────────────────

def test_real_access_token_is_accepted_and_tampered_one_rejected(api, sessions, live):
    token = sessions["alice"]["token"]
    alg = jwt.get_unverified_header(token).get("alg")
    if alg == "HS256" and not live.jwt_secret:
        pytest.skip("This project signs tokens with the legacy HS256 secret; set SUPABASE_JWT_SECRET.")

    assert api.get("/api/courses", headers={"Authorization": f"Bearer {token}"}).status_code == 200

    head, payload, sig = token.split(".")
    tampered = f"{head}.{payload}.{sig[:-2]}{'AA' if sig[-2:] != 'AA' else 'BB'}"
    assert api.get("/api/courses", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401


# ── Backend storage isolation in the real database ──────────────────────────

def test_bob_cannot_read_change_or_delete_alice_rows_through_the_api(api, bearer, alice_data, live):
    tag = live.run_tag
    bob_errors = api.get("/api/homework-errors/cse12", headers=bearer("bob")).json()["errors"]
    bob_events = api.get("/api/calendar/events/cse12", headers=bearer("bob")).json()["events"]
    bob_docs = api.get("/api/documents", headers=bearer("bob")).json()["documents"]
    assert not any(tag in e["topic"] for e in bob_errors)
    assert not any(tag in e["title"] for e in bob_events)
    assert not any(tag in d["file_name"] for d in bob_docs)

    err_id, ev_id = alice_data["error"]["id"], alice_data["event"]["id"]
    assert api.patch(f"/api/homework-errors/cse12/{err_id}/status", headers=bearer("bob"),
                     json={"status": "mastered"}).status_code == 404
    assert api.delete(f"/api/calendar/events/{ev_id}", headers=bearer("bob")).status_code == 404

    # Alice's rows are intact
    alice_errors = api.get("/api/homework-errors/cse12", headers=bearer("alice")).json()["errors"]
    assert [e["status"] for e in alice_errors if tag in e["topic"]] == ["unresolved"]
    alice_events = api.get("/api/calendar/events/cse12", headers=bearer("alice")).json()["events"]
    assert any(tag in e["title"] for e in alice_events)


# ── Direct REST access, bypassing the backend (privileges, then RLS) ────────

DENIED = (401, 403)   # migrations_v4 revokes table access from API roles


def test_signed_in_users_cannot_read_tables_directly(rest, sessions, alice_data, live):
    """Signed-in users only reach their data through the backend. Direct REST reads are
    refused by table privileges; if a project still grants them, RLS must limit rows."""
    for table in ("homework_errors", "assignments", "documents_registry"):
        for name in ("alice", "bob"):
            res = rest("GET", f"{table}?select=user_id", name=name)
            assert res.status_code in (200, *DENIED), res.text
            if res.status_code == 200:   # old default grants: fall back to checking RLS
                assert {r["user_id"] for r in res.json()} <= {sessions[name]["id"]}, (table, name)


def test_bob_cannot_update_alice_rows_directly(rest, alice_data, api, bearer, live):
    err_id = alice_data["error"]["id"]
    rest("PATCH", f"homework_errors?id=eq.{err_id}", name="bob",
         json={"status": "mastered"}, headers={"Prefer": "return=representation"})
    alice_errors = api.get("/api/homework-errors/cse12", headers=bearer("alice")).json()["errors"]
    assert [e["status"] for e in alice_errors if e["id"] == err_id] == ["unresolved"]


def test_anon_key_alone_reads_no_user_rows(rest, alice_data):
    for table in ("homework_errors", "assignments", "documents_registry"):
        res = rest("GET", f"{table}?select=user_id")
        assert res.status_code in (200, 401, 403), res.text
        assert res.status_code != 200 or res.json() == [], table


def test_pooled_trending_view_is_not_public(rest, alice_data):
    res = rest("GET", "trending_topics?select=*")
    assert res.status_code != 200 or res.json() == [], (
        "trending_topics is readable with only the anon key. "
        "Run backend/supabase/migrations_v3_drop_trending_view.sql in the TEST project."
    )
