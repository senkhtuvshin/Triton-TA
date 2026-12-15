/**
 * UCSD quarter dates, used to place deadlines on the home page tide chart.
 *
 * `start` is the Monday of week 1 and `finalsEnd` is the last day of finals
 * week. Check new quarters against the UCSD Registrar's academic calendar
 * before adding them; these are the only hard-coded dates in the chart.
 */
export interface Quarter {
  name: string;
  start: string;      // YYYY-MM-DD, Monday of week 1
  finalsEnd: string;  // YYYY-MM-DD, last day of finals week
}

export const QUARTERS: Quarter[] = [
  { name: "Fall 2026",   start: "2026-09-28", finalsEnd: "2026-12-11" },
  { name: "Winter 2027", start: "2027-01-04", finalsEnd: "2027-03-19" },
];

/** Weeks 1–10 plus finals week. */
export const WEEK_COUNT = 11;
export const FINALS_WEEK = 11;

const DAY = 86_400_000;

/** A calendar date ("2026-10-02", or an ISO timestamp's date part) as local midnight. */
export function parseDay(value: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Whole days from `from` to `to`, by calendar date. */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);
}

/**
 * Week 1–10, or 11 for finals week, for a date in this quarter.
 * Week 0 (the days before week 1) counts as week 1. Null outside the quarter.
 */
export function weekOf(q: Quarter, day: Date): number | null {
  const start = parseDay(q.start)!;
  const end = parseDay(q.finalsEnd)!;
  if (daysBetween(start, day) < -7 || daysBetween(day, end) < 0) return null;
  const week = Math.floor(daysBetween(start, day) / 7) + 1;
  return Math.min(Math.max(week, 1), FINALS_WEEK);
}

/** Fraction 0–1 of the way through the chart (week 1 Monday → end of finals). */
export function quarterProgress(q: Quarter, day: Date): number {
  const start = parseDay(q.start)!;
  const total = WEEK_COUNT * 7;
  return Math.min(Math.max(daysBetween(start, day) / total, 0), 1);
}

export type QuarterState =
  | { kind: "in"; quarter: Quarter; week: number }
  | { kind: "break"; quarter: Quarter; next: Quarter | null }
  | { kind: "none" };

/**
 * The quarter `today` falls in. Between quarters it is the one that just
 * ended (its chart is still useful), plus the next one if known.
 */
export function quarterFor(today: Date, quarters: Quarter[] = QUARTERS): QuarterState {
  const sorted = [...quarters].sort((a, b) => a.start.localeCompare(b.start));
  for (const q of sorted) {
    const week = weekOf(q, today);
    if (week !== null) return { kind: "in", quarter: q, week };
  }
  const past = sorted.filter((q) => daysBetween(parseDay(q.finalsEnd)!, today) > 0);
  if (past.length === 0) return { kind: "none" };
  const last = past[past.length - 1];
  const next = sorted.find((q) => daysBetween(today, parseDay(q.start)!) > 0) ?? null;
  return { kind: "break", quarter: last, next };
}
