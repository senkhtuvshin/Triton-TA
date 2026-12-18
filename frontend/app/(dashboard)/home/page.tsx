"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import TideChart from "@/components/home/TideChart";
import ContourHeadline from "@/components/home/ContourHeadline";
import AskBox from "@/components/ui/AskBox";
import Logo from "@/components/brand/Logo";
import HomeBackdrop from "@/components/home/HomeBackdrop";
import { getCalendarEvents, getTrendingTopics } from "@/lib/api";
import type { CalendarEvent, TrendingTopic } from "@/lib/types";
import { useCourse } from "@/lib/CourseContext";
import { display, reading } from "@/lib/fonts";
import { FINALS_WEEK, daysBetween, parseDay, quarterFor, quarterProgress, startOfDay } from "@/lib/quarters";
import { buildTide, toDeadlines, type Deadline } from "@/lib/tide";
import { appNow } from "@/lib/today";

const displayFont = { fontFamily: "var(--font-display)" };
const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1F4FD1]";

const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long" });
const shortDay = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
const longDay = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "short", day: "numeric" });

/** "today", "tomorrow", "Thursday", or "on Nov 20". */
function whenDue(day: Date, today: Date): string {
  const n = daysBetween(today, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n > 1 && n < 7) return weekday.format(day);
  return `on ${shortDay.format(day)}`;
}

type Loaded = {
  deadlines: Deadline[];
  topics: TrendingTopic[];
  failed: boolean;
};

