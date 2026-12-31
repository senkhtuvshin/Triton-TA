"""
Settings and safety checks for LIVE tests against a real Supabase TEST project.

These tests are skipped unless TRITON_LIVE_SUPABASE_TESTS=1. They then refuse
to run unless SUPABASE_URL is https://<TRITON_TEST_PROJECT_REF>.supabase.co,
so they can't be pointed at another project by accident. Secrets are read
once here and never printed (Settings.__repr__ redacts them).
"""
from __future__ import annotations

import os
import uuid
from dataclasses import dataclass, field
from urllib.parse import urlparse

import httpx
import jwt
import pytest

# Captured at import time: the parent conftest's autouse fixture clears these
# variables and fakes the JWKS download for every test, and live tests need
# the real values back.
_ENV = dict(os.environ)
_REAL_FETCH_DATA = jwt.PyJWKClient.fetch_data

REQUIRED = [
    "TRITON_TEST_PROJECT_REF", "SUPABASE_URL", "SUPABASE_SERVICE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "TEST_ALICE_EMAIL", "TEST_ALICE_PASSWORD", "TEST_BOB_EMAIL", "TEST_BOB_PASSWORD",
]


@dataclass(frozen=True)
class Settings:
    url: str
    anon_key: str = field(repr=False)
    service_key: str = field(repr=False)
    jwt_secret: str = field(repr=False)
    accounts: dict = field(repr=False)
    run_tag: str


def _load_settings() -> Settings:
    if _ENV.get("TRITON_LIVE_SUPABASE_TESTS") != "1":
        pytest.skip("Live Supabase tests are off (set TRITON_LIVE_SUPABASE_TESTS=1 with a TEST project).")
    missing = [k for k in REQUIRED if not _ENV.get(k)]
    if missing:
        pytest.skip(f"Live Supabase tests need: {', '.join(missing)}")

    url = _ENV["SUPABASE_URL"].rstrip("/")
    ref = _ENV["TRITON_TEST_PROJECT_REF"].strip()
    host = urlparse(url).hostname or ""
    if urlparse(url).scheme != "https" or host != f"{ref}.supabase.co":
        pytest.exit(
            f"Refusing to run live tests: SUPABASE_URL host '{host}' is not '{ref}.supabase.co' "
            "(TRITON_TEST_PROJECT_REF). Point both at your TEST project.",
            returncode=2,
        )
    return Settings(
        url=url,
        anon_key=_ENV["NEXT_PUBLIC_SUPABASE_ANON_KEY"],
        service_key=_ENV["SUPABASE_SERVICE_KEY"],
        jwt_secret=_ENV.get("SUPABASE_JWT_SECRET", ""),
        accounts={
            "alice": (_ENV["TEST_ALICE_EMAIL"], _ENV["TEST_ALICE_PASSWORD"]),
            "bob": (_ENV["TEST_BOB_EMAIL"], _ENV["TEST_BOB_PASSWORD"]),
        },
        run_tag=f"TRITON-IT-{uuid.uuid4().hex[:8]}",
    )


@pytest.fixture(scope="module")
def live() -> Settings:
    return _load_settings()


@pytest.fixture(scope="module")
def sessions(live) -> dict[str, dict]:
    """Real access tokens for the two test accounts (password sign-in with the anon key)."""
    out = {}
    for name, (email, password) in live.accounts.items():
        res = httpx.post(f"{live.url}/auth/v1/token?grant_type=password",
                         headers={"apikey": live.anon_key},
                         json={"email": email, "password": password}, timeout=15)
        if res.status_code != 200:
            pytest.fail(f"Could not sign in test account '{name}' (HTTP {res.status_code}). "
                        "Create it in the TEST project's Auth → Users and confirm it.", pytrace=False)
        data = res.json()
        out[name] = {"token": data["access_token"], "id": data["user"]["id"]}
    return out


@pytest.fixture(autouse=True)
def real_supabase_env(live, monkeypatch):
    """Undo the unit-test fakes: real project URL, real JWKS download, Supabase storage on."""
    monkeypatch.setenv("SUPABASE_URL", live.url)
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", live.service_key)
    if live.jwt_secret:
        monkeypatch.setenv("SUPABASE_JWT_SECRET", live.jwt_secret)
    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", _REAL_FETCH_DATA)
    import services.auth as auth
    import services.supabase_service as supabase_service
    auth._jwks_client.cache_clear()
    monkeypatch.setattr(supabase_service, "_client_cache", None)
    supabase_service.check_storage_config()      # fails loudly if the key is unusable
    assert supabase_service.is_configured(), "Backend is not using Supabase storage; live results would be meaningless."


@pytest.fixture
def bearer(sessions):
    return lambda name: {"Authorization": f"Bearer {sessions[name]['token']}"}


@pytest.fixture
def rest(live, sessions):
    """PostgREST calls as a user (anon key + their token), to exercise real RLS."""
    def call(method, path, name=None, **kw):
        headers = {"apikey": live.anon_key, **kw.pop("headers", {})}
        if name:
            headers["Authorization"] = f"Bearer {sessions[name]['token']}"
        return httpx.request(method, f"{live.url}/rest/v1/{path}", headers=headers, timeout=15, **kw)
    return call


@pytest.fixture(scope="module", autouse=True)
def cleanup(live):
    """After the module: delete only rows this run created (tagged with run_tag)."""
    yield
    admin = {"apikey": live.service_key}
    if live.service_key.count(".") == 2:          # legacy JWT keys also go in Authorization
        admin["Authorization"] = f"Bearer {live.service_key}"
    for table, column in [("homework_errors", "topic"), ("assignments", "title"),
                          ("documents_registry", "file_name"), ("document_chunks", "source_file"),
                          ("courses", "course_code")]:
        httpx.delete(f"{live.url}/rest/v1/{table}", headers=admin,
                     params={column: f"like.*{live.run_tag}*"}, timeout=15)
