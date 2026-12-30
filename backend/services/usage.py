"""
Usage events: per-person daily limits, and the counts behind the pilot's numbers.

Each event is only (user id, kind, amount, time). No content is ever recorded:
no question text, file names, notes or grades.

Limits only apply with Supabase storage (the hosted version). Locally, with the
dev-bypass user, nothing is limited or recorded. Days run midnight to midnight,
Pacific time, the same day the students live in.

Every limit can be changed with an environment variable on the server, without
a code change (see LIMITS).
"""
from __future__ import annotations

import logging
import os
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException

from services import clock, supabase_service

log = logging.getLogger(__name__)

PACIFIC = ZoneInfo("America/Los_Angeles")

# kind: (env var, default per person per day, what to call it in the message)
LIMITS = {
    "question":      ("LIMIT_QUESTIONS_PER_DAY", 50, "questions"),
    "upload":        ("LIMIT_UPLOADS_PER_DAY", 15, "uploads"),
    "recovery_plan": ("LIMIT_RECOVERY_PLANS_PER_DAY", 20, "recovery plans"),
    "ingest":        ("LIMIT_SMART_INGESTS_PER_DAY", 10, "Smart Ingests"),
}

# Across everyone, per day: a backstop under the Anthropic spend limit
GLOBAL_LIMITS = {
    "question": ("LIMIT_QUESTIONS_ALL_USERS_PER_DAY", 1500),
}

# Kinds that are only counted (for the pilot's numbers), never limited
COUNTED = {"signed_up", "canvas_import", "mistake_logged", "visit"}


def _limit(env: str, default: int) -> int:
    try:
        return int(os.getenv(env, "").strip() or default)
    except ValueError:
        log.warning("%s is not a number; using %d", env, default)
        return default


def day_start() -> datetime:
    """Midnight today, Pacific time, as a UTC datetime."""
    now = clock.now_utc().astimezone(PACIFIC)
    return datetime.combine(now.date(), time.min, tzinfo=PACIFIC).astimezone(timezone.utc)


def check(user, kind: str) -> None:
    """Raise 429 with a friendly message if `user` has used up today's `kind` limit."""
    if kind not in LIMITS or not supabase_service.use_supabase(user):
        return
    since = day_start().isoformat()

    env, default, label = LIMITS[kind]
    limit = _limit(env, default)
    used = supabase_service.count_events(kind, since, user_id=user.id)
    if used is not None and used >= limit:
        raise HTTPException(
            status_code=429,
            detail=f"You've reached today's limit of {limit} {label} for the Triton TA pilot. "
                   f"It resets at midnight (Pacific time).",
        )

    if kind in GLOBAL_LIMITS:
        env, default = GLOBAL_LIMITS[kind]
        limit = _limit(env, default)
        used = supabase_service.count_events(kind, since)
        if used is not None and used >= limit:
            raise HTTPException(
                status_code=429,
                detail="Triton TA has reached its daily limit for everyone. Please try again tomorrow.",
            )


def record(user, kind: str, amount: int = 1) -> None:
    """Count one action. Never fails the request: a missed count is better than a failed upload."""
    if not supabase_service.use_supabase(user):
        return
    if kind not in LIMITS and kind not in COUNTED:
        raise ValueError(f"Unknown usage kind: {kind}")
    supabase_service.add_event(user.id, kind, amount, clock.now_utc().isoformat())
