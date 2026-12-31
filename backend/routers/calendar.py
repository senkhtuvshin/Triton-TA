"""
Calendar / Universal Ingestor router.

GET    /api/calendar/events/{course_id}         — List all events (syllabus + stored)
POST   /api/calendar/ingest                     — Extract events from raw text or Google Doc
POST   /api/calendar/import/canvas              — Import Canvas assignments (structured; no LLM)
POST   /api/calendar/rescan/{course_id}         — Re-extract dates from the caller's indexed documents
POST   /api/calendar/events/{course_id}         — Add a single manual event
PATCH  /api/calendar/events/{event_id}/complete — Toggle completed flag
DELETE /api/calendar/events/{event_id}          — Remove an event

Every route acts only on the verified caller's own events.
"""
from __future__ import annotations
import os
import re
import uuid
import httpx
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from services.llm_service import extract_calendar_events, fuzzy_exam_scan
from services.countdown_service import load_syllabus
from services.auth import User, current_user
from services import supabase_service
from services import canvas_import
from services.user_storage import course_file, read_json, write_json, user_path, validate_course_id
from services import usage

router = APIRouter()

_GOOGLE_DOC_ID = re.compile(r"^[A-Za-z0-9_-]{10,200}$")


# ── Pydantic models ─────────────────────────────────────────────────────────

class IngestRequest(BaseModel):
    text:        str
    course_id:   str
    source:      str = "scraped"       # "scraped" | "manual" | "google_doc"
    google_doc_id: str | None = None   # if provided, backend fetches export


class CanvasAssignmentIn(BaseModel):
    canvas_assignment_id: str
    title:     str
    due_at:    str | None = None       # Canvas "Due" (ISO-8601 with offset)
    lock_at:   str | None = None       # Canvas "Available until" — never used as the due date
    unlock_at: str | None = None


class CanvasImportRequest(BaseModel):
    course_id:        str              # Triton course to import into
    canvas_host:      str              # e.g. canvas.ucsd.edu
    canvas_course_id: str
    timezone:         str              # the user's Canvas time zone, e.g. America/Los_Angeles
    assignments:      list[CanvasAssignmentIn] = Field(max_length=1000)


class ManualEventRequest(BaseModel):
    title:       str
    type:        str = "ASSIGNMENT"    # EXAM | ASSIGNMENT | QUIZ | LECTURE | OFFICE_HOURS
    due_date:    str = "TBD"
    weight:      int = 0
    description: str = ""


# ── Helpers ──────────────────────────────────────────────────────────────────

def _load_local(user_id: str, course_id: str) -> list[dict]:
    return read_json(course_file(user_id, "calendar", course_id), {}).get("events", [])


def _save_local(user_id: str, course_id: str, events: list[dict]) -> None:
    write_json(course_file(user_id, "calendar", course_id), {"course_id": course_id, "events": events})


def _local_course_ids(user_id: str) -> list[str]:
    """Course ids that have a local calendar file for this user only."""
    cal_dir = os.path.dirname(user_path(user_id, "calendar", "_"))
    return [f[: -len("_events.json")] for f in sorted(os.listdir(cal_dir)) if f.endswith("_events.json")]


def user_calendar_events(user: User, course_id: str) -> list[dict]:
    """The caller's events for a course: seeded syllabus + local store + Supabase."""
    events = _syllabus_to_cal_events(user.id, course_id) + _load_local(user.id, course_id)
    if supabase_service.use_supabase(user):
        sb_events = supabase_service.get_assignments(user.id, course_id)
        if sb_events is None:
            raise HTTPException(status_code=503, detail="Calendar storage is unavailable.")
        events.extend(sb_events)
    return _dedup(events)


def _dedup_key(ev: dict) -> tuple:
    """
    Normalise a title for deduplication.
    Strips trailing parentheticals like '(Spring 2026)' so that
    'MyLab HW 1' and 'MyLab HW 1 (Spring 2026)' are treated as the same event.
    """
    import re as _re
    title = ev.get("title", "")
    title = _re.sub(r"\s*\([^)]*\)\s*$", "", title).lower().strip()
    return (title, ev.get("due_date", ""), ev.get("type", ""))


def _dedup(events: list[dict]) -> list[dict]:
    """Return events with duplicates removed. Later entries win over earlier ones."""
    seen: dict = {}
    for ev in events:
        seen[_dedup_key(ev)] = ev          # last writer wins
    return list(seen.values())


def _syllabus_to_cal_events(user_id: str, course_id: str) -> list[dict]:
    """Convert the user's seeded syllabus JSON events into CalendarEvent format."""
    syllabus = load_syllabus(user_id, course_id)
    out = []
    for ev in syllabus.get("events", []):
        etype = ev.get("type", "lecture").upper()
        type_map = {
            "midterm":      "EXAM",
            "final":        "EXAM",
            "homework_due": "ASSIGNMENT",
            "quiz":         "QUIZ",
            "lecture":      "LECTURE",
        }
        out.append({
            "id":          f"syl_{ev.get('id', uuid.uuid4().hex[:6])}",
            "course_id":   course_id,
            "title":       ev.get("title", ""),
            "type":        type_map.get(ev.get("type", ""), etype),
            "due_date":    ev.get("date", "TBD"),
            "weight":      0,
            "description": f"Topics: {', '.join(ev.get('topics_covered', []))}",
            "completed":   False,
            "source":      "syllabus",
            "created_at":  datetime.now(timezone.utc).isoformat(),
        })
    return out


