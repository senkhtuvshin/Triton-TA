"""
POST /api/upload-pdf  — Upload, index, and optionally auto-extract syllabus metadata.
GET  /api/documents   — List indexed documents per course.
"""
from __future__ import annotations
import os
import json
import uuid
import shutil
import tempfile
from datetime import datetime, timezone
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from routers.calendar import ingest_events_from_text
from models.schemas import UploadResponseExtended
from services.pdf_service import parse_and_chunk_pdf
from services.rag_service import add_chunks, list_documents
from services.llm_service import extract_syllabus_metadata

router = APIRouter()

_REGISTRY_PATH = os.path.join(
    os.path.dirname(os.path.dirname(__file__)), "data", "documents_registry.json"
)

# ── Helpers ────────────────────────────────────────────────────────────────────

def _user_id(request: Request) -> str:
    return request.headers.get("X-User-ID", "local")


def _load_registry() -> list[dict]:
    if not os.path.isfile(_REGISTRY_PATH):
        return []
    with open(_REGISTRY_PATH) as f:
        return json.load(f)


def _save_registry(registry: list[dict]):
    with open(_REGISTRY_PATH, "w") as f:
        json.dump(registry, f, indent=2)


# Calendar event type → syllabus event type used by the upload response
def _to_syllabus_type(ev: dict) -> str:
    t = ev["type"]
    if t == "EXAM":
        return "final" if "final" in ev["title"].lower() else "midterm"
    return {"ASSIGNMENT": "homework_due", "QUIZ": "quiz"}.get(t, "lecture")


def _index_pdf(tmp_path: str, course_id: str, document_type: str, user_id: str):
    """
    Chunk + embed the PDF. For syllabi, also extract every dated event from the
    *whole* document into the course calendar (which feeds the countdown) and
    build a short summary.
    """
    chunks    = parse_and_chunk_pdf(tmp_path, course_id)
    n_indexed = add_chunks(course_id, chunks)

    summary_spark:    list[str]  = []
    extracted_events: list[dict] = []
    if document_type == "syllabus" and chunks:
        full_text = "\n".join(c["text"] for c in chunks)
        try:
            result = ingest_events_from_text(full_text, course_id, "syllabus", user_id)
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
    request: Request,
    file: UploadFile = File(...),
    course_id: str = Form(...),
    document_type: str = Form(...),
):
    user_id = _user_id(request)

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are accepted.")

    contents = await file.read()
    if len(contents) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File too large. Max 20MB.")

    # Keep the original basename: it becomes the citation label and the chunk-id
    # key, so re-uploading the same file upserts instead of duplicating chunks.
    tmp_dir  = tempfile.mkdtemp(prefix="triton_upload_")
    tmp_path = os.path.join(tmp_dir, os.path.basename(file.filename))
    with open(tmp_path, "wb") as f:
        f.write(contents)

    try:
        # Parsing, embedding and LLM extraction all block — run them off the event loop
        n_indexed, summary_spark, extracted_events = await run_in_threadpool(
            _index_pdf, tmp_path, course_id, document_type, user_id
        )
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    document_id = f"doc_{uuid.uuid4().hex[:8]}_{course_id}"
    doc_record  = {
        "document_id":    document_id,
        "file_name":      file.filename,
        "course_id":      course_id,
        "document_type":  document_type,
        "chunks_indexed": n_indexed,
        "uploaded_at":    datetime.now(timezone.utc).isoformat(),
    }

    # Persist: Supabase if available, else local JSON
    from services.supabase_service import add_document, is_configured
    if is_configured() and user_id != "local":
        add_document(user_id, doc_record)
    else:
        # Re-uploading the same file replaces its entry instead of listing it twice
        registry = [
            d for d in _load_registry()
            if not (d["course_id"] == course_id and d["file_name"] == file.filename)
        ]
        registry.append(doc_record)
        _save_registry(registry)

    return UploadResponseExtended(
        status           = "success",
        chunks_indexed   = n_indexed,
        document_id      = document_id,
        message          = f"Indexed {n_indexed} chunks from {file.filename} into {course_id} collection",
        summary_spark    = summary_spark,
        extracted_events = extracted_events,
    )


@router.get("/documents")
async def get_documents(
    request: Request,
    course_id: str | None = None,
):
    user_id = _user_id(request)

    from services.supabase_service import get_documents as sb_get_docs, is_configured
    if is_configured() and user_id != "local":
        docs = sb_get_docs(user_id, course_id)
        if docs is not None:
            return {"documents": docs, "total": len(docs)}

    registry = _load_registry()
    if course_id:
        registry = [d for d in registry if d["course_id"] == course_id]
    return {"documents": registry, "total": len(registry)}
