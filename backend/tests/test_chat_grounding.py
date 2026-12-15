"""
Regression: the TA must not invent what a course covers.

Asked "What are the main topics of HIUS 146?" with nothing uploaded, the TA
answered with machine learning and computer vision (HIUS 146 is a U.S. history
course). Causes: the prompt said the student was "in the AI major", told the
model to "Answer from general knowledge" when nothing matched, and gave
user-added courses no description beyond their code.

The model is mocked here (no Ollama), so these tests check what the model is
told and when it is skipped, not the wording a real model produces.
"""
import pytest

from helpers import as_user, chat, sources, upload


def text_of(events) -> str:
    return "".join(e["delta"] for e in events if e["type"] == "text")


@pytest.mark.parametrize("question", [
    "What are the main topics of HIUS 146?",
    "what is this class about?",
    "What's on the syllabus?",
    "What will we learn in hius_146?",
    "Who is the professor?",
])
def test_course_questions_without_materials_get_an_honest_answer(client, llm, question):
    events = chat(client, "alice", "hius_146", question)

    assert llm.system_prompts == []                      # the model was not asked to guess
    reply = text_of(events)
    assert "I don't have any materials for HIUS 146 yet" in reply
    assert "Upload" in reply
    assert sources(events) == []
    assert events[-1]["type"] == "done"


@pytest.mark.parametrize("question", [
    "Can you explain what a moral panic is?",          # a concept, not the course
    "When is the HIUS 146 final?",                     # answered from the calendar, if any
    "hi",
])
def test_other_questions_still_reach_the_model_with_grounding_rules(client, llm, question):
    chat(client, "alice", "hius_146", question)

    prompt = llm.last_prompt
    assert "AI major" not in prompt
    assert "Answer from general knowledge" not in prompt
    assert "Never guess a course's subject or topics from its course code or name." in prompt
    assert "You have no built-in description of this course" in prompt
    assert "None of the student's uploaded materials matched this question" in prompt


def test_with_materials_the_model_answers_from_them(client, llm):
    upload(client, "alice", "hius_146", "hius146_syllabus_notes.pdf",
           "HIUS 146 covers the 1965 Watts uprising and the 1992 Los Angeles uprising.")

    events = chat(client, "alice", "hius_146", "What are the main topics of HIUS 146?")

    assert len(llm.system_prompts) == 1
    assert "1992 Los Angeles uprising" in llm.last_prompt
    assert "hius146_syllabus_notes.pdf" in [s["file"] for s in sources(events)]


def test_built_in_courses_have_a_description_so_the_model_is_asked(client, llm):
    chat(client, "alice", "cse12", "What are the main topics of CSE 12?")
    assert len(llm.system_prompts) == 1
    assert "linked lists" in llm.last_prompt


def test_another_users_materials_do_not_count(client, llm):
    upload(client, "bob", "hius_146", "bob_notes.pdf", "Bob's HIUS 146 notes about the Zoot Suit riots.")

    events = chat(client, "alice", "hius_146", "What are the main topics of HIUS 146?")

    assert llm.system_prompts == []
    assert "I don't have any materials for HIUS 146 yet" in text_of(events)


# ── Past and upcoming deadlines ───────────────────────────────────────────
# Reported bug: on Dec 14, "when was my final essay for this class" got "I don't
# have that information" although the take-home final (Dec 11) was on the
# calendar. Only upcoming events reached the prompt, which then claimed the
# calendar had nothing.

from datetime import date as real_date

CANVAS_ITEMS = [
    {"canvas_assignment_id": "1196491", "title": "Unit 1 Reflections and Comments",
     "due_at": "2026-10-03T06:59:59Z", "lock_at": "2026-12-07T07:59:59Z"},
    {"canvas_assignment_id": "1196490", "title": "Unit 5 Reflections and Comments",
     "due_at": "2026-12-05T07:59:59Z", "lock_at": "2026-12-07T07:59:59Z"},
    {"canvas_assignment_id": "1196486", "title": "Take-Home Final Exam",
     "due_at": "2026-12-11T22:30:00Z", "lock_at": "2026-12-13T07:59:59Z"},
]


