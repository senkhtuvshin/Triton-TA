# Demo video plan (about 90 seconds)

Goal: someone who never opens the app should understand what it does and see the two things that make it different, honest answers and real Canvas deadlines, in under two minutes.

## Before you record

- [ ] Use the **Alice test account**, not your own. The menu shows the signed-in email.
- [ ] **Don't show your real Canvas page.** The Assignments page shows your grades (like "36/40 pts") and your name. Show the calendar *after* the import instead, or crop or blur the Canvas part.
- [ ] Upload one **made-up** PDF of notes to HIUS 146 (a page or two of your own sample notes), so one chat answer can come from notes and show its sources.
- [ ] Close other tabs, hide the bookmarks bar, and set browser zoom to 110% so text is readable in the video.
- [ ] Have Ollama running and ask each question once beforehand, so the model is warmed up and answers fast.
- [ ] Turn on Do Not Disturb so no notifications pop up.

## How to record (Mac)

1. Press **Cmd + Shift + 5**, choose "Record Selected Portion", and draw the box around the browser window.
2. Under Options, turn the microphone on if you want to narrate (or record silently and add captions later).
3. Click Record. Stop with the stop button in the menu bar.
4. Trim the start and end in QuickTime (Edit, then Trim). iMovie works if you want captions.

## Shot list

| # | Time | What's on screen | What to do | What to say (or caption) |
|---|---|---|---|---|
| 1 | 0:00–0:08 | Home page loading | Let the tide rise and King Triton come up out of the water | "This is Triton TA, a study helper I built for my UCSD classes." |
| 2 | 0:08–0:18 | Home page | Hover the tide so it ripples, point at the week columns | "The home page shows my whole quarter as a tide. Each column is a week, and the water rises with how much was due." |
| 3 | 0:18–0:30 | Calendar | Click Dec 11 to open the take-home final | "My deadlines come straight from Canvas with a Chrome extension, with the exact due time. The first version got these dates wrong, and fixing it taught me a lot." |
| 4 | 0:30–0:45 | Chat | Ask "What are the main topics of HIUS 146?" with no HIUS notes uploaded (use a different course for this shot if HIUS has notes now) | "When it doesn't have my course materials, it says so instead of making something up. An earlier version invented a whole AI syllabus for my history class." |
| 5 | 0:45–1:00 | Chat | Ask "When was my final essay for this class?" | "Every answer says where it came from. This one came from my calendar." |
| 6 | 1:00–1:12 | Chat | Ask a question your sample notes answer, then open "Show sources" | "And this one came from notes I uploaded, so it shows which file." |
| 7 | 1:12–1:22 | Menu | Open the menu and hover a few tiles | "Every page has a UCSD landmark: Sun God watches the calendar, Warren Bear tracks the problems I got wrong." |
| 8 | 1:22–1:30 | README or the GitHub page | Scroll to the testing section | "Each user only sees their own data, and it's covered by about 180 automated tests. The code is on my GitHub." |

Keep it to one take per shot. Small mistakes are fine; it should feel like a real person showing their project.

## Putting it in the README

**Option A: upload to GitHub directly (simplest).**

1. On github.com, open `README.md` and click the pencil (edit) icon.
2. Drag the `.mp4` file into the editor. GitHub uploads it and inserts a link.
3. Put that link where it says "Demo video: coming soon", then commit.

The video plays right inside the README. GitHub's limit is 10 MB on a free account, so trim it or export at 1080p.

**Option B: YouTube.** Upload it as **Unlisted**, then link it from the README with a screenshot:

```markdown
[![Watch the demo](docs/screenshots/home.jpg)](https://youtu.be/YOUR_VIDEO_ID)
```

**Also useful:** a short GIF (5–8 seconds) of the tide rising or the chat answering, at the very top of the README. People who won't click play will still see it move. You can make one from the video with a free tool like Gifski.
