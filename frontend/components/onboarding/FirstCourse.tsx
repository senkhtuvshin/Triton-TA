"use client";
import { useState } from "react";
import Logo from "@/components/brand/Logo";
import KingTriton from "@/components/home/KingTriton";

const field =
  "w-full border-2 border-[#182B49] bg-white px-3 py-2.5 text-[#182B49] placeholder:text-[#182B49]/40 focus:outline-none focus-visible:bg-[#FFFBEA]";
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/** Shown to an account with no courses yet: one step, add your first course. */
export default function FirstCourse({ onAdd }: { onAdd: (code: string, name: string) => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const canSave = code.trim().length > 0;

  return (
    <div
      className="h-full overflow-y-auto bg-[#F5F7FC] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center px-5 py-12">
        <Logo size={40} />

        <div className="mt-8 flex items-end gap-3">
          <span className="shrink-0 border-2 border-[#182B49] bg-[#1F4FD1] shadow-[4px_4px_0_#FFCD00]" aria-hidden="true">
            <KingTriton bust size={64} />
          </span>
          <p className="mb-1 font-bold leading-snug">
            Welcome! Which class should we start with? You can add the rest later from the menu.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onAdd(code.trim(), name.trim() || code.trim().toUpperCase());
          }}
          className="mt-6 space-y-4 border-2 border-[#182B49] bg-white p-6 shadow-[8px_8px_0_#FFCD00]"
        >
          <h1 className="text-xl font-bold" style={{ fontFamily: "var(--font-display)" }}>Add your first course</h1>
          <div>
            <label htmlFor="first-course-code" className="mb-1 block text-sm font-bold text-[#182B49]/75">Course code</label>
            <input id="first-course-code" autoFocus required placeholder="CSE 29" value={code}
                   onChange={(e) => setCode(e.target.value)} className={field} />
          </div>
          <div>
            <label htmlFor="first-course-name" className="mb-1 block text-sm font-bold text-[#182B49]/75">Course name (optional)</label>
            <input id="first-course-name" placeholder="Systems Programming and Software Tools" value={name}
                   onChange={(e) => setName(e.target.value)} className={field} />
          </div>
          <button
            type="submit"
            disabled={!canSave}
            className={`w-full border-2 border-[#182B49] bg-[#1F4FD1] py-2.5 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none ${focusRing}`}
          >
            Add course
          </button>
          <p className="text-sm text-[#182B49]/70">
            Next, upload its syllabus or notes, or import its deadlines from Canvas with the Triton TA extension.
          </p>
        </form>
      </div>
    </div>
  );
}
