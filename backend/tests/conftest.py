"""
Shared fixtures for backend tests.

Every test gets:
  * a fresh, temporary data folder (per-user JSON files and the Chroma index) -
    nothing touches backend/data/;
  * real token verification against a local test project: tokens are signed
    with a test EC key and checked by services/auth.py exactly as in
    production; only the JWKS download is replaced by the test key set;
  * a deterministic fake embedder, a stubbed PDF parser and a stubbed LLM
    that records the system prompt it was given;
  * local storage mode (no Supabase) unless a test opts into `fake_supabase`.

Tests talk to the app only through HTTP.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from helpers import (
    SUPABASE_URL, TEST_JWKS, FakeSupabase, LLMRecorder,
    fake_embed_texts, fake_parse_and_chunk_pdf,
)


@pytest.fixture
def jwks_fetches():
    """How many times the server downloaded the JWKS (served from TEST_JWKS)."""
    return []


@pytest.fixture(autouse=True)
def test_env(tmp_path, monkeypatch, jwks_fetches):
    """Isolated environment for every test, including ones that don't use `client`."""
    data = tmp_path / "data"
    (data / "chroma_db").mkdir(parents=True)

    for var in ("SUPABASE_SERVICE_KEY", "SUPABASE_JWT_SECRET", "AUTH_DEV_BYPASS", "APP_ENV"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setenv("SUPABASE_URL", SUPABASE_URL)
    monkeypatch.setenv("TRITON_DATA_DIR", str(data))
    monkeypatch.setenv("CHROMA_DB_PATH", str(data / "chroma_db"))
    monkeypatch.chdir(tmp_path)

    import jwt
    import services.auth as auth
    import services.rag_service as rag
    import services.supabase_service as supabase_service

    def fetch_test_jwks(self):
        jwks_fetches.append(self.uri)
        return TEST_JWKS

    # No test may reach the real LLM (Ollama). Tests that need one stub it explicitly.
    import routers.calendar as calendar
    import routers.documents as documents
    import routers.homework as homework

    def no_real_llm(*_args, **_kwargs):
        raise AssertionError("A test reached a real LLM call")

    for module, name in [(calendar, "extract_calendar_events"), (calendar, "fuzzy_exam_scan"),
                         (documents, "extract_syllabus_metadata"),
                         (homework, "generate_deep_dive"), (homework, "generate_briefing")]:
        monkeypatch.setattr(module, name, no_real_llm)

    auth._jwks_client.cache_clear()
    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", fetch_test_jwks)
    monkeypatch.setattr(rag, "_client", None)              # new Chroma client per test
    monkeypatch.setattr(rag, "embed_texts", fake_embed_texts)
    monkeypatch.setattr(supabase_service, "_client_cache", None)
    yield data
    auth._jwks_client.cache_clear()


@pytest.fixture
def data_dir(test_env):
    return test_env


@pytest.fixture
def llm(monkeypatch) -> LLMRecorder:
    import routers.chat as chat
    recorder = LLMRecorder()
    monkeypatch.setattr(chat, "stream_chat", recorder.stream_chat)
    return recorder


@pytest.fixture
def client(data_dir, llm, monkeypatch) -> TestClient:
    import routers.documents as documents
    monkeypatch.setattr(documents, "parse_and_chunk_pdf", fake_parse_and_chunk_pdf)

    from main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def fake_supabase(monkeypatch) -> FakeSupabase:
    """Switch the backend to Supabase storage mode, backed by an in-memory fake."""
    import services.supabase_service as supabase_service
    db = FakeSupabase()
    monkeypatch.setattr(supabase_service, "_client", lambda: db)
    return db
