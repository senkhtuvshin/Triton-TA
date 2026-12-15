"use client";
import { useState } from "react";
import { useCourse } from "@/lib/CourseContext";
import DropZone from "@/components/upload/DropZone";
import UploadedFileList from "@/components/upload/UploadedFileList";
import StackedLetters from "@/components/ui/StackedLetters";
import PixelScene from "@/components/brand/PixelScene";
import { NIGHT_SCENE } from "@/components/brand/scenes";

const displayFont = { fontFamily: "var(--font-display)" };

export default function UploadPage() {
  const { courseId, currentCourse } = useCourse();
  const courseCode = currentCourse?.code ?? courseId.replace(/_/g, " ").toUpperCase();

  const [status,     setStatus]     = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [summary,    setSummary]    = useState<string[]>([]);
  const [datesAdded, setDatesAdded] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleSuccess = (message: string, spark?: string[], eventsAdded?: number) => {
    setStatus({ type: "success", message });
    setSummary(spark ?? []);
    setDatesAdded(eventsAdded ?? null);
    setRefreshKey((k) => k + 1);
  };

  const handleError = (message: string) => {
    setStatus({ type: "error", message });
    setSummary([]);
    setDatesAdded(null);
  };

  return (
    <div
      className="relative h-full overflow-y-auto bg-[var(--page)] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <PixelScene bits={NIGHT_SCENE} />
      <div className="relative mx-auto max-w-4xl px-5 pb-16 pt-20 sm:px-10">
        <p className="text-sm font-bold text-[#182B49]/60">Fallen Star keeps your notes</p>
        <h1 className="mt-1 text-[clamp(2rem,5vw,3.5rem)] font-bold leading-[1.1] tracking-tight" style={displayFont}>
          <StackedLetters text={`Upload notes for ${courseCode}.`} />
        </h1>
        <p className="mt-4 max-w-[60ch] text-lg leading-relaxed text-[#182B49]/75">
          King Triton answers from what you upload here and tells you which file each answer came from.
        </p>

        {/* Result of the last upload: kept until the next one, so it isn't missed */}
        {status && (
          <div
            role="status"
            className="mt-8 border-2 border-[#182B49] px-4 py-3 font-bold"
            style={{ background: status.type === "success" ? "#D5F0EA" : "#FCDCE3" }}
          >
            {status.message}
          </div>
        )}

        {summary.length > 0 && (
          <section className="mt-4 border-2 border-[#182B49] bg-white p-5 shadow-[6px_6px_0_#FFCD00]" aria-labelledby="summary-title">
            <h2 id="summary-title" className="text-lg font-bold" style={displayFont}>What I found in your syllabus</h2>
            {datesAdded !== null && datesAdded > 0 && (
              <p className="mt-1 text-sm font-bold text-[#182B49]/70">
                {datesAdded} date{datesAdded === 1 ? "" : "s"} added to your calendar.
              </p>
            )}
            <ul className="mt-3 space-y-1.5">
              {summary.map((bullet, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-2 h-2 w-2 shrink-0 bg-[#1F4FD1]" aria-hidden="true" />
                  <span className="leading-relaxed">{bullet}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="mt-8">
          <DropZone courseId={courseId} onSuccess={handleSuccess} onError={handleError} />
        </div>

        <section className="mt-12" aria-labelledby="files-title">
          <h2 id="files-title" className="mb-3 text-xl font-bold" style={displayFont}>Uploaded for {courseCode}</h2>
          <UploadedFileList courseId={courseId} courseCode={courseCode} refreshKey={refreshKey} />
        </section>
      </div>
    </div>
  );
}
