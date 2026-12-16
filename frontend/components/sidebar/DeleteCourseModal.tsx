"use client";
import { useState } from "react";
import AppPortal from "@/components/ui/AppPortal";
import type { Course } from "@/lib/types";
import { deleteCourseData } from "@/lib/api";

interface DeleteCourseModalProps {
  course: Course;
  onConfirm: (courseId: string) => void;   // called only after the server deleted everything
  onClose: () => void;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function DeleteCourseModal({ course, onConfirm, onClose }: DeleteCourseModalProps) {
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState<string | null>(null);

  const handleDelete = async () => {
    setLoading(true);
    setError(null);
    try {
      await deleteCourseData(course.id);
      onConfirm(course.id);      // parent removes it from the list and redirects
    } catch (err) {
      // Keep the course on the list so nothing is left behind out of sight; deleting again is safe.
      setError(err instanceof Error ? err.message : "The course couldn't be deleted. Try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppPortal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-[#182B49]/40 p-4"
        onClick={(e) => e.target === e.currentTarget && !loading && onClose()}
        onKeyDown={(e) => e.key === "Escape" && !loading && onClose()}
      >
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-course-title"
          aria-describedby="delete-course-body"
          className="w-full max-w-sm border-2 border-[#182B49] bg-white p-6 text-[#182B49] shadow-[8px_8px_0_#F25C78]"
          style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
        >
          <h3 id="delete-course-title" className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
            Remove {course.code}?
          </h3>
          {/* Matches what delete_course in backend/routers/courses.py removes */}
          <div id="delete-course-body" className="mt-3 space-y-2 text-[#182B49]/80">
            <p>
              This deletes everything saved for {course.code}: its calendar events, the mistakes you logged, its
              syllabus and the notes you uploaded. It also comes off your course list.
            </p>
            <p className="text-sm font-bold text-[#182B49]/70">This can&apos;t be undone.</p>
          </div>

          {error && <p className="mt-3 text-sm font-bold text-[#C8324F]">{error}</p>}

          <div className="mt-6 flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} disabled={loading} autoFocus
                    className={`px-3 py-2 font-bold text-[#182B49]/70 underline-offset-4 hover:underline disabled:opacity-40 ${focusRing}`}>
              Keep it
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={loading}
              className={`border-2 border-[#182B49] bg-[#C8324F] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
            >
              {loading ? "Removing…" : `Remove ${course.code}`}
            </button>
          </div>
        </div>
      </div>
    </AppPortal>
  );
}
