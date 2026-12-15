"use client";
import type React from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import type { Course } from "@/lib/types";
import CourseSelector from "@/components/sidebar/CourseSelector";
import CountdownWidget from "@/components/sidebar/CountdownWidget";
import UserMenu from "@/components/layout/UserMenu";
import Logo from "@/components/brand/Logo";
import { FallenStar, Geisel, SunGod, WarrenBear } from "@/components/brand/Landmarks";
import KingTriton from "@/components/home/KingTriton";

interface SidebarProps {
  courses: Course[];
  courseId: string;
  onCourseChange: (id: string) => void;
  onAddCourse: (code: string, name: string) => void;
  onRemoveCourse: (id: string) => void;
  onProblemClick: (problem: string, source: string) => void;
  /** Close the drawer (after navigating, or from the close button). */
  onClose: () => void;
}

/** Every page has a UCSD landmark (or mascot) that animates when you hover its tile. */
const PAGES: { href: string; label: string; note: string; icon: React.ReactNode; wide?: boolean }[] = [
  { href: "/home",     label: "Home",         note: "Your quarter at a glance",       icon: <Geisel size={44} />, wide: true },
  { href: "/chat",     label: "Chat",         note: "King Triton is your TA",         icon: <KingTriton bust size={44} /> },
  { href: "/calendar", label: "Calendar",     note: "Sun God keeps watch",            icon: <SunGod size={44} /> },
  { href: "/upload",   label: "Upload notes", note: "Fallen Star keeps them",         icon: <FallenStar size={44} /> },
  { href: "/progress", label: "Progress",     note: "Warren Bear tracks mistakes",    icon: <WarrenBear size={44} /> },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

export default function Sidebar({
  courses,
  courseId,
  onCourseChange,
  onAddCourse,
  onRemoveCourse,
  onProblemClick,
  onClose,
}: SidebarProps) {
  const pathname = usePathname();
  const router   = useRouter();

  return (
    <div
      className="flex h-full w-[21rem] max-w-[100vw] flex-col overflow-y-auto border-r-2 border-[#182B49] bg-[var(--page)] text-[#182B49]"
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif" }}
    >
      {/* Logo + close */}
      <div className="flex items-center justify-between px-4 pb-4 pt-5">
        <Logo size={34} />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className={`grid h-9 w-9 place-items-center border-2 border-transparent text-[#182B49]/60 hover:border-[#182B49] hover:text-[#182B49] ${focusRing}`}
        >
          <X size={18} strokeWidth={2.5} />
        </button>
      </div>

      {/* Pages as landmark tiles */}
      <nav aria-label="Pages" className="grid grid-cols-2 gap-2 px-4">
        {PAGES.map(({ href, label, note, icon, wide }) => {
          const active = pathname === href;
          return (
            <button
              key={href}
              type="button"
              onClick={() => { router.push(href); onClose(); }}
              aria-current={active ? "page" : undefined}
              className={`group flex border-2 border-[#182B49] p-2.5 text-left transition duration-150 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#182B49] ${focusRing}
                ${wide ? "col-span-2 items-center gap-3" : "flex-col items-start gap-1.5"}
                ${active ? "bg-[#FFCD00]" : "bg-white hover:bg-[#EEF3FD]"}`}
            >
              <span className="shrink-0">{icon}</span>
              <span className="min-w-0">
                <span className="block font-bold leading-tight" style={{ fontFamily: "var(--font-display)" }}>{label}</span>
                <span className="block text-xs leading-snug text-[#182B49]/65">{note}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="mt-6">
        <CourseSelector
          courses={courses}
          selected={courseId}
          onChange={onCourseChange}
          onAdd={onAddCourse}
          onRemove={onRemoveCourse}
          onNavigate={onClose}
        />
      </div>

      <CountdownWidget courseId={courseId} onProblemClick={onProblemClick} />

      <div className="mt-auto border-t-2 border-[#182B49] px-4 py-3">
        <UserMenu />
      </div>
    </div>
  );
}
