"""
Ownership in SUPABASE storage mode.

NOT VERIFIED AGAINST A REAL DATABASE: these tests use FakeSupabase, an in-memory
stand-in for the supabase-py query builder that applies the same eq() filters
the backend sends. They prove that every query the backend issues is scoped to
the verified user (no exceptions, including topic counts) and that routes
refuse other users' rows. They do not
exercise Postgres itself, the SQL schema, constraints, or the RLS policies in
backend/supabase/*.sql (the backend's service key bypasses RLS anyway).
"""
from helpers import as_user, chat, documents, upload, user_uuid

ALICE, BOB = user_uuid("alice"), user_uuid("bob")
USER_TABLES = {"homework_errors", "documents_registry", "assignments"}


def assert_every_user_query_scoped(db, allowed_users):
    """Every query on a per-user table filtered on one of the verified users' ids."""
    for table, op, filters in db.log:
        if table not in USER_TABLES or op == "insert":
            continue
        user_filters = [v for c, v in filters if c == "user_id"]
        assert user_filters and set(user_filters) <= allowed_users, (table, op, filters)


# ── Homework errors ─────────────────────────────────────────────────────────

def test_errors_are_written_with_verified_user_not_body(client, fake_supabase):
    res = client.post("/api/homework-errors/cse12", headers=as_user("alice"),
                      json={"homework_id": "PA1", "problem": "2", "topic": "linked_lists",
                            "user_id": BOB})
    assert res.status_code == 200, res.text
    rows = fake_supabase.tables["homework_errors"]
    assert [r["user_id"] for r in rows] == [ALICE]


def test_bob_cannot_read_or_update_alice_errors(client, fake_supabase):
    err = client.post("/api/homework-errors/cse12", headers=as_user("alice"),
                      json={"homework_id": "PA1", "problem": "2", "topic": "linked_lists"}).json()

    assert client.get("/api/homework-errors/cse12", headers=as_user("bob")).json()["errors"] == []
    res = client.patch(f"/api/homework-errors/cse12/{err['id']}/status",
                       headers=as_user("bob"), json={"status": "mastered"})
    assert res.status_code == 404
    assert fake_supabase.tables["homework_errors"][0]["status"] == "unresolved"
    assert_every_user_query_scoped(fake_supabase, {ALICE, BOB})


def test_alice_can_update_own_error(client, fake_supabase):
    err = client.post("/api/homework-errors/cse12", headers=as_user("alice"),
                      json={"homework_id": "PA1", "problem": "2", "topic": "linked_lists"}).json()
    res = client.patch(f"/api/homework-errors/cse12/{err['id']}/status",
                       headers=as_user("alice"), json={"status": "mastered"})
    assert res.status_code == 200 and res.json()["status"] == "mastered"


# ── Calendar ────────────────────────────────────────────────────────────────

def test_bob_cannot_see_toggle_or_delete_alice_events(client, fake_supabase):
    ev = client.post("/api/calendar/events/cse12", headers=as_user("alice"),
                     json={"title": "Alice midterm", "type": "EXAM", "due_date": "2099-05-01"}).json()

    assert client.get("/api/calendar/events/cse12", headers=as_user("bob")).json()["events"] == []
    toggle = client.patch(f"/api/calendar/events/{ev['id']}/complete",
                          headers=as_user("bob"), json={"completed": True})
    delete = client.delete(f"/api/calendar/events/{ev['id']}", headers=as_user("bob"))
    assert (toggle.status_code, delete.status_code) == (404, 404)

    rows = fake_supabase.tables["assignments"]
    assert [(r["user_id"], r["title"], r["completed"]) for r in rows] == [(ALICE, "Alice midterm", False)]
    assert_every_user_query_scoped(fake_supabase, {ALICE, BOB})


def test_alice_can_delete_own_event(client, fake_supabase):
    ev = client.post("/api/calendar/events/cse12", headers=as_user("alice"),
                     json={"title": "Alice midterm", "type": "EXAM", "due_date": "2099-05-01"}).json()
    assert client.delete(f"/api/calendar/events/{ev['id']}", headers=as_user("alice")).status_code == 200
    assert fake_supabase.tables["assignments"] == []


# ── Documents ───────────────────────────────────────────────────────────────

