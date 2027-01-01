"""
LLM service: one place that talks to the language model.

Two providers, picked with LLM_PROVIDER:

* "ollama" (default): a local model through Ollama, for running on a laptop.
  Ollama must be running (https://ollama.com); MODEL_ID picks the model
  (default llama3.2).
* "anthropic": Claude through the Anthropic API, for the hosted version.
  Needs ANTHROPIC_API_KEY; ANTHROPIC_MODEL picks the model (default
  claude-haiku-5-5).

Everything else in the app calls only stream_chat() and _call(), so it never
needs to know which provider is in use.
"""
from __future__ import annotations
import logging
import os
import re
import json
from typing import Iterator

log = logging.getLogger(__name__)

# Shown instead of an answer when the hosted model can't respond
UNAVAILABLE_REPLY = "Sorry, I couldn't answer that right now. Please try again in a minute."
DECLINED_REPLY = "Sorry, I can't help with that one. Try asking about your course material."


def provider() -> str:
    return os.getenv("LLM_PROVIDER", "ollama").strip().lower() or "ollama"


def _model() -> str:
    return os.getenv("MODEL_ID", "llama3.2")


def _anthropic_model() -> str:
    return os.getenv("ANTHROPIC_MODEL", "claude-haiku-5-5")


_anthropic_client = None


def _anthropic():
    """The Anthropic client, created on first use. Reads ANTHROPIC_API_KEY from the environment."""
    global _anthropic_client
    if _anthropic_client is None:
        import anthropic
        _anthropic_client = anthropic.Anthropic()
    return _anthropic_client


# Replies stay short: the TA asks guiding questions, and short answers cap the cost
CHAT_MAX_TOKENS = 2048
CALL_MAX_TOKENS = 4096


# ── Streaming ──────────────────────────────────────────────────────────────

def stream_chat(
    system_prompt: str,
    messages: list[dict],
    max_tokens: int | None = None,
) -> Iterator[str]:
    """Streaming chat for the Socratic TA endpoint. Yields pieces of the reply as text."""
    if provider() == "anthropic":
        yield from _stream_anthropic(system_prompt, messages, max_tokens or CHAT_MAX_TOKENS)
        return
    import ollama
    full_messages = [{"role": "system", "content": system_prompt}] + messages
    for chunk in ollama.chat(model=_model(), messages=full_messages, stream=True):
        text = chunk["message"]["content"]
        if text:
            yield text


def _stream_anthropic(system_prompt: str, messages: list[dict], max_tokens: int) -> Iterator[str]:
    import anthropic
    sent_any = False
    try:
        with _anthropic().messages.stream(
            model=_anthropic_model(),
            max_tokens=max_tokens,
            output_config={"effort": "low"},     # chat replies are short; low effort keeps them fast and cheap
            system=system_prompt,
            messages=messages,
        ) as stream:
            for text in stream.text_stream:
                sent_any = True
                yield text
            final = stream.get_final_message()
        if final.stop_reason == "refusal" and not sent_any:
            yield DECLINED_REPLY
    except anthropic.APIError as e:
        # Covers rate limits, overload, a bad key and network errors. The SDK has
        # already retried the retryable ones, so tell the student instead of crashing.
        log.error("Anthropic chat request failed: %s", type(e).__name__)
        yield ("\n\n" if sent_any else "") + UNAVAILABLE_REPLY


# ── Helpers ────────────────────────────────────────────────────────────────

def _call(prompt: str) -> str:
    """Single non-streaming model call, returns the reply text."""
    if provider() == "anthropic":
        response = _anthropic().messages.create(
            model=_anthropic_model(),
            max_tokens=CALL_MAX_TOKENS,
            output_config={"effort": "low"},
            messages=[{"role": "user", "content": prompt}],
        )
        if response.stop_reason == "refusal":
            return ""
        return "".join(b.text for b in response.content if b.type == "text").strip()

    import ollama
    response = ollama.chat(
        model=_model(),
        messages=[{"role": "user", "content": prompt}],
        stream=False,
    )
    # Subscript access works on both ollama<0.4 (plain dict) and >=0.4 (ChatResponse)
    return response["message"]["content"].strip()


def _extract_label(text: str, label: str) -> str:
    """Extract a labelled line value: 'LABEL: <content>'."""
    pattern = rf"(?i){re.escape(label)}\s*:\s*(.+?)(?=\n[A-Z_]+:|$)"
    m = re.search(pattern, text, re.DOTALL)
    return m.group(1).strip().replace("\n", " ") if m else ""


def _extract_all_labels(text: str, label: str) -> list[str]:
    """Extract all lines matching 'LABEL: <content>'."""
    pattern = rf"(?i){re.escape(label)}\s*:\s*(.+)"
    return [m.group(1).strip() for m in re.finditer(pattern, text)]


# ── Deep-Dive Recovery Plan ────────────────────────────────────────────────

