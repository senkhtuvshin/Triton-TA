"use client";
import { useState } from "react";
import { type SourceCitation as SourceCitationType } from "@/lib/types";

interface SourceCitationProps {
  sources: SourceCitationType[];
}

export default function SourceCitation({ sources }: SourceCitationProps) {
  const [open, setOpen] = useState(false);

  if (!sources.length) return null;

  return (
    <div className="mt-3 border-t border-[#182B49]/15 pt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="text-sm font-bold text-[#1F4FD1] underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]"
      >
        {open ? "Hide" : "Show"} {sources.length} source{sources.length > 1 ? "s" : ""} from your notes
      </button>

      {open && (
        <ul className="mt-2">
          {sources.map((s, i) => (
            <li key={i} className="border-t border-[#182B49]/10 py-2 first:border-t-0">
              <div className="mb-0.5 flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-[#182B49]">{s.file}</span>
                <span className="shrink-0 text-xs text-[#182B49]/55">{Math.round(s.score * 100)}% match</span>
              </div>
              <p className="line-clamp-2 text-sm text-[#182B49]/70">{s.preview}…</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
