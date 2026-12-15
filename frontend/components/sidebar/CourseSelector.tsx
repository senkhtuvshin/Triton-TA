"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { courseColor } from "@/components/calendar/CourseFilter";
import type { Course } from "@/lib/types";
import DrawerItem from "@/components/layout/DrawerItem";
import AddCourseModal from "@/components/sidebar/AddCourseModal";
import DeleteCourseModal from "@/components/sidebar/DeleteCourseModal";

interface CourseSelectorProps {
  courses: Course[];
  selected: string;
  onChange: (id: string) => void;
  onAdd: (code: string, name: string) => void;
  onRemove: (id: string) => void;
  /** Called after a course is picked, e.g. to close the drawer. */
  onNavigate?: () => void;
}

export default function CourseSelector({
  courses,
  selected,
  onChange,
  onAdd,
  onRemove,
  onNavigate,
}: CourseSelectorProps) {
  const router = useRouter();
  const [showAddModal,    setShowAddModal]    = useState(false);
  const [courseToDelete,  setCourseToDelete]  = useState<Course | null>(null);
  const [hoveredId,       setHoveredId]       = useState<string | null>(null);

  const handleConfirmDelete = (courseId: string) => {
    onRemove(courseId);           // removes from localStorage + React state
    setCourseToDelete(null);
    router.push("/home");         // leave the ghost page
  };

  return (
    <div className="px-4 mb-5">
      <p className="mb-2 px-1 text-sm font-bold text-[#182B49]/60">Courses</p>

      <div className="flex flex-col gap-1">
        {courses.map((course, idx) => {
          const isHovered = hoveredId === course.id;
          const isActive  = selected === course.id;

          return (
            <div
              key={course.id}
              className="flex items-center gap-1"
              onMouseEnter={() => setHoveredId(course.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              <div className="min-w-0 flex-1">
              <DrawerItem
                icon={<span className="block h-3.5 w-3.5 outline outline-1 outline-[#182B49]/50" style={{ background: courseColor(idx) }} />}
                label={course.code}
                sublabel={course.name && course.name !== course.code ? course.name : undefined}
                active={isActive}
                onClick={() => {
                  onChange(course.id);
                  router.push(`/course/${course.id}`);
                  onNavigate?.();
                }}
              />
              </div>

              {/* Trash — fades in on hover, sits beside the pill (no absolute hacks) */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setCourseToDelete(course);
                }}
                title="Remove Course"
                aria-label={`Remove ${course.code}`}
                className={`shrink-0 w-8 h-8 flex items-center justify-center
                  text-[#182B49]/50 hover:text-[#C8324F] border-2 border-transparent hover:border-[#C8324F]
                  transition-all duration-150
                  focus-visible:opacity-100 focus-visible:pointer-events-auto
                  ${isHovered ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
              >
                <Trash2 size={14} strokeWidth={2} />
              </button>
            </div>
          );
        })}

        {/* ── Add course ─────────────────────────────────────────────────── */}
        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="mt-1 flex w-full items-center gap-3 border-2 border-dashed border-[#182B49]/40 px-3 py-2 text-left font-bold text-[#182B49]/70 transition duration-150 hover:border-[#1F4FD1] hover:bg-white hover:text-[#1F4FD1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
        >
          <Plus size={18} />
          Add a course
        </button>
      </div>

      {showAddModal && (
        <AddCourseModal
          onAdd={onAdd}
          onClose={() => setShowAddModal(false)}
        />
      )}

      {courseToDelete && (
        <DeleteCourseModal
          course={courseToDelete}
          onConfirm={handleConfirmDelete}
          onClose={() => setCourseToDelete(null)}
        />
      )}
    </div>
  );
}
