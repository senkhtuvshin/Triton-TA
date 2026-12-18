"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { Plus, RefreshCw } from "lucide-react";
import { useCourse } from "@/lib/CourseContext";
import {
  getCalendarEvents,
  getHomeworkErrors,
  toggleEventComplete,
  deleteCalendarEvent,
} from "@/lib/api";
import type { CalendarEvent } from "@/lib/types";
import CalendarView from "@/components/calendar/CalendarView";
import CourseFilter from "@/components/calendar/CourseFilter";
import StackedLetters from "@/components/ui/StackedLetters";
import SunGodWatch from "@/components/calendar/SunGodWatch";
import EventFormModal from "@/components/calendar/EventFormModal";
import PixelScene from "@/components/brand/PixelScene";
import { SHORE_SCENE } from "@/components/brand/scenes";
import { appNow } from "@/lib/today";

// ── Page ─────────────────────────────────────────────────────────────────

/** UCSD quarter for a date, e.g. "Fall 2026". */
function termLabel(d: Date): string {
  const m = d.getMonth();   // 0 = Jan
  const term = m <= 2 ? "Winter" : m <= 5 ? "Spring" : m <= 8 ? "Summer" : "Fall";
  return `${term} ${d.getFullYear()}`;
}

export default function CalendarPage() {
  const { courseId, courses } = useCourse();

  const [events,           setEvents]           = useState<CalendarEvent[]>([]);
  const [loading,          setLoading]          = useState(true);
  const [activeCourses,    setActiveCourses]    = useState<Set<string>>(new Set());
  const [unresolvedTopics, setUnresolvedTopics] = useState<Record<string, string[]>>({});
  const [showAddModal,     setShowAddModal]     = useState(false);

  // ── Load events for ALL courses ───────────────────────────────────────

  const loadSeq = useRef(0);

  const loadAll = useCallback(async () => {
    const seq = ++loadSeq.current;   // only the latest load may set state
    setLoading(true);
    const allEvents: CalendarEvent[] = [];
    const topicMap: Record<string, string[]> = {};

    await Promise.allSettled(
      courses.map(async (course) => {
        // Calendar events
        try {
          const res = await getCalendarEvents(course.id);
          allEvents.push(...res.events);
        } catch {/* skip */}

        // Unresolved error topics for Study Pulse
        try {
          const errRes = await getHomeworkErrors(course.id);
          topicMap[course.id] = errRes.errors
            .filter((e) => e.status === "unresolved")
            .map((e) => e.topic.replace(/_/g, " "));
        } catch {/* skip */}
      })
    );

    if (seq !== loadSeq.current) return;
    setEvents(allEvents);
    setUnresolvedTopics(topicMap);
    setLoading(false);
  }, [courses]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Default: activate the current course
  useEffect(() => {
    setActiveCourses((prev) => {
      if (prev.has(courseId)) return prev;
      return new Set([...prev, courseId]);
    });
  }, [courseId]);

  // ── Handlers ──────────────────────────────────────────────────────────

  const toggleCourse = (id: string) => {
    setActiveCourses((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleToggleComplete = async (id: string, completed: boolean) => {
    try {
      await toggleEventComplete(id, completed);
      setEvents((prev) => prev.map((e) => e.id === id ? { ...e, completed } : e));
    } catch (err) { console.error(err); }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteCalendarEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err) { console.error(err); }
  };

  const handleAdd = (ev: CalendarEvent) => {
    setEvents((prev) => [...prev, ev]);
  };

  // ── Grade weight totals ────────────────────────────────────────────────

  // Weights are a share of one course's grade, so a total only makes sense for one course
  const gradeTotal = activeCourses.size !== 1 ? 0 : events
    .filter((e) => activeCourses.has(e.course_id) && e.weight > 0)
    .reduce((sum, e) => sum + e.weight, 0);


  const focusRing =
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

  return (
    <div
      className="flex h-full flex-col overflow-hidden bg-[var(--page)] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      {/* Header: leaves room on the left for the menu tab */}
      <div className="relative shrink-0 px-5 pt-20 sm:px-10">
        <PixelScene bits={SHORE_SCENE} showFrom="lg" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-sm font-bold text-[#182B49]/60">
              <StackedLetters text={`Calendar, ${termLabel(appNow())}`} />
            </h1>
            <div className="mt-3">
              <SunGodWatch
                events={events.filter((e) => activeCourses.has(e.course_id))}
                courses={courses}
              />
            </div>
            {gradeTotal > 0 && (
              <p className="mt-2 text-sm text-[#182B49]/70">Shown events add up to {gradeTotal}% of your grade.</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadAll}
              aria-label="Reload events"
              title="Reload events"
              className={`grid h-10 w-10 place-items-center border-2 border-[#182B49] bg-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
            >
              <RefreshCw size={16} strokeWidth={2.5} />
            </button>
            <span className="group relative">
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className={`flex h-10 items-center gap-1.5 border-2 border-[#182B49] bg-[#1F4FD1] px-4 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
              >
                <Plus size={18} strokeWidth={2.5} /> Add event
              </button>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-9 right-1 rotate-[4deg] whitespace-nowrap bg-[#DCE6FB] px-3 py-1.5 text-sm font-bold text-[#1F4FD1] opacity-0 transition duration-150 group-hover:opacity-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Put it on the calendar
              </span>
            </span>
          </div>
        </div>

        {/* Course layers */}
        <div className="relative mt-5 flex flex-wrap items-center gap-3">
          <span className="text-sm font-bold text-[#182B49]/60">Show courses</span>
          <CourseFilter courses={courses} active={activeCourses} onToggle={toggleCourse} />
          {activeCourses.size < courses.length && (
            <button
              type="button"
              onClick={() => setActiveCourses(new Set(courses.map((c) => c.id)))}
              className={`text-sm font-bold text-[#1F4FD1] underline-offset-4 hover:underline ${focusRing}`}
            >
              Show all
            </button>
          )}
        </div>
      </div>

      {/* Calendar body */}
      <div className="flex-1 overflow-hidden">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-1.5" aria-label="Loading events">
            <span className="h-3 w-3 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
            <span className="h-3 w-3 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
            <span className="h-3 w-3 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
          </div>
        ) : (
          <CalendarView
            events={events}
            courses={courses}
            activeCourses={activeCourses}
            unresolvedTopics={unresolvedTopics}
            onToggleComplete={handleToggleComplete}
            onDelete={handleDelete}
          />
        )}
      </div>

      {/* Add Event modal */}
      {showAddModal && (
        <EventFormModal
          courseId={courseId}
          onSave={handleAdd}
          onClose={() => setShowAddModal(false)}
        />
      )}
    </div>
  );
}
