"""
POST /api/chat — SSE streaming Socratic TA response.

Streams tokens back as Server-Sent Events:
  data: {"type": "text",    "delta": "..."}
  data: {"type": "sources", "sources": [...]}
  data: {"type": "basis",   "basis": "notes" | "calendar" | "general" | "no_materials"}
  data: {"type": "done"}

Phase 2: Socratic Check-for-Understanding
  If the user's question touches a topic they have an *unresolved* error in,
  the TA pivots to address that error before answering the new question.

Everything the prompt is built from (documents, errors, calendar, retrieved
chunks) belongs to the verified caller only.
"""
from __future__ import annotations
import re
import json
from datetime import date, datetime
from fastapi import APIRouter, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from models.schemas import ChatRequest
from models.prompts import (
    BASE_SYSTEM_PROMPT, COURSE_CONTEXTS, SOCRATIC_PIVOT_BLOCK, get_course_name, get_course_context,
)
from services.rag_service import retrieve_context
from services.llm_service import stream_chat
from services.auth import User, current_user
from services import clock
from services import usage

router = APIRouter()


# ── Error helpers ──────────────────────────────────────────────────────────

def _load_unresolved(user: User, course_id: str) -> list[dict]:
    from routers.homework import load_errors_for_user
    return [
        e for e in load_errors_for_user(user, course_id)
        if e.get("status", "unresolved") == "unresolved"
    ]


def _build_error_context(unresolved: list[dict]) -> str:
    if not unresolved:
        return "No unresolved errors — great work so far!"
    lines = [
        f"- {e['topic']}/{e.get('subtopic','')}: {e.get('description','')} "
        f"(HW {e['homework_id']} #{e['problem']})"
        for e in unresolved
    ]
    return "\n".join(lines)


def _detect_overlap(message: str, unresolved: list[dict]) -> list[dict]:
    """
    Return errors whose topic keywords appear in the user's message.
    Minimum keyword length of 4 avoids false matches on short words.
    """
    msg_lower = message.lower()
    matched = []
    for err in unresolved:
        keywords = (
            err.get("topic", "").replace("_", " ").lower().split()
            + err.get("subtopic", "").replace("_", " ").lower().split()
        )
        if any(kw in msg_lower for kw in keywords if len(kw) >= 4):
            matched.append(err)
    return matched


def _build_schedule_context(user: User, course_id: str) -> str:
    """
    Dated events from the course calendar (syllabus + Smart Ingest + manual adds),
    so the TA answers "when is my midterm?" from the same data as the countdown.
    """
    from routers.calendar import user_calendar_events
    events = user_calendar_events(user, course_id)
    dated = sorted(
        (e for e in events if e.get("due_date") and e["due_date"] != "TBD"),
        key=lambda e: e["due_date"],
    )
    if not dated:
        return ""

    def fmt(e: dict) -> str:
        when = e["due_date"]
        if e.get("due_at"):
            try:
                when += " at " + datetime.fromisoformat(e["due_at"]).strftime("%I:%M %p").lstrip("0")
            except ValueError:
                pass
        extra = f", {e['weight']}% of grade" if e.get("weight") else ""
        desc  = e.get("description", "")
        desc  = f" — {desc}" if desc and desc != "Topics: " else ""
        return f"- {when}: {e['title']} ({e.get('type', '').lower()}{extra}){desc}"

    # Past and upcoming events go in separate, clearly labelled lists. Leaving
    # past events out entirely made the TA say the calendar was empty when asked
    # "when was my final essay?"; mixing them made small local models (llama3.2)
    # report a past exam as "next".
    today    = clock.today().isoformat()
    upcoming = [e for e in dated if e["due_date"] >= today]
    past     = [e for e in dated if e["due_date"] < today][-15:]      # the most recent ones

    out = (
        f"\n\nToday is {today}. This course's calendar is authoritative: use these exact "
        "dates and never invent dates. An event's title may differ from how the student "
        "names it (for example a 'final essay' may be listed as a take-home final)."
    )
    if upcoming:
        out += "\nUPCOMING (on or after today):\n" + "\n".join(fmt(e) for e in upcoming[:20])
    else:
        out += "\nUPCOMING: nothing on or after today."
    if past:
        out += (
            "\nALREADY PAST (before today; never describe these as upcoming or next):\n"
            + "\n".join(fmt(e) for e in past)
        )
    return out