def generate_deep_dive(
    topic: str,
    subtopic: str,
    description: str,
    rag_context: str,
) -> dict:
    """
    Returns { refresher, simplified_problem, pdf_pointer }.
    Uses a labelled-line format for reliable extraction from llama3.2.
    """
    context_section = (
        f"Relevant course material:\n{rag_context}"
        if rag_context
        else "No indexed PDFs available — use general course knowledge."
    )

    prompt = f"""You are a UCSD TA. A student made this mistake:

Topic: {topic}
Subtopic: {subtopic or "N/A"}
Mistake: {description or "No description provided"}

{context_section}

Write a short recovery plan using EXACTLY this format:

REFRESHER: <2 sentences explaining the core concept the student misunderstood>
SIMPLIFIED_PROBLEM: <one simpler practice question with a brief hint>
PDF_POINTER: <the specific lecture topic or textbook section to revisit, and why>

Only output the three labelled lines — nothing else."""

    raw = _call(prompt)

    return {
        "refresher": _extract_label(raw, "REFRESHER")
            or f"Review the definition and properties of {topic} in your lecture notes.",
        "simplified_problem": _extract_label(raw, "SIMPLIFIED_PROBLEM")
            or f"Try a basic {topic} example with concrete numbers before generalising.",
        "pdf_pointer": _extract_label(raw, "PDF_POINTER")
            or f"Search your indexed PDFs for '{topic}' and study the worked examples.",
    }


# ── Daily Triton Briefing ──────────────────────────────────────────────────

def generate_briefing(
    course_name: str,
    stale_topics: list[str],
    next_exam_title: str | None,
    days_until_exam: int | None,
) -> str:
    """
    Generate a 1-sentence personalised welcome greeting.
    """
    topics_str = ", ".join(stale_topics) if stale_topics else "none"
    exam_hint = (
        f"Their next exam is {next_exam_title} in {days_until_exam} days."
        if next_exam_title and days_until_exam is not None
        else ""
    )

    prompt = f"""You are a friendly UCSD TA. Write ONE welcoming sentence to greet a student returning to study.

Course: {course_name}
Unresolved topics they need to review: {topics_str}
{exam_hint}

Rules:
- Exactly one sentence.
- Be warm and specific — mention one topic or the exam if relevant.
- End with a question that invites them to start studying.
- No filler like "Welcome back!" at the start — be direct and human.

GREETING: <your one sentence>"""

    try:
        raw = _call(prompt)
    except Exception as exc:           # the greeting is optional; never fail the page over it
        log.warning("Briefing generation failed: %s", type(exc).__name__)
        raw = ""
    greeting = _extract_label(raw, "GREETING")

    # Fallback if label not found
    if not greeting:
        greeting = raw.split("\n")[0].strip()

    if not greeting:
        topic = stale_topics[0] if stale_topics else "your coursework"
        greeting = (
            f"You have {len(stale_topics)} unresolved topic(s) in {course_name} — "
            f"want to start with {topic}?"
        )

    return greeting


# ── Universal Calendar Event Extraction ────────────────────────────────────

_DOW_MAP = {
    "sun": 6, "sunday": 6,
    "mon": 0, "monday": 0,
    "tue": 1, "tuesday": 1,
    "wed": 2, "wednesday": 2,
    "thu": 3, "thursday": 3,
    "fri": 4, "friday": 4,
    "sat": 5, "saturday": 5,
}

_MONTH_MAP = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}

def _year_for(month: int, day: int) -> int:
    """
    Year for a date written without one ("Jan 12", "4/24"): the year that puts
    it closest to today. On Jan 1, 2027, "Jan 12" is 2027 and "Nov 3" is 2026.
    (It used to be fixed at 2026, so a Winter 2027 syllabus landed a year early.)
    """
    from datetime import date as _date
    from services import clock
    today = clock.today()
    candidates = []
    for y in (today.year - 1, today.year, today.year + 1):
        try:
            candidates.append((abs((_date(y, month, day) - today).days), y))
        except ValueError:          # Feb 29 in a non-leap year, or not a real date
            continue
    return min(candidates)[1] if candidates else today.year

# Keywords that mark a line as high-priority for extraction
_EXAM_KEYWORDS = ("midterm", "final", "exam", "test", "quiz")

# CSS-like line detector — skip these during cleaning
_CSS_LINE_RE = re.compile(
    r"^\s*[\w\s.#*:,\-\[\]'\"=^~>+()]+\s*\{"  # CSS selector + opening brace
    r"|^\s*[\w-]+\s*:\s*.+;\s*$"               # property: value;
    r"|^\s*@(media|import|charset|keyframes)",  # @-rules
    re.IGNORECASE,
)


def _clean_text(text: str) -> str:
    """
    Pre-process raw scraped/pasted text before it hits the LLM.

    Removes:
      - HTML tags  (<span class="...">)
      - HTML entities  (&amp; → &)
      - CSS blocks  { color: red; }  and CSS rule lines
      - Duplicate "Office Hours" lines (keep the first occurrence only)

    Keeps:
      - All lines with actual content (assignments, dates, headings, etc.)
    """
    import html as _html

    # 1. Unescape HTML entities
    text = _html.unescape(text)
    # 2. Strip HTML tags
    text = re.sub(r"<[^>]+>", " ", text)
    # 3. Remove inline CSS blocks  { … }
    text = re.sub(r"\{[^}]*\}", " ", text)
    # 4. Collapse multiple spaces/tabs on a single line
    text = re.sub(r"[ \t]{2,}", " ", text)

    lines = text.splitlines()
    clean: list[str] = []
    oh_count = 0

    for line in lines:
        s = line.strip()
        if not s:
            continue
        # Skip lines that look like CSS rules
        if _CSS_LINE_RE.search(s):
            continue
        # Deduplicate office-hours lines — keep the first instance
        if re.search(r"office\s+hours?", s, re.IGNORECASE):
            oh_count += 1
            if oh_count > 1:
                continue
        clean.append(s)

    cleaned = "\n".join(clean)
    original_len = len(text)
    print(
        f"[Triton Clean] {original_len:,} chars → {len(cleaned):,} chars "
        f"({100*(original_len-len(cleaned))//max(original_len,1)}% removed, "
        f"{oh_count} office-hours lines deduped)"
    )
    return cleaned


