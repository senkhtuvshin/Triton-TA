"""
LIVE checks for Phase 2 against the real TEST project (migrations_v7 applied,
"Allow new users to sign up" turned OFF in Authentication settings):
  * a throwaway @example.com account made through /api/signup (open sign-up) can sign in
    right away (no confirmation email), and DELETE /api/account removes it;
  * signing up straight through Supabase with the public key is refused, so
    every account comes through the server (rate limits, counted).
Skipped unless TRITON_LIVE_SUPABASE_TESTS=1 (see test_supabase_live.py).
"""
import httpx
import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def api(monkeypatch, llm):
    monkeypatch.setenv("SIGNUPS", "open")
    import routers.account as account
    account._attempts.clear()
    from main import app
    with TestClient(app) as c:
        yield c


def password_sign_in(live, email, password):
    return httpx.post(f"{live.url}/auth/v1/token?grant_type=password", headers={"apikey": live.anon_key},
                      json={"email": email, "password": password}, timeout=15)


def test_invite_sign_up_then_delete_account(api, live):
    email = f"{live.run_tag.lower()}@example.com"
    password = "live-test-password-123"

    res = api.post("/api/signup", json={"email": email, "password": password})
    assert res.status_code == 201, res.text

    signed_in = password_sign_in(live, email, password)
    assert signed_in.status_code == 200, "A new account should sign in immediately, without email confirmation."
    token = signed_in.json()["access_token"]

    h = {"Authorization": f"Bearer {token}"}
    assert api.post("/api/courses", headers=h, json={"id": "cse29", "code": live.run_tag, "name": ""}).status_code == 201

    res = api.delete("/api/account", headers=h)
    assert res.status_code == 200, res.text
    assert password_sign_in(live, email, password).status_code in (400, 401), "The login should be gone."


def test_public_sign_up_straight_to_supabase_is_off(live):
    res = httpx.post(f"{live.url}/auth/v1/signup", headers={"apikey": live.anon_key},
                     json={"email": f"bypass-{live.run_tag.lower()}@example.com", "password": "bypass-password-123"},
                     timeout=15)
    assert res.status_code in (400, 403, 422) and "signup" in res.text.lower(), (
        "Supabase still accepts sign-ups directly, which skips the server's checks. Turn OFF "
        "'Allow new users to sign up' in Authentication → Sign In / Providers (User Signups)."
    )
