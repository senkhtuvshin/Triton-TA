"use client";
import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { useCourse } from "@/lib/CourseContext";
import { getCalendarEvents, getHomeworkErrors, ingestText } from "@/lib/api";
import type { CalendarEvent, IngestResponse } from "@/lib/types";
import { EVENT_COLORS, EVENT_INK, EVENT_LABELS, formatDueTime } from "@/lib/types";
import StackedLetters from "@/components/ui/StackedLetters";
import EventFormModal from "@/components/calendar/EventFormModal";
import { courseColor } from "@/components/calendar/CourseFilter";
import PageTiles from "@/components/layout/PageTiles";
import { Geisel } from "@/components/brand/Landmarks";
import { appNow } from "@/lib/today";

const displayFont = { fontFamily: "var(--font-display)" };
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";
const blueButton =
  `border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none ${focusRing}`;
const shortDay = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });

/** Whole calendar days from today (local time) to a YYYY-MM-DD date. */
function daysFromToday(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const now = appNow();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
}

function localDate(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex gap-1.5 py-2" aria-label={label}>
      <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
      <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
      <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
    </div>
  );
}

// ── Paste deadlines (Smart Ingest) ────────────────────────────────────────

function IngestPanel({
  courseId,
  onNewEvents,
  onDraftEvents,
}: {
  courseId: string;
  onNewEvents: (events: CalendarEvent[]) => void;
  onDraftEvents: (drafts: CalendarEvent[]) => void;
}) {
  const [text,   setText]   = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [msg,    setMsg]    = useState("");

  const handleIngest = async () => {
    if (!text.trim()) return;
    setStatus("loading");
    setMsg("");
    try {
      const res: IngestResponse = await ingestText(text, courseId, "scraped");
      const drafts = res.draft_events ?? [];
      const parts: string[] = [];
      if (res.events_extracted > 0)
        parts.push(`${res.events_extracted} event${res.events_extracted !== 1 ? "s" : ""} added to your calendar`);
      if (drafts.length > 0)
        parts.push(`${drafts.length} found without a date (below)`);
      setStatus("ok");
      setMsg(parts.length ? `${parts.join(", ")}.` : "No dated events found. Try pasting the part of the page that lists dates.");
      if (res.events.length) onNewEvents(res.events);
      if (drafts.length) onDraftEvents(drafts);
      setText("");
    } catch (e) {
      setStatus("error");
      setMsg(e instanceof Error ? `That didn't work: ${e.message}. Check that the backend and Ollama are running.` : "That didn't work. Try again.");
    }
  };

  return (
    <section className="border-2 border-[#182B49] bg-white p-5 shadow-[6px_6px_0_#FFCD00]" aria-labelledby="ingest-title">
      <h2 id="ingest-title" className="text-xl font-bold" style={displayFont}>Paste in deadlines</h2>
      <p className="mt-1 max-w-[70ch] text-[#182B49]/75">
        Paste a syllabus or a Canvas page and the dates go onto your calendar. On a Canvas Assignments page, the
        Chrome extension is more exact: it imports each assignment&apos;s real due time.
      </p>
      <label htmlFor="ingest-text" className="sr-only">Text to find dates in</label>
      <textarea
        id="ingest-text"
        value={text}
        onChange={(e) => { setText(e.target.value); setStatus("idle"); }}
        placeholder={"Week 3: Unit 1 reflection due Fri Oct 2\nMidterm: Tue Nov 3 in class\n…"}
        rows={6}
        className="mt-4 w-full resize-y border-2 border-[#182B49] bg-[#F5F7FC] px-3 py-2.5 font-mono text-sm leading-relaxed text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p
          role="status"
          className={`min-w-0 text-sm font-bold ${status === "error" ? "text-[#C8324F]" : "text-[#182B49]/75"}`}
        >
          {status === "loading" ? "Reading it…" : msg}
        </p>
        <button type="button" onClick={handleIngest} disabled={!text.trim() || status === "loading"} className={blueButton}>
          {status === "loading" ? "Finding dates…" : "Find the dates"}
        </button>
      </div>
    </section>
  );
}

// ── Events found without a date ────────────────────────────────────────────

