"""
GET /api/trending-topics/{course_id}

The caller's own unresolved homework errors for a course, counted by topic.

This used to pool topics across all users of a course in Supabase mode. Topic
names are free text that students type (they can contain anything), and with
small classes a count of 1 points at one person, so nothing is shared across
users unless a future opt-in design adds consent, a fixed topic list and a
minimum group size.
"""
from __future__ import annotations
from collections import Counter
from fastapi import APIRouter, Depends, HTTPException
from models.schemas import topic_key
from services.auth import User, current_user
from services import supabase_service
from services.user_storage import course_file, read_json, validate_course_id

router = APIRouter()


def _local_topic_counts(user_id: str, course_id: str, limit: int = 5) -> list[dict]:
    data = read_json(course_file(user_id, "homework_errors", course_id), {"errors": []})
    # Normalize on read too: legacy rows may hold e.g. "\tRecursion".
    counts = Counter(
        k
        for e in data.get("errors", [])
        if e.get("status", "unresolved") == "unresolved" and (k := topic_key(e.get("topic")))
    )
    return [{"topic": t, "count": n} for t, n in counts.most_common(limit)]


@router.get("/trending-topics/{course_id}")
async def trending_topics(course_id: str, user: User = Depends(current_user)):
    validate_course_id(course_id)
    if supabase_service.use_supabase(user):
        topics = supabase_service.get_topic_counts(user.id, course_id)
        if topics is None:
            raise HTTPException(status_code=503, detail="Error storage is unavailable.")
    else:
        topics = _local_topic_counts(user.id, course_id)
    return {"course_id": course_id, "trending": topics}
