"use client";
import type React from "react";
import { usePathname, useRouter } from "next/navigation";
import { FallenStar, Geisel, SunGod, WarrenBear } from "@/components/brand/Landmarks";
import KingTriton from "@/components/home/KingTriton";

/** Every page has a UCSD landmark (or mascot) that animates when you hover its tile. */
export const PAGES: { href: string; label: string; note: string; icon: React.ReactNode }[] = [
  { href: "/home",     label: "Home",         note: "Your quarter at a glance",    icon: <Geisel size={44} /> },
  { href: "/chat",     label: "Chat",         note: "King Triton is your TA",      icon: <KingTriton bust size={44} /> },
  { href: "/calendar", label: "Calendar",     note: "Sun God keeps watch",         icon: <SunGod size={44} /> },
  { href: "/upload",   label: "Upload notes", note: "Fallen Star keeps them",      icon: <FallenStar size={44} /> },
  { href: "/progress", label: "Progress",     note: "Warren Bear tracks mistakes", icon: <WarrenBear size={44} /> },
];

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

/**
 * A grid of page tiles. `wideFirst` makes the first tile span the row (the
 * menu's Home tile). `only` limits which pages are shown.
 */
export default function PageTiles({
  only,
  wideFirst = false,
  onNavigate,
  className = "",
}: {
  only?: string[];
  wideFirst?: boolean;
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const pages = only ? PAGES.filter((p) => only.includes(p.href)) : PAGES;

  return (
    <nav aria-label="Pages" className={`grid grid-cols-2 gap-2 ${className}`}>
      {pages.map(({ href, label, note, icon }, i) => {
        const active = pathname === href;
        const wide = wideFirst && i === 0;
        return (
          <button
            key={href}
            type="button"
            onClick={() => { router.push(href); onNavigate?.(); }}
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
  );
}