function DraftReview({
  drafts,
  courseId,
  onConfirm,
  onDismiss,
}: {
  drafts: CalendarEvent[];
  courseId: string;
  onConfirm: (ev: CalendarEvent) => void;
  onDismiss: (id: string) => void;
}) {
  const [editing, setEditing] = useState<CalendarEvent | null>(null);

  return (
    <section className="border-2 border-[#182B49] bg-white p-5 shadow-[6px_6px_0_#F25C78]" aria-labelledby="drafts-title">
      <h2 id="drafts-title" className="text-lg font-bold" style={displayFont}>
        {drafts.length} {drafts.length === 1 ? "needs" : "need"} a date
      </h2>
      <p className="mt-1 text-sm text-[#182B49]/70">These were in what you pasted, but without a clear date.</p>
      <ul className="mt-3">
        {drafts.map((draft) => (
          <li key={draft.id} className="flex items-center justify-between gap-3 border-t-2 border-[#182B49]/10 py-2.5 first:border-t-0">
            <span className="min-w-0 truncate font-bold">{draft.title}</span>
            <span className="flex shrink-0 gap-2">
              <button type="button" onClick={() => setEditing(draft)} className={`${blueButton} px-3 py-1 text-sm`}>
                Set date
              </button>
              <button type="button" onClick={() => onDismiss(draft.id)}
                      className={`px-2 py-1 text-sm font-bold text-[#182B49]/65 underline-offset-4 hover:underline ${focusRing}`}>
                Skip
              </button>
            </span>
          </li>
        ))}
      </ul>

      {editing && (
        <EventFormModal
          courseId={courseId}
          prefill={editing}
          onSave={(ev) => { onConfirm(ev); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

// ── Coming up ──────────────────────────────────────────────────────────────

function ComingUp({ events, courseId, onManualAdd }: { events: CalendarEvent[]; courseId: string; onManualAdd: (ev: CalendarEvent) => void }) {
  const [showAdd, setShowAdd] = useState(false);
  const upcoming = events
    .filter((e) => e.due_date && e.due_date !== "TBD" && !e.completed && daysFromToday(e.due_date) >= 0)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .slice(0, 6);

  return (
    <>
      {upcoming.length === 0 ? (
        <p className="text-[#182B49]/70">Nothing coming up. Paste in deadlines above, or add one by hand.</p>
      ) : (
        <ol>
          {upcoming.map((ev) => {
            const days = daysFromToday(ev.due_date);
            const time = formatDueTime(ev);
            return (
              <li key={ev.id} className="grid grid-cols-[6.5rem_1fr] gap-3 border-t-2 border-[#182B49]/10 py-2.5 first:border-t-0">
                <span className={days <= 3 ? "font-bold text-[#C8324F]" : "text-[#182B49]/70"}>
                  {days === 0 ? "Today" : days === 1 ? "Tomorrow" : shortDay.format(localDate(ev.due_date))}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-bold">{ev.title}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-[#182B49]/65">
                    <span className="px-1.5 text-xs font-bold" style={{ background: EVENT_COLORS[ev.type], color: EVENT_INK[ev.type] }}>
                      {EVENT_LABELS[ev.type]}
                    </span>
                    {time && <span>{time}</span>}
                    {ev.weight > 0 && <span>{ev.weight}% of your grade</span>}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}

      <button
        type="button"
        onClick={() => setShowAdd(true)}
        className={`mt-3 flex w-full items-center justify-center gap-1.5 border-2 border-dashed border-[#182B49]/40 py-2 font-bold text-[#182B49]/70 transition hover:border-[#1F4FD1] hover:bg-white hover:text-[#1F4FD1] ${focusRing}`}
      >
        <Plus size={16} strokeWidth={2.5} /> Add one by hand
      </button>

      {showAdd && (
        <EventFormModal
          courseId={courseId}
          onSave={(ev) => { onManualAdd(ev); setShowAdd(false); }}
          onClose={() => setShowAdd(false)}
        />
      )}
    </>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

export default function CoursePage() {
  const params      = useParams();
  const router      = useRouter();
  const urlCourseId = typeof params.courseId === "string" ? params.courseId : "";

  const { courses, triggerRefresh } = useCourse();
  const courseIndex = courses.findIndex((c) => c.id === urlCourseId);
  const course = courses[courseIndex];

  const [events,        setEvents]        = useState<CalendarEvent[]>([]);
  const [draftEvents,   setDraftEvents]   = useState<CalendarEvent[]>([]);
  const [errorCount,    setErrorCount]    = useState(0);
  const [eventsLoading, setEventsLoading] = useState(true);

  const loadData = useCallback(async () => {
    if (!urlCourseId) return;
    setEventsLoading(true);
    try {
      const [calRes, errRes] = await Promise.allSettled([
        getCalendarEvents(urlCourseId),
        getHomeworkErrors(urlCourseId),
      ]);
      if (calRes.status === "fulfilled") setEvents(calRes.value.events);
      if (errRes.status === "fulfilled") {
        setErrorCount(errRes.value.errors.filter((e) => e.status === "unresolved").length);
      }
    } finally {
      setEventsLoading(false);
    }
  }, [urlCourseId]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleNewEvents = (evs: CalendarEvent[]) => {
    setEvents((prev) => [...prev, ...evs]);
    triggerRefresh();
  };
  const handleDraftEvents = (evs: CalendarEvent[]) => setDraftEvents((prev) => [...prev, ...evs]);
  const handleDraftConfirm = (ev: CalendarEvent) => {
    setDraftEvents((prev) => prev.filter((d) => d.title !== ev.title));
    setEvents((prev) => [...prev, ev]);
    triggerRefresh();
  };
  const handleDraftDismiss = (id: string) => setDraftEvents((prev) => prev.filter((d) => d.id !== id));
  const handleManualAdd = (ev: CalendarEvent) => {
    setEvents((prev) => [...prev, ev]);
    triggerRefresh();
  };

  const pageShell = "relative h-full overflow-y-auto bg-[var(--page)] text-[#182B49]";
  const pageFont = { fontFamily: "var(--font-reading), system-ui, sans-serif" };

  // Unknown course
  if (!course && courses.length > 0) {
    return (
      <div className={pageShell} style={pageFont}>
        <div className="mx-auto max-w-3xl px-5 pt-24 sm:px-10">
          <h1 className="text-3xl font-bold" style={displayFont}>That course isn&apos;t on your list.</h1>
          <p className="mt-3 text-[#182B49]/75">
            There&apos;s no course called <code className="bg-white px-1.5 font-bold">{urlCourseId}</code> for your account.
            Add it from the menu, or go back home.
          </p>
          <button type="button" onClick={() => router.push("/home")} className={`mt-6 ${blueButton}`}>Back to home</button>
        </div>
      </div>
    );
  }

  const code = course?.code ?? urlCourseId.replace(/_/g, " ").toUpperCase();
  const dueSoon = events.filter((e) => {
    if (!e.due_date || e.due_date === "TBD" || e.completed) return false;
    const days = daysFromToday(e.due_date);
    return days >= 0 && days <= 14;
  }).length;

  return (
    <div className={pageShell} style={pageFont}>
      <div className="relative mx-auto max-w-6xl px-5 pb-16 pt-20 sm:px-10">
        {/* ── Header ───────────────────────────────────────────── */}
        <div className="group flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-bold text-[#182B49]/60">
              <span
                className="h-3 w-3 outline outline-1 outline-[#182B49]/50"
                style={{ background: courseColor(Math.max(courseIndex, 0)) }}
                aria-hidden="true"
              />
              Course hub
            </p>
            <h1 className="mt-1 text-[clamp(2.25rem,6vw,4rem)] font-bold leading-[1.05] tracking-tight" style={displayFont}>
              <StackedLetters text={code} />
            </h1>
            {course?.name && course.name !== course.code && (
              <p className="mt-1 text-xl text-[#182B49]/75">{course.name}</p>
            )}
            <p className="mt-3 text-lg text-[#182B49]/75">
              {eventsLoading
                ? " "
                : `${events.length} event${events.length === 1 ? "" : "s"} on the calendar, ${dueSoon} due in the next 14 days, ${errorCount} open mistake${errorCount === 1 ? "" : "s"}.`}
            </p>
          </div>
          <Geisel size={104} className="hidden shrink-0 sm:block" />
        </div>

        {/* ── Paste in deadlines, then any drafts ───────────────── */}
        <div className="mt-10 space-y-6">
          <IngestPanel courseId={urlCourseId} onNewEvents={handleNewEvents} onDraftEvents={handleDraftEvents} />
          {draftEvents.length > 0 && (
            <DraftReview drafts={draftEvents} courseId={urlCourseId} onConfirm={handleDraftConfirm} onDismiss={handleDraftDismiss} />
          )}
        </div>

        {/* ── Coming up + go to ─────────────────────────────────── */}
        <div className="mt-12 grid gap-10 lg:grid-cols-[3fr_2fr]">
          <section aria-labelledby="upcoming-title">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 id="upcoming-title" className="text-xl font-bold" style={displayFont}>Coming up</h2>
              <button type="button" onClick={() => router.push("/calendar")}
                      className={`text-sm font-bold text-[#1F4FD1] underline-offset-4 hover:underline ${focusRing}`}>
                Open the calendar
              </button>
            </div>
            {eventsLoading ? <Loading label="Loading events" /> : <ComingUp events={events} courseId={urlCourseId} onManualAdd={handleManualAdd} />}
          </section>

          <section aria-labelledby="goto-title">
            <h2 id="goto-title" className="mb-3 text-xl font-bold" style={displayFont}>Go to</h2>
            <PageTiles only={["/chat", "/calendar", "/upload", "/progress"]} />
          </section>
        </div>
      </div>
    </div>
  );
}
