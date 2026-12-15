"use client";
import type { CalendarEvent, Course } from "@/lib/types";
import { SunGod } from "@/components/brand/Landmarks";
import MascotSays from "@/components/brand/MascotSays";
import { sunGodLine } from "@/lib/sunGod";

/** Sun God, the calendar's lookout, says what's due next. Hover to make it flap. */
export default function SunGodWatch({ events, courses }: { events: CalendarEvent[]; courses: Course[] }) {
  const { text, urgent } = sunGodLine(events, courses);
  return <MascotSays mascot={<SunGod size={76} />} name="Sun God" text={text} urgent={urgent} />;
}
