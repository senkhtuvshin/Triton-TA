"use client";
import { useState, useRef, type DragEvent, type ChangeEvent } from "react";
import { type CourseId } from "@/lib/types";
import { uploadPdf } from "@/lib/api";
import { FallenStar } from "@/components/brand/Landmarks";

interface DropZoneProps {
  courseId: CourseId;
  onSuccess: (message: string, spark?: string[], eventsAdded?: number) => void;
  onError: (message: string) => void;
}

const DOC_TYPES = [
  { value: "syllabus",      label: "Syllabus" },
  { value: "lecture_notes", label: "Lecture notes" },
  { value: "homework",      label: "Homework" },
  { value: "practice_exam", label: "Practice exam" },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function DropZone({ courseId, onSuccess, onError }: DropZoneProps) {
  const [dragging,  setDragging]  = useState(false);
  const [uploading, setUploading] = useState(false);
  const [docType,   setDocType]   = useState("syllabus");
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf")) { onError("That isn't a PDF. Only PDF files can be uploaded."); return; }
    if (file.size > 20 * 1024 * 1024) { onError("That file is over 20 MB. Split it or compress it, then try again."); return; }
    setUploading(true);
    try {
      const result = await uploadPdf(file, courseId, docType);
      onSuccess(result.message, result.summary_spark ?? [], result.extracted_events?.length ?? 0);
    } catch (err) {
      onError(err instanceof Error ? `The upload didn't go through: ${err.message}` : "The upload didn't go through. Try again.");
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  };

  return (
    <div className="space-y-5">
      {/* What kind of document */}
      <fieldset>
        <legend className="mb-2 text-sm font-bold text-[#182B49]/70">What are you uploading?</legend>
        <div className="flex flex-wrap gap-2">
          {DOC_TYPES.map((t) => {
            const on = docType === t.value;
            return (
              <label
                key={t.value}
                className={`cursor-pointer border-2 border-[#182B49] px-3 py-1.5 text-sm font-bold transition has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#1F4FD1]
                  ${on ? "bg-[#FFCD00] text-[#182B49]" : "bg-white text-[#182B49]/70 hover:-translate-y-0.5 hover:text-[#182B49] hover:shadow-[3px_3px_0_#182B49]"}`}
              >
                <input
                  type="radio"
                  name="doc-type"
                  value={t.value}
                  checked={on}
                  onChange={() => setDocType(t.value)}
                  className="sr-only"
                />
                {t.label}
              </label>
            );
          })}
        </div>
        {docType === "syllabus" && (
          <p className="mt-2 text-sm text-[#182B49]/70">
            A syllabus also puts its exam dates on your calendar and gives you a short summary.
          </p>
        )}
      </fieldset>

      {/* Drop area */}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`group flex flex-col items-center border-2 border-dashed border-[#182B49] px-6 py-10 text-center transition-colors
          ${dragging ? "bg-[#CFE0F7]" : "bg-white"} ${uploading ? "cursor-wait opacity-70" : ""}`}
      >
        <input ref={inputRef} type="file" accept=".pdf,application/pdf" onChange={handleChange} className="hidden" />
        <FallenStar size={72} />
        <p className="mt-3 text-lg font-bold" style={{ fontFamily: "var(--font-display)" }}>
          {uploading ? "Reading your PDF…" : dragging ? "Drop it here" : "Drop a PDF here"}
        </p>
        {uploading ? (
          <div className="mt-3 flex gap-1.5" aria-label="Uploading">
            <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
            <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
            <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-[#182B49]/65">or</p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={`mt-2 border-2 border-[#182B49] bg-[#1F4FD1] px-4 py-2 font-bold text-white transition hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}`}
            >
              Choose a PDF
            </button>
            <p className="mt-3 text-sm text-[#182B49]/60">PDF only, up to 20 MB.</p>
          </>
        )}
      </div>
    </div>
  );
}
