"""
Supabase storage backend.
Falls back gracefully when SUPABASE_URL / SUPABASE_SERVICE_KEY are not set.
All public functions return None / [] / 0 when Supabase is unconfigured so
callers can fall back to local JSON storage.
"""
from __future__ import annotations
import logging
import os
from collections import Counter

from models.schemas import topic_key

log = logging.getLogger(__name__)

_client_cache = None


class SupabaseConfigError(RuntimeError):
    """Raised at startup when Supabase storage is configured but unusable."""


def _client():
    """Return a Supabase client or None if not configured."""
    global _client_cache
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not url or not key:
        return None
    if _client_cache is None:
        try:
            from supabase import create_client
            _client_cache = create_client(url, key)
        except Exception:
            return None
    return _client_cache


def check_storage_config() -> None:
    """
    Called at startup. If a service key is set, Supabase storage must actually
    work; otherwise the app would silently store data in local files instead.
    The key itself is never included in the message.
    """
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
    if not key:
        return
    if not url:
        raise SupabaseConfigError("SUPABASE_SERVICE_KEY is set but SUPABASE_URL is not.")
    if _is_public_key(key):
        raise SupabaseConfigError(
            "SUPABASE_SERVICE_KEY is the project's publishable (anon) key. The backend needs the "
            "secret key (Project Settings → API Keys → Secret keys, starts with sb_secret_)."
        )
    try:
        from supabase import create_client
        create_client(url, key)
    except Exception as exc:
        raise SupabaseConfigError(f"Supabase storage is configured but unusable: {exc}.") from None


def _is_public_key(key: str) -> bool:
    """True for keys meant for browsers: new-style publishable keys, or a legacy JWT with role "anon"."""
    if key.startswith("sb_publishable_"):
        return True
    if key.count(".") == 2:                       # legacy JWT-format key: read its role claim
        import base64
        import json
        try:
            payload = key.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
            return claims.get("role") == "anon"
        except Exception:
            return False
    return False


def is_configured() -> bool:
    return _client() is not None


def use_supabase(user) -> bool:
    """
    Supabase storage is used for verified users when configured. The dev-bypass
    user ("local-dev") always uses local files: it is not a real Supabase user.
    Every query below filters on the verified user_id, because the service key
    bypasses row-level security.
    """
    return is_configured() and not getattr(user, "is_dev_bypass", False)


# ── Homework Errors ────────────────────────────────────────────────────────────

def get_errors(user_id: str, course_id: str) -> list[dict] | None:
    """Return list of error dicts for this user+course, or None if unavailable."""
    c = _client()
    if not c:
        return None
    try:
        res = c.table("homework_errors") \
            .select("*") \
            .eq("user_id", user_id) \
            .eq("course_id", course_id) \
            .order("recorded_at", desc=False) \
            .execute()
        return res.data or []
    except Exception:
        return None


def add_error(user_id: str, course_id: str, error: dict) -> dict | None:
    c = _client()
    if not c:
        return None
    try:
        row = {**error, "user_id": user_id, "course_id": course_id}
        # Remove Python-only fields that don't exist in Supabase
        row.pop("id", None)            # Supabase generates UUID
        for k in list(row.keys()):
            if hasattr(row[k], "isoformat"):
                row[k] = row[k].isoformat()
        res = c.table("homework_errors").insert(row).execute()
        return res.data[0] if res.data else None
    except Exception:
        return None


def update_error(user_id: str, error_id: str, updates: dict) -> dict | None:
    c = _client()
    if not c:
        return None
    try:
        res = c.table("homework_errors") \
            .update(updates) \
            .eq("id", error_id) \
            .eq("user_id", user_id) \
            .execute()
        return res.data[0] if res.data else None
    except Exception:
        return None


