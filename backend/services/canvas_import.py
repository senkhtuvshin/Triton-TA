"""
Structured import of a Canvas course's assignments into a user's calendar.

The Chrome extension reads assignments from Canvas's own assignments API
(/api/v1/courses/:id/assignments) and sends one item per assignment, so each
assignment's title, id and dates stay together. Nothing here guesses
from flattened page text and no LLM is involved.

Rules:
  * the calendar date is the assignment's Canvas `due_at`, converted to the
    user's Canvas time zone (11:59 pm Pacific on Oct 2 is Oct 2, not Oct 3 UTC);
  * `lock_at` ("Available until") and `unlock_at` are kept only as description
    text and never become the due date;
  * assignments without a due date are skipped, not given a guessed date;
  * each event is keyed by external_id = canvas:<host>:<course>:<assignment>,
    so importing again updates the same event (per user and target course)
    instead of adding a copy.
"""
from __future__ import annotations

import re
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

_HOST = re.compile(r"^[a-z0-9.-]{3,253}$")
_DIGITS = re.compile(r"^\d{1,20}$")
_EXAM = re.compile(r"\b(final|midterm|exam)\b", re.I)
_QUIZ = re.compile(r"\bquiz\b", re.I)


class CanvasImportError(ValueError):
    """Bad input from the client (returned as 422)."""


def parse_zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError, TypeError):
        raise CanvasImportError(f"Unknown time zone '{name}'.") from None


def parse_instant(value: str | None, field: str) -> datetime | None:
    """A Canvas timestamp ('2026-10-03T06:59:00Z') as an aware datetime, or None."""
    if value in (None, ""):
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        raise CanvasImportError(f"{field} is not an ISO-8601 timestamp.") from None
    if dt.tzinfo is None:
        raise CanvasImportError(f"{field} has no time zone offset.")
    return dt


def _fmt(dt: datetime) -> str:
    return dt.strftime("%a %b %-d, %Y %-I:%M %p %Z")


def external_id(host: str, canvas_course_id: str, assignment_id: str) -> str:
    return f"canvas:{host}:{canvas_course_id}:{assignment_id}"


def build_events(course_id: str, host: str, canvas_course_id: str, zone_name: str,
                 assignments: list[dict]) -> tuple[list[dict], int]:
    """Calendar records for assignments that have a due date, plus the number skipped."""
    host = host.strip().lower()
    if not _HOST.match(host):
        raise CanvasImportError("Invalid Canvas host.")
    if not _DIGITS.match(canvas_course_id):
        raise CanvasImportError("Invalid Canvas course id.")
    zone = parse_zone(zone_name)

    by_id: dict[str, dict] = {}            # one event per Canvas assignment, even if sent twice
    skipped = 0
    for a in assignments:
        aid = str(a.get("canvas_assignment_id", ""))
        if not _DIGITS.match(aid):
            raise CanvasImportError("Invalid Canvas assignment id.")
        title = (a.get("title") or "").strip()
        due = parse_instant(a.get("due_at"), "due_at")
        lock = parse_instant(a.get("lock_at"), "lock_at")
        if not title or due is None:
            skipped += 1
            by_id.pop(aid, None)
            continue
        local_due = due.astimezone(zone)
        notes = [f"Due {_fmt(local_due)}"]
        if lock is not None:
            notes.append(f"Available until {_fmt(lock.astimezone(zone))}")
        notes.append(f"Canvas assignment {aid}")
        by_id[aid] = {
            "course_id":   course_id,
            "title":       title[:300],
            "type":        "EXAM" if _EXAM.search(title) else "QUIZ" if _QUIZ.search(title) else "ASSIGNMENT",
            "due_date":    local_due.date().isoformat(),
            "due_at":      local_due.isoformat(),
            "timezone":    zone_name,
            "external_id": external_id(host, canvas_course_id, aid),
            "weight":      0,
            "description": " · ".join(notes),
            "completed":   False,
            "source":      "scraped",
        }
    return list(by_id.values()), skipped


# Fields an import may change on an existing event (never `completed` or the owner).
UPDATABLE = ("title", "type", "due_date", "due_at", "timezone", "description")


def changes(existing: dict, new: dict) -> dict:
    """Fields that differ. Timestamps are compared as instants (Postgres returns UTC)."""
    out = {}
    for k in UPDATABLE:
        a, b = existing.get(k), new.get(k)
        if k == "due_at" and a and b:
            try:
                if parse_instant(a, k) == parse_instant(b, k):
                    continue
            except CanvasImportError:
                pass
        if a != b:
            out[k] = b
    return out
