"""
Per-user local storage layout.

All local JSON data belongs to exactly one user:

    data/users/<user_id>/courses.json
    data/users/<user_id>/documents_registry.json
    data/users/<user_id>/calendar/<course_id>_events.json
    data/users/<user_id>/homework_errors/<course_id>_errors.json
    data/users/<user_id>/syllabi/<course_id>_syllabus.json

Files written by older versions directly under data/ (data/courses.json,
data/calendar/... ) have no owner. They are never read by the app; use
scripts/claim_legacy_data.py to copy them to a user explicitly.

User and course IDs are validated before they touch the filesystem, so neither
can be used to escape the data folder.
"""
from __future__ import annotations

import json
import os
import re

from fastapi import HTTPException

COURSE_ID_RE = re.compile(r"^[a-z0-9_]{1,60}$")
USER_ID_RE = re.compile(r"^[A-Za-z0-9-]{1,64}$")

_BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def data_root() -> str:
    """Root data folder. Overridable so tests (and deployments) can relocate it."""
    return os.getenv("TRITON_DATA_DIR") or os.path.join(_BACKEND_DIR, "data")


def validate_course_id(course_id: str) -> str:
    if not isinstance(course_id, str) or not COURSE_ID_RE.match(course_id):
        raise HTTPException(status_code=422, detail="Invalid course id.")
    return course_id


def user_dir(user_id: str) -> str:
    if not USER_ID_RE.match(user_id):
        raise HTTPException(status_code=401, detail="Invalid user identity.")
    return os.path.join(data_root(), "users", user_id)


def user_path(user_id: str, *parts: str) -> str:
    path = os.path.join(user_dir(user_id), *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    return path


def course_file(user_id: str, kind: str, course_id: str) -> str:
    """kind is one of: calendar, homework_errors, syllabi."""
    suffix = {"calendar": "events", "homework_errors": "errors", "syllabi": "syllabus"}[kind]
    validate_course_id(course_id)
    return user_path(user_id, kind, f"{course_id}_{suffix}.json")


def read_json(path: str, default):
    if not os.path.isfile(path):
        return default
    with open(path) as f:
        return json.load(f)


def write_json(path: str, data) -> None:
    """Write atomically so a crash mid-write can't leave a truncated file."""
    tmp = f"{path}.tmp"
    with open(tmp, "w") as f:
        json.dump(data, f, indent=2, default=str)
    os.replace(tmp, path)


def remove_file(path: str) -> bool:
    if os.path.isfile(path):
        os.remove(path)
        return True
    return False


# ── Document registry (local mode) ──────────────────────────────────────────

def load_registry(user_id: str) -> list[dict]:
    return read_json(user_path(user_id, "documents_registry.json"), [])


def save_registry(user_id: str, registry: list[dict]) -> None:
    write_json(user_path(user_id, "documents_registry.json"), registry)
