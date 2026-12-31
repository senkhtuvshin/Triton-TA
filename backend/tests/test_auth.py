"""
Token verification, using real ES256/HS256 tokens signed with local test keys.

Only the JWKS download is replaced (it returns the test public key); signature,
expiry, issuer, audience, role and subject checks all run for real.
"""
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from helpers import (
    OTHER_PRIVATE_KEY, TEST_PUBLIC_PEM, as_user, hs256_token_signed_with,
    make_token, user_uuid,
)


def get_courses(client, token=None, **headers):
    if token is not None:
        headers["Authorization"] = f"Bearer {token}"
    return client.get("/api/courses", headers=headers)


# ── Accepted ────────────────────────────────────────────────────────────────

def test_valid_es256_token_is_accepted(client, jwks_fetches):
    assert get_courses(client, make_token("alice")).status_code == 200
    assert jwks_fetches == ["https://test-project.supabase.co/auth/v1/.well-known/jwks.json"]


def test_jwks_is_cached_between_requests(client, jwks_fetches):
    for _ in range(3):
        assert get_courses(client, make_token("alice")).status_code == 200
    assert len(jwks_fetches) == 1


def test_legacy_hs256_token_accepted_only_with_configured_secret(client, monkeypatch):
    secret = "test-legacy-jwt-secret-that-is-long-enough"
    token = make_token("alice", key=secret, alg="HS256")
    assert get_courses(client, token).status_code == 401           # not configured
    monkeypatch.setenv("SUPABASE_JWT_SECRET", secret)
    assert get_courses(client, token).status_code == 200


# ── Rejected ────────────────────────────────────────────────────────────────

REJECTED = {
    "forged (attacker key, same kid)": lambda: make_token("alice", key=OTHER_PRIVATE_KEY),
    "unknown signing key id":          lambda: make_token("alice", kid="some-other-kid"),
    "no key id":                       lambda: make_token("alice", kid=None),
    "expired":                         lambda: make_token("alice", ttl=-120),
    "wrong issuer":                    lambda: make_token("alice", iss="https://evil.supabase.co/auth/v1"),
    "wrong audience":                  lambda: make_token("alice", aud="anon"),
    "anon role":                       lambda: make_token("alice", role="anon"),
    "service_role":                    lambda: make_token("alice", role="service_role"),
    "missing sub":                     lambda: make_token("alice", drop=("sub",)),
    "missing exp":                     lambda: make_token("alice", drop=("exp",)),
    "non-uuid sub":                    lambda: make_token("alice", sub="../../etc"),
    "unsigned (alg none)":             lambda: jwt.encode(
        {"sub": user_uuid("alice"), "aud": "authenticated", "role": "authenticated"}, None, algorithm="none"),
    "HS256 with no secret configured": lambda: make_token("alice", key="guess-the-secret-guess", alg="HS256"),
    "HS256 signed with the public key (algorithm confusion)":
                                       lambda: hs256_token_signed_with(TEST_PUBLIC_PEM),
    "RS256 from an unknown RSA key":   lambda: make_token(
        "alice", key=rsa.generate_private_key(public_exponent=65537, key_size=2048), alg="RS256"),
    "garbage":                         lambda: "not.a.jwt",
}


@pytest.mark.parametrize("case", list(REJECTED))
def test_invalid_tokens_are_rejected(client, case):
    res = get_courses(client, REJECTED[case]())
    assert res.status_code == 401, res.text
    assert res.headers["www-authenticate"] == "Bearer"


def test_wrong_hs256_secret_rejected(client, monkeypatch):
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "the-real-secret-the-real-secret")
    assert get_courses(client, make_token("alice", key="a-wrong-secret-a-wrong-secret", alg="HS256")).status_code == 401
    assert get_courses(client, hs256_token_signed_with(TEST_PUBLIC_PEM)).status_code == 401


def test_missing_token_rejected(client):
    assert get_courses(client).status_code == 401


def test_non_bearer_scheme_rejected(client):
    assert client.get("/api/courses", headers={"Authorization": "Basic YWxpY2U6cHc="}).status_code == 401


def test_unreachable_jwks_rejects_instead_of_trusting(client, monkeypatch):
    def down(self):
        raise jwt.PyJWKClientConnectionError("network down")
    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", down)
    assert get_courses(client, make_token("alice")).status_code == 401


def test_rejected_when_auth_not_configured(client, monkeypatch):
    monkeypatch.delenv("SUPABASE_URL")
    assert get_courses(client, make_token("alice")).status_code == 401


# ── Client-supplied identity is ignored ─────────────────────────────────────

def test_x_user_id_alone_is_not_identity(client):
    assert get_courses(client, **{"X-User-ID": user_uuid("alice")}).status_code == 401


def test_x_user_id_cannot_override_token(client):
    headers = {**as_user("alice"), "X-User-ID": user_uuid("bob")}
    client.post("/api/courses", headers=headers, json={"id": "cse12", "code": "CSE 12"})

    assert [c["id"] for c in get_courses(client, make_token("alice")).json()["courses"]] == ["cse12"]
    assert get_courses(client, make_token("bob")).json()["courses"] == []


# ── Every API route requires a verified user ────────────────────────────────

# The only API routes that work without signing in. Adding one here is a
# deliberate decision; each has its own tests for what it does protect.
PUBLIC_API_ROUTES = {
    ("POST", "/api/signup"),   # you can't be signed in before you have an account (tests/test_account.py)
    ("GET", "/api/signup"),    # only says whether sign-up is open; no data
}


def _api_routes():
    from main import app
    return [(m, r.path) for r in app.routes if getattr(r, "path", "").startswith("/api")
            for m in r.methods if (m, r.path) not in PUBLIC_API_ROUTES]


@pytest.mark.parametrize("method,path", _api_routes())
def test_every_api_route_rejects_anonymous_requests(client, method, path):
    url = path.replace("{course_id}", "cse12").replace("{error_id}", "err_1").replace("{event_id}", "cal_1")
    assert client.request(method, url).status_code == 401


def test_health_stays_public(client):
    assert client.get("/health").status_code == 200


# ── Development bypass ──────────────────────────────────────────────────────

def test_dev_bypass_is_off_by_default(client):
    assert get_courses(client).status_code == 401


def test_dev_bypass_when_enabled(client, monkeypatch, data_dir):
    monkeypatch.setenv("AUTH_DEV_BYPASS", "true")
    client.post("/api/courses", json={"id": "cse12", "code": "CSE 12"})
    assert (data_dir / "users" / "local-dev" / "courses.json").exists()
    # The bypass user is a separate identity, not a real user
    assert get_courses(client, make_token("alice")).json()["courses"] == []


def test_dev_bypass_still_verifies_tokens_that_are_sent(client, monkeypatch):
    monkeypatch.setenv("AUTH_DEV_BYPASS", "true")
    assert get_courses(client, make_token("alice", ttl=-120)).status_code == 401
    assert client.get("/api/courses", headers={"Authorization": "Basic x"}).status_code == 401


def test_dev_bypass_unavailable_in_production(client, monkeypatch):
    from services.auth import AuthConfigError, check_auth_config
    monkeypatch.setenv("AUTH_DEV_BYPASS", "true")
    monkeypatch.setenv("APP_ENV", "production")
    with pytest.raises(AuthConfigError):
        check_auth_config()                      # the app refuses to start
    assert get_courses(client).status_code == 401   # and requests get no bypass