def get_topic_counts(user_id: str, course_id: str, limit: int = 5) -> list[dict] | None:
    """
    The caller's OWN unresolved errors for a course, counted by topic.
    Returns [{"topic": str, "count": int}, ...] sorted by count desc, or None on failure.
    (Topics used to be pooled across all users; topic names are free text users
    type, so they are no longer shared. See README "Trending topics".)
    """
    c = _client()
    if not c:
        return None
    try:
        res = c.table("homework_errors") \
            .select("topic") \
            .eq("user_id", user_id) \
            .eq("course_id", course_id) \
            .eq("status", "unresolved") \
            .execute()
        # Normalize on read too: legacy rows may hold e.g. "\tRecursion".
        counts = Counter(k for row in (res.data or []) if (k := topic_key(row.get("topic"))))
        return [{"topic": t, "count": n} for t, n in counts.most_common(limit)]
    except Exception:
        return None


# ── Documents Registry ─────────────────────────────────────────────────────────

def get_documents(user_id: str, course_id: str | None = None) -> list[dict] | None:
    c = _client()
    if not c:
        return None
    try:
        q = c.table("documents_registry").select("*").eq("user_id", user_id)
        if course_id:
            q = q.eq("course_id", course_id)
        res = q.order("uploaded_at", desc=False).execute()
        return res.data or []
    except Exception:
        return None


# ── Calendar / Assignments ─────────────────────────────────────────────────────

def get_assignments(user_id: str, course_id: str | None = None) -> list[dict] | None:
    c = _client()
    if not c:
        return None
    try:
        q = c.table("assignments").select("*").eq("user_id", user_id)
        if course_id:
            q = q.eq("course_id", course_id)
        res = q.order("due_date", desc=False).execute()
        return res.data or []
    except Exception:
        return None


def add_assignments(user_id: str, events: list[dict]) -> list[dict] | None:
    """Bulk-insert calendar events for a user."""
    c = _client()
    if not c:
        return None
    try:
        rows = []
        for ev in events:
            row = {**ev, "user_id": user_id}
            row.pop("id", None)   # Supabase generates UUID
            for k in list(row.keys()):
                if hasattr(row[k], "isoformat"):
                    row[k] = row[k].isoformat()
            rows.append(row)
        res = c.table("assignments").insert(rows).execute()
        return res.data or []
    except Exception:
        return None


def upsert_external_assignments(user_id: str, course_id: str, records: list[dict],
                                changes) -> dict | None:
    """
    Create or update this user's events in one course, matched by external_id
    (see services/canvas_import.py). Only this user's rows in this course are
    read or changed. Returns {"created", "updated", "unchanged", "events"},
    or None if storage failed (the error is logged, never swallowed silently).
    """
    c = _client()
    if not c:
        return None
    try:
        rows = c.table("assignments").select("*").eq("user_id", user_id).eq("course_id", course_id).execute().data or []
        existing = {r["external_id"]: r for r in rows if r.get("external_id")}
        created, updated, unchanged, events, inserts = 0, 0, 0, [], []
        for rec in records:
            old = existing.get(rec["external_id"])
            if old is None:
                inserts.append({**rec, "user_id": user_id})
                continue
            diff = changes(old, rec)
            if not diff:
                unchanged += 1
                events.append(old)
                continue
            res = (c.table("assignments").update(diff)
                   .eq("id", old["id"]).eq("user_id", user_id).eq("course_id", course_id).execute())
            updated += 1
            events.extend(res.data or [])
        if inserts:
            res = c.table("assignments").insert(inserts).execute()
            created = len(res.data or [])
            events.extend(res.data or [])
        return {"created": created, "updated": updated, "unchanged": unchanged, "events": events}
    except Exception as exc:
        log.warning("Supabase assignment import failed: %s", exc)
        return None


def update_assignment(user_id: str, event_id: str, updates: dict) -> dict | None:
    c = _client()
    if not c:
        return None
    try:
        res = (
            c.table("assignments")
            .update(updates)
            .eq("id", event_id)
            .eq("user_id", user_id)
            .execute()
        )
        return res.data[0] if res.data else None
    except Exception:
        return None


def delete_assignment(user_id: str, event_id: str) -> bool:
    c = _client()
    if not c:
        return False
    try:
        res = c.table("assignments") \
            .delete() \
            .eq("id", event_id) \
            .eq("user_id", user_id) \
            .execute()
        return bool(res.data)          # False when no row matched this user + id
    except Exception:
        return False