def _normalise_date(raw: str) -> str:
    """
    Convert any common date representation to ISO-8601 YYYY-MM-DD.
    When the year is absent, uses the one closest to today (_year_for).

    Handles:
      (examples as seen during 2026)
      • 4/24           →  2026-04-24
      • 4/24/26        →  2026-04-24
      • April 24       →  2026-04-24
      • Apr 24, 2026   →  2026-04-24
      • 24 April       →  2026-04-24
      • 2026-04-24     →  2026-04-24  (pass-through)
      • "TBD" / junk   →  "TBD"
    """
    from datetime import date as _date

    raw = raw.strip()
    if not raw or raw.upper() in ("TBD", "N/A", "NONE", "?"):
        return "TBD"

    # ── Strip leading day-of-week name (e.g. "Friday 4/24" → "4/24") ──
    raw = re.sub(
        r"^(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?"
        r"|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)[,.]?\s+",
        "",
        raw,
        flags=re.IGNORECASE,
    )
    # ── Strip trailing parenthetical  (e.g. "4/24 (during lecture)" → "4/24")
    raw = re.sub(r"\s*\([^)]*\)\s*$", "", raw).strip()

    # ── Already ISO ────────────────────────────────────────────────────
    if re.match(r"^\d{4}-\d{2}-\d{2}$", raw):
        return raw

    # ── M/D  or  M/D/YY  or  M/D/YYYY ────────────────────────────────
    m = re.match(r"^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$", raw)
    if m:
        month, day = int(m.group(1)), int(m.group(2))
        yr = m.group(3)
        year = (int(yr) + 2000 if yr and int(yr) < 100 else int(yr)) if yr else _year_for(month, day)
        try:
            return _date(year, month, day).isoformat()
        except ValueError:
            return "TBD"

    # ── Month Day[,] [Year]  (April 24 / Apr 24 / April 24, 2026) ─────
    m = re.match(
        r"^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?[,\s]*(\d{4})?$",
        raw,
    )
    if m:
        mo = _MONTH_MAP.get(m.group(1).lower())
        if mo:
            try:
                return _date(int(m.group(3) or _year_for(mo, int(m.group(2)))), mo, int(m.group(2))).isoformat()
            except ValueError:
                return "TBD"

    # ── Day Month [Year]  (24 April / 24 Apr 2026) ─────────────────────
    m = re.match(
        r"^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)(?:\s+(\d{4}))?$",
        raw,
    )
    if m:
        mo = _MONTH_MAP.get(m.group(2).lower())
        if mo:
            try:
                return _date(int(m.group(3) or _year_for(mo, int(m.group(1)))), mo, int(m.group(1))).isoformat()
            except ValueError:
                return "TBD"

    return "TBD"


def _correct_date_to_dow(date_str: str, target_dow: int) -> str:
    """
    If `date_str` does not fall on `target_dow` (0=Mon … 6=Sun),
    slide to the nearest date (within ±3 days) that does.
    Returns the corrected ISO-8601 string, or the original if no match found.
    """
    from datetime import date, timedelta
    try:
        d = date.fromisoformat(date_str)
    except ValueError:
        return date_str

    actual_dow = d.weekday()    # 0=Mon … 6=Sun
    if actual_dow == target_dow:
        return date_str         # already correct

    # Search ±3 days, prefer forward
    for delta in [1, -1, 2, -2, 3, -3]:
        candidate = d + timedelta(days=delta)
        if candidate.weekday() == target_dow:
            return candidate.isoformat()

    return date_str             # give up, keep original


# Matches one date token, optionally preceded by a day-of-week name,
# optionally followed by a parenthetical note like "(8-11am)"
_DATE_TOKEN_RE = re.compile(
    r"(?:(?:Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?"
    r"|Fri(?:day)?|Sat(?:urday)?|Sun(?:day)?)\s+)?"
    r"(?:"
    r"\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?"                   # M/D or M/D/YY
    r"|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"  # Month name …
    r"[a-z]*\.?\s+\d{1,2}(?:,?\s*\d{4})?"                   # … followed by day
    r")"
    r"(?:\s*\([^)]*\))?",                                    # optional (note)
    re.IGNORECASE,
)

# Matches "... scheduled for <date-list>." across line breaks (re.DOTALL).
# Group 1 = full context (used to detect "final"); Group 2 = date-list chunk.
_SCHEDULED_FOR_RE = re.compile(
    r"((?:exams?|midterms?|finals?).{0,120}?"
    r"(?:scheduled\s+for|are\s+on|will\s+be\s+on|held\s+on))\s+"
    r"(.{10,400}?)"           # date list — up to 400 chars, lazy
    r"(?=\.\s|\.\n|\n\n|$)",  # stop at sentence-end or paragraph break
    re.IGNORECASE | re.DOTALL,
)


