"""
RAG service: ingestion and semantic retrieval of uploaded notes.

Storage
-------
* With Supabase configured (the hosted version), passages and their
  embeddings live in the document_chunks table (pgvector), so the server
  keeps nothing on disk. See supabase/migrations_v6_hosted_storage.sql.
* Otherwise (and always for the local-dev user) they live in ChromaDB on disk.

Isolation model
---------------
* One collection per (user, course). The name is a hash of both IDs, so one
  user's documents are never in another user's collection.
* Every chunk also carries user_id / course_id / document_id metadata and every
  read filters on user_id, as a second safeguard.
* Chunk IDs are "<document_id>_<index>", and document IDs are unique per
  upload, so two users (or two files) can never overwrite each other's chunks.

Collections named "course_<id>" were written by older, unscoped versions.
They are never read here; see scripts/claim_legacy_data.py.
"""
from __future__ import annotations
import hashlib
import os
import chromadb
from services import supabase_service
from services.embedding_service import embed_texts

_client: chromadb.PersistentClient | None = None


def _get_client() -> chromadb.PersistentClient:
    global _client
    if _client is None:
        db_path = os.getenv("CHROMA_DB_PATH", "./data/chroma_db")
        _client = chromadb.PersistentClient(path=db_path)
    return _client


def collection_name(user_id: str, course_id: str) -> str:
    digest = hashlib.sha256(f"{user_id}\x00{course_id}".encode()).hexdigest()[:48]
    return f"uc_{digest}"


def _get_collection(user_id: str, course_id: str):
    return _get_client().get_or_create_collection(
        name=collection_name(user_id, course_id),
        metadata={"hnsw:space": "cosine", "user_id": user_id, "course_id": course_id},
    )


def _owned(user_id: str, **extra) -> dict:
    """Chroma `where` filter that always includes the owner."""
    clauses = [{"user_id": user_id}] + [{k: v} for k, v in extra.items()]
    return clauses[0] if len(clauses) == 1 else {"$and": clauses}


def replace_document(user_id: str, course_id: str, document_id: str, source_file: str,
                     chunks: list[dict], embeddings: list[list[float]] | None = None) -> int:
    """
    Index one uploaded file, replacing any earlier upload of the same file name
    by this user in this course - including chunks a shorter new version no
    longer has.
    """
    texts = [c["text"] for c in chunks]
    if chunks and embeddings is None:
        embeddings = embed_texts(texts)

    if supabase_service.use_supabase_for(user_id):
        rows = [
            {"id": f"{document_id}_{c['metadata']['chunk_index']}", "user_id": user_id,
             "course_id": course_id, "document_id": document_id, "source_file": source_file,
             "chunk_index": c["metadata"]["chunk_index"], "text": c["text"], "embedding": e}
            for c, e in zip(chunks, embeddings or [])
        ]
        if not supabase_service.replace_chunks(user_id, course_id, source_file, rows):
            raise RuntimeError("Saving the notes to the database failed.")
        return len(rows)

    collection = _get_collection(user_id, course_id)
    collection.delete(where=_owned(user_id, source_file=source_file))
    if not chunks:
        return 0

    metadatas = [
        {**c["metadata"], "user_id": user_id, "course_id": course_id,
         "document_id": document_id, "source_file": source_file}
        for c in chunks
    ]
    collection.upsert(
        ids=[f"{document_id}_{m['chunk_index']}" for m in metadatas],
        documents=texts,
        embeddings=embeddings,
        metadatas=metadatas,
    )
    return len(chunks)


# all-MiniLM question→passage matches typically land at 0.55–0.75 cosine
# distance, so 0.8 keeps relevant passages. The best hit is always kept: the
# search is already scoped to this user's course, and grounding the TA in
# *something* from their notes beats letting it invent details.
MAX_DISTANCE = 0.8


def retrieve_context(user_id: str, course_id: str, query: str, top_k: int = 4) -> list[dict]:
    if supabase_service.use_supabase_for(user_id):
        hits = supabase_service.match_chunks(user_id, course_id, embed_texts([query])[0], top_k) or []
        return [
            {"text": h["text"], "source": h.get("source_file") or "unknown", "score": round(h["similarity"], 3)}
            for i, h in enumerate(hits)
            if (1 - h["similarity"]) < MAX_DISTANCE or i == 0
        ]

    collection = _get_collection(user_id, course_id)
    count = collection.count()
    if count == 0:
        return []

    query_embedding = embed_texts([query])[0]
    results = collection.query(
        query_embeddings=[query_embedding],
        n_results=min(top_k, count),
        where=_owned(user_id),
        include=["documents", "metadatas", "distances"],
    )

    filtered = []
    for i, (doc, meta, dist) in enumerate(zip(
        results["documents"][0],
        results["metadatas"][0],
        results["distances"][0],
    )):
        if dist < MAX_DISTANCE or i == 0:
            filtered.append({
                "text": doc,
                "source": meta.get("source_file", "unknown"),
                "score": round(1 - dist, 3),
            })

    return filtered


def _get_owned(user_id: str, course_id: str, **extra) -> tuple[list[dict], list[str]]:
    if supabase_service.use_supabase_for(user_id):
        rows = supabase_service.get_chunks(user_id, course_id, extra.get("source_file"))
        return ([{"source_file": r["source_file"], "chunk_index": r["chunk_index"]} for r in rows],
                [r["text"] for r in rows])
    collection = _get_collection(user_id, course_id)
    if collection.count() == 0:
        return [], []
    results = collection.get(where=_owned(user_id, **extra), include=["documents", "metadatas"])
    return results["metadatas"], results["documents"]


def list_documents(user_id: str, course_id: str) -> list[str]:
    """Unique source file names this user has indexed for a course."""
    metadatas, _ = _get_owned(user_id, course_id)
    return sorted({m.get("source_file", "") for m in metadatas} - {""})


def get_course_text(user_id: str, course_id: str) -> str:
    """
    Reassemble this user's indexed text for a course, document by document in
    chunk order. Chunks overlap by ~150 chars; the repeated text is harmless for extraction.
    """
    metadatas, documents = _get_owned(user_id, course_id)
    ordered = sorted(
        zip(metadatas, documents),
        key=lambda x: (x[0].get("source_file", ""), x[0].get("chunk_index", 0)),
    )
    return "\n".join(doc for _, doc in ordered)


def get_document_chunks(user_id: str, course_id: str, source_file: str) -> list[dict]:
    """All chunks of one of this user's uploaded files, in document order."""
    metadatas, documents = _get_owned(user_id, course_id, source_file=source_file)
    ordered = sorted(zip(metadatas, documents), key=lambda x: x[0].get("chunk_index", 0))
    return [{"text": doc, "source": source_file, "chunk_index": m.get("chunk_index", 0)} for m, doc in ordered]


def delete_course_index(user_id: str, course_id: str) -> bool:
    """Drop this user's whole index for a course. Returns False if there was none."""
    if supabase_service.use_supabase_for(user_id):
        return supabase_service.delete_chunks(user_id, course_id)
    try:
        _get_client().delete_collection(collection_name(user_id, course_id))
        return True
    except Exception:          # chromadb raises ValueError for a missing collection
        return False
