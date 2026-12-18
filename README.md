# Triton TA

A study helper for UCSD classes. It reads your own course notes, pulls your deadlines out of Canvas, keeps track of the homework problems you got wrong, and has a TA (King Triton) who asks you questions instead of just giving you the answer.

![Home page in week 6: the quarter drawn as a tide, with King Triton](docs/screenshots/home.jpg)

> **Demo video:** _coming soon_ (a 90-second walkthrough)
>
> **Status:** a personal project. It runs on my laptop and isn't deployed yet. Not an official UC San Diego project.

## Why I made it

Every class keeps its stuff somewhere different. Deadlines are on Canvas, the syllabus is a PDF, notes are in another PDF, and the stuff I actually struggled with is in my head until I forget it. When I asked a general chatbot about a class, it would confidently make up things about the course.

The campus tools haven't made this easier. This year UCSD replaced WebReg with a new registration system, TSS. During Winter 2027 registration it went down across campus while people were in the middle of signing up, and for a while a lot of us, me included, couldn't register for classes at all. That made me want at least one school tool that I understood and could count on.

So I wanted one place that:

- only answers course questions from **my** materials, and says so when it doesn't know
- knows my real deadlines, including the exact time something is due
- remembers which topics I keep getting wrong, and brings them up before exams
- makes me work through problems instead of handing me answers

## What it does

| | |
|---|---|
| **Chat with King Triton** | Ask about your course. He answers from the PDFs you uploaded and your calendar, and every answer says what it was based on: your notes, your calendar, or general background. He asks guiding questions instead of giving away homework answers. |
| **Canvas import** | A Chrome extension reads your Canvas Assignments page and imports every assignment with its exact due date and time. Importing twice doesn't create duplicates. |
| **Calendar** | All your deadlines in one place. Sun God tells you what's due next. Days before an exam you still have open mistakes for get striped. |
| **Progress** | Log homework problems you got wrong. Warren Bear keeps track, and you can get a 3-step plan to fix each one. |
| **Home page** | Your quarter drawn as a tide: one column per week, and the water rises with how much is due. |
| **Accounts** | Each person signs in and only ever sees their own notes, deadlines and mistakes. |

<table>
  <tr>
    <td><img src="docs/screenshots/chat.jpg" alt="Chat: asked about the chain rule, King Triton remembers the logged Homework 4 mistake and asks a guiding question, citing two passages from the uploaded notes"></td>
    <td><img src="docs/screenshots/calendar.jpg" alt="Calendar for February with four courses, Sun God's warning about tomorrow's deadline, and striped study-pulse weeks before exams"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/progress.jpg" alt="Progress page: three logged MATH 20C mistakes, one unresolved, with Warren Bear"></td>
    <td><img src="docs/screenshots/menu.jpg" alt="The menu, with a UCSD landmark for each page"></td>
  </tr>
</table>

<sub>The screenshots use a made-up Winter 2027 quarter (four courses, sample notes and mistakes) on a local test account, not my real classes. The chat answer is a real, unedited reply from the local model.</sub>

## Two bugs I'm glad I found

**1. The calendar had the wrong dates.** The first Canvas import put one assignment on four different days and missed the final. The extension was grabbing the whole page as text, which had the same rows in it several times, and then asking an AI model to match titles with dates. It mixed up "Due" and "Available until" dates. I switched to reading Canvas's own assignment data, which already has each assignment's ID, title and due time together, so there's no AI guessing. Now all six due dates match Canvas, and importing again changes nothing.

**2. The TA made up a whole course.** I asked "What are the main topics of HIUS 146?" with nothing uploaded. HIUS 146 is a U.S. history class, and it answered with machine learning and computer vision. Part of the reason was embarrassing: my own prompt told the model the student was "in the AI major", and told it to "answer from general knowledge" when nothing matched. I removed both. Now, when it knows nothing about a course, it says so and asks for the syllabus, and the server doesn't even ask the model. Later I found a second bug: on Dec 14 it said it didn't know when my final essay was due, because it was only being shown upcoming deadlines. Both have tests now that fail on the old code.

The full write-ups, with file names and test results, are in [docs/TECHNICAL.md](docs/TECHNICAL.md#case-study-the-canvas-import-bug).

## How it works (short version)

- **Website:** Next.js and TypeScript.
- **Server:** Python (FastAPI). It checks who you are on every request, so nobody can read someone else's data by editing a request.
- **AI:** a model that runs on my own laptop (Llama 3.2 through Ollama), so notes never leave the computer. Your PDFs are split into small passages, and the ones closest to your question are given to the model.
- **Accounts and storage:** Supabase for sign-in and the database.
- **Chrome extension:** does the Canvas import, using the Canvas login you already have.

## How I tested it

- **148 automated server tests.** They cover sign-in, users not being able to see each other's data, the Canvas import, the TA not making things up, deleting a course completely, and more.
- **20 extension tests and 18 website tests.**
- **6 tests against a real Supabase test project.** For example, they check that a second account can't read or change the first account's data.
- **By hand, with two test accounts:** a real Canvas course, and making sure each account only saw its own stuff.
- **GitHub Actions** runs the automated tests on every pull request.

The automated tests use a fake stand-in for the AI model, so they check what the model is told, not exactly what it says back. I checked the real answers by hand.

## Run it yourself

The quickest way to try it is local mode, which skips accounts. You need Python 3.10+, Node 18+, and [Ollama](https://ollama.com).

```bash
ollama pull llama3.2

# server
cp .env.example backend/.env          # then set AUTH_DEV_BYPASS=true in backend/.env
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python scripts/init_data.py           # sample data for the local user
uvicorn main:app --reload             # http://localhost:8000

# website (second terminal)
cd frontend && npm install && npm run dev
```

Then open http://localhost:3000. Real accounts with Supabase, the Chrome extension and the tests are all covered in [docs/TECHNICAL.md](docs/TECHNICAL.md#getting-started).

## What's not done yet

- It isn't online yet. I want to add a demo mode with sample data so people can try it without making an account.
- The local AI model is small, so it still slips sometimes. The "I don't know this course" reply is guaranteed, but other answers depend on the model following its instructions.
- Quarter dates are typed in by hand for now.

The full list is in [docs/TECHNICAL.md](docs/TECHNICAL.md#known-limitations-and-next-steps).


