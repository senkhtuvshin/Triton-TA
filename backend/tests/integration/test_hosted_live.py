"""
LIVE checks for migrations_v6_hosted_storage.sql against the real TEST project:
the course list and the notes search (pgvector) work in the real database,
stay per-user, and can't be reached directly through Supabase's REST API.
Skipped unless TRITON_LIVE_SUPABASE_TESTS=1 (see test_supabase_live.py).
"""
import json

import pytest
from fastapi.testclient import TestClient

from helpers import fake_parse_and_chunk_pdf

DENIED = (401, 403, 404)   # no privilege on the table / no execute on the function


@pytest.fixture
def api(monkeypatch, llm):
    import routers.documents as documents
    monkeypatch.setattr(documents, "parse_and_chunk_pdf", fake_parse_and_chunk_pdf)
    from main import app
    with TestClient(app) as c:
        yield c


def course_id(live) -> str:
    return live.run_tag.lower().replace("-", "_")


def search_sources(api, bearer, name, cid, question):
    res = api.post("/api/chat", headers=bearer(name),
                   json={"message": question, "course_id": cid, "conversation_history": []})
    assert res.status_code == 200, res.text
    events = [json.loads(l[6:]) for l in res.text.splitlines() if l.startswith("data: ")]
    return next((e["sources"] for e in events if e["type"] == "sources"), [])


def test_course_list_is_per_user_in_the_real_database(api, bearer, live):
    cid = course_id(live)
    res = api.post("/api/courses", headers=bearer("alice"), json={"id": cid, "code": live.run_tag, "name": ""})
    assert res.status_code == 201, res.text

    alice = [c["id"] for c in api.get("/api/courses", headers=bearer("alice")).json()["courses"]]
    bob = [c["id"] for c in api.get("/api/courses", headers=bearer("bob")).json()["courses"]]
    assert cid in alice and cid not in bob


def test_notes_search_runs_on_pgvector_and_stays_private(api, bearer, live):
    cid = course_id(live)
    file_name = f"{live.run_tag}_notes.pdf"
    res = api.post("/api/upload-pdf", headers=bearer("alice"),
                   data={"course_id": cid, "document_type": "homework"},
                   files={"file": (file_name, b"Lagrange multipliers find extrema under a constraint.", "application/pdf")})
    assert res.status_code == 200, res.text

    mine = search_sources(api, bearer, "alice", cid, "How do Lagrange multipliers work?")
    assert [s["file"] for s in mine] == [file_name]

    # Same course id, different student: nothing comes back
    assert search_sources(api, bearer, "bob", cid, "How do Lagrange multipliers work?") == []


def test_new_tables_and_search_function_are_not_reachable_directly(rest, api, bearer, live):
    for table in ("document_chunks", "courses"):
        for name in ("alice", "bob", None):
            res = rest("GET", f"{table}?select=user_id", name=name)
            assert res.status_code in (200, *DENIED), res.text
            assert res.status_code != 200 or res.json() == [], (table, name)

    body = {"p_user_id": "x", "p_course_id": course_id(live), "p_query": [0.0] * 384, "p_count": 5}
    for name in ("alice", None):
        res = rest("POST", "rpc/match_document_chunks", name=name, json=body)
        assert res.status_code in DENIED, (name, res.status_code, res.text)
