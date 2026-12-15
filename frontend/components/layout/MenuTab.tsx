"use client";
import { Menu } from "lucide-react";

/**
 * The small gold tab in the top-left corner that opens the menu drawer.
 * Hovering opens it (desktop); clicking or tapping toggles it (touch and keyboard).
 * It also shows the current course, which used to live in the top bar.
 */
export default function MenuTab({
  label,
  open,
  onOpen,
  onToggle,
}: {
  label: string;
  open: boolean;
  onOpen: () => void;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onPointerEnter={(e) => { if (e.pointerType === "mouse") onOpen(); }}
      onClick={onToggle}
      aria-expanded={open}
      aria-controls="app-menu"
      aria-label={`Open menu (current course: ${label})`}
      className={`group fixed left-0 top-4 z-30 flex items-center gap-2 border-2 border-l-0 border-[#182B49] bg-[#FFCD00] py-2 pl-3 pr-4 font-bold text-[#182B49] shadow-[3px_3px_0_#182B49] transition-transform duration-150 hover:translate-x-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1] ${open ? "opacity-0" : ""}`}
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      <Menu size={18} strokeWidth={2.5} />
      <span className="text-sm">{label}</span>
    </button>
  );
}
