"""
Legacy (unowned) data is never handed out automatically; claiming it is an
explicit, copy-only operator action for exactly one user.
"""
import json

import pytest

from helpers import as_user, chat, documents, fake_embed_texts, user_uuid

ALICE, BOB = user_uuid("alice"), user_uuid("bob")


@pytest.fixture
def legacy(data_dir):
    """Data as an older, unscoped version left it."""
    (data_dir / "courses.json").write_text(json.dumps({"courses": [{"id": "cse12", "code": "CSE 12", "name": ""}]}))
    (data_dir / "documents_registry.json").write_text(json.dumps([{
        "document_id": "doc_old", "file_name": "old_notes.pdf", "course_id": "cse12",
        "document_type": "lecture_notes", "chunks_indexed": 2, "uploaded_at": "2026-03-27T00:00:00+00:00"}]))
    (data_dir / "calendar").mkdir()
    (data_dir / "calendar" / "cse12_events.json").write_text(json.dumps(
        {"events": [{"id": "cal_1", "title": "Legacy exam", "type": "EXAM", "due_date": "2099-01-01"}]}))

    import services.rag_service as rag
    texts = ["LEGACY-4242 heap insertion notes.", "LEGACY-4242 heap deletion notes."]
    rag._get_client().get_or_create_collection("course_cse12", metadata={"hnsw:space": "cosine"}).upsert(
        ids=["cse12_old_notes.pdf_0", "cse12_old_notes.pdf_1"], documents=texts,
        embeddings=fake_embed_texts(texts),
        metadatas=[{"course_id": "cse12", "source_file": "old_notes.pdf", "chunk_index": i} for i in range(2)],
    )
    return data_dir


def _claim(user, apply, **kw):
    import services.rag_service as rag
    from scripts.claim_legacy_data import claim
    return claim(user, apply, client=rag._get_client(), **kw)


def _legacy_snapshot(data_dir):
    import services.rag_service as rag
    files = {p.relative_to(data_dir).as_posix(): p.read_text()
             for p in data_dir.rglob("*.json") if "users" not in p.parts}
    files.pop("legacy_claim.json", None)
    return files, rag._get_client().get_collection("course_cse12").count()


def test_unclaimed_legacy_data_is_invisible(client, legacy, llm):
    assert documents(client, "alice") == []
    chat(client, "alice", "cse12", "LEGACY-4242 heaps")
    assert "LEGACY-4242" not in llm.last_prompt


def test_dry_run_changes_nothing(client, legacy):
    before = _legacy_snapshot(legacy)
    plan = _claim(ALICE, apply=False)
    assert any("old_notes.pdf (2 chunks)" in line for line in plan)
    assert _legacy_snapshot(legacy) == before
    assert not (legacy / "users").exists()


def test_apply_copies_to_one_user_and_keeps_originals(client, legacy, llm):
    before = _legacy_snapshot(legacy)
    _claim(ALICE, apply=True)

    assert _legacy_snapshot(legacy) == before                       # originals untouched
    assert [d["file_name"] for d in documents(client, "alice", "cse12")] == ["old_notes.pdf"]
    chat(client, "alice", "cse12", "LEGACY-4242 heap insertion")
    assert "LEGACY-4242" in llm.last_prompt
    titles = [e["title"] for e in client.get("/api/calendar/events/cse12", headers=as_user("alice")).json()["events"]]
    assert titles == ["Legacy exam"]

    # Bob gets nothing
    assert documents(client, "bob") == []
    chat(client, "bob", "cse12", "LEGACY-4242 heap insertion")
    assert "LEGACY-4242" not in llm.last_prompt


def test_second_owner_is_refused(client, legacy):
    _claim(ALICE, apply=True)
    with pytest.raises(SystemExit, match="already claimed"):
        _claim(BOB, apply=False)


def test_rerun_for_same_user_does_not_duplicate(client, legacy):
    _claim(ALICE, apply=True)
    plan = _claim(ALICE, apply=True)
    assert all("copy" not in line and "add" not in line for line in plan)
    assert len(documents(client, "alice", "cse12")) == 1


def test_invalid_user_id_is_refused(legacy):
    with pytest.raises(SystemExit):
        _claim("../escape", apply=True)


def test_dry_run_without_client_leaves_index_files_byte_identical(client, legacy):
    """The CLI path opens Chroma itself; a dry run must not even flush the real index."""
    from scripts.claim_legacy_data import claim
    chroma = legacy / "chroma_db"
    before = {p: p.read_bytes() for p in chroma.rglob("*") if p.is_file()}
    plan = claim(ALICE, apply=False)
    after = {p: p.read_bytes() for p in chroma.rglob("*") if p.is_file()}
    assert any("old_notes.pdf" in line for line in plan)
    assert after == before
