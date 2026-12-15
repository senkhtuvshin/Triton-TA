"""
Homework error topics are free text. They are normalized when saved (surrounding
whitespace stripped, internal runs collapsed) and again when counted, so a pasted
"\tRecursion" and a typed "Recursion" are one topic, including for rows stored
before the fix.
"""
import json

import pytest

from helpers import as_user, user_uuid

ERRORS_URL = "/api/homework-errors/cse12"


def log_error(client, topic, **extra):
    return client.post(ERRORS_URL, headers=as_user("alice"),
                       json={"homework_id": "PA1", "problem": "2", "topic": topic, **extra})


def trending(client):
    res = client.get("/api/trending-topics/cse12", headers=as_user("alice"))
    assert res.status_code == 200, res.text
    return res.json()["trending"]


def test_leading_tab_is_stripped_on_save(client):
    res = log_error(client, "\tRecursion")
    assert res.status_code == 200, res.text
    assert res.json()["topic"] == "Recursion"

    stored = client.get(ERRORS_URL, headers=as_user("alice")).json()["errors"]
    assert [e["topic"] for e in stored] == ["Recursion"]


def test_internal_whitespace_is_collapsed(client):
    res = log_error(client, "  Linked \t\n  lists \r\n", subtopic="\tdoubly   linked ")
    assert res.status_code == 200, res.text
    assert res.json()["topic"] == "Linked lists"
    assert res.json()["subtopic"] == "doubly linked"


@pytest.mark.parametrize("topic", ["", "   ", "\t", "\n\t \r\n"])
def test_blank_topic_is_rejected(client, topic):
    res = log_error(client, topic)
    assert res.status_code == 422
    assert client.get(ERRORS_URL, headers=as_user("alice")).json()["errors"] == []


def test_blank_subtopic_is_allowed(client):
    res = log_error(client, "Recursion", subtopic=" \t ")
    assert res.status_code == 200, res.text
    assert res.json()["subtopic"] == ""


def test_saved_variants_count_as_one_topic(client):
    for topic in ["\tRecursion", "Recursion", "Recursion  ", " Recursion\n"]:
        assert log_error(client, topic).status_code == 200
    assert trending(client) == [{"topic": "Recursion", "count": 4}]


def test_trends_merge_legacy_local_rows(client, data_dir):
    """Rows saved before the fix may still hold whitespace; counting normalizes them."""
    path = data_dir / "users" / user_uuid("alice") / "homework_errors" / "cse12_errors.json"
    path.parent.mkdir(parents=True)
    rows = [
        {"id": f"err_{i}", "homework_id": "PA1", "problem": "1", "topic": t, "status": "unresolved"}
        for i, t in enumerate(["\tRecursion", "Recursion", "Recursion ", "  \t "])
    ]
    path.write_text(json.dumps({"course_id": "cse12", "errors": rows}))

    assert trending(client) == [{"topic": "Recursion", "count": 3}]
    listed = client.get(ERRORS_URL, headers=as_user("alice")).json()["errors"]
    assert {e["topic"] for e in listed} == {"Recursion", ""}


def test_trends_merge_legacy_supabase_rows(client, fake_supabase):
    fake_supabase.tables["homework_errors"] = [
        {"id": str(i), "user_id": user_uuid("alice"), "course_id": "cse12",
         "homework_id": "PA1", "problem": "1", "topic": t, "status": "unresolved"}
        for i, t in enumerate(["\tRecursion", "Recursion", "Recursion\n", "chain_rule", "chain  rule"])
    ]
    assert trending(client) == [{"topic": "Recursion", "count": 3},
                                {"topic": "chain rule", "count": 2}]


def test_supabase_save_stores_normalized_topic(client, fake_supabase):
    assert log_error(client, "\tRecursion").status_code == 200
    assert [r["topic"] for r in fake_supabase.tables["homework_errors"]] == ["Recursion"]
