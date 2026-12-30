# Pilot plan: Triton TA with real students

**Goal:** get Triton TA online as an invite-only version for 10–20 UCSD students, mostly through GDG, during Winter 2027. Measure honestly whether it helps them.

**Why:** right now the project shows that I can build things (210 automated tests), but not that it helped anyone. A pilot gives real, checkable numbers on reach, usage and whether people kept using it.

**Timeline:** Winter 2027 starts Mon, Jan 4. Target launch is week 2–3 (Jan 11–22), with check-ins in weeks 2 and 4 after launch.

---

## Where things stand (Dec 29, 2026)

**Ready:**
- Accounts and per-user privacy (Supabase auth, with tests showing one user can't read or change another's data)
- Canvas import through the Chrome extension, using Canvas's own assignment data
- Calendar, Progress, course deletion
- Winter 2027 dates are in the code (`frontend/lib/quarters.ts`)

**Not ready:**

| Gap | Why it matters |
|---|---|
| Runs only on my laptop | Nobody else can reach it |
| Chat uses a local Llama model through Ollama | It can't serve other people. It needs a hosted model with a spending cap |
| Notes search needs `sentence-transformers` (PyTorch) | It needs about 1 GB of memory, which doesn't fit free hosting plans |
| Uploaded notes are stored as files (ChromaDB on disk) | They need permanent storage on the server, or to move into Supabase (pgvector) |
| Chrome extension only talks to `localhost` | It has to point at the real server and be installable |
| No usage limits | One person or a bot could run up the AI bill |
| No "delete my account" | Students need this before trusting the app with their deadlines |
| No usage counting | Without it, there are no numbers at the end |
| No privacy note | Students should know what's stored before connecting Canvas |

---

## Phase 1: get it online (about 2 sessions)

- [x] Server setup file (`backend/Dockerfile`) with the search model built in, checked on every push by GitHub
- [x] Memory: peak about 340 MB for a 200-passage PDF, under the free plan's 512 MB
- [x] Supabase library upgraded (2.4.6 → 2.33.0) so new-style `sb_secret_` keys work; the server refuses to start if the publishable key is pasted where the secret key goes
- [x] New Supabase project `triton-ta-pilot`, with all SQL files run
- [x] Server on Render's free plan: https://triton-ta-api.onrender.com (sleeps after 15 min idle; about 1 minute to wake up)
- [x] Website on Vercel: https://triton-ta.vercel.app
- [x] End-to-end test (Dec 29): sign up, add a course, upload a PDF, chat. The answer was grounded in the PDF and checked against it
- [x] Chat can use Claude Haiku (`LLM_PROVIDER=anthropic`). Ollama stays the default for running locally
- [x] Anthropic: $5 credit, no auto-reload, $10/month limit, key expires Apr 1, 2027 (renew around Mar 25)
- [ ] Per-person limits (Phase 2)
- [x] Notes search switched to a lighter library (fastembed), same model and identical results, about 150 MB instead of ~1 GB
- [x] Course list and searchable notes moved into Supabase (`migrations_v6_hosted_storage.sql`), so the server keeps nothing on disk
- [x] Run `migrations_v6_hosted_storage.sql` on the test project (Dec 29; 9 live tests pass against it)
- [x] Run it on the pilot project (`triton-ta-pilot`)
- [x] Production settings: `APP_ENV=production`, CORS limited to the real website, dev login off, no `SUPABASE_JWT_SECRET` needed (ES256 keys)
- [x] Extension has the pilot built in (students only sign in) and a course dropdown instead of typing course ids
- [ ] Chrome Web Store listing, then set `EXTENSION_ID` on Render

## Phase 2: make it trustworthy (about 1 session)

- [x] **Delete my account** (menu → bottom): type DELETE to confirm; removes every course, deadline, mistake, note and the login. Usage counts are kept under a random id
- [x] Privacy page at `/privacy`, public, linked from sign-up and the menu
- [x] Daily limits per person (questions 50, uploads 15, recovery plans 20, Smart Ingests 10) and 1,500 questions/day for everyone. All adjustable with settings on Render
- [x] Sign-up goes through the server: **open to anyone** (any email, Dec 29 decision, to reach as many students as possible), 10 attempts per hour per address. An invite code can be switched on in Render (`SIGNUPS=invite`, `INVITE_CODES`) if spam ever shows up, with no code change
- [x] Sign-up emails: not needed. The server creates accounts already confirmed
- [ ] Turn OFF "Allow new users to sign up" in Supabase (test and pilot projects), so every account comes through the server's checks
- [ ] Forgot-password emails have the same team-only problem. For the pilot, reset a student's password by hand in Supabase (Authentication → Users), or connect a free email service later

