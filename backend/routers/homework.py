"""
GET    /api/homework-errors/{course_id}                        — List errors
POST   /api/homework-errors/{course_id}                        — Log new error
PATCH  /api/homework-errors/{course_id}                        — Mark resolved (legacy)
PATCH  /api/homework-errors/{course_id}/{error_id}/status      — Update 3-state status
POST   /api/homework-errors/{course_id}/{error_id}/deep-dive   — Generate recovery plan
GET    /api/homework-errors/{course_id}/briefing               — Daily Triton briefing

Every route reads and writes only the verified caller's errors.
"""
from __future__ import annotations
import logging
import uuid
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException
from models.schemas import (
    HomeworkError, HomeworkErrorCreate, HomeworkErrorsResponse, ResolveErrorRequest,
    UpdateStatusRequest, DeepDiveResponse, BriefingResponse, topic_key,
)
from services.rag_service import retrieve_context
from services.llm_service import generate_deep_dive, generate_briefing
from services.countdown_service import get_next_exam
from services import clock
from models.prompts import get_course_name as _get_course_name
from services.auth import User, current_user
from services import supabase_service
from services.user_storage import course_file, read_json, write_json, validate_course_id
from services import usage

log = logging.getLogger(__name__)

router = APIRouter()



# ── Helpers ────────────────────────────────────────────────────────────────────

def _load_errors(user_id: str, course_id: str) -> dict:
    return read_json(course_file(user_id, "homework_errors", course_id),
                     {"course_id": course_id, "errors": []})


def _save_errors(user_id: str, course_id: str, data: dict):
    write_json(course_file(user_id, "homework_errors", course_id), data)


def _hydrate(raw: dict) -> dict:
    if "status" not in raw:
        raw["status"] = "mastered" if raw.get("resolved", False) else "unresolved"
    raw["resolved"] = raw["status"] == "mastered"
    return raw


def load_errors_for_user(user: User, course_id: str) -> list[dict]:
    """The caller's errors for a course, from Supabase if configured, else local JSON."""
    validate_course_id(course_id)
    if supabase_service.use_supabase(user):
        rows = supabase_service.get_errors(user.id, course_id)
        if rows is None:
            raise HTTPException(status_code=503, detail="Error storage is unavailable.")
        return [_hydrate(r) for r in rows]
    data = _load_errors(user.id, course_id)
    return [_hydrate(e) for e in data.get("errors", [])]


def _update_error(user: User, course_id: str, error_id: str, updates: dict) -> HomeworkError:
    validate_course_id(course_id)
    if supabase_service.use_supabase(user):
        row = supabase_service.update_error(user.id, error_id, updates)
        if row:
            return HomeworkError(**_hydrate(row))
        raise HTTPException(status_code=404, detail=f"Error {error_id} not found")

    data = _load_errors(user.id, course_id)
    for err in data["errors"]:
        if err["id"] == error_id:
            err.update(updates)
            _save_errors(user.id, course_id, data)
            return HomeworkError(**_hydrate(err))
    raise HTTPException(status_code=404, detail=f"Error {error_id} not found")


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.get("/homework-errors/{course_id}/briefing", response_model=BriefingResponse)
async def get_briefing(course_id: str, user: User = Depends(current_user)):
    errors = load_errors_for_user(user, course_id)
    now    = clock.now_utc()
    cutoff = now - timedelta(hours=24)

    stale = []
    for e in errors:
        if e.get("status", "unresolved") == "unresolved":
            recorded = e.get("recorded_at")
            if recorded:
                try:
                    rec_dt = datetime.fromisoformat(str(recorded).replace("Z", "+00:00"))
                    if rec_dt < cutoff:
                        stale.append(e)
                except ValueError:
                    stale.append(e)

    stale_topics = list({k for e in stale if (k := topic_key(e.get("topic")))})

    next_exam  = get_next_exam(user, course_id)
    exam_title = next_exam["exam_title"]     if next_exam else None
    days_until = next_exam["days_remaining"] if next_exam else None

    # ── New-course short-circuit ──────────────────────────────────────────
    # If the student has never logged a single error for this course, the AI
    # has nothing meaningful to say ("Welcome back, let's get started!").
    # Instead, return a static getting-started message and skip the LLM call.
    is_new_course = len(errors) == 0

    if is_new_course:
        course_display = _get_course_name(course_id, user.id)
        greeting = (
            f"Welcome to {course_display}! Upload your syllabus to populate the calendar, "
            f"then head to Chat with TA whenever you hit your first tricky problem."
        )
    else:
        greeting = generate_briefing(
            course_name     = _get_course_name(course_id, user.id),
            stale_topics    = stale_topics,
            next_exam_title = exam_title,
            days_until_exam = days_until,
        )

    return BriefingResponse(
        course_id        = course_id,
        has_stale_errors = len(stale) > 0,
        stale_count      = len(stale),
        stale_topics     = stale_topics,
        greeting         = greeting,
        next_exam_title  = exam_title,
        days_until_exam  = days_until,
        is_new_course    = is_new_course,
    )


