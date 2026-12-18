"""
Per-user course registry.

GET    /api/courses               — list the caller's courses
POST   /api/courses               — register a course for the caller
DELETE /api/courses/{course_id}   — remove the caller's course and its data

A course id like "cse12" is only a label: two users with "cse12" have
completely separate courses, documents and calendars.
"""
from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from services.auth import User, current_user
from services.course_data import CourseDataError, delete_course_data
from services.user_storage import read_json, user_path, validate_course_id, write_json

router = APIRouter()


def _courses_file(user_id: str) -> str:
    return user_path(user_id, "courses.json")


def _load_courses(user_id: str) -> list[dict]:
    return read_json(_courses_file(user_id), {"courses": []}).get("courses", [])


def _save_courses(user_id: str, courses: list[dict]) -> None:
    write_json(_courses_file(user_id), {"courses": courses})


class CourseIn(BaseModel):
    id:   str = Field(..., pattern=r"^[a-z0-9_]{1,60}$")
    code: str = Field(..., min_length=1, max_length=40)
    name: str = Field("", max_length=200)


@router.get("/courses")
async def list_courses(user: User = Depends(current_user)):
    return {"courses": _load_courses(user.id)}


@router.post("/courses", status_code=201)
async def add_course(body: CourseIn, user: User = Depends(current_user)):
    """Register a course for the caller. No-ops if they already have that id."""
    courses = _load_courses(user.id)
    if not any(c["id"] == body.id for c in courses):
        courses.append({"id": body.id, "code": body.code, "name": body.name})
        _save_courses(user.id, courses)
    return {"id": body.id, "code": body.code, "name": body.name}


@router.delete("/courses/{course_id}")
async def delete_course(course_id: str, user: User = Depends(current_user)):
    """
    Remove one of the caller's courses and everything saved for it: calendar
    events, homework mistakes, the syllabus, uploaded notes (search index and
    document list), and finally the course-list entry. Other users' courses
    with the same id are untouched.

    The data goes first and the list entry last. If a database delete fails,
    this returns 503 and the course stays on the list, so the student can try
    again (repeating a delete is safe).
    """
    validate_course_id(course_id)
    try:
        removed = delete_course_data(user, course_id)
    except CourseDataError:
        raise HTTPException(
            status_code=503,
            detail="Couldn't finish deleting this course's saved data. It's still on your list; try again.",
        )
    _save_courses(user.id, [c for c in _load_courses(user.id) if c["id"] != course_id])
    return {"deleted": course_id, **removed}
