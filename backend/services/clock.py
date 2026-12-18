"""
Today's date for the app, with an optional preview date.

Setting TRITON_PREVIEW_TODAY=2027-02-09 makes the server act as if it's that
day, so the sample quarter can be shown mid-quarter for screenshots and
local demos. It's ignored when APP_ENV=production, so a real deployment
always uses the real date.
"""
from __future__ import annotations
import os
from datetime import date, datetime, timezone


def preview_date() -> date | None:
    raw = os.getenv("TRITON_PREVIEW_TODAY", "").strip()
    if not raw or os.getenv("APP_ENV", "").strip().lower() == "production":
        return None
    return date.fromisoformat(raw)        # a bad value fails loudly rather than silently using the real date


def today() -> date:
    return preview_date() or date.today()


def now_utc() -> datetime:
    """The current moment; on a preview day, that day at the current time of day."""
    real = datetime.now(timezone.utc)
    p = preview_date()
    return real if p is None else real.replace(year=p.year, month=p.month, day=p.day)
