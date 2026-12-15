"""
Server-side verification of Supabase access tokens.

Every API route depends on `current_user`, which returns the identity taken
from a verified token. Nothing a client sends (X-User-ID headers, user IDs in
request bodies) is ever used as identity.

Supabase signs access tokens in one of two ways, depending on the project:

* Asymmetric signing keys (ES256 / RS256, Supabase's current default).
  Public keys are published at {SUPABASE_URL}/auth/v1/.well-known/jwks.json
  and fetched/cached here. Needs only SUPABASE_URL.
* Legacy shared JWT secret (HS256). Accepted only when SUPABASE_JWT_SECRET is
  set; otherwise HS256 tokens are rejected.

Each token must have a valid signature, an unexpired `exp`, issuer
{SUPABASE_URL}/auth/v1, audience "authenticated", role "authenticated" and a
UUID `sub`. Anon and service-role keys therefore never authenticate as a user.

Known limit: verification is local, so a session that was signed out keeps
working until its access token expires (Supabase default: 1 hour).

Development bypass: AUTH_DEV_BYPASS=true lets requests *without* a token act
as the fixed user "local-dev". It is off by default, refused when
APP_ENV=production (the app will not start), and a request that does send a
token is always verified normally.
"""
from __future__ import annotations

import logging
import os
import re
from dataclasses import dataclass
from functools import lru_cache

import jwt
from fastapi import Header, HTTPException, status

log = logging.getLogger("triton.auth")

DEV_USER_ID = "local-dev"
ASYMMETRIC_ALGORITHMS = ["ES256", "RS256"]
AUDIENCE = "authenticated"
LEEWAY_SECONDS = 30
_UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


@dataclass(frozen=True)
class User:
    id: str
    is_dev_bypass: bool = False


class AuthConfigError(RuntimeError):
    """Raised at startup for an unsafe or unusable auth configuration."""


# ── Configuration ───────────────────────────────────────────────────────────

def _truthy(name: str) -> bool:
    return os.getenv(name, "").strip().lower() in {"1", "true", "yes"}


def is_production() -> bool:
    return os.getenv("APP_ENV", "").strip().lower() == "production"


def dev_bypass_enabled() -> bool:
    return _truthy("AUTH_DEV_BYPASS") and not is_production()


def supabase_url() -> str:
    return os.getenv("SUPABASE_URL", "").strip().rstrip("/")


def expected_issuer() -> str:
    return f"{supabase_url()}/auth/v1"


def check_auth_config() -> None:
    """Called at startup. Fails loudly instead of running with unsafe settings."""
    if _truthy("AUTH_DEV_BYPASS") and is_production():
        raise AuthConfigError("AUTH_DEV_BYPASS cannot be enabled when APP_ENV=production.")
    if not supabase_url() and not dev_bypass_enabled():
        log.warning("SUPABASE_URL is not set and AUTH_DEV_BYPASS is off: every API request will be rejected.")
    if dev_bypass_enabled():
        log.warning("AUTH_DEV_BYPASS is ON: requests without a token act as '%s'. Never use this in production.",
                    DEV_USER_ID)


@lru_cache(maxsize=4)
def _jwks_client(jwks_url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(jwks_url, cache_keys=True, lifespan=600, timeout=5)


def jwks_client() -> jwt.PyJWKClient:
    return _jwks_client(f"{expected_issuer()}/.well-known/jwks.json")


# ── Verification ────────────────────────────────────────────────────────────

def _reject(detail: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def verify_access_token(token: str) -> User:
    """Return the user for a valid Supabase access token, or raise 401."""
    if not supabase_url():
        raise _reject("Authentication is not configured on the server.")

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise _reject("Malformed access token.")

    alg = header.get("alg")
    try:
        if alg in ASYMMETRIC_ALGORITHMS:
            signing_key = jwks_client().get_signing_key_from_jwt(token)
            # Only the algorithm this key is for: an RS256 token pointing at an
            # EC key (or vice versa) is rejected instead of reaching the crypto layer.
            key_alg = signing_key.algorithm_name
            if key_alg not in ASYMMETRIC_ALGORITHMS or key_alg != alg:
                raise _reject("Token algorithm does not match its signing key.")
            key, algorithms = signing_key.key, [key_alg]
        elif alg == "HS256":
            secret = os.getenv("SUPABASE_JWT_SECRET", "")
            if not secret:
                raise _reject("HS256 tokens are not accepted by this server.")
            key, algorithms = secret, ["HS256"]
        else:
            raise _reject("Unsupported token algorithm.")

        claims = jwt.decode(
            token,
            key,
            algorithms=algorithms,
            audience=AUDIENCE,
            issuer=expected_issuer(),
            leeway=LEEWAY_SECONDS,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except HTTPException:
        raise
    except jwt.ExpiredSignatureError:
        raise _reject("Access token has expired.")
    except (TypeError, ValueError):
        # Defensive: a key/algorithm combination the crypto layer can't use.
        raise _reject("Invalid access token.")
    except jwt.PyJWKClientError:
        # Unknown key id, or the JWKS endpoint could not be reached.
        raise _reject("Access token signing key is not recognized.")
    except jwt.PyJWTError:
        raise _reject("Invalid access token.")

    if claims.get("role") != "authenticated":
        raise _reject("Token does not belong to a signed-in user.")
    sub = str(claims["sub"])
    if not _UUID_RE.match(sub):
        raise _reject("Invalid access token subject.")
    return User(id=sub)


def current_user(authorization: str | None = Header(default=None)) -> User:
    """
    FastAPI dependency: the verified caller. X-User-ID and any user IDs in
    request bodies are deliberately ignored. A request that sends any
    Authorization header is verified (or rejected), even when the dev bypass is on.
    """
    if authorization is not None:
        scheme, _, token = authorization.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            raise _reject("Expected a Bearer access token.")
        return verify_access_token(token.strip())
    if dev_bypass_enabled():
        return User(id=DEV_USER_ID, is_dev_bypass=True)
    raise _reject("Sign in required.")