def import_hius(client, user="alice"):
    res = client.post("/api/calendar/import/canvas", headers=as_user(user), json={
        "course_id": "hius_146", "canvas_host": "canvas.ucsd.edu", "canvas_course_id": "78140",
        "timezone": "America/Los_Angeles", "assignments": CANVAS_ITEMS,
    })
    assert res.status_code == 200, res.text


def freeze_today(monkeypatch, y, m, d):
    import routers.chat as chat_router

    class FrozenDate(real_date):
        @classmethod
        def today(cls):
            return real_date(y, m, d)

    monkeypatch.setattr(chat_router, "date", FrozenDate)


def section(prompt: str, name: str) -> str:
    """The lines of one schedule list ("UPCOMING" or "ALREADY PAST")."""
    after = prompt.split(name, 1)[1]
    return after.split("\nALREADY PAST", 1)[0].split("\n\n", 1)[0]


def test_past_deadlines_reach_the_ta_after_they_pass(client, llm, monkeypatch):
    import_hius(client)
    freeze_today(monkeypatch, 2026, 12, 14)

    chat(client, "alice", "hius_146", "when was my final essay for this class")

    prompt = llm.last_prompt
    assert "Today is 2026-12-14." in prompt
    assert "UPCOMING: nothing on or after today." in prompt
    past = section(prompt, "ALREADY PAST")
    assert "2026-12-11 at 2:30 PM: Take-Home Final Exam (exam)" in past
    assert "2026-12-04 at 11:59 PM: Unit 5 Reflections and Comments" in past
    assert "NO upcoming exams" not in prompt                 # the old, misleading line


def test_upcoming_and_past_stay_apart(client, llm, monkeypatch):
    import_hius(client)
    freeze_today(monkeypatch, 2026, 12, 1)

    chat(client, "alice", "hius_146", "When is my final?")

    upcoming = section(llm.last_prompt, "UPCOMING (on or after today):")
    past = section(llm.last_prompt, "ALREADY PAST")
    assert "Take-Home Final Exam" in upcoming and "Unit 5" in upcoming
    assert "Unit 1" in past and "Unit 1" not in upcoming
    assert "Take-Home Final Exam" not in past


def test_schedule_belongs_to_the_caller_only(client, llm, monkeypatch):
    import_hius(client, user="bob")
    freeze_today(monkeypatch, 2026, 12, 14)

    chat(client, "alice", "hius_146", "when was my final essay for this class")

    assert "Take-Home Final Exam" not in llm.last_prompt


# ── What each answer says it is based on ──────────────────────────────────

def basis_of(events) -> str:
    return next(e["basis"] for e in events if e["type"] == "basis")


def test_basis_is_calendar_for_date_questions_answered_from_the_calendar(client, llm, monkeypatch):
    import_hius(client)
    freeze_today(monkeypatch, 2026, 12, 14)
    events = chat(client, "alice", "hius_146", "when was my final essay for this class")
    assert basis_of(events) == "calendar"
    assert [e["type"] for e in events][-2:] == ["basis", "done"]


def test_basis_is_notes_when_uploads_matched(client, llm):
    upload(client, "alice", "hius_146", "notes.pdf", "The 1992 Los Angeles uprising followed the verdict.")
    events = chat(client, "alice", "hius_146", "What happened after the verdict in 1992?")
    assert basis_of(events) == "notes"


def test_basis_is_general_for_concepts_with_nothing_matching(client, llm):
    import_hius(client)                                  # a calendar exists, but it's not a date question
    events = chat(client, "alice", "hius_146", "Can you explain what a moral panic is?")
    assert basis_of(events) == "general"


def test_basis_is_general_for_date_questions_without_a_calendar(client, llm):
    events = chat(client, "alice", "hius_146", "When is the final?")
    assert basis_of(events) == "general"


def test_basis_for_the_fixed_no_materials_reply(client, llm):
    events = chat(client, "alice", "hius_146", "What are the main topics of HIUS 146?")
    assert basis_of(events) == "no_materials"