def _expand_inline_dates(text: str) -> str:
    """
    Detect "scheduled for Date1, Date2, Date3" patterns anywhere in the text
    — including across line breaks — and inject individual labeled lines at
    the top so the LLM and fuzzy scanner see one event per line.

    Example (the Canvas page wraps after the first date):
        "... scheduled for Friday 4/24 (during lecture time),
         Friday 5/15 (during lecture time), and Saturday 6/6 (8-11am)."

    Injected:
        EXAM DATE: Midterm 1 on Friday 4/24 (during lecture time)
        EXAM DATE: Midterm 2 on Friday 5/15 (during lecture time)
        EXAM DATE: Final Exam on Saturday 6/6 (8-11am)
    """
    injected: list[str] = []

    # Search the FULL text (not line-by-line) so wrapped sentences are handled
    for m in _SCHEDULED_FOR_RE.finditer(text):
        ctx        = m.group(1).lower()   # context before "scheduled for"
        date_chunk = m.group(2)

        tokens = [t.strip() for t in _DATE_TOKEN_RE.findall(date_chunk) if t.strip()]
        if len(tokens) < 1:
            continue

        has_final = "final" in ctx
        n = len(tokens)

        for i, tok in enumerate(tokens):
            if i == n - 1 and has_final:
                label = "Final Exam"
            else:
                label = f"Midterm {i + 1}"
            injected.append(f"EXAM DATE: {label} on {tok}")

    if injected:
        block = "\n".join(injected)
        print(
            f"[Triton Expand] Injected {len(injected)} expanded exam lines:\n"
            + "\n".join(f"  {ln}" for ln in injected)
        )
        return block + "\n\n" + text

    print("[Triton Expand] No 'scheduled for' pattern found — text passed through unchanged")
    return text


# Like _DATE_TOKEN_RE, but also captures the weekday (allowing "Tuesday, Nov 24")
# and ISO dates, so extracted events can be checked against the source text.
_SOURCE_DATE_RE = re.compile(
    r"(?:(?P<dow>Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\.?,?\s+)?"
    r"(?P<date>"
    r"\d{4}-\d{2}-\d{2}"
    r"|\d{1,2}/\d{1,2}(?:/\d{2,4})?"
    r"|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2}(?!\d)(?:st|nd|rd|th)?(?:,?\s*\d{4})?"
    r")",
    re.IGNORECASE,
)


def _source_dates(text: str) -> dict[str, str | None]:
    """
    Map every ISO date literally present in the source text → the weekday the
    text states next to it ("mon".."sun"), or None if no weekday is given.
    """
    found: dict[str, str | None] = {}
    for m in _SOURCE_DATE_RE.finditer(text):
        raw = re.sub(r"(?<=\d)(st|nd|rd|th)\b", "", m.group("date"), flags=re.IGNORECASE)
        raw = raw.replace(".", "")
        iso = _normalise_date(raw)
        if iso == "TBD":
            continue
        dow = m.group("dow").lower()[:3] if m.group("dow") else None
        if dow or iso not in found:
            found[iso] = dow
    return found


# Characters of source text per LLM call. Ollama runs llama3.2 with a 4096-token
# context; ~3500 chars of text plus the prompt and output fits comfortably.
# Anything longer is silently truncated by Ollama, losing later dates (finals!).
_WINDOW_CHARS  = 3500
_WINDOW_CARRY  = 300

_SPLIT_DAY_RE = re.compile(
    r"\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s+)(\d) (\d)\b"
)


def _repair_pdf_dates(text: str) -> str:
    """PDF extraction sometimes splits day numbers: "November 2 0" → "November 20"."""
    def join(m: re.Match) -> str:
        day = int(m.group(2) + m.group(3))
        return f"{m.group(1)}{day}" if 10 <= day <= 31 else m.group(0)
    return _SPLIT_DAY_RE.sub(join, text)


def _split_windows(text: str) -> list[str]:
    """Split text into ~_WINDOW_CHARS pieces on line/sentence boundaries, with a small overlap."""
    pieces: list[str] = []
    for line in text.splitlines():
        if len(line) <= _WINDOW_CHARS:
            pieces.append(line)
        else:   # one huge paragraph (common in pasted Canvas text / PDFs)
            pieces.extend(re.split(r"(?<=[.;!?])\s+", line))
    windows, cur = [], ""
    for piece in pieces:
        if cur and len(cur) + len(piece) + 1 > _WINDOW_CHARS:
            windows.append(cur)
            cur = cur[-_WINDOW_CARRY:]   # overlap so an event split across windows survives
        cur = f"{cur}\n{piece}" if cur else piece
    if cur.strip():
        windows.append(cur)
    return windows


def _date_focused_text(text: str) -> str:
    """
    For long documents keep only lines near a date (±1 line of context), minus
    repeated lines from chunk overlap. A 20-page syllabus is mostly policy text
    with no dates — sending it just slows the LLM down and invites made-up dates.
    """
    lines = text.splitlines()
    keep: set[int] = set()
    for i, line in enumerate(lines):
        if _SOURCE_DATE_RE.search(line):
            keep.update((i - 1, i, i + 1))
    out, seen = [], set()
    for i in sorted(k for k in keep if 0 <= k < len(lines)):
        norm = re.sub(r"\s+", " ", lines[i]).strip()
        if len(norm) > 15 and norm in seen:
            continue
        seen.add(norm)
        out.append(lines[i])
    return "\n".join(out)


