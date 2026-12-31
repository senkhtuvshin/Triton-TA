"""
Midterm Countdown Service.

- Reads the user's syllabus and calendar (local files or Supabase) to find the next upcoming exam.
- Computes days remaining and urgency level.
- Suggests practice problems by intersecting exam topics with student's weak areas.
"""
from __future__ import annotations
from datetime import date
from services import clock, supabase_service
from services.user_storage import course_file, read_json


def load_syllabus(user_id: str, course_id: str) -> dict:
    # Syllabus files are a local-only leftover: syllabus dates now go into the
    # calendar. In Supabase mode the server keeps no files, so there's nothing to read.
    if supabase_service.use_supabase_for(user_id):
        return {"events": []}
    return read_json(course_file(user_id, "syllabi", course_id), {"events": []})


def _get_urgency(days: int) -> str:
    if days <= 3:
        return "critical"
    if days <= 7:
        return "high"
    if days <= 14:
        return "medium"
    return "low"


def _calendar_exams(user, course_id: str) -> list[dict]:
    """
    EXAM events from the caller's calendar (local files or Supabase, whichever
    the app uses), so manual adds and Canvas imports count. Syllabus events are
    already included by load_syllabus, so they're skipped here.
    """
    from routers.calendar import user_calendar_events   # imported here: routers.calendar imports this module
    exams = []
    for ev in user_calendar_events(user, course_id):
        if ev.get("type") != "EXAM" or ev.get("source") == "syllabus" or ev.get("completed"):
            continue
        due = (ev.get("due_date") or "")[:10]
        if not due or due == "TBD":
            continue
        title = ev.get("title", "")
        exams.append({
            "title":             title,
            "date":              due,
            "type":              "final" if "final" in title.lower() else "midterm",
            "topics_covered":    [],
            "practice_problems": [],
            "_source":           "calendar",
        })
    return exams


def get_next_exam(user, course_id: str) -> dict | None:
    syllabus = load_syllabus(user.id, course_id)
    today    = clock.today()

    # Merge syllabus events with calendar EXAM entries so manual adds and imports show up
    all_candidates = list(syllabus.get("events", [])) + _calendar_exams(user, course_id)

    upcoming = []
    for e in all_candidates:
        if e.get("type") not in ("midterm", "final"):
            continue
        try:
            exam_date = date.fromisoformat(e["date"])
        except (ValueError, KeyError):
            continue
        if exam_date >= today:   # exam-day still counts (0 days left)
            upcoming.append(e)

    if not upcoming:
        return None

    upcoming.sort(key=lambda e: e["date"])
    next_exam      = upcoming[0]
    days_remaining = (date.fromisoformat(next_exam["date"]) - today).days

    return {
        "exam_title":     next_exam["title"],
        "exam_date":      next_exam["date"],
        "days_remaining": days_remaining,
        "urgency":        _get_urgency(days_remaining),
        "topics_covered": next_exam.get("topics_covered", []),
        "_raw":           next_exam,
    }


def get_suggested_problems(user, course_id: str) -> list[dict]:
    """
    Algorithm:
    1. Get topics on the next exam.
    2. Load unresolved homework errors.
    3. Intersect error topics with exam topics → 'high' priority problems.
    4. Supplement with general exam problems.
    """
    exam_info = get_next_exam(user, course_id)
    if not exam_info:
        return []

    from routers.homework import load_errors_for_user   # local files or Supabase, like the Progress page
    exam_topics = set(exam_info["topics_covered"])
    weak_topics = {
        e["topic"]
        for e in load_errors_for_user(user, course_id)
        if e.get("status", "unresolved") != "mastered"
    }
    priority_topics = weak_topics & exam_topics

    suggestions = []
    for problem in exam_info["_raw"].get("practice_problems", []):
        is_weak = problem.get("topic") in priority_topics
        suggestions.append({
            "source": problem["source"],
            "problem": problem["problem"],
            "topic": problem["topic"],
            "priority": "high" if is_weak else "normal",
            "reason": f"Known weak area: {problem['topic']}" if is_weak else "Exam coverage",
        })

    suggestions.sort(key=lambda p: 0 if p["priority"] == "high" else 1)
    return suggestions
