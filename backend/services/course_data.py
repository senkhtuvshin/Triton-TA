"""
Everything saved for one of a user's courses, in one place.

Used by DELETE /api/courses/{id} and by scripts/seed_sample_quarter.py, so
"delete a course" means the same thing everywhere.
"""
from __future__ import annotations
from services import supabase_service
from services.rag_service import delete_course_index
from services.user_storage import course_file, load_registry, remove_file, save_registry

# Per-course local files: calendar events, the seeded or extracted syllabus, homework mistakes.
COURSE_FILE_KINDS = ("calendar", "syllabi", "homework_errors")


class CourseDataError(RuntimeError):
    """A database delete failed; the caller should keep the course listed so it can be retried."""


def delete_course_data(user, course_id: str) -> dict:
    """
    Delete the user's calendar events, mistakes, syllabus and uploaded notes
    (search index and document list) for a course. Doesn't touch the course
    list. Raises CourseDataError if the database delete fails. Safe to repeat.
    """
    index_removed = None
    if supabase_service.use_supabase(user):
        # Notes go first: if anything fails, the document list still shows them, so a retry finds them
        try:
            index_removed = supabase_service.delete_chunks(user.id, course_id)
        except Exception:
            raise CourseDataError(course_id) from None
        if not supabase_service.delete_course_rows(user.id, course_id):
            raise CourseDataError(course_id)

    files_removed = [
        f"{kind}/{course_id}"
        for kind in COURSE_FILE_KINDS
        if remove_file(course_file(user.id, kind, course_id))
    ]
    if index_removed is None:
        index_removed = delete_course_index(user.id, course_id)
    save_registry(user.id, [d for d in load_registry(user.id) if d["course_id"] != course_id])
    return {"files_removed": files_removed, "documents_removed": index_removed}
