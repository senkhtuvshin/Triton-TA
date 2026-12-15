"use client";
import type { Course } from "@/lib/types";

interface CourseFilterProps {
  courses:  Course[];
  active:   Set<string>;
  onToggle: (id: string) => void;
}

// Flat block colours for courses, each with a text colour that reads on it.
// Chosen so no course colour matches an event-type colour (gold, royal, coral, sky, sea glass).
const COURSE_COLOURS: [string, string][] = [
  ["#B79CF2", "#182B49"],   // lavender
  ["#FF9F45", "#182B49"],   // orange
  ["#C5E86C", "#182B49"],   // lime
  ["#F9A8D4", "#182B49"],   // pink
  ["#5B6B8C", "#FFFFFF"],   // slate
  ["#2BB3A3", "#182B49"],   // teal
];

/** Colour assigned to each course (its index in the course list). */
export function courseColor(index: number): string {
  return COURSE_COLOURS[index % COURSE_COLOURS.length][0];
}

/** Text colour that reads on courseColor(index). */
export function courseInk(index: number): string {
  return COURSE_COLOURS[index % COURSE_COLOURS.length][1];
}

/** Course chips: solid when shown on the calendar, outlined when hidden. */
export default function CourseFilter({ courses, active, onToggle }: CourseFilterProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {courses.map((course, i) => {
        const enabled = active.has(course.id);
        return (
          <button
            key={course.id}
            type="button"
            onClick={() => onToggle(course.id)}
            aria-pressed={enabled}
            title={enabled ? `Hide ${course.code}` : `Show ${course.code}`}
            className="border-2 px-3 py-1.5 text-sm font-bold transition duration-150 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
            style={
              enabled
                ? { background: courseColor(i), color: courseInk(i), borderColor: "#182B49" }
                : { background: "transparent", color: "#182B4999", borderColor: "#182B4940", textDecoration: "line-through" }
            }
          >
            {course.code}
          </button>
        );
      })}
    </div>
  );
}
