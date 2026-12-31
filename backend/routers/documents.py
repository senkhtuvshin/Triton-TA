"""
POST /api/upload-pdf  — Upload, index, and optionally auto-extract syllabus metadata.
GET  /api/documents   — List the caller's indexed documents.

All storage is scoped to the verified user (see services/auth.py).
"""
from __future__ import annotations
import os
import uuid
import shutil
import tempfile
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException
from fastapi.concurrency import run_in_threadpool
from routers.calendar import ingest_events_from_text
from models.schemas import UploadResponseExtended
from services.auth import User, current_user
from services.pdf_service import parse_and_chunk_pdf
from services.rag_service import replace_document
from services.llm_service import extract_syllabus_metadata
from services import supabase_service
from services.user_storage import load_registry, save_registry, validate_course_id
from services import usage

router = APIRouter()


# ── Helpers ────────────────────────────────────────────────────────────────────

def list_user_documents(user: User, course_id: str | None = None) -> list[dict]:
    """The caller's document registry, from Supabase or local storage."""
    if supabase_service.use_supabase(user):
        docs = supabase_service.get_documents(user.id, course_id)
        if docs is None:
            raise HTTPException(status_code=503, detail="Document storage is unavailable.")
        return docs
    registry = load_registry(user.id)
    return [d for d in registry if course_id is None or d["course_id"] == course_id]


def _record_document(user: User, doc: dict) -> None:
    """Register an upload, replacing an earlier upload of the same file name."""
    if supabase_service.use_supabase(user):
        supabase_service.delete_documents(user.id, doc["course_id"], doc["file_name"])
        if supabase_service.add_document(user.id, doc) is None:
            raise HTTPException(status_code=503, detail="Indexed, but the document list could not be saved.")
        return
    registry = [
        d for d in load_registry(user.id)
        if not (d["course_id"] == doc["course_id"] and d["file_name"] == doc["file_name"])
    ]
    registry.append(doc)
    save_registry(user.id, registry)


# Calendar event type → syllabus event type used by the upload response
def _to_syllabus_type(ev: dict) -> str:
    t = ev["type"]
    if t == "EXAM":
        return "final" if "final" in ev["title"].lower() else "midterm"
    return {"ASSIGNMENT": "homework_due", "QUIZ": "quiz"}.get(t, "lecture")


def _index_pdf(tmp_path: str, file_name: str, course_id: str, document_type: str,
               document_id: str, user: User):
    """
    Chunk + embed the PDF. For syllabi, also extract every dated event from the
    *whole* document into the course calendar (which feeds the countdown) and
    build a short summary.
    """
    chunks    = parse_and_chunk_pdf(tmp_path, course_id)
    n_indexed = replace_document(user.id, course_id, document_id, file_name, chunks)

    summary_spark:    list[str]  = []
    extracted_events: list[dict] = []
    if document_type == "syllabus" and chunks:
        full_text = "\n".join(c["text"] for c in chunks)
        try:
            result = ingest_events_from_text(full_text, course_id, "syllabus", user)
            extracted_events = [
                {"type": _to_syllabus_type(e), "title": e["title"], "date": e["due_date"], "topics_covered": []}
                for e in result["events"] if e["due_date"] != "TBD"
            ]
        except Exception as e:
            print(f"[Triton Upload] Date extraction failed for {course_id}: {e}")
            summary_spark.append(f"Indexed for chat, but date extraction failed: {e}")
        try:
            # Summary only needs the opening of the syllabus (fits the model's context)
            summary_spark = extract_syllabus_metadata(full_text[:3500], course_id).get("summary_spark", []) + summary_spark
        except Exception as e:
            print(f"[Triton Upload] Summary failed for {course_id}: {e}")

    return n_indexed, summary_spark[:4], extracted_events


# ── Endpoints ──────────────────────────────────────────────────────────────────

@router.post("/upload-pdf", response_model=UploadResponseExtended)
async def upload_pdf(
    file: UploadFile = File(...),
    course_id: str = Form(...),
    document_type: str = Form(...),
    user: User = Depends(current_user),
):
    validate_course_id(course_id)
    usage.check(user, "upload")
    file_name = os.path.basename(file.filename or "")
    if not file_name.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")

    contents = await file.read()
    if len(contents) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large. Max 20MB.")

    # Keep the original basename: it becomes the citation label, and re-uploading
    # the same name replaces the earlier version for this user and course.
    tmp_dir  = tempfile.mkdtemp(prefix="triton_upload_")
    tmp_path = os.path.join(tmp_dir, file_name)
    with open(tmp_path, "wb") as f:
        f.write(contents)

    document_id = f"doc_{uuid.uuid4().hex}"
    try:
        # Parsing, embedding and LLM extraction all block — run them off the event loop
        n_indexed, summary_spark, extracted_events = await run_in_threadpool(
            _index_pdf, tmp_path, file_name, course_id, document_type, document_id, user
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    _record_document(user, {
        "document_id":    document_id,
        "file_name":      file_name,
        "course_id":      course_id,
        "document_type":  document_type,
        "chunks_indexed": n_indexed,
        "uploaded_at":    datetime.now(timezone.utc).isoformat(),
    })
    usage.record(user, "upload")

    return UploadResponseExtended(
        status           = "success",
        chunks_indexed   = n_indexed,
        document_id      = document_id,
        message          = f"Indexed {n_indexed} chunks from {file_name} into {course_id}",
        summary_spark    = summary_spark,
        extracted_events = extracted_events,
    )


@router.get("/documents")
async def get_documents(course_id: str | None = None, user: User = Depends(current_user)):
    if course_id is not None:
        validate_course_id(course_id)
    docs = list_user_documents(user, course_id)
    return {"documents": docs, "total": len(docs)}
