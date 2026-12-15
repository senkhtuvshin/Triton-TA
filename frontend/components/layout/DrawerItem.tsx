"use client";
import type React from "react";

/** One row in the navigation drawer: a full-width block, gold when it's the current page or course. */
export default function DrawerItem({
  icon,
  label,
  sublabel,
  active = false,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sublabel?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex w-full items-center gap-3 border-2 px-3 py-2.5 text-left transition duration-150
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FFCD00]
        ${active
          ? "border-[#FFCD00] bg-[#FFCD00] text-[#182B49]"
          : "border-transparent text-white/85 hover:translate-x-1 hover:border-white/25 hover:text-white"}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-bold leading-tight">{label}</span>
        {sublabel && (
          <span className={`block truncate text-xs leading-tight ${active ? "text-[#182B49]/70" : "text-white/50"}`}>
            {sublabel}
          </span>
        )}
      </span>
    </button>
  );
}
