# Triton TA

Triton TA is a study assistant for UCSD students that works one course at a time. You upload your course PDFs and import your deadlines, either from a syllabus or straight from Canvas. You then get a tutor that answers from your own material, knows what's due, and remembers which homework topics you've struggled with. It uses the Socratic method, so it guides you toward an answer instead of handing it over. Chat runs on a local LLM (Ollama). Each signed-in user's documents, calendar and mistakes are kept separate on the server.

> **Status:** an internship portfolio prototype. It runs locally and is not deployed. It has been tested against a separate Supabase test project with two test accounts (see [Testing](#testing)).

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Security and per-user isolation](#security-and-per-user-isolation)
- [Case study: the Canvas import bug](#case-study-the-canvas-import-bug)
- [Case study: the TA that made up a course](#case-study-the-ta-that-made-up-a-course)
- [Testing](#testing)
- [Getting started](#getting-started)
- [Testing against a Supabase test project](#testing-against-a-supabase-test-project)
- [Chrome extension](#chrome-extension)
- [Runtime data](#runtime-data)
- [Project structure](#project-structure)
- [Known limitations and next steps](#known-limitations-and-next-steps)

## Features

- **Socratic TA chat.** Streams answers (Server-Sent Events) grounded in your uploaded PDFs, the course calendar, the list of documents you've uploaded, and your logged homework mistakes. When a question touches a topic you've struggled with, the tutor checks that first.
- **Honest about what it knows.** Course facts may only come from your notes, the calendar or a built-in course description. Asked what a course covers when none of those exist, it says so instead of guessing. Every answer is labelled with what it was based on: your notes (with sources), your course calendar, or general background. See the [case study](#case-study-the-ta-that-made-up-a-course).
- **PDF upload.** Splits PDFs into overlapping chunks and indexes them for retrieval. Uploading a syllabus also extracts its dated events into the calendar.
- **Canvas import.** On a Canvas course's Assignments page, the Chrome extension reads Canvas's own assignments API and imports each assignment's exact due date and time. Repeat imports update events instead of duplicating them. See the [case study](#case-study-the-canvas-import-bug).
- **Smart Ingest.** Paste syllabus or Canvas text, or give a public Google Doc ID, and the LLM extracts exams, assignments and quizzes into the calendar. Undated exam lines come back as drafts to confirm.
- **Calendar and countdown.** Merges seeded syllabus events, ingested events, Canvas imports and manual entries, and shows a countdown to the next exam.
- **Progress tracking.** Log homework mistakes, move them through unresolved → reviewing → mastered, and generate a three-step recovery plan ("deep dive") or a daily briefing.
- **Your open topics.** Counts your own unresolved mistakes by topic, treating "Recursion" and " recursion" as one. Topics are never pooled across users.
- **UCSD-themed interface.** The home page draws your quarter as a pixel-block tide chart (one column per week; the water rises with what's due). Each page has a campus mascot: King Triton is the TA, Sun God watches the calendar, Warren Bear tracks mistakes and Fallen Star keeps your uploads. The menu slides in from a tab in the corner.

## Architecture

```mermaid
flowchart LR
  subgraph Client
    FE["Next.js 14 frontend<br/>(Supabase JS sign-in)"]
    EXT["Chrome MV3 extension<br/>(own Supabase session)"]
  end
  CANVAS["Canvas<br/>/api/v1/courses/:id/assignments"]
  subgraph Backend["FastAPI backend"]
    AUTH["current_user<br/>verifies Supabase JWT"]
    ROUTES["routers: chat, documents,<br/>calendar, homework, courses"]
  end
  SBAUTH["Supabase Auth<br/>(JWKS / tokens)"]
  PG["Supabase Postgres<br/>assignments, homework_errors,<br/>documents_registry"]
  LOCAL["Local per-user JSON<br/>data/users/&lt;user-id&gt;/"]
  CHROMA["ChromaDB + sentence-transformers<br/>one collection per (user, course)"]
  OLLAMA["Ollama llama3.2"]

  FE -- "Bearer access token" --> AUTH
  EXT -- "Bearer access token" --> AUTH
  EXT -- "signed-in Canvas session" --> CANVAS
  FE -. sign in .-> SBAUTH
  EXT -. sign in .-> SBAUTH
  AUTH -. "public keys (JWKS)" .-> SBAUTH
  AUTH --> ROUTES
  ROUTES -- "service role, filtered by user_id" --> PG
  ROUTES --> LOCAL
  ROUTES --> CHROMA
  ROUTES --> OLLAMA
```

- **Frontend and extension** never query database tables. They sign in with Supabase Auth and call the backend API with the session's access token.
- **Backend.** Every API route depends on `current_user` (`backend/services/auth.py`), which verifies the token and returns the user id. All storage calls take that id.
- **Storage.** When `SUPABASE_SERVICE_KEY` is set, calendar events, homework mistakes and the document registry are stored in Supabase Postgres (`backend/services/supabase_service.py`). Otherwise they go to per-user JSON files (`backend/services/user_storage.py`). The course list and seeded syllabi are always local files.
- **Retrieval** runs locally: ChromaDB on disk, `all-MiniLM-L6-v2` embeddings, one collection per (user, course) (`backend/services/rag_service.py`).

### Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS |
| Backend | Python 3.10+, FastAPI, Server-Sent Events for streaming chat |
| LLM | [Ollama](https://ollama.com) running `llama3.2` locally (set with `MODEL_ID`) |
| Retrieval | ChromaDB (persistent, on disk), one collection per user and course, cosine similarity |
| Embeddings | `all-MiniLM-L6-v2` via sentence-transformers, run locally |
| PDF parsing | pypdf + LangChain's `RecursiveCharacterTextSplitter` (800 characters, 150 overlap) |
| App data | Per-user JSON files in `backend/data/users/` by default; Supabase Postgres when a service key is configured |
| Auth | Supabase email/password sign-in; the backend verifies access tokens (ES256/RS256 via the project's JWKS, or legacy HS256) with PyJWT |
| Extension | Chrome Manifest V3, plain JavaScript, tested with `node:test` |

## Security and per-user isolation

Identity always comes from a verified token. The app never trusts a user id that the client sends.

- **Token verification** (`backend/services/auth.py`). Every request must carry `Authorization: Bearer <Supabase access token>`. The backend checks:
  - the signature: ES256/RS256 against the project's JWKS, or HS256 only when `SUPABASE_JWT_SECRET` is set
  - that `exp` hasn't passed
  - that the issuer is `{SUPABASE_URL}/auth/v1`
  - that `aud` and `role` are both `authenticated`
  - that `sub` is a UUID

  As a result, anon and service-role keys never authenticate as a user. `X-User-ID` headers and user ids in request bodies are ignored.
- **Dev bypass.** `AUTH_DEV_BYPASS=true` lets token-less requests act as the user `local-dev`. It's off by default, and the server refuses to start with it when `APP_ENV=production`. A request that does send a token is always verified.
- **Scoped queries** (`backend/services/supabase_service.py`). The backend talks to Postgres with the service-role key, which bypasses row-level security (RLS). So every query filters on the verified `user_id`, and updates and deletes match on both the row id and the `user_id`.
- **Direct table access is revoked** (`backend/supabase/migrations_v4_table_privileges.sql`). The `anon` and `authenticated` roles have no privileges on the app's tables. Only `service_role` gets select/insert/update/delete. Since the browser and extension only ever go through the backend, nothing legitimate is lost. A leaked anon key or user token can't be used to read or change rows through Supabase's REST API.
- **About RLS.** `schema.sql` and `migrations_v2.sql` enable RLS, with "own rows only" policies, as a second barrier. Because v4 revokes direct access, the live tests get 401/403 before RLS is ever consulted. **The RLS policies are therefore not exercised by the tests.** They would only be checked on a project that still grants direct access. Don't treat them as verified.
- **Local storage and retrieval** (`backend/services/user_storage.py`, `backend/services/rag_service.py`). Local data lives under `data/users/<user-id>/`. User and course ids are validated against strict patterns before they reach the filesystem. Each Chroma collection name is a hash of (user id, course id), and every read also filters chunk metadata on `user_id`.
- **Known limit.** Tokens are verified locally, so a signed-out session keeps working until its access token expires (Supabase default: 1 hour).

## Case study: the Canvas import bug

**Symptom.** Importing deadlines from a Canvas Assignments page produced wrong due dates, often the "Available until" date. It also produced duplicate events.

**Root cause.** The old extension flattened the Assignments page into plain text. Several overlapping CSS selectors matched the same rows, so each assignment appeared more than once. The text then went to an LLM, which had to pair titles with dates. On that page "Due" and "Available until" dates sit side by side with no structure, so the model often picked the wrong one. Nothing in the pipeline had a stable id for an assignment, so re-imports and repeated rows became duplicates.

**Fix.** Stop guessing and use structured data:

1. **Read Canvas's own API.** On `/courses/:id/assignments`, the extension's content script calls `/api/v1/courses/:id/assignments` (paginated, same-origin, using the student's existing Canvas session). It also calls `/api/v1/users/self/profile` to get the student's Canvas time zone (`chrome-extension/canvas_scrape.js`).
2. **Send structured items.** It sends one item per assignment (`canvas_assignment_id`, `title`, `due_at`, `lock_at`, `unlock_at`) to `POST /api/calendar/import/canvas`. No LLM is involved.
3. **Convert time zones on the server** (`backend/services/canvas_import.py`). `due_at` is converted to the user's Canvas time zone before the calendar date is taken. For example, 11:59 pm Pacific on Oct 2 stays Oct 2 instead of becoming Oct 3 UTC. `lock_at` ("Available until") is kept only as note text and never becomes the due date. Assignments with no due date are skipped rather than given a guessed date.
4. **Upsert by a stable key.** Each event gets `external_id = canvas:<host>:<course>:<assignment id>`. A repeat import updates the existing event for that (user, course, external_id) instead of inserting a copy. It never touches `completed` or the owner. `migrations_v5_assignment_external_ids.sql` adds `external_id`, `due_at` and `timezone`, plus a unique constraint on `(user_id, course_id, external_id)`.

On other Canvas pages (for example a syllabus), the extension still sends page text to Smart Ingest.

**Verification.**

- 12 backend regression tests (`backend/tests/test_canvas_import.py`).
- Extension unit tests with `fetch` mocked (`chrome-extension/tests/canvas_scrape.test.js`).
- A manual run against a real course page: six due dates and times matched Canvas, a repeat import created 0 duplicates, and a second account received 0 events.

## Case study: the TA that made up a course

**Symptom.** With nothing uploaded for HIUS 146 (a U.S. history course), "What are the main topics of HIUS 146?" got a confident list of machine learning, deep learning and computer vision.

**Root cause** (found in the prompt code):

1. The system prompt said the student was "in the AI major".
2. When no uploaded material matched, the prompt said "Answer from general knowledge."
3. Courses a student adds themselves have no description, so the model guessed the subject from the course code.

**Fix** (`backend/models/prompts.py`, `backend/routers/chat.py`):

1. Removed both lines and added a top-priority rule: course-specific facts may only come from the course description, the calendar or the retrieved notes; never guess a course's subject from its code; say when an explanation is general background.
2. If a question is about the course itself (topics, syllabus, instructor…) and nothing is known about the course, the server replies honestly without calling the model. Small local models ignore prompt rules often enough that this case isn't left to them.
3. Each answer carries a `basis` event (`notes`, `calendar`, `general`, `no_materials`) that the chat shows under the answer.

**A related bug.** "When was my final essay?" on Dec 14 got "I don't have that information", although the take-home final (Dec 11) was on the calendar: only upcoming events reached the prompt. Past and upcoming events now go in separate, clearly labelled lists.

**Verification.**

- 19 regression tests in `backend/tests/test_chat_grounding.py`. Run against the old code, the honesty tests failed 9 of 11 and the past-deadline tests 2 of 3; the ones that passed cover cases that already worked (answering from notes, built-in courses, another user's data never leaking in).
- Checked live with the local model: the topics question now gets the honest reply, and the final-essay question is answered from the calendar with the right date and time.
- Limit: the tests stub the model, so they check what it is told and when it is skipped, not what a real model writes.

## Testing

| Kind | What it checks | How to run | Result |
|---|---|---|---|
| Backend unit/API tests (mocked) | Token verification (valid, forged, expired, wrong issuer, …); every route requires sign-in; cross-user read/change/delete is blocked in local and Supabase storage modes; Canvas import regressions; TA honesty without course materials, past vs. upcoming deadlines and answer labels; topic normalization; legacy-data claim script | `cd backend && pytest` | 139 passed, 6 skipped (the 6 live tests), including 12 Canvas import, 19 chat grounding and 11 topic tests |
| Extension unit tests (mocked) | Sign-in and token handling; Canvas API pagination, `while(1);` prefix, time zone, one item per assignment, `lock_at` never used as due date | `cd chrome-extension && npm test` (`node --test`) | 20 passing |
| Frontend checks | Type check, lint, Vitest unit tests (per-account course lists, quarter weeks and tide chart, mascot messages, pixel-art sprites), production build | `cd frontend && npx tsc --noEmit && npm run lint && npm test && npm run build` | 18 tests pass; type check and lint clean; the build runs in CI |
| Live integration tests | Real tokens from a Supabase test project; tampered tokens rejected; Bob can't read, change or delete Alice's rows through the API; direct REST access denied for a signed-in user and for the bare anon key; old `trending_topics` view not public | See [below](#testing-against-a-supabase-test-project) | 6 tests; skipped in CI (needs credentials) |
| Manual | Two test accounts isolated for documents, calendar and homework mistakes; Canvas import on a real course page | Two browser profiles against the test project | Six due dates/times matched Canvas; repeat import created 0 duplicates; second account received 0 events |
| CI | GitHub Actions (`.github/workflows/ci.yml`) runs the backend, extension and frontend jobs on pull requests and pushes to `main` | Automatic | Live tests skip themselves |

**Mocked vs. live.** The backend unit tests use:

- temporary storage
- a fake embedder and a stubbed LLM, so they need neither Ollama nor the embedding model
- an in-memory fake of the Supabase client

They never touch `backend/data/`. Auth tests sign real tokens with throwaway local keys, and the server verifies them exactly as it would in production; only the download of the public keys is replaced. Only `backend/tests/integration/` contacts a real Supabase project, and only when you opt in.

Backend test files:

- `test_auth.py`: valid tokens, plus forged, expired, wrongly issued and otherwise invalid ones; the dev bypass; and a check that every API route requires sign-in
- `test_ownership_local.py`: in local storage, one user can't read, change or delete another user's data
- `test_supabase_authorization.py`: the same checks in Supabase storage mode, against the in-memory fake client
- `test_canvas_import.py`: time zone conversion, `lock_at` handling, skipped undated items, upsert without duplicates, per-user isolation
- `test_legacy_claim.py`: the legacy-data migration script
- `test_api_behavior.py`: general behavior, including the positive control that an owner can retrieve their own document
- `test_chat_grounding.py`: the TA doesn't invent course content, sees past and upcoming deadlines separately, and labels what each answer is based on
- `test_topic_normalization.py`: homework topics are trimmed and whitespace variants are counted as one topic

When a known bug is found, add a test marked `@pytest.mark.xfail(strict=True)` with the confirmed reason. When a fix makes it pass, pytest fails until the marker is removed.

## Getting started

**You need:** Python 3.10+, Node 18+, and [Ollama](https://ollama.com).

```bash
# 1. Local model (Ollama must be running)
ollama pull llama3.2

# 2. Backend
cp .env.example backend/.env       # then choose an auth mode below
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload          # http://localhost:8000
```

Choose one auth mode in `backend/.env`:

- **With Supabase (normal):** set `SUPABASE_URL` to your project URL. Set `SUPABASE_JWT_SECRET` too, but only if the project still signs tokens with the legacy shared secret. To store data in Supabase instead of local files, also set `SUPABASE_SERVICE_KEY` and create the tables (step 2 of [the test-project guide](#testing-against-a-supabase-test-project)). In the frontend, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (see below), then sign in.
- **Without Supabase (local development only):** set `AUTH_DEV_BYPASS=true`. Requests without a token then act as the user `local-dev`. Run `python scripts/init_data.py` to give that user the sample data. The server refuses to start with this flag if `APP_ENV=production`.

With neither, every API request returns 401.

```bash
# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                        # http://localhost:3000
```

The first PDF upload downloads the embedding model (about 80 MB).

Optional frontend settings go in `frontend/.env.local`:

```bash
NEXT_PUBLIC_API_URL=http://localhost:8000
# Leave these unset only when the backend uses AUTH_DEV_BYPASS
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
```

### Checking it works

```bash
curl localhost:8000/health                  # {"status":"ok",...}
curl localhost:8000/api/courses             # 401 unless AUTH_DEV_BYPASS=true
cd frontend && npx tsc --noEmit && npm run build
```

### Running the tests

```bash
cd backend
pip install -r requirements-dev.txt
pytest                              # live tests skip unless enabled

cd frontend && npm test             # course lists, tide chart, mascots (Vitest)
cd chrome-extension && npm test     # sign-in, token handling, Canvas API import (node:test)
```

### How it works

1. Sign in, then add a course from the menu (hover or tap the gold tab in the top-left corner). Its ID comes from the course code (`CSE 21` becomes `cse_21`). Two users with the same course ID still have completely separate courses.
2. Add material:
   - **PDFs** are chunked, embedded and stored in your own collection for that course. Re-uploading a file with the same name replaces the earlier version.
   - **Smart Ingest text** goes to the LLM, which looks for dated events. If it finds none, a regex scan is the fallback. The events are saved to the course calendar.
   - **A Canvas Assignments page**, sent from the extension, is imported from Canvas's API (no LLM).
3. Ask a question in chat. The backend retrieves the closest chunks, plus excerpts of your most recent upload when you ask about your homework, and adds them to the system prompt. It also adds the course calendar (upcoming and past events in separate lists) and your unresolved mistakes, then streams the answer with source citations and a label saying what it was based on.

## Testing against a Supabase test project

Use a separate, throwaway Supabase project. The live tests won't run unless the project ref you name matches the URL.

1. **Create the project.** In the Supabase dashboard, create a new project (for example `triton-ta-test`). Note its ref, the subdomain in `https://<ref>.supabase.co`.
2. **Create the tables.** In that project's SQL Editor, run these files from `backend/supabase/` in this order:
   1. `schema.sql`
   2. `migrations_v2.sql`
   3. `migrations_v3_drop_trending_view.sql`
   4. `migrations_v4_table_privileges.sql`
   5. `migrations_v5_assignment_external_ids.sql` (Canvas assignment ids and exact due times)

   Newer Supabase projects don't grant table access automatically, so without v4 the backend gets "permission denied".
3. **Create two test accounts.** Go to Authentication → Users → Add user, and create e.g. `alice@example.test` and `bob@example.test`. Tick "Auto confirm user" and give each a password you don't use anywhere else.
4. **Check how the project signs tokens.** Go to Project Settings → JWT Keys. If it uses asymmetric signing keys (ES256/RS256), you need nothing extra. If it still uses the legacy JWT secret (HS256), copy that secret into `SUPABASE_JWT_SECRET`.
5. **Fill in the settings file.** Run `cp .env.supabase-test.example .env.supabase-test` and fill it in. This file is git-ignored. It needs:
   - the project ref
   - the project URL
   - the publishable (anon) key
   - the service-role (secret) key, which goes only in the backend line
   - the legacy JWT secret, if step 4 says you need it
   - the two test accounts' emails and passwords
6. **Run the app against the test project:**
   ```bash
   cd backend && TRITON_ENV_FILE=../.env.supabase-test uvicorn main:app --reload
   cd frontend && set -a && source ../.env.supabase-test && set +a && npm run dev
   ```
   With `TRITON_ENV_FILE` set, the backend loads only that file, never `backend/.env`. Test data goes to `backend/data/supabase-test/`. To check isolation by hand, sign in as Alice and Bob in two browser profiles.
7. **Run the live tests:**
   ```bash
   cd backend && set -a && source ../.env.supabase-test && set +a
   TRITON_LIVE_SUPABASE_TESTS=1 pytest tests/integration -v
   ```
   They sign in both accounts and check the following:
   - real tokens are accepted, and tampered ones are rejected
   - Bob can't read, change or delete Alice's rows through the API
   - a signed-in user, or the bare anon key, can't read or change rows by calling Supabase's REST API directly. With v4 applied, table privileges refuse this (401/403), so the RLS policies are not reached. RLS is only checked if a project still grants direct access.
   - the old `trending_topics` view isn't public

   They delete only the rows they created (tagged `TRITON-IT-…`) and never print keys or tokens.

## Chrome extension

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select `chrome-extension/`. In the popup:

1. Open **Supabase project** and enter the project URL and its **publishable (anon) key**. The anon key is public by design; the web app ships it too. The popup refuses secret and service-role keys.
2. Sign in with your Triton TA email and password. The extension keeps its own Supabase session and sends that session's access token to the backend. It doesn't use the development bypass.
3. Open a Canvas page and press **Send to Agent**:
   - On a course's **Assignments** page (`/courses/:id/assignments`), it runs the structured Canvas import.
   - On other pages, it sends the page text to Smart Ingest.

The session is kept in `chrome.storage.session`. Content scripts on Canvas pages can't read it, and it's cleared when the browser closes, so you sign in again after a restart. Your password is never stored. Only the popup can ask the extension to make authenticated requests. The backend address defaults to `http://localhost:8000`. A deployed backend's address must also be added to `host_permissions` in `manifest.json`.

## Runtime data

In the browser, saved course lists and the last active course are stored per account (keyed by Supabase user ID, or `local-dev`). One account never starts from another account's saved list.

Each user's local data lives in `backend/data/users/<user-id>/`: their course list, document list, calendars, homework mistakes and seeded syllabi. The Chroma index in `backend/data/chroma_db/` keeps one collection per user and course. `backend/data/` is git-ignored except for `backend/data/seed/`, which holds sample data:

- two sample courses (MATH 20C and CSE 12)
- a sample CSE 12 syllabus (Spring 2026 dates, so they're in the past)
- a few example homework mistakes
- an empty document registry

`python scripts/init_data.py [--user <user-id>]` copies any missing sample files into that user's folder (default `local-dev`) and leaves existing files alone.

### Data from before sign-in was required

Older versions stored data with no owner, directly under `backend/data/` and in Chroma collections named `course_<id>`. The app no longer reads any of it, and it is never assigned to whoever signs in. To give it to one specific person:

```bash
cd backend
python scripts/claim_legacy_data.py --user <their-supabase-user-id>          # dry run: lists what would be copied
python scripts/claim_legacy_data.py --user <their-supabase-user-id> --apply  # copies it
```

The script:

- copies and never moves; the originals stay in place
- never overwrites files the user already has
- runs its dry run on a temporary copy of the index, so the real one isn't touched
- records the first claim, and refuses a claim for a different user afterwards unless you pass `--allow-second-owner`

## Project structure

```
.
├── .github/workflows/ci.yml       # Backend, frontend and extension jobs
├── backend/
│   ├── main.py                    # FastAPI app, CORS, router registration
│   ├── routers/
│   │   ├── chat.py                # POST /api/chat (SSE streaming tutor)
│   │   ├── documents.py           # PDF upload and document list
│   │   ├── calendar.py            # Smart Ingest, Canvas import, calendar events
│   │   ├── homework.py            # Homework mistakes, briefing, deep dive
│   │   ├── courses.py             # Course registry
│   │   ├── syllabus.py            # Seeded syllabus and countdown
│   │   └── trends.py              # Your open topics
│   ├── services/
│   │   ├── auth.py                # Access-token verification, dev bypass
│   │   ├── user_storage.py        # Per-user local file layout
│   │   ├── canvas_import.py       # Canvas assignments → calendar events
│   │   ├── llm_service.py         # Ollama calls and date/event extraction
│   │   ├── rag_service.py         # ChromaDB indexing and retrieval
│   │   ├── embedding_service.py   # sentence-transformers model
│   │   ├── pdf_service.py         # PDF parsing and chunking
│   │   ├── countdown_service.py   # Next-exam countdown
│   │   └── supabase_service.py    # Optional Supabase storage (service role, user-scoped)
│   ├── models/                    # Pydantic schemas, system prompts
│   ├── scripts/
│   │   ├── init_data.py           # Gives a user the sample data
│   │   ├── claim_legacy_data.py   # Copies pre-auth data to one chosen user
│   │   └── ingest_pdf.py          # Index a PDF from the command line
│   ├── supabase/                  # schema.sql and migrations v2–v5
│   ├── tests/                     # Mocked tests; tests/integration/ = live Supabase tests
│   └── data/
│       └── seed/                  # Sample data (the only committed data)
├── frontend/
│   ├── app/(dashboard)/           # Home, chat, upload, calendar, progress, course pages
│   ├── components/
│   │   ├── brand/                 # Logo, UCSD landmark icons, mascots, pixel scenes
│   │   ├── home/                  # Tide chart, King Triton, contour headline
│   │   └── …                      # Chat, calendar, upload, menu
│   └── lib/                       # API client, auth and course context, types, quarter dates
└── chrome-extension/              # Triton Smart-Scrape (Manifest V3)
    ├── canvas_scrape.js           # Canvas assignments API client
    ├── auth.js                    # Extension's own Supabase session
    └── tests/                     # node:test unit tests
```

## Known limitations and next steps

- **RLS policies are not verified.** Direct table access is revoked, so tests never reach them. Verifying them would need a test that temporarily grants access in a throwaway project.
- **Signed-out sessions keep working until the token expires.** Tokens are checked locally (signature and expiry), so a token stays valid for up to its lifetime after sign-out (Supabase default: 1 hour).
- **Live tests are manual.** They need a Supabase test project and credentials, so CI skips them.
- **Course deletion is inconsistent.** It deletes documents and local calendar files, but keeps homework mistakes, and in Supabase mode it also keeps calendar events. That contradicts what the delete dialog says.
- **The course list is always local.** In Supabase mode, only calendar events, homework mistakes and the document registry are stored in Postgres.
- **The extension only works with `*.supabase.co` projects** unless you add your auth domain to `host_permissions`.
- **Requires a local LLM.** Chat and extraction need Ollama running; there is no hosted-model option.
- **Small local model.** Apart from the fixed "no materials" reply, honesty depends on llama3.2 following the prompt. The tests stub the model, and the live checks covered only a handful of questions.
- **Retrieval always keeps its single best match,** even a weak one, so a vague question can cite a barely related note.
- **Quarter dates are hard-coded** in `frontend/lib/quarters.ts` (Fall 2026, Winter 2027) and should be checked against the Registrar's calendar.
- **The per-course page (`/course/[id]`) still uses the old dark design**; the other pages have been redesigned.
- **Not deployed.** It runs on one machine; there is no hosting, monitoring or rate limiting yet.
