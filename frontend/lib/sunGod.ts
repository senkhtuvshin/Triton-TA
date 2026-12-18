import type { CalendarEvent, Course } from "./types";
import { appNow } from "./today";

const DAY = 86_400_000;
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
// Lectures and office hours aren't deadlines, so Sun God doesn't warn about them
const NOT_DUE = new Set(["LECTURE", "OFFICE_HOURS"]);

function localDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** What Sun God says, from the shown courses' events. Exported for tests. */
export function sunGodLine(events: CalendarEvent[], courses: Course[], today: Date = appNow()): { text: string; urgent: boolean } {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const dated = events.filter((e) => e.due_date && e.due_date !== "TBD");
  if (dated.length === 0) {
    return {
      text: "Your calendar is empty. Import your Canvas assignments or upload a syllabus, and I'll watch the deadlines for you.",
      urgent: false,
    };
  }
  const next = dated
    .filter((e) => !e.completed && !NOT_DUE.has(e.type) && localDay(e.due_date).getTime() >= start)
    .sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  if (!next) {
    return { text: "Nothing due right now. Enjoy the break; I'll keep watch for new deadlines.", urgent: false };
  }
  const days = Math.round((localDay(next.due_date).getTime() - start) / DAY);
  const when =
    days === 0 ? "today" : days === 1 ? "tomorrow" : days < 7 ? `on ${weekday.format(localDay(next.due_date))}` : `on ${shortDay.format(localDay(next.due_date))}`;
  const code = courses.find((c) => c.id === next.course_id)?.code ?? "";
  const what = `${code} ${next.title}`.trim();
  return days <= 3
    ? { text: `Heads up: ${what} is due ${when}. Don't let it sneak past you.`, urgent: true }
    : { text: `Next up: ${what}, due ${when}. I'll keep watch.`, urgent: false };
}

