"use client";
import type React from "react";

/** One row in the menu drawer: a full-width block, navy when it's the current course. */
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
      className={`flex w-full items-center gap-3 border-2 px-3 py-2 text-left transition duration-150
        focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]
        ${active
          ? "border-[#182B49] bg-[#182B49] text-white"
          : "border-transparent text-[#182B49] hover:translate-x-1 hover:border-[#182B49] hover:bg-white"}`}
    >
      <span className="shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block truncate font-bold leading-tight">{label}</span>
        {sublabel && (
          <span className={`block truncate text-xs leading-tight ${active ? "text-white/70" : "text-[#182B49]/55"}`}>
            {sublabel}
          </span>
        )}
      </span>
    </button>
  );
}