# ── Uploaded-document awareness ────────────────────────────────────────────

_DOC_TYPE_LABELS = {"homework": "homework", "syllabus": "syllabus", "lecture_notes": "lecture notes",
                    "practice_exam": "practice exam", "worksheet": "worksheet"}

# Questions about the student's own uploads ("what was my last homework about?")
_HOMEWORK_Q = re.compile(r"\b(home ?work|hw ?\d*|problem ?set|pset|assignment)s?\b", re.IGNORECASE)
_UPLOAD_Q   = re.compile(r"\b(upload(ed)?|my (latest|recent|last|newest)|most recent|the (file|pdf|document))\b", re.IGNORECASE)


def _local_date(iso_ts: str) -> str:
    """Stored timestamps are UTC; show the student's local calendar date."""
    try:
        return datetime.fromisoformat(iso_ts).astimezone().date().isoformat()
    except ValueError:
        return iso_ts[:10]


def _course_documents(user: User, course_id: str) -> list[dict]:
    """The caller's uploaded documents for this course, newest first (one entry per file)."""
    from routers.documents import list_user_documents
    docs: dict[str, dict] = {}
    for d in sorted(list_user_documents(user, course_id), key=lambda d: d.get("uploaded_at", "")):
        docs[d["file_name"]] = d              # later uploads of the same file win
    return sorted(docs.values(), key=lambda d: d.get("uploaded_at", ""), reverse=True)


def _build_documents_context(docs: list[dict]) -> str:
    if not docs:
        return ""
    lines = []
    for i, d in enumerate(docs[:10]):
        kind = _DOC_TYPE_LABELS.get(d.get("document_type", ""), d.get("document_type", "document"))
        when = _local_date(d.get("uploaded_at", ""))
        newest = " — MOST RECENT upload" if i == 0 else ""
        lines.append(f"- {d['file_name']} ({kind}, uploaded {when}){newest}")
    return (
        "\n\nDocuments the student has uploaded for this course "
        "(you can see excerpts of them below):\n" + "\n".join(lines)
        + "\nWhen describing an uploaded document, stick to what the excerpts actually show — "
        "name the specific problems/methods that appear in them, and never invent grades, "
        "feedback, or problems that aren't in the excerpts."
    )