export default function HomePage() {
  const { courseId, courses, currentCourse, refreshKey } = useCourse();
  const [data, setData] = useState<Loaded | null>(null);
  const [question, setQuestion] = useState("");
  const router = useRouter();
  const today = useMemo(() => startOfDay(appNow()), []);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    const eventCalls = courses.map((c) =>
      getCalendarEvents(c.id).then((r) => r.events.map((e: CalendarEvent) => ({ ...e, courseCode: c.code }))),
    );
    Promise.all([
      Promise.allSettled(eventCalls),
      courseId ? getTrendingTopics(courseId).then((r) => r.trending).catch(() => []) : Promise.resolve([]),
    ]).then(([eventResults, topics]) => {
      if (cancelled) return;
      const ok = eventResults.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
      const failed = eventResults.length > 0 && eventResults.every((r) => r.status === "rejected");
      setData({ deadlines: toDeadlines(ok, today), topics: topics.slice(0, 4), failed });
    });
    return () => { cancelled = true; };
  }, [courses, courseId, refreshKey, today]);

  const quarter = quarterFor(today);
  const shownQuarter = quarter.kind === "none" ? null : quarter.quarter;
  const tide = useMemo(
    () => (shownQuarter && data ? buildTide(shownQuarter, data.deadlines) : null),
    [shownQuarter, data],
  );
  const upcoming = (data?.deadlines ?? []).filter((d) => d.kind !== "done" && d.kind !== "past" && daysBetween(today, d.day) >= 0);
  const next = upcoming[0];

  // ── Headline ──────────────────────────────────────────────────────────
  let headline: string;
  let subline: string | null = null;
  if (quarter.kind === "in") {
    headline = quarter.week === FINALS_WEEK ? "Finals week." : `Week ${quarter.week}.`;
    if (next) subline = `${next.courseCode} ${next.title} is due ${whenDue(next.day, today)}${next.time ? ` at ${next.time}` : ""}.`;
    else if (data) subline = "Nothing is due yet.";
  } else if (quarter.kind === "break") {
    headline = `${quarter.quarter.name} is done.`;
    subline = quarter.next
      ? `${quarter.next.name} starts ${longDay.format(parseDay(quarter.next.start)!)}. Here's how last quarter went.`
      : "Here's how last quarter went.";
  } else {
    headline = "Your quarter, at a glance.";
  }
  const openTopics = data?.topics.reduce((n, t) => n + t.count, 0) ?? 0;

  return (
    <div
      className={`${display.variable} ${reading.variable} h-full overflow-y-auto bg-[var(--page)] text-[#182B49]`}
      style={{ fontFamily: "var(--font-reading), system-ui, sans-serif", ["--page" as string]: "#F5F7FC" }}
    >
      <div className="relative mx-auto max-w-7xl px-5 py-10 sm:px-10 sm:py-14">
        <HomeBackdrop />
        {/* What the top bar used to say, now part of the page. The menu tab sits to the left. */}
        <div className="relative mb-10 flex items-center justify-end gap-3 sm:mb-12">
          <Logo size={30} />
          <span className="text-sm text-[#182B49]/60">for UC San Diego</span>
        </div>

        {/* ── Hero: headline, ask box ─────────────────────────────── */}
        <div className="relative z-10 lg:max-w-[58%]">
          <div className="min-w-0">
            <ContourHeadline
              text={headline}
              style={{ ...displayFont, fontSize: "clamp(2.25rem, 6.5vw, 5.25rem)" }}
            />
            <p className="mt-5 max-w-[52ch] text-lg leading-relaxed text-[#182B49]/80 sm:text-xl">
              {subline ?? "\u00a0"}
            </p>
            <div className="mt-8 max-w-xl">
              <AskBox
                value={question}
                onChange={setQuestion}
                onSubmit={(q) => router.push(`/chat?q=${encodeURIComponent(q)}`)}
                placeholder={`Ask the TA about ${currentCourse?.code ?? "your course"}`}
              />
            </div>
          </div>
        </div>

        {/* ── Tide chart ───────────────────────────────────────── */}
        <section aria-label="Deadlines this quarter" className="relative mt-10 lg:-mt-72">
          {data?.failed ? (
            <p className="max-w-[60ch] text-base">
              Your calendar didn&apos;t load. Check that the backend is running, then refresh this page.
            </p>
          ) : tide && shownQuarter ? (
            <TideChart
              tide={tide}
              quarterName={shownQuarter.name}
              currentWeek={quarter.kind === "in" ? quarter.week : null}
              next={next ? { courseCode: next.courseCode, title: next.title, when: whenDue(next.day, today) } : undefined}
              progress={quarter.kind === "in" ? quarterProgress(shownQuarter, today) : null}
            />
          ) : (
            <div className="aspect-[526/142] w-full" aria-hidden="true" />
          )}
        </section>

        {/* ── Lists ────────────────────────────────────────────── */}
        <div className="mt-16 grid gap-12 md:grid-cols-[3fr_2fr]">
          <section>
            <h2 className="text-lg font-bold" style={displayFont}>Up next</h2>
            {data && upcoming.length === 0 && (
              <p className="mt-3 max-w-[48ch] leading-relaxed text-[#182B49]/75">
                Nothing is due. When new syllabi are out,{" "}
                <Link href="/upload" className={`font-bold text-[#1F4FD1] underline underline-offset-4 ${focusRing}`}>
                  upload them
                </Link>{" "}
                or import your Canvas assignments with the Chrome extension.
              </p>
            )}
            <ol className="mt-4">
              {upcoming.slice(0, 5).map((d) => (
                <li key={d.id} className="grid grid-cols-[6.5rem_1fr] gap-4 border-t border-[#182B49]/10 py-3">
                  <span className={d.kind === "soon" ? "font-bold text-[#C8324F]" : "text-[#182B49]/70"}>
                    {shortDay.format(d.day)}
                  </span>
                  <span>
                    <span className="font-bold">{d.title}</span>
                    <span className="block text-sm text-[#182B49]/65">
                      {d.courseCode}
                      {d.time ? `, ${d.time}` : ""}
                      {d.kind === "exam" ? ", exam" : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h2 className="text-lg font-bold" style={displayFont}>Still shaky on</h2>
            {data && data.topics.length === 0 && (
              <p className="mt-3 max-w-[40ch] leading-relaxed text-[#182B49]/75">
                No open mistakes{currentCourse ? ` in ${currentCourse.code}` : ""}. Log a homework problem you got
                wrong on{" "}
                <Link href="/progress" className={`font-bold text-[#1F4FD1] underline underline-offset-4 ${focusRing}`}>
                  Progress
                </Link>{" "}
                and it will show up here.
              </p>
            )}
            {data && data.topics.length > 0 && (
              <>
                <p className="mt-1 text-sm text-[#182B49]/65">
                  {openTopics} open {openTopics === 1 ? "mistake" : "mistakes"} in {currentCourse?.code ?? "this course"}
                </p>
                <ul className="mt-4">
                  {data.topics.map((t) => (
                    <li key={t.topic} className="flex items-center justify-between gap-4 border-t border-[#182B49]/10 py-3">
                      <span>
                        <span className="font-bold capitalize">{t.topic}</span>
                        <span className="ml-2 text-sm text-[#182B49]/65">{t.count}</span>
                      </span>
                      <Link
                        href={`/chat?q=${encodeURIComponent(`Give me a practice problem on ${t.topic}.`)}`}
                        className={`shrink-0 rounded-sm bg-[#FFCD00] px-3 py-1.5 text-sm font-bold text-[#182B49] hover:bg-[#F2C200] ${focusRing}`}
                      >
                        Practice
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>

        {/* ── Elsewhere ────────────────────────────────────────── */}
        <nav aria-label="More" className="mt-16 flex flex-wrap gap-x-8 gap-y-3 border-t border-[#182B49]/10 pt-6">
          {[
            { href: "/chat", label: "Open chat" },
            { href: "/upload", label: "Upload notes" },
            { href: "/calendar", label: "Open the calendar" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className={`font-bold text-[#1F4FD1] underline-offset-4 hover:underline ${focusRing}`}>
              {l.label}
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
