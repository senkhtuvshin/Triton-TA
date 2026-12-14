"""
Midterm Countdown Service.

- Reads the user's syllabus and calendar JSON files to find the next upcoming exam.
- Computes days remaining and urgency level.
- Suggests practice problems by intersecting exam topics with student's weak areas.
"""
from __future__ import annotations
from datetime import date
from services.user_storage import course_file, read_json


def load_syllabus(user_id: str, course_id: str) -> dict:
    return read_json(course_file(user_id, "syllabi", course_id), {"events": []})


def load_homework_errors(user_id: str, course_id: str) -> dict:
    return read_json(course_file(user_id, "homework_errors", course_id), {"errors": []})


def _get_urgency(days: int) -> str:
    if days <= 3:
        return "critical"
    if days <= 7:
        return "high"
    if days <= 14:
        return "medium"
    return "low"


def _load_calendar_exams(user_id: str, course_id: str) -> list[dict]:
    """
    Pull EXAM-type events from the user's local calendar store so manually
    added events are included in the countdown alongside syllabus events.
    """
    data = read_json(course_file(user_id, "calendar", course_id), {"events": []})
    exams = []
    for ev in data.get("events", []):
        if ev.get("type") != "EXAM":
            continue
        due = ev.get("due_date", "TBD")
        if not due or due == "TBD":
            continue
        # Normalise to the shape countdown_service expects
        exams.append({
            "title":             ev["title"],
            "date":              due,
            "type":              "midterm",      # treated as midterm for urgency purposes
            "topics_covered":    [],
            "practice_problems": [],
            "_source":           "calendar",
        })
    return exams


def get_next_exam(user_id: str, course_id: str) -> dict | None:
    syllabus = load_syllabus(user_id, course_id)
    today    = date.today()

    # Merge syllabus events with calendar EXAM entries so manual adds show up
    all_candidates = list(syllabus.get("events", [])) + _load_calendar_exams(user_id, course_id)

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


def get_suggested_problems(user_id: str, course_id: str) -> list[dict]:
    """
    Algorithm:
    1. Get topics on the next exam.
    2. Load unresolved homework errors.
    3. Intersect error topics with exam topics → 'high' priority problems.
    4. Supplement with general exam problems.
    """
    exam_info = get_next_exam(user_id, course_id)
    if not exam_info:
        return []

    exam_topics = set(exam_info["topics_covered"])
    errors_data = load_homework_errors(user_id, course_id)
    weak_topics = {
        e["topic"]
        for e in errors_data.get("errors", [])
        if not e.get("resolved", False)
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