def add_document(user_id: str, doc: dict) -> dict | None:
    c = _client()
    if not c:
        return None
    try:
        row = {**doc, "user_id": user_id}
        for k in list(row.keys()):
            if hasattr(row[k], "isoformat"):
                row[k] = row[k].isoformat()
        res = c.table("documents_registry").insert(row).execute()
        return res.data[0] if res.data else None
    except Exception:
        return None


# Every table that holds per-course rows. Deleting a course clears all of them.
COURSE_TABLES = ("assignments", "homework_errors", "documents_registry")


def delete_course_rows(user_id: str, course_id: str) -> bool:
    """
    Delete this user's rows for one course from every table (calendar events,
    homework mistakes, document list). Returns False if any delete failed, so
    the caller can report it; running it again is safe.
    """
    c = _client()
    if not c:
        return False
    try:
        for table in COURSE_TABLES:
            c.table(table).delete().eq("user_id", user_id).eq("course_id", course_id).execute()
        return True
    except Exception:
        log.exception("Deleting course %s failed", course_id)
        return False


def delete_documents(user_id: str, course_id: str, file_name: str | None = None) -> bool:
    """Remove this user's registry rows for a course (optionally one file)."""
    c = _client()
    if not c:
        return False
    try:
        q = c.table("documents_registry").delete().eq("user_id", user_id).eq("course_id", course_id)
        if file_name is not None:
            q = q.eq("file_name", file_name)
        q.execute()
        return True
    except Exception:
        return False


def use_supabase_for(user_id: str) -> bool:
    """use_supabase() for code that only has the user id (the dev-bypass user always uses local files)."""
    from types import SimpleNamespace
    from services.auth import DEV_USER_ID
    # Goes through use_supabase() so there is exactly one rule for where data lives
    return use_supabase(SimpleNamespace(id=user_id, is_dev_bypass=user_id == DEV_USER_ID))


# ── Courses ──────────────────────────────────────────────────────────────────

def list_courses(user_id: str) -> list[dict] | None:
    """This user's course list in display order, or None if the query failed."""
    c = _client()
    if not c:
        return None
    try:
        res = (c.table("courses").select("course_id, course_code, course_name, position")
               .eq("user_id", user_id).order("position").execute())
        return [{"id": r["course_id"], "code": r["course_code"], "name": r.get("course_name") or ""}
                for r in res.data]
    except Exception:
        log.exception("Loading the course list failed")
        return None


def save_courses(user_id: str, courses: list[dict]) -> bool:
    """
    Make this user's course list exactly `courses`, in that order. Upserts first
    and deletes leftovers last, so a failure part-way never loses a course.
    """
    c = _client()
    if not c:
        return False
    try:
        rows = [
            {"user_id": user_id, "course_id": co["id"], "course_code": co["code"],
             "course_name": co.get("name", ""), "position": i}
            for i, co in enumerate(courses)
        ]
        if rows:
            c.table("courses").upsert(rows, on_conflict="user_id,course_id").execute()
        keep = {co["id"] for co in courses}
        existing = c.table("courses").select("course_id").eq("user_id", user_id).execute().data
        for r in existing:
            if r["course_id"] not in keep:
                c.table("courses").delete().eq("user_id", user_id).eq("course_id", r["course_id"]).execute()
        return True
    except Exception:
        log.exception("Saving the course list failed")
        return False


# ── Searchable notes (pgvector) ──────────────────────────────────────────────

CHUNK_INSERT_BATCH = 100


def replace_chunks(user_id: str, course_id: str, source_file: str, rows: list[dict]) -> bool:
    """Replace every passage of one uploaded file with `rows` (each has id, text, chunk_index, embedding...)."""
    c = _client()
    if not c:
        return False
    try:
        (c.table("document_chunks").delete().eq("user_id", user_id).eq("course_id", course_id)
         .eq("source_file", source_file).execute())
        for i in range(0, len(rows), CHUNK_INSERT_BATCH):
            c.table("document_chunks").insert(rows[i:i + CHUNK_INSERT_BATCH]).execute()
        return True
    except Exception:
        log.exception("Saving note passages failed")
        return False


