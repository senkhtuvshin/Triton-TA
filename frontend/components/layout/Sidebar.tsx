"use client";
import { usePathname, useRouter } from "next/navigation";
import { Home, MessageCircle, FileUp, BarChart2, CalendarDays, X, type LucideIcon } from "lucide-react";
import type { Course } from "@/lib/types";
import CourseSelector from "@/components/sidebar/CourseSelector";
import CountdownWidget from "@/components/sidebar/CountdownWidget";
import DrawerItem from "@/components/layout/DrawerItem";
import UserMenu from "@/components/layout/UserMenu";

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

const NAV_LINKS: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: "/home",     label: "Home",         Icon: Home          },
  { href: "/chat",     label: "Chat with TA", Icon: MessageCircle },
  { href: "/upload",   label: "Upload PDFs",  Icon: FileUp        },
  { href: "/progress", label: "My Progress",  Icon: BarChart2     },
  { href: "/calendar", label: "Calendar",     Icon: CalendarDays  },
];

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
    <div className="flex h-full w-72 flex-col overflow-y-auto bg-[#182B49]">
      <div className="flex items-center justify-between px-4 pb-3 pt-5">
        <span className="text-lg font-bold text-white" style={{ fontFamily: "var(--font-display)" }}>
          Triton TA
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close menu"
          className="grid h-8 w-8 place-items-center text-white/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FFCD00]"
        >
          <X size={18} />
        </button>
      </div>
      <div className="pt-2 pb-2">
        <CourseSelector
          courses={courses}
          selected={courseId}
          onChange={onCourseChange}
          onAdd={onAddCourse}
          onRemove={onRemoveCourse}
          onNavigate={onClose}
        />
      </div>

      {/* Navigation */}
      <div className="px-3 mb-4">
        <p className="mb-2 px-1 text-sm font-bold text-white/50">Go to</p>
        <div className="flex flex-col gap-1">
          {NAV_LINKS.map(({ href, label, Icon }) => (
            <DrawerItem
              key={href}
              icon={<Icon size={18} />}
              label={label}
              active={pathname === href}
              onClick={() => { router.push(href); onClose(); }}
            />
          ))}
        </div>
      </div>

      {/* Divider */}
      <div className="mx-3 border-t border-white/10 mb-4" />

      {/* Countdown + practice problems */}
      <CountdownWidget courseId={courseId} onProblemClick={onProblemClick} />

      {/* Footer */}
      <div className="mt-auto px-3 pb-4 space-y-2">
        <UserMenu />
      </div>
    </div>
  );
}
