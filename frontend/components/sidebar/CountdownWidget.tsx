"use client";
import { useEffect, useState } from "react";
import { getSyllabus } from "@/lib/api";
import { type CourseId, type SyllabusResponse } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { useCourse } from "@/lib/CourseContext";
import PracticeProblems from "./PracticeProblems";

interface CountdownWidgetProps {
  courseId: CourseId;
  onProblemClick: (problem: string, source: string) => void;
}

export default function CountdownWidget({ courseId, onProblemClick }: CountdownWidgetProps) {
  const { refreshKey } = useCourse();
  const [data,    setData]    = useState<SyllabusResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Ignore responses for a course we've since switched away from
    let stale = false;
    const apply = (d: SyllabusResponse) => { if (!stale) setData(d); };

    setLoading(true);
    getSyllabus(courseId)
      .then(apply)
      .catch(console.error)
      .finally(() => { if (!stale) setLoading(false); });

    // Refresh every 5 minutes in the background
    const interval = setInterval(() => {
      getSyllabus(courseId).then(apply).catch(console.error);
    }, 5 * 60 * 1000);
    return () => { stale = true; clearInterval(interval); };
  // refreshKey is intentionally included: any successful event save triggers a re-fetch
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, refreshKey]);

  if (loading) {
    return (
      <div className="mx-4 mb-5 flex gap-1.5 py-2" aria-label="Loading your next exam">
        <span className="h-2.5 w-2.5 animate-bounce bg-[#182B49] [animation-delay:0ms]" />
        <span className="h-2.5 w-2.5 animate-bounce bg-[#1F4FD1] [animation-delay:150ms]" />
        <span className="h-2.5 w-2.5 animate-bounce bg-[#FFCD00] [animation-delay:300ms]" />
      </div>
    );
  }

  if (!data?.next_exam) {
    return (
      <div className="mx-4 mb-5">
        <p className="mb-2 px-1 text-sm font-bold text-[#182B49]/60">Next exam</p>
        <p className="px-1 text-sm text-[#182B49]/70">None coming up for this course.</p>
      </div>
    );
  }

  const { next_exam, suggested_problems } = data;
  const days = next_exam.days_remaining;
  const urgent = days <= 3;

  return (
    <div className="mx-4 mb-5 space-y-4">
      <div>
        <p className="mb-2 px-1 text-sm font-bold text-[#182B49]/60">Next exam</p>
        <div
          className="border-2 border-[#182B49] bg-white p-3"
          style={{ boxShadow: `4px 4px 0 ${urgent ? "#F25C78" : "#FFCD00"}` }}
        >
          <p className="font-bold leading-snug">{next_exam.exam_title}</p>
          <p className="mt-1 text-sm text-[#182B49]/75">
            {days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`}, {formatDate(next_exam.exam_date)}
          </p>
        </div>
      </div>

      {suggested_problems.length > 0 && (
        <PracticeProblems
          problems={suggested_problems.slice(0, 4)}
          onProblemClick={onProblemClick}
        />
      )}
    </div>
  );
}
