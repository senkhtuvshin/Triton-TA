/**
 * The home page tide chart: a quarter drawn as pixel-block water whose level
 * rises with how much is due each week, with each deadline as a block on the
 * surface. Pure functions, so the shape can be tested without rendering.
 */
import { formatDueTime, type CalendarEvent } from "./types";
import { FINALS_WEEK, WEEK_COUNT, daysBetween, parseDay, weekOf, type Quarter } from "./quarters";

export const COLS_PER_WEEK = 4;   // pixel columns per week; also max blocks shown per week
export const ROWS = 10;           // pixel rows in the chart
const BASE_LEVEL = 2;             // calm water when nothing is due
const MAX_LEVEL = ROWS - 2;       // leave a row for deadline blocks

export type DeadlineKind = "exam" | "soon" | "due" | "past" | "done";

export interface Deadline {
  id: string;
  title: string;
  courseCode: string;
  day: Date;
  time: string | null;      // "11:59 PM PST" when the exact time is known
  kind: DeadlineKind;
}

export interface TideWeek {
  week: number;            // 1–10, 11 = finals
  deadlines: Deadline[];   // in date order
  level: number;           // water height in rows
}

export interface Tide {
  weeks: TideWeek[];
  columns: number[];       // water height per pixel column
}

const isExam = (ev: CalendarEvent) => ev.type === "EXAM";
/** Lectures and office hours are events, not things that are due. */
const isDue = (ev: CalendarEvent) => ev.type === "EXAM" || ev.type === "ASSIGNMENT" || ev.type === "QUIZ";

export function kindOf(ev: CalendarEvent, day: Date, today: Date): DeadlineKind {
  if (ev.completed) return "done";
  const until = daysBetween(today, day);
  if (isExam(ev)) return "exam";      // exams stay visible after they're over
  if (until < 0) return "past";
  return until >= 0 && until <= 3 ? "soon" : "due";
}

/** Events with a real date, as deadlines labelled with their course code. */
export function toDeadlines(
  events: (CalendarEvent & { courseCode: string })[],
  today: Date,
): Deadline[] {
  const out: Deadline[] = [];
  for (const ev of events) {
    const day = parseDay(ev.due_date);
    if (!day || !isDue(ev)) continue;   // "TBD", lectures, office hours
    out.push({ id: ev.id, title: ev.title, courseCode: ev.courseCode, day,
               time: formatDueTime(ev), kind: kindOf(ev, day, today) });
  }
  return out.sort((a, b) => a.day.getTime() - b.day.getTime());
}

/** Water level for a week: one step per deadline, exams weigh double. Past work still counts: it was that week's load. */
export function levelFor(deadlines: Deadline[]): number {
  const load = deadlines.reduce((sum, d) => sum + (d.kind === "exam" ? 2 : 1), 0);
  return Math.min(MAX_LEVEL, Math.round(BASE_LEVEL + load * 1.5));
}

export function buildTide(quarter: Quarter, deadlines: Deadline[]): Tide {
  const weeks: TideWeek[] = Array.from({ length: WEEK_COUNT }, (_, i) => ({ week: i + 1, deadlines: [], level: BASE_LEVEL }));
  for (const d of deadlines) {
    const w = weekOf(quarter, d.day);
    if (w !== null) weeks[w - 1].deadlines.push(d);
  }
  for (const w of weeks) w.level = levelFor(w.deadlines);

  // Smooth between week centres and add a small swell, so it reads as water
  // rather than a bar chart, while each week's own columns stay near its level.
  const columns: number[] = [];
  const total = WEEK_COUNT * COLS_PER_WEEK;
  for (let x = 0; x < total; x++) {
    const pos = (x + 0.5) / COLS_PER_WEEK - 0.5;          // in week units, centre of week 0 = 0
    const i = Math.min(Math.max(Math.floor(pos), 0), WEEK_COUNT - 1);
    const j = Math.min(i + 1, WEEK_COUNT - 1);
    const t = Math.min(Math.max(pos - i, 0), 1);
    const ease = t * t * (3 - 2 * t);
    const level = weeks[i].level * (1 - ease) + weeks[j].level * ease;
    const swell = Math.sin(x * 0.45) * 0.4;
    columns.push(Math.min(MAX_LEVEL, Math.max(1, Math.round(level + swell))));
  }
  return { weeks, columns };
}

export const weekLabel = (week: number) => (week === FINALS_WEEK ? "Finals" : `Week ${week}`);