def _event_key(ev: dict) -> tuple:
    """Dedup key tolerant of PDF spacing ("Take -home" vs "Take-Home") and trailing notes."""
    title = re.sub(r"\s*\([^)]*\)\s*$", "", ev["title"]).lower()
    return (re.sub(r"[^a-z0-9]", "", title), ev["due_date"])


def _date_contexts(text: str) -> dict[str, str]:
    """Map each ISO date in the text → the lines around its mentions (±1 line)."""
    lines = text.splitlines()
    ctx: dict[str, str] = {}
    for i, line in enumerate(lines):
        for m in _SOURCE_DATE_RE.finditer(line):
            raw = re.sub(r"(?<=\d)(st|nd|rd|th)\b", "", m.group("date"), flags=re.IGNORECASE).replace(".", "")
            iso = _normalise_date(raw)
            if iso != "TBD":
                ctx[iso] = ctx.get(iso, "") + " " + " ".join(lines[max(0, i - 1): i + 2])
    return ctx


def extract_calendar_events(text: str, course_id: str) -> list[dict]:
    """
    Extract events from text of any length: long documents are reduced to their
    date-bearing lines, then run through the LLM in windows that fit its context.
    """
    text = _repair_pdf_dates(text)
    if len(text) > _WINDOW_CHARS:
        focused = _date_focused_text(text)
        print(f"[Triton Ingest] Long document: {len(text)} chars → {len(focused)} date-bearing chars")
        text = focused or text
    windows = _split_windows(text) if len(text) > _WINDOW_CHARS else [text]

    merged: dict[tuple, dict] = {}
    for w in windows:
        for ev in _extract_calendar_window(w, course_id):
            key = _event_key(ev)
            if key not in merged or (ev.get("weight") and not merged[key].get("weight")):
                merged[key] = ev
    return list(merged.values())


