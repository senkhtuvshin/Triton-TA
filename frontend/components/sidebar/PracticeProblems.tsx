"use client";
import { type PracticeProblem } from "@/lib/types";

interface PracticeProblemsProps {
  problems: PracticeProblem[];
  onProblemClick: (problem: string, source: string) => void;
}

/** Suggested problems before the next exam; clicking one asks the TA about it. */
export default function PracticeProblems({ problems, onProblemClick }: PracticeProblemsProps) {
  return (
    <div>
      <p className="mb-2 px-1 text-sm font-bold text-[#182B49]/60">Practice before it</p>
      <ul>
        {problems.map((p, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => onProblemClick(p.problem, p.source)}
              className="flex w-full items-start gap-2 border-2 border-transparent px-2 py-1.5 text-left transition hover:translate-x-1 hover:border-[#182B49] hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
            >
              <span
                className="mt-1.5 h-2.5 w-2.5 shrink-0"
                style={{ background: p.priority === "high" ? "#F25C78" : "#8EB1EA" }}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block font-bold leading-tight">{p.source} #{p.problem}</span>
                {p.reason && <span className="block text-xs leading-snug text-[#182B49]/65">{p.reason}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
