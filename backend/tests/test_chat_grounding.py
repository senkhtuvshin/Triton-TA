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

from helpers import chat, sources, upload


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