async def _fetch_google_doc(doc_id: str) -> str:
    """
    Fetch a Google Doc as plain text via the public export URL.
    Only works if the document is publicly accessible / shared with link.
    """
    if not _GOOGLE_DOC_ID.match(doc_id):
        raise HTTPException(status_code=422, detail="Invalid Google Doc id.")
    url = f"https://docs.google.com/document/d/{doc_id}/export?format=txt"
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(url, follow_redirects=True)
    if resp.status_code != 200:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Could not fetch Google Doc (status {resp.status_code}). "
                "Make sure the document is shared with 'Anyone with the link'."
            ),
        )
    return resp.text


# ── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/calendar/events/{course_id}")
async def get_events(course_id: str, user: User = Depends(current_user)):
    """
    Merge the caller's three sources, deduplicated by normalized title + date + type:
      1. Seeded syllabus JSON (read-only)
      2. Local stored events (scraped / manual)
      3. Supabase assignments (if configured)
    """
    validate_course_id(course_id)
    events = user_calendar_events(user, course_id)

    # Sort by due_date (TBD events go last)
    def sort_key(ev):
        d = ev.get("due_date", "TBD")
        return d if d != "TBD" else "9999-99-99"

    events.sort(key=sort_key)
    return {"course_id": course_id, "events": events, "total": len(events)}


def ingest_events_from_text(text: str, course_id: str, source: str, user: User) -> dict:
    """
    Extract events from text (pasted syllabus, Canvas page, or a syllabus PDF's text)
    and save the confirmed ones to the course calendar. Drafts are returned for review.
    """
    raw_events = extract_calendar_events(text, course_id)

    # ── Multi-Pass: if LLM returned nothing, run regex fuzzy scan ───────────
    if not raw_events:
        print(
            "[Triton Ingest] LLM returned 0 events — "
            "running fuzzy regex fallback pass"
        )
        raw_events = fuzzy_exam_scan(text, course_id)

    now = datetime.now(timezone.utc).isoformat()
    saved: list[dict] = []

    confirmed: list[dict] = []
    drafts:    list[dict] = []

    for ev in raw_events:
        if not ev.get("title"):
            continue
        record = {
            "id":          f"cal_{uuid.uuid4().hex[:8]}",
            "course_id":   course_id,
            "title":       ev["title"],
            "type":        ev["type"],
            "due_date":    ev["due_date"],
            "weight":      ev.get("weight", 0),
            "description": ev.get("description", ""),
            "completed":   False,
            # Draft events have source="draft" so the frontend can identify them
            "source":      "draft" if ev.get("is_draft") else source,
            "created_at":  now,
        }
        if ev.get("is_draft"):
            drafts.append(record)
        else:
            confirmed.append(record)

    confirmed = _dedup(confirmed)   # the LLM sometimes emits the same line twice

    # Drop TBD drafts that just repeat an event the LLM also found with a real date
    confirmed_titles = {c["title"].strip().lower() for c in confirmed}
    drafts = [d for d in drafts if d["title"].strip().lower() not in confirmed_titles]

    # Persist only confirmed events; deduplicate against what's already stored
    validate_course_id(course_id)
    if supabase_service.use_supabase(user):
        if confirmed and supabase_service.add_assignments(user.id, confirmed) is None:
            raise HTTPException(status_code=503, detail="Calendar storage is unavailable.")
    else:
        existing  = _load_local(user.id, course_id)
        merged    = _dedup(existing + confirmed)   # existing wins on title+date collision
        # Only count truly new records
        new_count = len(merged) - len(existing)
        _save_local(user.id, course_id, merged)
        print(f"[Triton Ingest] Saved {new_count} new event(s) "
              f"({len(confirmed) - new_count} duplicate(s) skipped)")

    return {
        "status":           "success",
        "events_extracted": len(confirmed),
        "events":           confirmed,
        "draft_events":     drafts,      # Fix 3: returned for user review
    }


@router.post("/calendar/ingest")
async def ingest_text(body: IngestRequest, user: User = Depends(current_user)):
    """
    Universal Ingestor.  Accepts raw text or a Google Doc ID.
    Runs the event extraction LLM pipeline and saves results.
    """
    validate_course_id(body.course_id)
    usage.check(user, "ingest")
    text = body.text

    # Google Doc Bridge — fetch export if doc_id provided
    if body.google_doc_id:
        text = await _fetch_google_doc(body.google_doc_id)

    if not text.strip():
        raise HTTPException(status_code=400, detail="No text to process.")

    # Blocking LLM work runs in a thread so other requests aren't frozen meanwhile
    result = await run_in_threadpool(ingest_events_from_text, text, body.course_id, body.source, user)
    usage.record(user, "ingest")
    return result