@router.get("/homework-errors/{course_id}", response_model=HomeworkErrorsResponse)
async def get_errors(course_id: str, user: User = Depends(current_user)):
    errors  = load_errors_for_user(user, course_id)
    models  = [HomeworkError(**e) for e in errors]
    unresolved = sum(1 for e in models if e.status == "unresolved")
    return HomeworkErrorsResponse(course_id=course_id, errors=models, total_unresolved=unresolved)


@router.post("/homework-errors/{course_id}", response_model=HomeworkError)
async def log_error(course_id: str, error: HomeworkErrorCreate, user: User = Depends(current_user)):
    validate_course_id(course_id)
    error.id          = error.id or f"err_{uuid.uuid4().hex[:8]}"
    error.recorded_at = error.recorded_at or datetime.now(timezone.utc)
    error.status      = "unresolved"
    error.resolved    = False

    if supabase_service.use_supabase(user):
        row = supabase_service.add_error(user.id, course_id, error.model_dump())
        if not row:
            raise HTTPException(status_code=503, detail="Error storage is unavailable.")
        usage.record(user, "mistake_logged")
        return HomeworkError(**_hydrate(row))

    data = _load_errors(user.id, course_id)
    data["errors"].append(error.model_dump())
    _save_errors(user.id, course_id, data)
    return error


@router.patch("/homework-errors/{course_id}", response_model=HomeworkError)
async def resolve_error_legacy(
    course_id: str,
    payload: ResolveErrorRequest,
    user: User = Depends(current_user),
):
    updates = {"resolved": payload.resolved, "status": "mastered" if payload.resolved else "unresolved"}
    return _update_error(user, course_id, payload.error_id, updates)


@router.patch("/homework-errors/{course_id}/{error_id}/status", response_model=HomeworkError)
async def update_status(
    course_id: str,
    error_id: str,
    payload: UpdateStatusRequest,
    user: User = Depends(current_user),
):
    updates = {"status": payload.status, "resolved": payload.status == "mastered"}
    return _update_error(user, course_id, error_id, updates)


@router.post("/homework-errors/{course_id}/{error_id}/deep-dive", response_model=DeepDiveResponse)
async def deep_dive(course_id: str, error_id: str, user: User = Depends(current_user)):
    usage.check(user, "recovery_plan")
    errors  = load_errors_for_user(user, course_id)
    target  = next((e for e in errors if e.get("id") == error_id), None)
    if not target:
        raise HTTPException(status_code=404, detail=f"Error {error_id} not found")

    query = f"{target.get('topic','')} {target.get('subtopic','')} {target.get('description','')}".strip()
    rag_chunks  = retrieve_context(user.id, course_id, query, top_k=4)
    rag_context = "\n\n---\n\n".join(
        f"[Source: {c['source']}]\n{c['text']}" for c in rag_chunks
    ) if rag_chunks else ""

    try:
        plan = generate_deep_dive(
            topic       = target.get("topic", ""),
            subtopic    = target.get("subtopic", ""),
            description = target.get("description", ""),
            rag_context = rag_context,
        )
    except Exception as exc:
        # Log the cause; don't show internal error details to the student
        log.error("Recovery plan generation failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="Couldn't make a recovery plan right now. Please try again in a minute.")
    usage.record(user, "recovery_plan")

    return DeepDiveResponse(
        error_id           = error_id,
        refresher          = plan.get("refresher", ""),
        simplified_problem = plan.get("simplified_problem", ""),
        pdf_pointer        = plan.get("pdf_pointer", ""),
        generated_at       = datetime.now(timezone.utc),
    )