- [x] New accounts start with no courses and an "Add your first course" step. Right now every new account gets MATH 20C and CSE 12 pre-added (`DEFAULT_COURSES` in `frontend/lib/types.ts`), left over from when the app was only mine. Found in the first live test, Dec 29

## Phase 3: measure it (about 1 session)

Count **events, never content**. No questions, notes, assignment titles or grades go into the stats.

| Event | What's counted |
|---|---|
| Signed up | an account was created |
| Imported deadlines | an import happened, and how many deadlines it added |
| Asked a question | one count per question (not the question text) |
| Logged a mistake | one count |
| Active in a week | the person used the app at least once that week |

- [x] Events table (`migrations_v7_usage_events.sql`): sign-ups, questions, uploads, imports (with counts), mistakes, recovery plans. No content
- [ ] A small script that prints the totals, and a "visit" event for weekly active users
- [ ] A 3-question feedback form for 2–3 weeks after launch:
  1. Did Triton TA help you keep track of deadlines? (1–5)
  2. Would you keep using it? (yes / maybe / no)
  3. What's one thing that annoyed you?

### Numbers to report, decided before launch

These go on the resume and in the README **as they turn out, good or bad**:

1. Students who signed up, split into UCSD emails and other emails (sign-up is open to any email)
2. **Active users**: people who imported deadlines, uploaded notes or asked a question
3. Students who imported their Canvas deadlines, and the total deadlines imported
4. Students still active 2 weeks and 4 weeks after launch
5. Average "did it help" score, and how many people answered
6. Deadline accuracy: how many imported due dates match Canvas, checked on a sample

Sign-ups can go on the resume, labeled as sign-ups ("120 students signed up"). Only people who actually used it are called "users". If a number is low, it's reported with what was learned and changed. Never round up.

**Turning sign-ups into users:** at the GDG demo, have everyone sign up and import their Canvas deadlines on the spot. Week 1 is when students load their whole quarter.

## Phase 4: launch (week 2–3)

- [ ] Publish the extension as an **unlisted** Chrome Web Store listing ($5 one-time developer fee; review takes a few days, so submit early)
- [ ] 5-minute live demo at a GDG meeting, helping people set up on the spot
- [ ] Post in the GDG Discord with the invite code and the privacy page link
- [ ] Check-in 2 weeks after launch: run the stats, send the feedback form
- [ ] Check-in 4 weeks after launch: run the stats, fix the top complaint
- [ ] Write the results in `docs/PILOT_RESULTS.md` and update the resume and README

---

## Things to watch

- **Supabase free projects pause after about a week with no activity.** A paused project can be resumed with one click for 90 days. During the pilot students keep it active, but check on it after quiet stretches (finals, spring break). If it pauses, the app stops working until it's resumed.

## Who does what

**Me (Subedei):**
- Create the Vercel, server-host and Chrome Web Store developer accounts
- Get an AI API key and put it in the private settings file myself, never in chat or in git
- Commit and push each phase
- Run the GDG announcement and demo

**Claude:**
- Code changes, tests and deploy settings for each phase
- Click-by-click setup steps for each account
- The stats script and the feedback form text

## Cost (one quarter)

| Item | Cost |
|---|---|
| Vercel (website) | free |
| Supabase (accounts, data) | free plan |
| Server host | free plan (the server stores nothing itself) |
| Hosted AI model | a few dollars, with a hard cap |
| Chrome Web Store | $5 once |
| **Total** | **a few dollars of AI usage, plus $5 once** |

## Where to share it

- **Pilot users:** GDG meetings and Discord, and classmates. Class Discords only with the moderators' OK. r/UCSD only after there's good GDG feedback, and only if its rules allow it.
- **Recruiters (after the pilot):** a LinkedIn post with a short demo video and the real numbers, plus the repo pinned on GitHub. Optional: r/SideProject or Show HN for developer feedback.
