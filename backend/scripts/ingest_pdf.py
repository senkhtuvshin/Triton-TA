#!/usr/bin/env python3
"""
CLI tool for ingesting a PDF into the ChromaDB vector store.

Usage:
    cd backend
    python scripts/ingest_pdf.py <path_to_pdf> <course_id> <user_id>

user_id is the owner's Supabase user id (or "local-dev" for the dev bypass user).
The file is indexed into that user's course only, but is not added to their
document list; uploading through the app does both.

Example:
    python scripts/ingest_pdf.py ~/Downloads/math20c_lecture3.pdf math20c local-dev
"""
import sys
import os

# Allow imports from the backend root
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dotenv import load_dotenv
load_dotenv()

from services.pdf_service import parse_and_chunk_pdf
import uuid
from services.rag_service import replace_document
from services.user_storage import USER_ID_RE, COURSE_ID_RE


def main():
    if len(sys.argv) < 4:
        print("Usage: python scripts/ingest_pdf.py <path_to_pdf> <course_id> <user_id>")
        print("  course_id: a course slug, e.g. math20c, cse12, hius_146")
        sys.exit(1)

    pdf_path, course_id, user_id = sys.argv[1], sys.argv[2], sys.argv[3]
    if not COURSE_ID_RE.match(course_id) or not USER_ID_RE.match(user_id):
        print("Error: invalid course_id or user_id")
        sys.exit(1)

    if not os.path.isfile(pdf_path):
        print(f"Error: File not found: {pdf_path}")
        sys.exit(1)

    print(f"Parsing {pdf_path}...")
    chunks = parse_and_chunk_pdf(pdf_path, course_id)
    print(f"  → {len(chunks)} chunks extracted")

    print(f"Indexing into {user_id}'s {course_id} index...")
    n = replace_document(user_id, course_id, f"doc_{uuid.uuid4().hex}",
                         os.path.basename(pdf_path), chunks)
    print(f"  → {n} chunks indexed successfully")
    print("Done.")


if __name__ == "__main__":
    main()