def _extract_calendar_window(text: str, course_id: str) -> list[dict]:
    """
    Universal Ingestor — extract structured academic events from ANY text.

    Improvements vs. v1:
      • _normalise_date() converts M/D, Month Day, etc. → ISO-8601 (missing year = the one closest to today)
      • High-priority lines (Midterm / Final / Exam) are surfaced separately in
        the prompt so the LLM cannot ignore them
      • Events with an unresolvable date are returned as is_draft=True instead
        of being silently dropped
      • Full raw LLM response is printed to stdout for debugging
      • DOW cross-verification still runs for all confirmed dates
    """
    import logging
    log = logging.getLogger(__name__)

    # ── Pre-process: clean → expand inline dates → truncate ──────────────────
    text = _clean_text(text)
    text = _expand_inline_dates(text)   # "scheduled for A, B, C" → 3 labeled lines
    truncated = text[:6000]
    course_label = course_id.replace("_", " ").upper()

    # ── Surface exam-keyword lines to the LLM explicitly ────────────────────
    priority_lines = [
        ln.strip()
        for ln in text.splitlines()
        if any(kw in ln.lower() for kw in _EXAM_KEYWORDS) and ln.strip()
    ]
    priority_block = ""
    if priority_lines:
        priority_block = (
            "\nHIGH-PRIORITY LINES — you MUST attempt to extract an event "
            "from every line below, even if the date format is unusual:\n"
            + "\n".join(f"  >> {ln}" for ln in priority_lines[:25])
            + "\n"
        )

    from services import clock
    today = clock.today()
    prompt = f"""You are extracting ALL academic deadlines and events from a course document for {course_label}.

TODAY IS {today.isoformat()} ({today.strftime("%A")}). A date written without a year is the one
closest to today: e.g. on 2027-01-01, "Jan 12" means 2027-01-12 and "Nov 3" means 2026-11-03.
{priority_block}
FULL DOCUMENT TEXT:
{truncated}

RULES (follow every one strictly):
1. Extract every entry with a concrete action: "due", "submit by", "exam on", "quiz on", etc.
2. Bare topic mentions with no action ("we cover integration March 5") are NOT deadlines — skip.
3. Weight = percentage of final grade if stated (e.g. "worth 20%" → 20). Use 0 if not stated.
4. DATES — output in YYYY-MM-DD. If the text gives no year, use the year closest to today (see above).
   Accept any of these input formats and convert them:
     M/D        (4/24)
     Month Day  (April 24)
     ISO        (2026-04-24 → pass through unchanged)
   Use "TBD" ONLY if absolutely no date information exists at all.
5. MULTIPLE DATES IN ONE SENTENCE: A single sentence may contain multiple dates.
   Output one CALEVENT line PER DATE — do NOT merge them.
   Example: "exams on Friday 4/24, Friday 5/15, and Saturday 6/6" → THREE separate CALEVENT lines.
   If labels like "EXAM DATE: Midterm 1 on ..." appear above, use those as your titles.
6. DAY-OF-WEEK (CRITICAL):
   - If the text explicitly names a weekday (e.g. "Friday April 24" or "Thursday, 4/24"),
     put that weekday abbreviation in the DOW field.
   - The named weekday is GROUND TRUTH. If your numeric date does not land on that weekday,
     ADJUST the numeric date until it matches — do not keep a wrong date just because it
     matches the number in the text.
   - Example: "Friday April 24" → if April 24 is not a Friday, use the nearest Friday
     (e.g. April 24 2026 is a Friday, so "Friday April 24" in 2026 → 2026-04-24 | Fri).
   - Use "NONE" if no weekday name appears in the source text.
7. NEVER omit a Midterm, Final, or Exam line. If date is truly unknown, emit it with TBD.
8. ONLY output events that are explicitly written in the document above. Never invent
   extra assignments, quizzes or office hours, and never copy the examples below.

Output EXACTLY this format, one line per event — no other text:
CALEVENT: <title> | <EXAM|ASSIGNMENT|QUIZ|LECTURE|OFFICE_HOURS> | <YYYY-MM-DD or TBD> | <weight int> | <description> | <Mon|Tue|Wed|Thu|Fri|Sat|Sun|NONE>

Format examples (illustrative only — NOT part of this course):
CALEVENT: <Exam name> | EXAM | <YYYY-MM-DD> | <weight> | <what it covers> | <weekday or NONE>
CALEVENT: <Assignment name> | ASSIGNMENT | <YYYY-MM-DD> | <weight> | <short description> | <weekday or NONE>
CALEVENT: <Exam with no date> | EXAM | TBD | <weight> | <short description> | NONE"""

    # ── Fix 5: Log raw LLM response ─────────────────────────────────────────
    raw = _call(prompt)
    print("\n" + "="*60)
    print(f"[Triton Ingest] LLM raw response for course={course_id}:")
    print(raw)
    print("="*60 + "\n")
    log.debug("[extract_calendar_events] raw=%s", raw)

    events: list[dict] = []
    valid_types = {"EXAM", "ASSIGNMENT", "QUIZ", "LECTURE", "OFFICE_HOURS"}

    # Dates actually written in the source. Small models invent plausible events
    # and weekdays, so dated events must match a date the text really contains.
    src_dates = _source_dates(text)
    date_ctx  = _date_contexts(text)
    print(f"[Triton Ingest] Dates found in source text: {sorted(src_dates)}")

    # Tolerate prefixes the model sometimes adds ("1. CALEVENT:", "- **CALEVENT:**", ">> CALEVENT:")
    calevent_lines = []
    for ln in raw.splitlines():
        m = re.search(r"CALEVENT:", ln, re.IGNORECASE)
        if m and not re.search(r"[A-Za-z]", ln[:m.start()]):
            calevent_lines.append("CALEVENT:" + ln[m.end():].replace("**", ""))
    print(f"[Triton Ingest] Found {len(calevent_lines)} CALEVENT lines out of {len(raw.splitlines())} total lines")

    for line in calevent_lines:
        line  = line.strip()
        parts = [p.strip() for p in line[9:].split("|")]
        if len(parts) < 3:
            print(f"[Triton Ingest]   SKIP (too few fields): {line}")
            continue

        title       = parts[0]
        raw_type    = parts[1].upper() if len(parts) > 1 else "ASSIGNMENT"
        raw_date    = parts[2] if len(parts) > 2 else "TBD"
        weight      = 0
        description = parts[4] if len(parts) > 4 else ""
        dow_hint    = parts[5].strip().lower() if len(parts) > 5 else "none"

        if len(parts) > 3:
            try:
                weight = max(0, min(100, int(parts[3].replace("%", ""))))
            except ValueError:
                pass

        # ── Fix 1: Loosen date parsing ──────────────────────────────────
        due_date = _normalise_date(raw_date)
        if due_date != raw_date:
            print(f"[Triton Ingest]   Date normalised: '{raw_date}' → '{due_date}' for '{title}'")

        # ── Rescue: model said TBD but the date is in its description, or on
        #    the source line where this title appears ────────────────────────
        if due_date == "TBD":
            rescued = next(iter(_source_dates(description)), None)
            if not rescued:
                key = re.sub(r"[^a-z0-9]", "", title.lower())
                lines = text.splitlines()
                for i, line in enumerate(lines):
                    if key and key in re.sub(r"[^a-z0-9]", "", line.lower()):
                        rescued = next(iter(_source_dates(" ".join(lines[i:i + 2]))), None)
                        if rescued:
                            break
            if rescued and rescued in src_dates:
                print(f"[Triton Ingest]   Date rescued: TBD → {rescued} for '{title}'")
                due_date = rescued

        # ── Normalise event type ────────────────────────────────────────
        if raw_type not in valid_types:
            t = raw_type.lower()
            if any(k in t for k in ("exam", "midterm", "final", "test")):
                raw_type = "EXAM"
            elif "quiz" in t:
                raw_type = "QUIZ"
            elif any(k in t for k in ("lecture", "class")):
                raw_type = "LECTURE"
            elif any(k in t for k in ("office", "oh")):
                raw_type = "OFFICE_HOURS"
            else:
                raw_type = "ASSIGNMENT"

        # Also promote by title when type was already overridden to ASSIGNMENT
        if raw_type == "ASSIGNMENT" and any(k in title.lower() for k in ("midterm", "final", "exam", "test")):
            raw_type = "EXAM"

        # Announcements ("Study Guide Distributed") aren't deadlines or exams, and
        # must not hijack the countdown
        if re.search(r"(?i)distribut|study guide|released|posted|available", title):
            print(f"[Triton Ingest]   SKIP (announcement): '{title}'")
            continue

        # The model sometimes uses the date itself as the title — fall back to the description
        if _normalise_date(re.sub(r"(?i)^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s*", "", title)) != "TBD":
            if description and _normalise_date(description) == "TBD":
                title = description[:60]
            elif raw_type == "EXAM":
                title = "Exam"
            else:
                print(f"[Triton Ingest]   SKIP (title is just a date): '{title}'")
                continue
        title = re.sub(r"(?i)\s+due$", "", title)   # "Unit 1 Reflection due" → "Unit 1 Reflection"

        # Course materials listed in a schedule ("Read: …", "Listen: …") aren't deadlines
        if re.match(r"(?i)\W*(read|listen|watch|documents?|film|podcast)\b", title) or title.startswith(("\"", "“")):
            print(f"[Triton Ingest]   SKIP (course material): '{title}'")
            continue

        # The calendar is for deadlines and exams; per-day lecture topics and office
        # hours from a syllabus schedule would bury them
        if raw_type in ("LECTURE", "OFFICE_HOURS"):
            print(f"[Triton Ingest]   SKIP ({raw_type.lower()}): '{title}'")
            continue

        title = re.sub(r"\s+-(?=\w)", "-", title.strip(" *"))   # "Take -home" → "Take-home"

        # Keep a grade weight only if that percentage is written near the date
        if weight and due_date != "TBD" and not re.search(rf"\b{weight}\s*%", date_ctx.get(due_date, "")):
            weight = 0

        # An exam/quiz must be mentioned where its date is — otherwise the model
        # pinned an exam title onto an unrelated date (e.g. a reflection due date)
        if raw_type in ("EXAM", "QUIZ") and due_date != "TBD":
            near = date_ctx.get(due_date, "").lower()
            if not re.search(r"midterm|final|exam|quiz|test", near):
                print(f"[Triton Ingest]   DROP (no exam mentioned near {due_date}): '{title}'")
                continue

        # ── Grounding: drop events whose date never appears in the source ─
        if due_date != "TBD" and due_date not in src_dates:
            print(f"[Triton Ingest]   DROP (date {due_date} not in source text — likely invented): '{title}'")
            continue
        # Undated events can't be date-checked. Only exams are worth keeping (as
        # drafts for the user to date); an undated assignment is just clutter.
        if due_date == "TBD" and not any(k in title.lower() for k in _EXAM_KEYWORDS):
            print(f"[Triton Ingest]   DROP (undated, not an exam): '{title}'")
            continue
        if due_date == "TBD":
            words = [w for w in re.findall(r"[a-z0-9]+", title.lower()) if w not in ("on", "the", "a", "of")]
            if not words or not all(re.search(rf"\b{w}\b", text.lower()) for w in words):
                print(f"[Triton Ingest]   DROP (undated, title not in source text): '{title}'")
                continue

        # ── DOW verification — only against a weekday the *source* states ─
        # (the LLM's own DOW field is often a guess and would shift correct dates)
        dow_hint = src_dates.get(due_date) or "none"
        if due_date != "TBD" and dow_hint != "none":
            target = _DOW_MAP.get(dow_hint)
            if target is not None:
                corrected = _correct_date_to_dow(due_date, target)
                if corrected != due_date:
                    print(f"[Triton Ingest]   DOW corrected: '{due_date}' → '{corrected}' (hint={dow_hint}) for '{title}'")
                    due_date = corrected

        if not title:
            print(f"[Triton Ingest]   SKIP (empty title): {line}")
            continue

        # ── Fix 3: Draft flag ───────────────────────────────────────────
        # Events with no parseable date are kept as drafts instead of dropped.
        is_exam_keyword = any(k in title.lower() for k in _EXAM_KEYWORDS)
        is_draft = due_date == "TBD" and is_exam_keyword

        print(
            f"[Triton Ingest]   OK  title='{title}' type={raw_type} "
            f"date={due_date} weight={weight} draft={is_draft}"
        )

        events.append({
            "title":       title,
            "type":        raw_type,
            "due_date":    due_date,
            "weight":      weight,
            "description": description,
            "is_draft":    is_draft,
        })

    print(f"[Triton Ingest] Total parsed: {len(events)} events "
          f"({sum(1 for e in events if e['is_draft'])} drafts)\n")

    return events


