import { describe, expect, it } from "vitest";
import { QUARTERS, quarterFor, weekOf, parseDay } from "./quarters";
import { ROWS, buildTide, toDeadlines } from "./tide";
import type { CalendarEvent } from "./types";

const fall = QUARTERS[0];
const day = (s: string) => parseDay(s)!;

function ev(id: string, due_date: string, type: CalendarEvent["type"] = "ASSIGNMENT", completed = false) {
  return {
    id, course_id: "hius_146", courseCode: "HIUS 146", title: `Item ${id}`, type, due_date,
    weight: 0, description: "", completed, source: "manual" as const, created_at: "",
  } as CalendarEvent & { courseCode: string };
}

describe("quarter weeks", () => {
  it("places the HIUS 146 deadlines in the right weeks", () => {
    expect(weekOf(fall, day("2026-10-02"))).toBe(1);    // Unit 1
    expect(weekOf(fall, day("2026-12-04"))).toBe(10);   // Unit 5
    expect(weekOf(fall, day("2026-12-11"))).toBe(11);   // take-home final, finals week
    expect(weekOf(fall, day("2026-09-24"))).toBe(1);    // week 0 counts as week 1
    expect(weekOf(fall, day("2026-12-14"))).toBeNull(); // after finals
  });

  it("knows when it's break and what comes next", () => {
    const s = quarterFor(day("2026-12-14"));
    expect(s.kind).toBe("break");
    if (s.kind === "break") {
      expect(s.quarter.name).toBe("Fall 2026");
      expect(s.next?.name).toBe("Winter 2027");
    }
    expect(quarterFor(day("2026-11-03"))).toMatchObject({ kind: "in", week: 6 });
  });
});

describe("tide", () => {
  const today = day("2026-11-30");

  it("keeps only dated deadlines and labels them", () => {
    const d = toDeadlines([
      ev("a", "2026-12-02"),                 // in 2 days
      ev("b", "2026-12-11", "EXAM"),
      ev("c", "TBD"),
      ev("d", "2026-10-01", "LECTURE"),      // not something that is due
      ev("e", "2026-10-02", "ASSIGNMENT", true),
    ], today);
    expect(d.map((x) => [x.id, x.kind])).toEqual([["e", "done"], ["a", "soon"], ["b", "exam"]]);
  });

  it("raises the water in busy weeks and stays in bounds", () => {
    const deadlines = toDeadlines([
      ev("1", "2026-11-16"), ev("2", "2026-11-17"), ev("3", "2026-11-18", "EXAM"), ev("4", "2026-11-20"),
    ], today);
    const tide = buildTide(fall, deadlines);
    expect(tide.columns).toHaveLength(11 * 4);
    const week8 = tide.weeks[7];
    expect(week8.deadlines).toHaveLength(4);
    expect(week8.level).toBeGreaterThan(tide.weeks[1].level);
    expect(Math.max(...tide.columns)).toBeLessThanOrEqual(ROWS - 2);
    expect(deadlines.map((x) => x.kind)).toEqual(["past", "past", "exam", "past"]);
    expect(Math.min(...tide.columns)).toBeGreaterThanOrEqual(1);
  });
});

describe("King Triton", () => {
  it("leads with the next deadline when there is one", async () => {
    const { tritonLines } = await import("./tritonLines");
    expect(tritonLines({ courseCode: "CSE 12", title: "Midterm", when: "tomorrow" })[0])
      .toBe("CSE 12 Midterm is due tomorrow. You've got this.");
    expect(tritonLines().length).toBeGreaterThan(5);
  });
});

describe("Sun God on the calendar", () => {
  const courses = [{ id: "hius_146", code: "HIUS 146", name: "" }];
  const ev = (due_date: string, extra: Partial<CalendarEvent> = {}) => ({
    id: due_date, course_id: "hius_146", title: "Take-Home Final Exam", type: "EXAM", due_date,
    weight: 0, description: "", completed: false, source: "scraped", created_at: "", ...extra,
  }) as CalendarEvent;

  it("warns about something due soon", async () => {
    const { sunGodLine } = await import("./sunGod");
    const line = sunGodLine([ev("2026-12-11")], courses, new Date(2026, 11, 10));
    expect(line).toEqual({ text: "Heads up: HIUS 146 Take-Home Final Exam is due tomorrow. Don't let it sneak past you.", urgent: true });
  });

  it("is calm when everything is past or done, and helpful when empty", async () => {
    const { sunGodLine } = await import("./sunGod");
    expect(sunGodLine([ev("2026-12-11")], courses, new Date(2026, 11, 15)).text).toMatch(/^Nothing due right now/);
    expect(sunGodLine([ev("2026-12-20", { completed: true })], courses, new Date(2026, 11, 15)).text).toMatch(/^Nothing due right now/);
    expect(sunGodLine([], courses).text).toMatch(/^Your calendar is empty/);
  });

  it("skips lectures and office hours, which aren't due", async () => {
    const { sunGodLine } = await import("./sunGod");
    const review = ev("2026-12-10", { title: "Midterm review session", type: "LECTURE" });
    const hours = ev("2026-12-10", { title: "Office hours", type: "OFFICE_HOURS" });
    const line = sunGodLine([review, hours, ev("2026-12-11")], courses, new Date(2026, 11, 10));
    expect(line.text).toBe("Heads up: HIUS 146 Take-Home Final Exam is due tomorrow. Don't let it sneak past you.");
  });
});

describe("Warren Bear on Progress", () => {
  const err = (topic: string, status: "unresolved" | "reviewing" | "mastered") =>
    ({ homework_id: "HW3", problem: "4", topic, subtopic: "", description: "", status, resolved: false, attempts: 1 });

  it("covers empty, one open, several open, and all mastered", async () => {
    const { warrenBearLine } = await import("./warrenBear");
    expect(warrenBearLine([], "HIUS 146").text).toMatch(/^Nothing logged for HIUS 146 yet/);
    expect(warrenBearLine([err("chain_rule", "unresolved")], "MATH 20C").text).toBe("One to clear: chain rule. Make a recovery plan and knock it out.");
    expect(warrenBearLine([err("a", "unresolved"), err("b", "unresolved")], "X").text).toMatch(/^2 to clear\. Start with a;/);
    expect(warrenBearLine([err("a", "mastered")], "X").text).toMatch(/^Everything's mastered/);
    expect(warrenBearLine([err("recursion", "reviewing")], "X").text).toBe("Nothing unresolved. Finish reviewing recursion and you're clear.");
  });
});

describe("pixel scenes", () => {
  it("every sprite is a clean rectangle of known colours", async () => {
    const { SPRITES } = await import("../components/brand/PixelScene");
    for (const [name, rows] of Object.entries(SPRITES)) {
      for (const row of rows) {
        expect(row.length, `${name}: "${row}"`).toBe(rows[0].length);
        expect(row, name).toMatch(/^[.GgbBwNnsScpkKeEtrRy]+$/);
      }
    }
  });
});
