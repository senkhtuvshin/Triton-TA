# Triton TA

A course-specific AI study assistant for UCSD students. Each course gets a tutor that answers from your uploaded course material, knows your deadlines, and uses the Socratic method instead of handing out answers.

The LLM (Ollama), vector index and app data run on your machine. Sign-in uses Supabase Auth, and every API request is checked against a verified Supabase access token. Each user's documents, calendar, mistakes and courses are kept separate. For local development without Supabase there's an opt-in bypass.

> **Status:** prototype. It hasn't been deployed or tested against a real Supabase project yet. See [Known limitations](#known-limitations).

## Features

- **Socratic TA chat.** Streams answers grounded in your uploaded PDFs, the course calendar, the list of documents you've uploaded, and your logged homework mistakes. When a question touches a topic you've struggled with, the tutor checks that first.
- **PDF upload.** Splits PDFs into overlapping chunks and indexes them for retrieval. Uploading a syllabus also extracts its dated events into the calendar.
- **Smart Ingest.** Paste syllabus or Canvas text, or give a public Google Doc ID, and the LLM extracts exams, assignments and quizzes into the calendar. Undated exam lines come back as drafts to confirm.
- **Calendar and countdown.** Merges seeded syllabus events, ingested events and manual entries, and shows a countdown to the next exam.
- **Progress tracking.** Log homework mistakes, move them through unresolved → reviewing → mastered, and generate a three-step recovery plan ("deep dive") or a daily briefing.
- **Your open topics.** Counts your own unresolved mistakes by topic. Topics are never pooled across users.
- **Chrome extension (Triton Smart-Scrape).** Sends the text of a Canvas page to Smart Ingest, signed in with your own account.

## Tech stack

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

## Project structure

```
.
├── backend/
│   ├── main.py                    # FastAPI app, CORS, router registration
│   ├── routers/
│   │   ├── chat.py                # POST /api/chat (SSE streaming tutor)
│   │   ├── documents.py           # PDF upload and document list
│   │   ├── calendar.py            # Smart Ingest and calendar events
│   │   ├── homework.py            # Homework mistakes, briefing, deep dive
│   │   ├── courses.py             # Course registry
│   │   ├── syllabus.py            # Seeded syllabus and countdown
│   │   └── trends.py              # Trending topics
│   ├── services/
│   │   ├── auth.py                # Access-token verification, dev bypass
│   │   ├── user_storage.py        # Per-user local file layout
│   │   ├── llm_service.py         # Ollama calls and date/event extraction
│   │   ├── rag_service.py         # ChromaDB indexing and retrieval
│   │   ├── embedding_service.py   # sentence-transformers model
│   │   ├── pdf_service.py         # PDF parsing and chunking
│   │   ├── countdown_service.py   # Next-exam countdown
│   │   └── supabase_service.py    # Optional Supabase storage
│   ├── models/                    # Pydantic schemas, system prompts
│   ├── scripts/
│   │   ├── init_data.py           # Gives a user the sample data
│   │   ├── claim_legacy_data.py   # Copies pre-auth data to one chosen user
│   │   └── ingest_pdf.py          # Index a PDF from the command line
│   ├── supabase/                  # SQL schema for the optional Supabase mode
│   └── data/
│       └── seed/                  # Sample data (the only committed data)
├── frontend/
│   ├── app/(dashboard)/           # Home, chat, upload, calendar, progress, course pages
│   ├── components/
│   └── lib/                       # API client, auth and course context, types
└── chrome-extension/              # Triton Smart-Scrape (Manifest V3)
```

## Running locally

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

- **With Supabase (normal):** set `SUPABASE_URL` to your project URL. Set `SUPABASE_JWT_SECRET` too, but only if the project still signs tokens with the legacy shared secret. In the frontend, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (see below), then sign in.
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

### Tests

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

Tests run against temporary storage with a fake embedder and a stubbed LLM, so they need neither Ollama nor the embedding model and never touch `backend/data/`. Auth tests sign real tokens with throwaway local keys, and the server verifies them exactly as it would in production; only the download of the public keys is replaced. The tests cover:

