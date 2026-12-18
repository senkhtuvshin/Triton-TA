"use client";
import { useState, useMemo } from "react";
import { ChevronLeft, ChevronRight, Check, Trash2, X } from "lucide-react";
import type { CalendarEvent, Course } from "@/lib/types";
import { EVENT_COLORS, EVENT_INK, EVENT_LABELS, formatDueTime } from "@/lib/types";
import StackedLetters from "@/components/ui/StackedLetters";
import { courseColor } from "./CourseFilter";
import { appNow } from "@/lib/today";

// ── Types ─────────────────────────────────────────────────────────────────

interface CalendarViewProps {
  events:           CalendarEvent[];
  courses:          Course[];
  activeCourses:    Set<string>;
  unresolvedTopics: Record<string, string[]>;   // courseId → topic[]
  onToggleComplete: (id: string, completed: boolean) => void;
  onDelete:         (id: string) => void;
}

type ViewMode = "month" | "week";

// ── Helpers ───────────────────────────────────────────────────────────────

function daysInMonth(year: number, month: number): number {
  return new Date(year, month + 1, 0).getDate();
}

function firstDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 1).getDay();   // 0 = Sunday
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDays(date: Date, n: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

function toIso(d: Date): string {
  // Local calendar date — toISOString() is UTC and flips to tomorrow in the evening
  return isoDate(d.getFullYear(), d.getMonth(), d.getDate());
}

const MONTHS = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December",
];
const DAY_LABELS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" });
const shortDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/** Diagonal coral stripes; stronger closer to the exam. */
function pulseBackground(intensity: number): string | undefined {
  if (intensity <= 0) return undefined;
  const a = (0.12 + intensity * 0.3).toFixed(2);
  return `repeating-linear-gradient(135deg, rgba(242,92,120,${a}) 0 6px, transparent 6px 12px)`;
}

// ── Study Pulse computation ────────────────────────────────────────────────

/**
 * Returns a map of ISO date string → pulse intensity (0–1).
 * A day "pulses" if it's within 7 days before an EXAM that has at
 * least one unresolved error topic overlapping the exam's description.
 */
function computePulse(
  events: CalendarEvent[],
  unresolvedTopics: Record<string, string[]>
): Map<string, number> {
  const pulse = new Map<string, number>();

  const exams = events.filter(
    (ev) => ev.type === "EXAM" && ev.due_date && ev.due_date !== "TBD"
  );

  for (const exam of exams) {
    const unresolved = unresolvedTopics[exam.course_id] ?? [];
    if (unresolved.length === 0) continue;

    // Check overlap: any unresolved topic keyword appears in the exam title/description
    const examText = `${exam.title} ${exam.description}`.toLowerCase();
    const hasOverlap = unresolved.some((topic) =>
      topic.toLowerCase().split(" ").some((kw) => kw.length >= 4 && examText.includes(kw))
    );
    if (!hasOverlap && unresolved.length < 2) continue;  // show pulse even without direct match if 2+ errors

    const examDate = new Date(`${exam.due_date}T00:00:00`);   // local midnight, not UTC
    for (let d = 7; d >= 1; d--) {
      const day = addDays(examDate, -d);
      const key = toIso(day);
      const intensity = (8 - d) / 8;   // 1/8 → 7/8 as we approach exam
      pulse.set(key, Math.max(pulse.get(key) ?? 0, intensity));
    }
  }

  return pulse;
}

function useEventsByDate(events: CalendarEvent[]) {
  return useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      if (!ev.due_date || ev.due_date === "TBD") continue;
      const key = ev.due_date.slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ev);
    }
    return map;
  }, [events]);
}

// ── Event chip ───────────────────────────────────────────────────────────

/** A flat block in the event type's colour, with a small square in the course's colour. */
function EventChip({ event, courses }: { event: CalendarEvent; courses: Course[] }) {
  const courseIdx = courses.findIndex((c) => c.id === event.course_id);
  const course = courses[courseIdx];
  return (
    <div
      className={`flex min-w-0 items-center gap-1.5 px-1.5 py-0.5 text-[11px] font-bold leading-tight ${event.completed ? "line-through opacity-50" : ""}`}
      style={{ background: EVENT_COLORS[event.type] ?? "#8EB1EA", color: EVENT_INK[event.type] ?? "#182B49" }}
      title={`${course?.code ?? ""} ${event.title}`.trim()}
    >
      <span
        className="h-2 w-2 shrink-0 outline outline-1 outline-[#182B49]/40"
        style={{ background: courseColor(courseIdx >= 0 ? courseIdx : 0) }}
        aria-hidden="true"
      />
      <span className="truncate">{event.title}</span>
    </div>
  );
}

