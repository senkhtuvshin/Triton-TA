"""
Load the made-up sample quarter (data/seed/sample_quarter.json) into a test
account, for screenshots and local demos.

    cd backend
    TRITON_ENV_FILE=../.env.supabase-test python scripts/seed_sample_quarter.py
    TRITON_ENV_FILE=../.env.supabase-test python scripts/seed_sample_quarter.py --email bob.triton.test@example.com
    python scripts/seed_sample_quarter.py --local            # the local-dev user, no Supabase

It replaces whatever that account has in the four sample courses (CSE 12,
MATH 20C, HIUS 146, COGS 9) and leaves its other courses alone. Running it
again gives the same result.

Safety: with Supabase it only runs against the test project named by
TRITON_TEST_PROJECT_REF, and only for test accounts (emails ending in
@example.com). It never prints keys.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(os.getenv("TRITON_ENV_FILE") or None)

from langchain_text_splitters import RecursiveCharacterTextSplitter  # noqa: E402

from services import supabase_service  # noqa: E402
from services.auth import DEV_USER_ID, User  # noqa: E402
from services.course_data import delete_course_data  # noqa: E402
from services.rag_service import replace_document  # noqa: E402
from services.user_storage import load_registry, save_registry  # noqa: E402

SAMPLE_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "seed", "sample_quarter.json")


class SeedError(RuntimeError):
    pass


def load_sample(path: str = SAMPLE_FILE) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def check_test_project() -> None:
    """Refuse to touch any Supabase project except the configured test project."""
    ref = os.getenv("TRITON_TEST_PROJECT_REF", "").strip()
    host = urlparse(os.getenv("SUPABASE_URL", "")).hostname or ""
    if not ref or host != f"{ref}.supabase.co":
        raise SeedError(
            "Refusing to run: SUPABASE_URL must be the test project named by TRITON_TEST_PROJECT_REF. "
            "Run with TRITON_ENV_FILE=../.env.supabase-test, or use --local."
        )
    if not supabase_service.is_configured():
        raise SeedError("Supabase isn't configured (SUPABASE_URL and SUPABASE_SERVICE_KEY are needed).")


def find_user_id(email: str) -> str:
    if not email.lower().endswith("@example.com"):
        raise SeedError("Only test accounts (emails ending in @example.com) can be seeded.")
    client = supabase_service._client()
    for u in client.auth.admin.list_users():
        if (u.email or "").lower() == email.lower():
            return u.id
    raise SeedError(f"No account with the email {email} in the test project. Create it first (Authentication → Users).")


def _chunks(text: str, course_id: str, file_name: str) -> list[dict]:
    # Same splitter settings as a real PDF upload (services/pdf_service.py)
    splitter = RecursiveCharacterTextSplitter(chunk_size=800, chunk_overlap=150, separators=["\n\n", "\n", ". ", " "])
    return [
        {"text": t, "metadata": {"course_id": course_id, "source_file": file_name, "chunk_index": i}}
        for i, t in enumerate(splitter.split_text(text))
    ]


def seed(user: User, data: dict) -> dict:
    """Replace the user's sample courses with the sample quarter. Returns counts."""
    from routers.calendar import _save_local as save_local_events
    from routers.courses import _load_courses, _save_courses
    from routers.homework import _save_errors

    use_db = supabase_service.use_supabase(user)
    now = datetime.now(timezone.utc).isoformat()
    counts = {"courses": 0, "events": 0, "mistakes": 0, "notes": 0}

    for course in data["courses"]:
        cid = course["id"]
        delete_course_data(user, cid)                                   # start clean; same as deleting the course

        events = [
            {**e, "id": f"sample_{uuid.uuid4().hex[:10]}", "course_id": cid, "source": "manual", "created_at": now}
            for e in course["events"]
        ]
        if use_db:
            if supabase_service.add_assignments(user.id, events) is None:
                raise SeedError(f"Saving calendar events for {course['code']} failed.")
        else:
            save_local_events(user.id, cid, events)

        mistakes = [
            {**m, "id": f"err_{uuid.uuid4().hex[:8]}", "resolved": m["status"] == "mastered"}
            for m in course["mistakes"]
        ]
        if use_db:
            for m in mistakes:
                if supabase_service.add_error(user.id, cid, m) is None:
                    raise SeedError(f"Saving mistakes for {course['code']} failed.")
        else:
            _save_errors(user.id, cid, {"course_id": cid, "errors": mistakes})

        note = course["notes"]
        document_id = f"doc_{uuid.uuid4().hex}"
        n = replace_document(user.id, cid, document_id, note["file_name"], _chunks(note["text"], cid, note["file_name"]))
        doc = {
            "document_id": document_id, "file_name": note["file_name"], "course_id": cid,
            "document_type": note["document_type"], "chunks_indexed": n, "uploaded_at": now,
        }
        if use_db:
            if supabase_service.add_document(user.id, doc) is None:
                raise SeedError(f"Saving the document list for {course['code']} failed.")
        else:
            save_registry(user.id, [*load_registry(user.id), doc])

        counts["courses"] += 1
        counts["events"] += len(events)
        counts["mistakes"] += len(mistakes)
        counts["notes"] += 1

    # The course list: the sample courses first, then anything else the account already had
    sample_ids = [c["id"] for c in data["courses"]]
    others = [c for c in _load_courses(user.id) if c["id"] not in sample_ids]
    _save_courses(user.id, [{"id": c["id"], "code": c["code"], "name": c["name"]} for c in data["courses"]] + others)
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Load the sample quarter into a test account.")
    parser.add_argument("--email", default="demo.triton.test@example.com", help="test account to fill (Supabase mode)")
    parser.add_argument("--local", action="store_true", help="fill the local-dev user instead (no Supabase)")
    args = parser.parse_args(argv)

    data = load_sample()
    try:
        if args.local:
            user, who = User(id=DEV_USER_ID, is_dev_bypass=True), "the local-dev user"
        else:
            check_test_project()
            user, who = User(id=find_user_id(args.email)), args.email
        counts = seed(user, data)
    except SeedError as e:
        print(f"Not seeded: {e}", file=sys.stderr)
        return 1

    print(f"Loaded {data['quarter']} into {who}: {counts['courses']} courses, {counts['events']} calendar events, "
          f"{counts['mistakes']} mistakes, {counts['notes']} notes.")
    print(f"To view it mid-quarter, run the server with TRITON_PREVIEW_TODAY={data['preview_today']} "
          f"and the website with NEXT_PUBLIC_PREVIEW_TODAY={data['preview_today']}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
