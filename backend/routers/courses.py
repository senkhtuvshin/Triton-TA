"""
Per-user course registry.

GET    /api/courses               — list the caller's courses
POST   /api/courses               — register a course for the caller
DELETE /api/courses/{course_id}   — remove the caller's course and its data

A course id like "cse12" is only a label: two users with "cse12" have
completely separate courses, documents and calendars.
"""
from __future__ import annotations
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from services.auth import User, current_user
from services import supabase_service
from services.rag_service import delete_course_index
from services.user_storage import (
    course_file, load_registry, read_json, remove_file, save_registry,
    user_path, validate_course_id, write_json,
)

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
    Remove one of the caller's courses: its registry entry, local calendar and
    syllabus files, indexed documents and document-list entries. Other users'
    courses with the same id are untouched. Homework errors are kept.
    """
    validate_course_id(course_id)
    _save_courses(user.id, [c for c in _load_courses(user.id) if c["id"] != course_id])

    files_removed = [
        f"{kind}/{course_id}"
        for kind in ("calendar", "syllabi")
        if remove_file(course_file(user.id, kind, course_id))
    ]

    index_removed = delete_course_index(user.id, course_id)
    if supabase_service.use_supabase(user):
        supabase_service.delete_documents(user.id, course_id)
    else:
        save_registry(user.id, [d for d in load_registry(user.id) if d["course_id"] != course_id])

    return {"deleted": course_id, "files_removed": files_removed, "documents_removed": index_removed}