function DayNumber({ day, isToday, large = false }: { day: number; isToday: boolean; large?: boolean }) {
  return (
    <span
      className={`grid place-items-center font-bold ${large ? "h-8 min-w-8 px-1 text-base" : "h-6 min-w-6 px-1 text-sm"}
        ${isToday ? "bg-[#FFCD00] text-[#182B49] outline outline-2 outline-[#182B49]" : "text-[#182B49]/75"}`}
      style={{ fontFamily: "var(--font-display)" }}
    >
      {day}
    </span>
  );
}

// ── Month Grid ───────────────────────────────────────────────────────────

function MonthGrid({
  year, month,
  events, courses, pulse,
  onSelectDay,
  selectedDay,
}: {
  year: number;
  month: number;
  events: CalendarEvent[];
  courses: Course[];
  pulse: Map<string, number>;
  onSelectDay: (day: string) => void;
  selectedDay: string | null;
}) {
  const today   = toIso(appNow());
  const total   = daysInMonth(year, month);
  const offset  = firstDayOfMonth(year, month);
  const cells: (number | null)[] = [
    ...Array(offset).fill(null),
    ...Array.from({ length: total }, (_, i) => i + 1),
  ];
  // Pad to complete last row
  while (cells.length % 7 !== 0) cells.push(null);

  const eventsByDate = useEventsByDate(events);

  return (
    <div className="flex-1 overflow-auto px-5 pb-6 sm:px-10">
      <div className="min-w-[44rem] border-2 border-[#182B49] bg-white">
        {/* Day headers */}
        <div className="grid grid-cols-7 border-b-2 border-[#182B49]">
          {DAY_LABELS.map((d) => (
            <div key={d} className="px-2 py-2 text-sm font-bold text-[#182B49]/60">
              {d}
            </div>
          ))}
        </div>

        {/* Cells */}
        <div className="grid grid-cols-7">
          {cells.map((day, idx) => {
            if (day === null) {
              return <div key={`empty-${idx}`} className="min-h-[96px] border-b border-r border-[#182B49]/10 bg-[#F5F7FC]" />;
            }

            const iso        = isoDate(year, month, day);
            const dayEvents  = eventsByDate.get(iso) ?? [];
            const pIntensity = pulse.get(iso) ?? 0;
            const isSelected = iso === selectedDay;

            return (
              <button
                type="button"
                key={iso}
                onClick={() => onSelectDay(iso)}
                aria-pressed={isSelected}
                aria-label={`${longDay.format(new Date(year, month, day))}, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}`}
                className={`group relative flex min-h-[96px] flex-col justify-start border-b border-r border-[#182B49]/10 p-1.5 text-left transition-colors hover:bg-[#EEF3FD] ${focusRing}
                  ${isSelected ? "z-10 outline outline-[3px] -outline-offset-[3px] outline-[#182B49]" : ""}`}
                style={{ backgroundImage: pulseBackground(pIntensity) }}
              >
                <div className="mb-1 flex items-center justify-between">
                  <DayNumber day={day} isToday={iso === today} />
                </div>

                {/* Up to two events as chips, then "+N more" */}
                <div className="flex flex-col gap-0.5">
                  {dayEvents.slice(0, 2).map((ev) => (
                    <EventChip key={ev.id} event={ev} courses={courses} />
                  ))}
                  {dayEvents.length > 2 && (
                    <span className="pl-0.5 text-[11px] font-bold text-[#182B49]/60">
                      +{dayEvents.length - 2} more
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── Week Grid ────────────────────────────────────────────────────────────

function WeekGrid({
  weekStart,
  events, courses, pulse,
  onSelectDay, selectedDay,
}: {
  weekStart: Date;
  events: CalendarEvent[];
  courses: Course[];
  pulse: Map<string, number>;
  onSelectDay: (day: string) => void;
  selectedDay: string | null;
}) {
  const today = toIso(appNow());
  const days  = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const eventsByDate = useEventsByDate(events);

  return (
    <div className="flex-1 overflow-auto px-5 pb-6 sm:px-10">
      <div className="grid min-w-[44rem] grid-cols-7 border-2 border-[#182B49] bg-white">
        {days.map((day) => {
          const iso        = toIso(day);
          const dayEvents  = eventsByDate.get(iso) ?? [];
          const isSelected = iso === selectedDay;

          return (
            <button
              type="button"
              key={iso}
              onClick={() => onSelectDay(iso)}
              aria-pressed={isSelected}
              aria-label={`${longDay.format(day)}, ${dayEvents.length} event${dayEvents.length === 1 ? "" : "s"}`}
              className={`flex min-h-[220px] flex-col justify-start border-r border-[#182B49]/10 p-2 text-left transition-colors last:border-r-0 hover:bg-[#EEF3FD] ${focusRing}
                ${isSelected ? "outline outline-[3px] -outline-offset-[3px] outline-[#182B49]" : ""}`}
              style={{ backgroundImage: pulseBackground(pulse.get(iso) ?? 0) }}
            >
              <div className="mb-2 flex items-center gap-2">
                <DayNumber day={day.getDate()} isToday={iso === today} large />
                <span className="text-sm font-bold text-[#182B49]/55">{DAY_LABELS[day.getDay()]}</span>
              </div>
              <div className="flex flex-col gap-1">
                {dayEvents.map((ev) => (
                  <EventChip key={ev.id} event={ev} courses={courses} />
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Day Detail Panel ─────────────────────────────────────────────────────

function DayDetail({
  date, events, courses,
  onToggleComplete, onDelete, onClose,
}: {
  date: string;
  events: CalendarEvent[];
  courses: Course[];
  onToggleComplete: (id: string, completed: boolean) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const dayEvents = events.filter((e) => e.due_date?.slice(0, 10) === date);
  const heading = longDay.format(new Date(`${date}T00:00:00`));

  return (
    <aside aria-label={`Events on ${heading}`} className="flex w-80 shrink-0 flex-col border-l-2 border-[#182B49] bg-white">
      <div className="flex items-center justify-between border-b-2 border-[#182B49] px-4 py-3">
        <h2 className="text-base font-bold" style={{ fontFamily: "var(--font-display)" }}>{heading}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close day details"
          className={`grid h-8 w-8 place-items-center text-[#182B49]/60 hover:bg-[#EEF3FD] hover:text-[#182B49] ${focusRing}`}
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {dayEvents.length === 0 && (
          <p className="text-sm text-[#182B49]/60">Nothing on this day. Use Add event to put something here.</p>
        )}
        {dayEvents.map((ev) => {
          const course = courses.find((c) => c.id === ev.course_id);
          const time = formatDueTime(ev);
          const editable = ev.source !== "syllabus";
          return (
            <div
              key={ev.id}
              className="border-2 border-[#182B49] bg-white"
              style={{ boxShadow: `4px 4px 0 ${EVENT_COLORS[ev.type] ?? "#8EB1EA"}` }}
            >
              <div
                className="px-3 py-1 text-xs font-bold"
                style={{ background: EVENT_COLORS[ev.type] ?? "#8EB1EA", color: EVENT_INK[ev.type] ?? "#182B49" }}
              >
                {EVENT_LABELS[ev.type]}
                {course ? ` in ${course.code}` : ""}
              </div>
              <div className="px-3 py-2.5">
                <p className={`font-bold leading-snug ${ev.completed ? "line-through opacity-60" : ""}`}>{ev.title}</p>
                <p className="mt-1 text-sm text-[#182B49]/70">
                  {time ? `Due ${time}` : `Due ${shortDay.format(new Date(`${date}T00:00:00`))}`}
                  {ev.weight > 0 ? `, ${ev.weight}% of your grade` : ""}
                </p>
                {ev.description && (
                  <p className="mt-1.5 line-clamp-3 text-sm text-[#182B49]/60">{ev.description}</p>
                )}
                {editable && (
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleComplete(ev.id, !ev.completed)}
                      aria-pressed={ev.completed}
                      className={`flex items-center gap-1.5 border-2 border-[#182B49] px-2.5 py-1 text-sm font-bold transition-colors ${focusRing}
                        ${ev.completed ? "bg-[#182B49] text-white" : "bg-white text-[#182B49] hover:bg-[#EEF3FD]"}`}
                    >
                      <Check size={14} strokeWidth={3} />
                      {ev.completed ? "Done" : "Mark done"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(ev.id)}
                      aria-label={`Delete ${ev.title}`}
                      className={`grid h-[2.125rem] w-[2.125rem] place-items-center border-2 border-transparent text-[#182B49]/50 transition-colors hover:border-[#C8324F] hover:text-[#C8324F] ${focusRing}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}

// ── Main CalendarView ────────────────────────────────────────────────────

export default function CalendarView({
  events, courses, activeCourses,
  unresolvedTopics,
  onToggleComplete, onDelete,
}: CalendarViewProps) {
  const today      = appNow();
  const [view,     setView]        = useState<ViewMode>("month");
  const [year,     setYear]        = useState(today.getFullYear());
  const [month,    setMonth]       = useState(today.getMonth());
  const [weekStart,setWeekStart]   = useState<Date>(() => {
    const d = new Date(today);
    d.setDate(d.getDate() - d.getDay());   // go to Sunday
    return d;
  });
  const [selected, setSelected]    = useState<string | null>(null);

  // Filter by active courses
  const filtered = useMemo(
    () => events.filter((ev) => activeCourses.has(ev.course_id)),
    [events, activeCourses]
  );

  const pulse = useMemo(
    () => computePulse(filtered, unresolvedTopics),
    [filtered, unresolvedTopics]
  );

  // Navigation
  const prevPeriod = () => {
    if (view === "month") {
      if (month === 0) { setMonth(11); setYear((y) => y - 1); }
      else setMonth((m) => m - 1);
    } else {
      setWeekStart((ws) => addDays(ws, -7));
    }
  };

  const nextPeriod = () => {
    if (view === "month") {
      if (month === 11) { setMonth(0); setYear((y) => y + 1); }
      else setMonth((m) => m + 1);
    } else {
      setWeekStart((ws) => addDays(ws, 7));
    }
  };

  const goToday = () => {
    const d = appNow();
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    const ws = new Date(d);
    ws.setDate(ws.getDate() - ws.getDay());
    setWeekStart(ws);
  };

  const periodLabel = view === "month"
    ? `${MONTHS[month]} ${year}`
    : `${shortDay.format(weekStart)} to ${shortDay.format(addDays(weekStart, 6))}`;

  const squareBtn = `grid h-10 w-10 place-items-center border-2 border-[#182B49] bg-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Period heading and controls */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-4 px-5 pb-4 pt-6 sm:px-10">
        <h2
          className="text-[clamp(1.75rem,4vw,3rem)] font-bold leading-none tracking-tight"
          style={{ fontFamily: "var(--font-display)" }}
          aria-live="polite"
        >
          <StackedLetters text={periodLabel} />
        </h2>

        <div className="flex items-center gap-2">
          <button type="button" onClick={prevPeriod} aria-label={view === "month" ? "Previous month" : "Previous week"} className={squareBtn}>
            <ChevronLeft size={18} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            onClick={goToday}
            className={`h-10 border-2 border-[#182B49] bg-white px-3 text-sm font-bold transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
          >
            Today
          </button>
          <button type="button" onClick={nextPeriod} aria-label={view === "month" ? "Next month" : "Next week"} className={squareBtn}>
            <ChevronRight size={18} strokeWidth={2.5} />
          </button>

          {/* Month / Week */}
          <div className="ml-2 flex border-2 border-[#182B49]" role="group" aria-label="Calendar view">
            {(["month", "week"] as ViewMode[]).map((v) => (
              <button
                type="button"
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                className={`h-9 px-3 text-sm font-bold capitalize transition-colors ${focusRing}
                  ${view === v ? "bg-[#FFCD00] text-[#182B49]" : "bg-white text-[#182B49]/60 hover:text-[#182B49]"}`}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-5 pb-4 text-sm sm:px-10">
        {(Object.entries(EVENT_COLORS) as [keyof typeof EVENT_LABELS, string][]).map(([type, color]) => (
          <span key={type} className="flex items-center gap-1.5 text-[#182B49]/75">
            <span className="h-3 w-3 outline outline-1 outline-[#182B49]/40" style={{ background: color }} />
            {EVENT_LABELS[type]}
          </span>
        ))}
        <span className="flex items-center gap-1.5 text-[#182B49]/75">
          <span className="h-3 w-5 outline outline-1 outline-[#182B49]/40" style={{ backgroundImage: pulseBackground(0.8) }} />
          Study pulse: the week before an exam you still have open mistakes for
        </span>
      </div>

      {/* Calendar + optional day detail */}
      <div className="flex flex-1 overflow-hidden">
        <div className="flex flex-1 flex-col overflow-hidden">
          {view === "month" ? (
            <MonthGrid
              year={year} month={month}
              events={filtered} courses={courses} pulse={pulse}
              selectedDay={selected} onSelectDay={setSelected}
            />
          ) : (
            <WeekGrid
              weekStart={weekStart}
              events={filtered} courses={courses} pulse={pulse}
              selectedDay={selected} onSelectDay={setSelected}
            />
          )}
        </div>

        {selected && (
          <DayDetail
            date={selected}
            events={filtered}
            courses={courses}
            onToggleComplete={onToggleComplete}
            onDelete={onDelete}
            onClose={() => setSelected(null)}
          />
        )}
      </div>
    </div>
  );
}