@router.post("/calendar/import/canvas")
async def import_canvas_assignments(body: CanvasImportRequest, user: User = Depends(current_user)):
    """
    Import a Canvas course's assignments for the caller. Each assignment keeps its
    own title, id and due time; importing again updates the same events.
    """
    validate_course_id(body.course_id)
    try:
        records, skipped = canvas_import.build_events(
            body.course_id, body.canvas_host, body.canvas_course_id, body.timezone,
            [a.model_dump() for a in body.assignments])
    except canvas_import.CanvasImportError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    if supabase_service.use_supabase(user):
        result = supabase_service.upsert_external_assignments(
            user.id, body.course_id, records, canvas_import.changes)
        if result is None:
            raise HTTPException(status_code=503, detail="Calendar storage is unavailable.")
    else:
        result = _upsert_local(user.id, body.course_id, records)
    usage.record(user, "canvas_import", amount=len(records))
    return {"status": "success", "skipped_no_due_date": skipped, **result}


def _upsert_local(user_id: str, course_id: str, records: list[dict]) -> dict:
    events = _load_local(user_id, course_id)
    index = {e["external_id"]: e for e in events if e.get("external_id")}
    created = updated = unchanged = 0
    out = []
    now = datetime.now(timezone.utc).isoformat()
    for rec in records:
        old = index.get(rec["external_id"])
        if old is None:
            new = {"id": f"cal_{uuid.uuid4().hex[:8]}", **rec, "created_at": now}
            events.append(new)
            index[rec["external_id"]] = new
            created += 1
            out.append(new)
            continue
        diff = canvas_import.changes(old, rec)
        if diff:
            old.update(diff)
            updated += 1
        else:
            unchanged += 1
        out.append(old)
    _save_local(user_id, course_id, events)
    return {"created": created, "updated": updated, "unchanged": unchanged, "events": out}


@router.post("/calendar/rescan/{course_id}")
async def rescan_course_materials(course_id: str, user: User = Depends(current_user)):
    """
    Re-extract dates from the caller's documents already indexed for this course
    (e.g. a syllabus uploaded while extraction was failing) without re-uploading.
    """
    validate_course_id(course_id)
    usage.check(user, "ingest")
    from services.rag_service import get_course_text
    text = get_course_text(user.id, course_id)
    if not text.strip():
        raise HTTPException(status_code=404, detail="No indexed documents for this course.")
    result = await run_in_threadpool(ingest_events_from_text, text, course_id, "syllabus", user)
    usage.record(user, "ingest")
    return result


@router.post("/calendar/events/{course_id}")
async def add_event(course_id: str, body: ManualEventRequest, user: User = Depends(current_user)):
    """Add a single manually-entered calendar event."""
    validate_course_id(course_id)
    record = {
        "id":          f"cal_{uuid.uuid4().hex[:8]}",
        "course_id":   course_id,
        "title":       body.title,
        "type":        body.type.upper(),
        "due_date":    body.due_date,
        "weight":      body.weight,
        "description": body.description,
        "completed":   False,
        "source":      "manual",
        "created_at":  datetime.now(timezone.utc).isoformat(),
    }

    if supabase_service.use_supabase(user):
        rows = supabase_service.add_assignments(user.id, [record])
        if not rows:
            raise HTTPException(status_code=503, detail="Calendar storage is unavailable.")
        return rows[0]

    existing = _load_local(user.id, course_id)
    existing.append(record)
    _save_local(user.id, course_id, existing)
    return record


@router.patch("/calendar/events/{event_id}/complete")
async def toggle_complete(event_id: str, request: Request, user: User = Depends(current_user)):
    """Toggle the completed flag on one of the caller's calendar events."""
    body = await request.json()
    completed = bool(body.get("completed", True))

    if supabase_service.use_supabase(user):
        row = supabase_service.update_assignment(user.id, event_id, {"completed": completed})
        if row:
            return row
        raise HTTPException(status_code=404, detail=f"Event {event_id} not found")

    for course_id in _local_course_ids(user.id):
        events = _load_local(user.id, course_id)
        for ev in events:
            if ev["id"] == event_id:
                ev["completed"] = completed
                _save_local(user.id, course_id, events)
                return ev

    raise HTTPException(status_code=404, detail=f"Event {event_id} not found")


@router.delete("/calendar/events/{event_id}")
async def delete_event(event_id: str, user: User = Depends(current_user)):
    """Delete one of the caller's calendar events (cannot delete syllabus-source events)."""
    if supabase_service.use_supabase(user):
        if supabase_service.delete_assignment(user.id, event_id):
            return {"deleted": event_id}
        raise HTTPException(status_code=404, detail=f"Event {event_id} not found")

    for course_id in _local_course_ids(user.id):
        events = _load_local(user.id, course_id)
        filtered = [e for e in events if e["id"] != event_id]
        if len(filtered) < len(events):
            _save_local(user.id, course_id, filtered)
            return {"deleted": event_id}

    raise HTTPException(status_code=404, detail=f"Event {event_id} not found")