def match_chunks(user_id: str, course_id: str, embedding: list[float], count: int) -> list[dict] | None:
    """The user's passages for a course closest to `embedding`, best first; None if the search failed."""
    c = _client()
    if not c:
        return None
    try:
        res = c.rpc("match_document_chunks", {
            "p_user_id": user_id, "p_course_id": course_id, "p_query": embedding, "p_count": count,
        }).execute()
        return res.data or []
    except Exception:
        log.exception("Searching notes failed")
        return None


def get_chunks(user_id: str, course_id: str, source_file: str | None = None) -> list[dict]:
    """The user's passages for a course (optionally one file): text, source_file, chunk_index."""
    c = _client()
    if not c:
        return []
    try:
        q = (c.table("document_chunks").select("text, source_file, chunk_index")
             .eq("user_id", user_id).eq("course_id", course_id))
        if source_file is not None:
            q = q.eq("source_file", source_file)
        return q.execute().data
    except Exception:
        log.exception("Loading note passages failed")
        return []


def delete_chunks(user_id: str, course_id: str) -> bool:
    """Delete every passage this user has for a course. Returns True if any were deleted."""
    c = _client()
    if not c:
        return False
    res = c.table("document_chunks").delete().eq("user_id", user_id).eq("course_id", course_id).execute()
    return bool(res.data)


# ── Usage events (no content: who, what kind, when) ──────────────────────────

def add_event(user_id: str, kind: str, amount: int, created_at: str) -> bool:
    c = _client()
    if not c:
        return False
    try:
        c.table("usage_events").insert(
            {"user_id": user_id, "kind": kind, "amount": amount, "created_at": created_at}
        ).execute()
        return True
    except Exception:
        log.exception("Recording a usage event failed")
        return False


def count_events(kind: str, since: str, user_id: str | None = None) -> int | None:
    """How many `kind` events since `since` (ISO time), for one user or everyone. None if the query failed."""
    c = _client()
    if not c:
        return None
    try:
        q = c.table("usage_events").select("id", count="exact").eq("kind", kind).gte("created_at", since)
        if user_id is not None:
            q = q.eq("user_id", user_id)
        res = q.limit(1).execute()
        return res.count or 0
    except Exception:
        log.exception("Counting usage events failed")
        return None


# ── Accounts (Supabase Auth admin API, service key) ──────────────────────────

class SignupError(RuntimeError):
    """A sign-up the student can fix (email taken, password too weak, bad email)."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def create_login(email: str, password: str) -> str:
    """
    Create an already-confirmed login and return its user id. Confirming here is
    what lets sign-up work without Supabase sending an email (its built-in email
    only reaches the project's own team). Raises SignupError for problems the
    student can fix, RuntimeError for anything else.
    """
    c = _client()
    if not c:
        raise RuntimeError("Supabase isn't configured.")
    from supabase_auth.errors import AuthApiError
    try:
        res = c.auth.admin.create_user({"email": email, "password": password, "email_confirm": True})
        return res.user.id
    except AuthApiError as exc:
        code = getattr(exc, "code", None) or ""
        if code in ("email_exists", "user_already_exists", "weak_password", "email_address_invalid"):
            raise SignupError(code) from None
        log.error("Creating a login failed: %s", code or type(exc).__name__)
        raise RuntimeError("Creating the account failed.") from None


# Every table with a user_id column. Deleting an account clears all of them.
USER_TABLES = ("assignments", "homework_errors", "documents_registry", "document_chunks", "courses")


def delete_account(user_id: str) -> bool:
    """
    Delete everything this user saved, keep their usage counts under a random id
    that can't be linked back to them, then delete the login itself. Data goes
    first and the login last, so a failure part-way can be retried while signed in.
    Returns False if any step failed.
    """
    import uuid as _uuid
    c = _client()
    if not c:
        return False
    try:
        for table in USER_TABLES:
            c.table(table).delete().eq("user_id", user_id).execute()
        c.table("usage_events").update({"user_id": f"deleted-{_uuid.uuid4()}"}).eq("user_id", user_id).execute()
        c.auth.admin.delete_user(user_id)
        return True
    except Exception:
        log.exception("Deleting an account failed")
        return False
