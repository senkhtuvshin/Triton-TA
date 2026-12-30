"use client";
import { X } from "lucide-react";
import type { Course } from "@/lib/types";
import CourseSelector from "@/components/sidebar/CourseSelector";
import CountdownWidget from "@/components/sidebar/CountdownWidget";
import UserMenu from "@/components/layout/UserMenu";
import Logo from "@/components/brand/Logo";
import PageTiles from "@/components/layout/PageTiles";

interface SidebarProps {
  courses: Course[];
  courseId: string;
  onCourseChange: (id: string) => void;
  onAddCourse: (code: string, name: string) => void;
  onRemoveCourse: (id: string) => void;
  onProblemClick: (problem: string, source: string) => void;
  /** Close the drawer (after navigating, or from the close button). */
  onClose: () => void;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function Sidebar({
  courses,
  courseId,
  onCourseChange,
  onAddCourse,
  onRemoveCourse,
  onProblemClick,
  onClose,
}: SidebarProps) {
  return (
    <div
      className="flex h-full w-[21rem] max-w-[100vw] flex-col overflow-y-auto border-r-2 border-[#182B49] bg-[var(--page)] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      {/* Logo + close */}
      <div className="flex items-center justify-between px-4 pb-4 pt-5">
        <Logo size={34} />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className={`grid h-9 w-9 place-items-center border-2 border-transparent text-[#182B49]/60 hover:border-[#182B49] hover:text-[#182B49] ${focusRing}`}
        >
          <X size={18} strokeWidth={2.5} />
        </button>
      </div>

      {/* Pages as landmark tiles */}
      <PageTiles wideFirst onNavigate={onClose} className="px-4" />

      <div className="mt-6">
        <CourseSelector
          courses={courses}
          selected={courseId}
          onChange={onCourseChange}
          onAdd={onAddCourse}
          onRemove={onRemoveCourse}
          onNavigate={onClose}
        />
      </div>

      {courseId && <CountdownWidget courseId={courseId} onProblemClick={onProblemClick} />}

      <div className="mt-auto border-t-2 border-[#182B49] px-4 py-3">
        <UserMenu />
      </div>
    </div>
  );
}
