"""
Copy data written by older, unscoped versions to ONE explicitly named user.

Older versions stored everything without an owner:
    data/courses.json, data/documents_registry.json,
    data/calendar/*, data/homework_errors/*, data/syllabi/*,
    Chroma collections named "course_<id>".
The current app never reads these, so they are invisible until claimed.

    cd backend
    python scripts/claim_legacy_data.py --user <user-id>           # dry run: shows the plan
    python scripts/claim_legacy_data.py --user <user-id> --apply   # copies the data

Safety rules:
  * Nothing is assigned automatically at sign-in; an operator runs this.
  * Legacy files and collections are only read, never modified or deleted.
  * Files the user already has are never overwritten.
  * The first claim is recorded in data/legacy_claim.json. Claiming for a
    different user afterwards is refused unless --allow-second-owner is given,
    so the same private documents can't silently end up with two people.

In Supabase storage mode the claimed document list goes to local files, so
the documents are searchable in chat but won't appear in the app's document
list until the registry rows are also added to Supabase.
"""
from __future__ import annotations
import argparse
import json
import os
import shutil
import sys
import uuid
from collections import defaultdict
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from services.user_storage import COURSE_ID_RE, USER_ID_RE, data_root  # noqa: E402

MARKER = "legacy_claim.json"
PER_COURSE_DIRS = ("calendar", "homework_errors", "syllabi")


def _read(path, default):
    if not os.path.isfile(path):
        return default
    with open(path) as f:
        return json.load(f)


def _write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, indent=2, default=str)


def _legacy_collections(client) -> list[str]:
    names = []
    for c in client.list_collections():
        name = c if isinstance(c, str) else c.name
        if name.startswith("course_") and COURSE_ID_RE.match(name[len("course_"):]):
            names.append(name)
    return sorted(names)


def claim(user_id: str, apply: bool, allow_second_owner: bool = False, client=None) -> list[str]:
    """Return a human-readable plan; perform it when apply=True."""
    if not USER_ID_RE.match(user_id):
        raise SystemExit(f"Invalid user id: {user_id!r}")

    root = data_root()
    user_root = os.path.join(root, "users", user_id)
    marker_path = os.path.join(root, MARKER)
    marker = _read(marker_path, None)
    if marker and marker.get("user_id") != user_id and not allow_second_owner:
        raise SystemExit(
            f"Legacy data was already claimed by {marker['user_id']} on {marker['claimed_at']}. "
            "Refusing to copy it to a second user (use --allow-second-owner if that is really intended)."
        )

    plan: list[str] = []

    # 1. Course list: merge by id
    legacy_courses = _read(os.path.join(root, "courses.json"), {"courses": []}).get("courses", [])
    user_courses_path = os.path.join(user_root, "courses.json")
    user_courses = _read(user_courses_path, {"courses": []}).get("courses", [])
    have = {c["id"] for c in user_courses}
    new_courses = [c for c in legacy_courses if c.get("id") not in have]
    for c in new_courses:
        plan.append(f"course     add {c['id']} ({c.get('code', '')})")

    # 2. Per-course JSON files: copy if the user doesn't have one
    file_copies = []
    for sub in PER_COURSE_DIRS:
        src_dir = os.path.join(root, sub)
        if not os.path.isdir(src_dir):
            continue
        for name in sorted(os.listdir(src_dir)):
            if not name.endswith(".json"):
                continue
            src, dest = os.path.join(src_dir, name), os.path.join(user_root, sub, name)
            if os.path.exists(dest):
                plan.append(f"file       skip {sub}/{name} (user already has it)")
            else:
                plan.append(f"file       copy {sub}/{name}")
                file_copies.append((src, dest))

    # 3. Indexed documents: legacy "course_<id>" collections → the user's own index
    legacy_registry = _read(os.path.join(root, "documents_registry.json"), [])
    user_registry_path = os.path.join(user_root, "documents_registry.json")
    user_registry = _read(user_registry_path, [])
    owned_files = {(d["course_id"], d["file_name"]) for d in user_registry}

    doc_moves = []   # (course_id, file_name, ids, texts, metadatas, embeddings, registry_entry)
    if client is None:
        import chromadb
        db_path = os.getenv("CHROMA_DB_PATH", os.path.join(root, "chroma_db"))
        if not apply and os.path.isdir(db_path):
            # Opening Chroma flushes its search index to disk even for reads, so a
            # dry run works on a throwaway copy and leaves the real index byte-identical.
            import tempfile
            db_path = shutil.copytree(db_path, os.path.join(tempfile.mkdtemp(prefix="triton_claim_"), "chroma_db"))
        client = chromadb.PersistentClient(path=db_path)
    for name in _legacy_collections(client):
        course_id = name[len("course_"):]
        got = client.get_collection(name).get(include=["documents", "metadatas", "embeddings"])
        by_file = defaultdict(list)
        for text, meta, emb in zip(got["documents"], got["metadatas"], got["embeddings"]):
            by_file[meta.get("source_file", "unknown")].append((meta.get("chunk_index", 0), text, emb))
        for file_name, rows in sorted(by_file.items()):
            if (course_id, file_name) in owned_files:
                plan.append(f"documents  skip {course_id}/{file_name} (user already has it)")
                continue
            rows.sort(key=lambda r: r[0])
            prior = [d for d in legacy_registry if d.get("course_id") == course_id and d.get("file_name") == file_name]
            prior = max(prior, key=lambda d: d.get("uploaded_at", ""), default={})
            plan.append(f"documents  copy {course_id}/{file_name} ({len(rows)} chunks)")
            doc_moves.append((course_id, file_name, rows, prior))

    if not apply:
        return plan

    # ── Apply (copies only) ───────────────────────────────────────────────────
    from services.rag_service import replace_document

    if new_courses:
        _write(user_courses_path, {"courses": user_courses + new_courses})
    for src, dest in file_copies:
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(src, dest)
    for course_id, file_name, rows, prior in doc_moves:
        document_id = f"doc_{uuid.uuid4().hex}"
        chunks = [{"text": t, "metadata": {"chunk_index": i}} for i, t, _ in rows]
        n = replace_document(user_id, course_id, document_id, file_name, chunks,
                             embeddings=[list(e) for _, _, e in rows])
        user_registry.append({
            "document_id":    document_id,
            "file_name":      file_name,
            "course_id":      course_id,
            "document_type":  prior.get("document_type", "lecture_notes"),
            "chunks_indexed": n,
            "uploaded_at":    prior.get("uploaded_at", datetime.now(timezone.utc).isoformat()),
        })
    if doc_moves:
        _write(user_registry_path, user_registry)
    if not marker:
        _write(marker_path, {"user_id": user_id, "claimed_at": datetime.now(timezone.utc).isoformat()})
    return plan


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--user", required=True, help="Supabase user id (or local-dev) that should own the data")
    parser.add_argument("--apply", action="store_true", help="perform the copy (default is a dry run)")
    parser.add_argument("--allow-second-owner", action="store_true")
    args = parser.parse_args()

    plan = claim(args.user, args.apply, args.allow_second_owner)
    print("\n".join(plan) or "Nothing to claim.")
    print("\nCopied." if args.apply else "\nDry run only. Re-run with --apply to copy.")


if __name__ == "__main__":
    main()
