"""
Accounts.

GET    /api/signup        whether sign-up is open and whether it needs an invite code
POST   /api/signup        create an account (no sign-in needed)
DELETE /api/account       delete the caller's account and everything saved for it

Sign-up goes through the server, not straight to Supabase, so it can limit
attempts, create the account already confirmed (no email step) and, if needed,
check an invite code. In the Supabase dashboard, "Allow new users to sign up"
must be OFF, so every account comes through here; the server's admin key can
still create accounts.

Settings (environment variables on the server):
  SIGNUPS                "open" (default), "invite" (needs a code) or "closed"
  INVITE_CODES           comma-separated codes, used when SIGNUPS=invite
  ALLOWED_EMAIL_DOMAINS  optional, e.g. "ucsd.edu"; empty = any email
"""
from __future__ import annotations

import hmac
import logging
import os
import re
import shutil
import time
from collections import defaultdict, deque
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from services import supabase_service, usage
from services.auth import User, current_user
from services.supabase_service import SignupError
from services.user_storage import user_dir

log = logging.getLogger(__name__)
router = APIRouter()

MIN_PASSWORD = 8

# Sign-up attempts per IP address per hour, so invite codes can't be guessed by brute force
SIGNUP_ATTEMPTS_PER_HOUR = 10
_attempts: dict[str, deque] = defaultdict(deque)


class SignupIn(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., max_length=200)
    invite_code: str = Field("", max_length=100)


def _client_ip(request: Request) -> str:
    # Render (and most hosts) put the real address first in X-Forwarded-For
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or (request.client.host if request.client else "unknown")


def _too_many_attempts(ip: str) -> bool:
    now = time.monotonic()
    q = _attempts[ip]
    while q and now - q[0] > 3600:
        q.popleft()
    if len(q) >= SIGNUP_ATTEMPTS_PER_HOUR:
        return True
    q.append(now)
    return False


def _signup_mode() -> str:
    mode = os.getenv("SIGNUPS", "open").strip().lower() or "open"
    return mode if mode in ("open", "invite", "closed") else "closed"   # a typo closes sign-ups, never opens them


@router.get("/signup")
async def signup_config():
    """Lets the sign-up form know whether to show the invite-code box."""
    mode = _signup_mode()
    return {"open": mode != "closed", "invite_required": mode == "invite"}


def _invite_ok(code: str) -> bool:
    valid = [c.strip().lower() for c in os.getenv("INVITE_CODES", "").split(",") if c.strip()]
    given = code.strip().lower().encode()
    # compare_digest: the check takes the same time whether a code is close or not
    return any(hmac.compare_digest(given, v.encode()) for v in valid)


def _email_allowed(email: str) -> bool:
    domains = [d.strip().lower().lstrip("@") for d in os.getenv("ALLOWED_EMAIL_DOMAINS", "").split(",") if d.strip()]
    return not domains or email.rsplit("@", 1)[-1].lower() in domains


@router.post("/signup", status_code=201)
async def signup(body: SignupIn, request: Request):
    if not supabase_service.is_configured():
        raise HTTPException(status_code=404, detail="Accounts aren't used when running locally.")
    if _too_many_attempts(_client_ip(request)):
        raise HTTPException(status_code=429, detail="Too many sign-up attempts. Try again in an hour.")
    mode = _signup_mode()
    if mode == "closed":
        raise HTTPException(status_code=403, detail="Sign-ups are closed right now.")
    if mode == "invite" and not _invite_ok(body.invite_code):
        raise HTTPException(status_code=403, detail="That invite code isn't valid. Check it with whoever invited you.")

    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    if not _email_allowed(email):
        raise HTTPException(status_code=422, detail="Use your school email address to sign up.")
    if len(body.password) < MIN_PASSWORD:
        raise HTTPException(status_code=422, detail=f"Use a password of at least {MIN_PASSWORD} characters.")

    try:
        user_id = supabase_service.create_login(email, body.password)
    except SignupError as exc:
        messages = {
            "email_exists": "An account with this email already exists. Sign in instead.",
            "user_already_exists": "An account with this email already exists. Sign in instead.",
            "weak_password": "That password is too easy to guess. Try a longer one.",
            "email_address_invalid": "Enter a valid email address.",
        }
        raise HTTPException(status_code=409 if "exists" in exc.code else 422, detail=messages[exc.code])
    except RuntimeError:
        raise HTTPException(status_code=503, detail="Couldn't create the account right now. Try again in a minute.")

    usage.record(SimpleNamespace(id=user_id, is_dev_bypass=False), "signed_up")
    return {"status": "created"}


@router.delete("/account")
async def delete_account(user: User = Depends(current_user)):
    """Delete the caller's account: every course, deadline, mistake and note, then the login."""
    if supabase_service.use_supabase(user):
        if not supabase_service.delete_account(user.id):
            raise HTTPException(
                status_code=503,
                detail="Couldn't finish deleting your account. Nothing is lost by trying again.",
            )
    else:
        _delete_local(user.id)
    return {"deleted": True}


def _delete_local(user_id: str) -> None:
    """Local mode: remove the user's files and their notes index for each course."""
    from routers.courses import _load_courses
    from services.rag_service import delete_course_index
    for course in _load_courses(user_id):
        delete_course_index(user_id, course["id"])
    shutil.rmtree(user_dir(user_id), ignore_errors=True)
