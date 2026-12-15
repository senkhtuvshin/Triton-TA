"use client";
import { useEffect, useState } from "react";
import { type CourseId, type DocumentInfo } from "@/lib/types";
import { getDocuments } from "@/lib/api";

interface UploadedFileListProps {
  courseId: CourseId;
  courseCode: string;
  refreshKey: number;
}

const TYPE_LABEL: Record<string, string> = {
  syllabus: "Syllabus",
  lecture_notes: "Lecture notes",
  homework: "Homework",
  practice_exam: "Practice exam",
  worksheet: "Worksheet",
};
const TYPE_COLOUR: Record<string, string> = {
  syllabus: "#FFCD00",
  lecture_notes: "#CFE0F7",
  homework: "#F9CBD5",
  practice_exam: "#C5E86C",
};
const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export default function UploadedFileList({ courseId, courseCode, refreshKey }: UploadedFileListProps) {
  const [docs, setDocs]       = useState<DocumentInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed]   = useState(false);

  useEffect(() => {
    setLoading(true);
    setFailed(false);
    getDocuments(courseId)
      .then((data) => setDocs(data.documents || []))
      .catch((e) => { console.error(e); setFailed(true); })
      .finally(() => setLoading(false));
  }, [courseId, refreshKey]);

  if (loading) {
    return (
      <div className="flex gap-1.5 py-2" aria-label="Loading your uploads">
        <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
        <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
        <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
      </div>
    );
  }

  if (failed) {
    return <p className="font-bold text-[#C8324F]">Your uploads didn&apos;t load. Check that the backend is running, then refresh.</p>;
  }

  if (!docs.length) {
    return (
      <p className="text-[#182B49]/70">
        Nothing uploaded for {courseCode} yet. Start with the syllabus: it gives the TA the most to work with.
      </p>
    );
  }

  return (
    <ul>
      {docs.map((doc) => (
        <li
          key={doc.document_id}
          className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t-2 border-[#182B49]/10 py-3 transition-transform hover:translate-x-1 first:border-t-0"
        >
          <span className="min-w-0 flex-1 truncate font-bold" title={doc.file_name}>{doc.file_name}</span>
          <span
            className="px-2 py-0.5 text-xs font-bold text-[#182B49]"
            style={{ background: TYPE_COLOUR[doc.document_type] ?? "#E5E9F2" }}
          >
            {TYPE_LABEL[doc.document_type] ?? doc.document_type}
          </span>
          <span className="w-28 text-sm text-[#182B49]/65">{doc.chunks_indexed} passages</span>
          <span className="w-28 text-sm text-[#182B49]/65">{dateFmt.format(new Date(doc.uploaded_at))}</span>
        </li>
      ))}
    </ul>
  );
}
