"use client";
import { useState } from "react";
import AppPortal from "@/components/ui/AppPortal";

interface AddCourseModalProps {
  onAdd: (code: string, name: string) => void;
  onClose: () => void;
}

const field =
  "w-full border-2 border-[#182B49] bg-white px-3 py-2 text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]";
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function AddCourseModal({ onAdd, onClose }: AddCourseModalProps) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const canSave = code.trim().length > 0;

  const handleSave = () => {
    if (!canSave) return;
    onAdd(code.trim(), name.trim() || code.trim().toUpperCase());
    onClose();
  };

  return (
    <AppPortal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-[#182B49]/40 p-4"
        onClick={(e) => e.target === e.currentTarget && onClose()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      >
        <form
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-course-title"
          onSubmit={(e) => { e.preventDefault(); handleSave(); }}
          className="w-full max-w-sm border-2 border-[#182B49] bg-white p-6 text-[#182B49] shadow-[8px_8px_0_#FFCD00]"
          style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
        >
          <h3 id="add-course-title" className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>
            Add a course
          </h3>

          <div className="mt-5 space-y-4">
            <div>
              <label htmlFor="course-code" className="mb-1 block text-sm font-bold text-[#182B49]/75">Course code</label>
              <input id="course-code" autoFocus required placeholder="CSE 105" value={code}
                     onChange={(e) => setCode(e.target.value)} className={field} />
            </div>
            <div>
              <label htmlFor="course-name" className="mb-1 block text-sm font-bold text-[#182B49]/75">Course name (optional)</label>
              <input id="course-name" placeholder="Theory of Computation" value={name}
                     onChange={(e) => setName(e.target.value)} className={field} />
            </div>
          </div>

          <p className="mt-3 text-sm text-[#182B49]/70">
            Upload its syllabus next: until then, King Triton won&apos;t know what the course covers.
          </p>

          <div className="mt-6 flex items-center justify-end gap-3">
            <button type="button" onClick={onClose}
                    className={`px-3 py-2 font-bold text-[#182B49]/70 underline-offset-4 hover:underline ${focusRing}`}>
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className={`border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none ${focusRing}`}
            >
              Add course
            </button>
          </div>
        </form>
      </div>
    </AppPortal>
  );
}