# ── Multi-Pass Fuzzy Fallback ──────────────────────────────────────────────

# Loose date pattern used in the fuzzy scanner
_FUZZY_DATE_RE = re.compile(
    r"\b(\d{4}-\d{2}-\d{2}"                                    # ISO
    r"|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?"                    # M/D or M/D/YY
    r"|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"    # Month name
    r"[a-z]*\.?\s+\d{1,2}(?:,?\s+\d{4})?)\b",
    re.IGNORECASE,
)


def fuzzy_exam_scan(text: str, course_id: str) -> list[dict]:
    """
    Regex-only fallback used when the LLM returns zero events.

    Scans every line of `text` for exam-keyword lines, extracts dates
    with a loose pattern, and returns draft events for user review.

    All events are marked  is_draft=False  if a date was found,
    or  is_draft=True  if the date is TBD, so the caller can decide
    how to handle them.
    """
    text = _clean_text(text)     # run the same cleaner first
    events: list[dict] = []
    seen_titles: set[str] = set()

    text = _expand_inline_dates(text)   # same expansion as the LLM path
    print(f"\n[Triton Fuzzy] Starting fallback scan for course={course_id}")

    # Pasted Canvas/syllabus text is often one long paragraph — scan per sentence
    for line in re.split(r"\n|(?<=[.;])\s+(?=[A-Z])", text):
        s = line.strip()
        if not s:
            continue
        low = s.lower()
        # Whole words only — a substring test treats "Example" as an exam
        if not re.search(r"\b(?:midterms?|finals?|exams?|tests?|quiz(?:zes)?)\b", low):
            continue

        # Build a short title from the start of the line
        title = re.sub(r"\s+", " ", s[:70]).strip()
        if title in seen_titles:
            continue
        seen_titles.add(title)

        # Take the first date in the line; only a weekday written directly in
        # front of *that* date may correct it (another date's weekday must not)
        line_dates = _source_dates(s)
        due_date   = next(iter(line_dates), "TBD")
        dow        = line_dates.get(due_date)
        if dow and due_date != "TBD":
            corrected = _correct_date_to_dow(due_date, _DOW_MAP[dow])
            if corrected != due_date:
                print(f"[Triton Fuzzy]   DOW fix: {due_date} → {corrected} ({dow})")
                due_date = corrected

        # Determine event type from keywords in the line
        ev_type = "EXAM"
        if "quiz" in low:
            ev_type = "QUIZ"

        is_draft = due_date == "TBD"
        print(f"[Triton Fuzzy]   Found: '{title}' type={ev_type} date={due_date} draft={is_draft}")

        events.append({
            "title":       title,
            "type":        ev_type,
            "due_date":    due_date,
            "weight":      0,
            "description": f"Auto-detected: {s[:120]}",
            "is_draft":    is_draft,
        })

    print(f"[Triton Fuzzy] Scan complete — {len(events)} candidate(s)\n")
    return events