def test_document_registry_is_per_user(client, fake_supabase, llm):
    upload(client, "alice", "cse12", "alice_hw1.pdf", "ZEBRA-7731 Alice's notes.")

    assert [r["user_id"] for r in fake_supabase.tables["documents_registry"]] == [ALICE]
    assert [d["file_name"] for d in documents(client, "alice", "cse12")] == ["alice_hw1.pdf"]
    assert documents(client, "bob", "cse12") == []

    chat(client, "bob", "cse12", "ZEBRA-7731")
    assert "alice_hw1.pdf" not in llm.last_prompt and "ZEBRA-7731" not in llm.last_prompt
    assert_every_user_query_scoped(fake_supabase, {ALICE, BOB})


def test_reupload_replaces_registry_row(client, fake_supabase):
    for text in ("v1 part one.\n\nv1 part two.", "v2 only part."):
        upload(client, "alice", "cse12", "notes.pdf", text)
    rows = fake_supabase.tables["documents_registry"]
    assert [(r["file_name"], r["chunks_indexed"]) for r in rows] == [("notes.pdf", 1)]


def test_course_delete_removes_only_owner_rows(client, fake_supabase):
    upload(client, "alice", "cse12", "a.pdf", "Alice text.")
    upload(client, "bob", "cse12", "b.pdf", "Bob text.")

    assert client.delete("/api/courses/cse12", headers=as_user("alice")).status_code == 200

    assert [(r["user_id"], r["file_name"]) for r in fake_supabase.tables["documents_registry"]] == [(BOB, "b.pdf")]
    assert_every_user_query_scoped(fake_supabase, {ALICE, BOB})


# ── Failures don't fall back to other storage ───────────────────────────────

def test_supabase_outage_returns_503_instead_of_local_data(client, fake_supabase):
    fake_supabase.fail = True
    assert client.get("/api/homework-errors/cse12", headers=as_user("alice")).status_code == 503
    assert client.get("/api/calendar/events/cse12", headers=as_user("alice")).status_code == 503
    assert client.get("/api/documents", headers=as_user("alice")).status_code == 503


def test_dev_bypass_user_never_uses_supabase(client, fake_supabase, monkeypatch):
    monkeypatch.setenv("AUTH_DEV_BYPASS", "true")
    client.post("/api/homework-errors/cse12",
                json={"homework_id": "PA1", "problem": "2", "topic": "linked_lists"})
    assert fake_supabase.log == []


def test_topic_counts_are_never_pooled_across_users(client, fake_supabase):
    for user, topic in [("alice", "my_iep_accommodation"), ("bob", "recursion")]:
        client.post("/api/homework-errors/cse12", headers=as_user(user),
                    json={"homework_id": "PA1", "problem": "1", "topic": topic})

    alice = client.get("/api/trending-topics/cse12", headers=as_user("alice")).json()["trending"]
    bob = client.get("/api/trending-topics/cse12", headers=as_user("bob")).json()["trending"]
    assert alice == [{"topic": "my iep accommodation", "count": 1}]
    assert bob == [{"topic": "recursion", "count": 1}]
    assert_every_user_query_scoped(fake_supabase, {ALICE, BOB})


def test_publishable_key_in_place_of_the_secret_key_stops_startup(monkeypatch):
    """The public key would start fine but be refused on every query; catch it with a clear message."""
    import pytest
    from services.supabase_service import SupabaseConfigError, check_storage_config
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "sb_publishable_" + "x" * 30)
    with pytest.raises(SupabaseConfigError, match="publishable") as exc:
        check_storage_config()
    assert "xxxx" not in str(exc.value)          # the key is never echoed


def test_legacy_anon_jwt_in_place_of_the_service_key_stops_startup(monkeypatch):
    import jwt as pyjwt
    import pytest
    from services.supabase_service import SupabaseConfigError, check_storage_config
    anon = pyjwt.encode({"role": "anon", "iss": "supabase"}, "not-the-real-secret-but-long-enough-0123", algorithm="HS256")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", anon)
    with pytest.raises(SupabaseConfigError, match="publishable"):
        check_storage_config()


def test_new_style_secret_keys_are_accepted(monkeypatch):
    from services.supabase_service import check_storage_config
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "sb_secret_" + "x" * 30)
    check_storage_config()                        # no error