def _document_focus_chunks(user_id: str, course_id: str, message: str, docs: list[dict]) -> list[dict]:
    """
    For questions about the student's homework/uploads, pick the newest matching
    file and return excerpts spread across it (similarity search alone misses
    meta-questions like "what was my most recent homework about?").
    """
    if not docs or not (_HOMEWORK_Q.search(message) or _UPLOAD_Q.search(message)):
        return []
    target = docs[0]
    if _HOMEWORK_Q.search(message):
        target = next((d for d in docs if d.get("document_type") == "homework"), target)

    from services.rag_service import get_document_chunks
    chunks = get_document_chunks(user_id, course_id, target["file_name"])
    if not chunks:
        return []
    kind  = _DOC_TYPE_LABELS.get(target.get("document_type", ""), "document")
    label = f"{target['file_name']} — the student's {kind}, uploaded {_local_date(target.get('uploaded_at', ''))}"
    out: list[dict] = []

    # Outline of every problem heading, so a summary covers the whole assignment
    # (a few sampled excerpts alone leave the model guessing about the rest)
    outline = _problem_outline("\n".join(c["text"] for c in chunks))
    if outline:
        out.append({"text": "Problems in this document:\n" + outline, "source": target["file_name"],
                    "label": f"{label} — outline", "score": 1.0})

    # Title/header chunk + evenly spread excerpts for detail
    n = len(chunks)
    picks = sorted({0, n // 3, (2 * n) // 3})
    out += [{"text": chunks[i]["text"], "source": target["file_name"], "label": label, "score": 1.0} for i in picks]
    return out


_PROBLEM_HEAD = re.compile(
    r"^\s*(?:(?:problem|question|exercise)\s*\d+\b|\d+\.\s*\(\s*\d+\s*(?:pts?|points?)\s*\))",
    re.IGNORECASE,
)


def _problem_outline(text: str) -> str:
    """'1. (12 points) Let f be…' style headings with a little following context."""
    lines, seen, out = text.splitlines(), set(), []
    for i, line in enumerate(lines):
        if _PROBLEM_HEAD.match(line):
            head = re.sub(r"\s+", " ", " ".join(lines[i:i + 2])).strip()[:220]
            key = head[:40]
            if key not in seen:          # chunk overlap repeats headings
                seen.add(key)
                out.append(f"- {head}")
    return "\n".join(out[:12])


# ── Questions we can't answer honestly without course materials ───────────

# Words that are about a course in themselves ("what's on the syllabus?") ...
_COURSE_ONLY_Q = re.compile(
    r"\b(syllabus|curriculum|grading|grade breakdown|professor|instructor)\b", re.IGNORECASE,
)
# ... and words that are about the course only when the course is named:
# "What are the main topics of HIUS 146?", "what is this class about?"
_COURSE_FACTS_Q = re.compile(
    r"\b(topics?|covers?|covered|about|readings?|textbooks?|learn|lectures?|units?|modules?|weeks?)\b",
    re.IGNORECASE,
)
_GENERIC_COURSE_REF = re.compile(r"\b(this|the|my|our)\s+(course|class)\b", re.IGNORECASE)


def _asks_about_course(message: str, course_id: str, course_name: str) -> bool:
    """True when the question is about this course itself rather than a concept."""
    if _COURSE_ONLY_Q.search(message):
        return True
    text = re.sub(r"[\s_-]+", " ", message.lower())
    code = course_name.split("—")[0].strip().lower()
    names_course = bool(
        _GENERIC_COURSE_REF.search(message)
        or (code and code in text)
        or course_id.replace("_", " ").lower() in text
        or course_id.replace("_", "").lower() in text.replace(" ", "")
    )
    return names_course and bool(_COURSE_FACTS_Q.search(message))


def no_materials_reply(course_name: str) -> str:
    code = course_name.split("—")[0].strip()
    return (
        f"I don't have any materials for {code} yet, so I can't tell you what it covers "
        "without guessing. Upload the syllabus or your notes on the Upload page and I'll "
        "answer from them.\n\nIn the meantime, I'm happy to work through a specific concept "
        "or problem with you."
    )


# ── What an answer is based on (shown under it in the chat) ───────────────

# Questions the course calendar can answer: dates, deadlines, exams.
_SCHEDULE_Q = re.compile(
    r"\b(when|due|deadlines?|dates?|exams?|midterms?|finals?|quiz(zes)?|essays?|assignments?|"
    r"schedule|calendar|week|today|tomorrow|next|upcoming|past|turn(ed)? in|submit)\b",
    re.IGNORECASE,
)


def answer_basis(rag_chunks: list[dict], has_schedule: bool, message: str) -> str:
    """
    "notes"    — excerpts from the student's uploads were in the prompt (sources are listed)
    "calendar" — no notes matched, but it's a date question and the course calendar was in the prompt
    "general"  — neither; the answer is general background
    """
    if rag_chunks:
        return "notes"
    if has_schedule and _SCHEDULE_Q.search(message):
        return "calendar"
    return "general"


# ── Prompt assembly + streaming ────────────────────────────────────────────

def _prepare_chat(request: ChatRequest, user: User) -> tuple[str, list[dict], list[dict], str | None, str]:
    """
    Build the system prompt before any bytes are streamed, so storage or auth
    problems surface as proper HTTP errors instead of a truncated stream.
    Returns (system_prompt, messages, rag_chunks, fixed_reply, basis). `fixed_reply` is
    set when the question is about the course itself and nothing is known about
    it: small local models invent a syllabus there whatever the prompt says, so
    the model isn't asked at all.
    """
    course_id = request.course_id

    # 1. Retrieve RAG context — plus whole-document excerpts when the question is
    #    about the student's own homework / uploads
    docs        = _course_documents(user, course_id)
    focus       = _document_focus_chunks(user.id, course_id, request.message, docs)
    rag_chunks  = focus + [
        c for c in retrieve_context(user.id, course_id, request.message, top_k=4 if not focus else 2)
        if not any(f["text"] == c["text"] for f in focus)
    ]
    rag_context = (
        "\n\n---\n".join(
            f"[From {c.get('label') or c['source']}, relevance {c['score']}]\n{c['text']}"
            for c in rag_chunks
        )
        if rag_chunks
        else "NONE. None of the student's uploaded materials matched this question, so do not "
             "present anything as coming from their course materials."
    )

    course_name = get_course_name(course_id, user.id)
    knows_course = bool(rag_chunks) or bool(docs) or course_id in COURSE_CONTEXTS
    if not knows_course and _asks_about_course(request.message, course_id, course_name):
        return "", [], [], no_materials_reply(course_name), "no_materials"

    # 2. Check for Socratic pivot opportunity
    unresolved    = _load_unresolved(user, course_id)
    overlapping   = _detect_overlap(request.message, unresolved)
    error_context = _build_error_context(unresolved)

    pivot_block = ""
    if overlapping:
        pivot_lines = "\n".join(
            f"  • {e['topic'].replace('_',' ')} — \"{e.get('description','')}\" "
            f"(HW {e['homework_id']} #{e['problem']})"
            for e in overlapping[:2]   # surface at most 2
        )
        pivot_block = SOCRATIC_PIVOT_BLOCK.format(pivot_errors=pivot_lines)

    # 3. Build system prompt (works for any course_id, including user-added ones)
    schedule = _build_schedule_context(user, course_id)
    system = BASE_SYSTEM_PROMPT.format(
        course_name    = course_name,
        course_context = get_course_context(course_id, user.id)
                         + schedule
                         + _build_documents_context(docs),
        rag_context    = rag_context,
        error_context  = error_context,
        pivot_block    = pivot_block,
    )

    # 4. Build message list
    messages = [{"role": m.role, "content": m.content} for m in request.conversation_history]
    messages.append({"role": "user", "content": request.message})
    return system, messages, rag_chunks, None, answer_basis(rag_chunks, bool(schedule), request.message)


async def _event_generator(system: str, messages: list[dict], rag_chunks: list[dict],
                           fixed_reply: str | None = None, basis: str = "general"):
    if fixed_reply is not None:
        yield f"data: {json.dumps({'type': 'text', 'delta': fixed_reply})}\n\n"
        yield f"data: {json.dumps({'type': 'basis', 'basis': basis})}\n\n"
        yield 'data: {"type": "done"}\n\n'
        return

    # 5. Stream tokens
    for text in stream_chat(system, messages):
        if text:
            yield f"data: {json.dumps({'type': 'text', 'delta': text})}\n\n"

    # 6. Source citations
    if rag_chunks:
        sources = [
            {"file": c["source"], "score": c["score"], "preview": c["text"][:100]}
            for c in rag_chunks
        ]
        yield f"data: {json.dumps({'type': 'sources', 'sources': sources})}\n\n"

    yield f"data: {json.dumps({'type': 'basis', 'basis': basis})}\n\n"
    yield 'data: {"type": "done"}\n\n'


@router.post("/chat")
async def chat_endpoint(request: ChatRequest, user: User = Depends(current_user)):
    usage.check(user, "question")
    usage.record(user, "question")
    # Embedding the query and reading storage block, so run them off the event loop
    system, messages, rag_chunks, fixed_reply, basis = await run_in_threadpool(_prepare_chat, request, user)
    return StreamingResponse(
        _event_generator(system, messages, rag_chunks, fixed_reply, basis),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