# ── Syllabus Metadata Extraction ───────────────────────────────────────────

def extract_syllabus_metadata(pdf_text: str, course_name: str) -> dict:
    """
    Extract key dates and topics from a syllabus PDF text.
    Returns { events: [...], summary_spark: [...] }

    Uses a line-based format for reliable parsing:
      EVENT: <title> | <YYYY-MM-DD> | <type> | <topic1,topic2>
      SPARK: <bullet point>
    """
    # Use first 4000 chars — schedule is usually near the top
    truncated = pdf_text[:4000]

    prompt = f"""You are extracting structured data from a course syllabus for {course_name}.

SYLLABUS TEXT:
{truncated}

Extract ALL key academic dates and 3 summary bullets.

Use EXACTLY this format for each event (one per line):
EVENT: <event title> | <YYYY-MM-DD or "TBD"> | <midterm|final|homework_due|quiz|lecture> | <comma-separated topics>

Then write exactly 3 summary bullets:
SPARK: <short bullet about what this course covers>
SPARK: <short bullet about assessment structure>
SPARK: <short bullet about a key date or policy>

Only output EVENT and SPARK lines — no other text."""

    raw = _call(prompt)

    # Parse EVENT lines (tolerating "1. " / "- " / ">> " prefixes the model adds)
    src_dates = _source_dates(pdf_text)
    events = []
    for line in raw.splitlines():
        m = re.search(r"\bEVENT:", line, re.IGNORECASE)
        if not m or re.search(r"[A-Za-z]", line[:m.start()]):
            continue
        parts = line[m.end():].replace("**", "").split("|")
        if len(parts) < 3:
            continue
        title  = parts[0].strip()
        date   = parts[1].strip()
        etype  = parts[2].strip().lower()
        topics = [t.strip() for t in parts[3].split(",")] if len(parts) > 3 else []

        # Validate date format
        if not re.match(r"\d{4}-\d{2}-\d{2}", date):
            date = "TBD"
        # Drop events whose date isn't actually in the PDF (invented by the model)
        if date != "TBD" and src_dates and date not in src_dates:
            print(f"[Triton Syllabus] DROP (date {date} not in PDF text): '{title}'")
            continue

        # Normalise event type
        if etype not in ("midterm", "final", "homework_due", "quiz", "lecture"):
            if "mid" in etype:
                etype = "midterm"
            elif "final" in etype:
                etype = "final"
            elif "hw" in etype or "homework" in etype or "due" in etype or "pa" in etype:
                etype = "homework_due"
            elif "quiz" in etype:
                etype = "quiz"
            else:
                etype = "lecture"

        events.append({
            "title": title,
            "date": date,
            "type": etype,
            "topics_covered": [t.lower().replace(" ", "_") for t in topics if t],
        })

    sparks = _extract_all_labels(raw, "SPARK")[:3]
    if not sparks:
        sparks = ["Syllabus indexed — ask the TA about course structure."]

    return {"events": events, "summary_spark": sparks}