- `test_auth.py`: valid tokens, plus forged, expired, wrongly issued and otherwise invalid ones; the dev bypass; and a check that every API route requires sign-in
- `test_ownership_local.py`: in local storage, one user can't read, change or delete another user's data
- `test_supabase_authorization.py`: the same checks in Supabase storage mode, using an in-memory fake of the Supabase client rather than a real database
- `test_legacy_claim.py`: the legacy-data migration script
- `test_api_behavior.py`: general behavior, including the positive control that an owner can retrieve their own document

Frontend and extension unit tests:

```bash
cd frontend && npm test             # per-account course lists (Vitest)
cd chrome-extension && npm test     # extension sign-in and token handling (node:test)
```

**Mocked vs. live.** Everything above is mocked: no real Supabase project, database or backend is contacted. `backend/tests/integration/` holds live tests against a real Supabase *test* project. They're skipped unless you opt in (see below), and they're the only tests that check the real database and its row-level security.

When a known bug is found, add a test marked `@pytest.mark.xfail(strict=True)` with the confirmed reason. When a fix makes it pass, pytest fails until the marker is removed.

GitHub Actions (`.github/workflows/ci.yml`) runs on every pull request and on pushes to `main`. It runs the backend tests (live tests skip), the frontend type check, lint, unit tests and production build, and the extension unit tests.

### Testing against a Supabase test project

Use a separate, throwaway Supabase project. The live tests won't run unless the project ref you name matches the URL.

1. **Create the project.** In the Supabase dashboard, create a new project (for example `triton-ta-test`). Note its ref, the subdomain in `https://<ref>.supabase.co`.
2. **Create the tables.** In that project's SQL Editor, run `backend/supabase/schema.sql`, then `migrations_v2.sql`, then `migrations_v3_drop_trending_view.sql`, then `migrations_v4_table_privileges.sql`, then `migrations_v5_assignment_external_ids.sql` (Canvas assignment ids and exact due times). Newer Supabase projects don't grant table access automatically, so without v4 the backend gets "permission denied".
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
   - row-level security blocks direct database access between users, and blocks the bare anon key
   - the old `trending_topics` view isn't public

   They delete only the rows they created (tagged `TRITON-IT-…`) and never print keys or tokens.

### Chrome extension

Open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and select `chrome-extension/`. In the popup:

1. Open **Supabase project** and enter the project URL and its **publishable (anon) key**. The anon key is public by design; the web app ships it too. The popup refuses secret and service-role keys.
2. Sign in with your Triton TA email and password. The extension keeps its own Supabase session and sends that session's access token to the backend. It doesn't use the development bypass.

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

## How it works

1. Sign in, then add a course in the sidebar. Its ID comes from the course code (`CSE 21` becomes `cse_21`). Two users with the same course ID still have completely separate courses.
2. Upload PDFs or paste text into Smart Ingest. PDFs are chunked, embedded and stored in your own collection for that course. Re-uploading a file with the same name replaces the earlier version. Smart Ingest asks the LLM for dated events, falls back to a regex scan if it finds none, and saves them to the course calendar.
3. Ask a question in chat. The backend retrieves the closest chunks, plus excerpts of your most recent upload when you ask about your homework, and adds them to the system prompt. It also adds upcoming calendar events and your unresolved mistakes, then streams the answer with source citations.

## Known limitations

- **Not yet tested against a real Supabase project.** Token verification is tested with locally signed tokens. Supabase storage is tested with an in-memory fake client, not a real Postgres database or its row-level security policies.
- **Signed-out sessions keep working until the token expires.** Tokens are checked locally (signature and expiry), so a token stays valid for up to its lifetime after sign-out (Supabase default: 1 hour).
- **Live Supabase tests haven't been run yet.** They need a test project; see above.
- **Course deletion is inconsistent.** It deletes documents and local calendar files, but keeps homework mistakes, and in Supabase mode it also keeps calendar events. That contradicts what the delete dialog says.
- **The extension only works with `*.supabase.co` projects** unless you add your auth domain to `host_permissions`.
- **Requires a local LLM.** Chat and extraction need Ollama running; there is no hosted-model option.
