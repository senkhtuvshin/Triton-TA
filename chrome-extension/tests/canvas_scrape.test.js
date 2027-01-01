// Mocked: a fake fetch stands in for Canvas; no network is used.
import { test } from "node:test";
import assert from "node:assert/strict";

await import("../canvas_scrape.js");
const C = globalThis.TritonCanvas;

const ORIGIN = "https://canvas.ucsd.edu";
// Shape of Canvas's /api/v1/courses/:id/assignments items (only fields used here).
const PAGE1 = [
  { id: 900001, name: "Unit 1 Reflections and Comments", due_at: "2026-10-03T06:59:00Z", lock_at: "2026-12-07T07:59:00Z" },
  { id: 900004, name: "Unit 4 Reflections and Comments", due_at: "2026-11-21T07:59:00Z", lock_at: "2026-12-13T07:59:00Z" },
];
const PAGE2 = [
  { id: 900006, name: "Take-Home Final Exam", due_at: "2026-12-11T22:30:00Z", lock_at: null },
  { id: 900001, name: "Unit 1 Reflections and Comments", due_at: "2026-10-03T06:59:00Z", lock_at: "2026-12-07T07:59:00Z" },
];

function fakeCanvas({ profile = { time_zone: "America/Los_Angeles" } } = {}) {
  const calls = [];
  const respond = (body, link) => ({
    ok: true, status: 200,
    headers: { get: (h) => (h === "Link" ? link ?? null : null) },
    text: async () => "while(1);" + JSON.stringify(body),
  });
  const fetchImpl = async (url, opts) => {
    calls.push({ url, opts });
    const u = new URL(url);
    if (u.pathname === "/api/v1/courses/78140/assignments" && !u.searchParams.get("page"))
      return respond(PAGE1, `<${ORIGIN}/api/v1/courses/78140/assignments?page=2&per_page=100>; rel="next"`);
    if (u.pathname === "/api/v1/courses/78140/assignments")
      return respond(PAGE2, `<${ORIGIN}/api/v1/courses/78140/assignments?page=1>; rel="first"`);
    if (u.pathname === "/api/v1/users/self/profile")
      return profile ? respond(profile) : { ok: false, status: 403, headers: { get: () => null } };
    throw new Error("unexpected " + url);
  };
  return { fetchImpl, calls };
}

test("only a course's Assignments list counts as an assignments page", () => {
  assert.equal(C.assignmentsPageCourseId("/courses/78140/assignments"), "78140");
  assert.equal(C.assignmentsPageCourseId("/courses/78140/assignments/"), "78140");
  assert.equal(C.assignmentsPageCourseId("/courses/78140/assignments/900001"), null);
  assert.equal(C.assignmentsPageCourseId("/courses/78140/assignments/syllabus"), null);
  assert.equal(C.assignmentsPageCourseId("/courses/78140"), null);
});

test("Canvas JSON guard is stripped", () => {
  assert.deepEqual(C.parseCanvasJson('while(1);[{"id":1}]'), [{ id: 1 }]);
  assert.deepEqual(C.parseCanvasJson('[{"id":1}]'), [{ id: 1 }]);
});

test("pagination follows rel=next only on the same origin", () => {
  assert.equal(C.nextPageUrl(`<${ORIGIN}/x?page=2>; rel="next", <${ORIGIN}/x?page=9>; rel="last"`, ORIGIN),
               `${ORIGIN}/x?page=2`);
  assert.equal(C.nextPageUrl(`<https://evil.example/x>; rel="next"`, ORIGIN), null);
  assert.equal(C.nextPageUrl(`<${ORIGIN}/x?page=1>; rel="first"`, ORIGIN), null);
  assert.equal(C.nextPageUrl(null, ORIGIN), null);
});

test("each assignment keeps its own id, title, Due and Available until; duplicate rows collapse", async () => {
  const { fetchImpl, calls } = fakeCanvas();
  const out = await C.fetchCanvasAssignments({ origin: ORIGIN, courseId: "78140", fetchImpl, fallbackTimeZone: "UTC" });

  assert.equal(out.timeZone, "America/Los_Angeles");
  assert.deepEqual(out.assignments, [
    { canvas_assignment_id: "900001", title: "Unit 1 Reflections and Comments",
      due_at: "2026-10-03T06:59:00Z", lock_at: "2026-12-07T07:59:00Z", unlock_at: null },
    { canvas_assignment_id: "900004", title: "Unit 4 Reflections and Comments",
      due_at: "2026-11-21T07:59:00Z", lock_at: "2026-12-13T07:59:00Z", unlock_at: null },
    { canvas_assignment_id: "900006", title: "Take-Home Final Exam",
      due_at: "2026-12-11T22:30:00Z", lock_at: null, unlock_at: null },
  ]);
  // Only Canvas's own origin, with the session cookie, read-only.
  assert.ok(calls.every((c) => c.url.startsWith(ORIGIN) && c.opts.credentials === "same-origin" && !c.opts.method));
});

test("falls back to the browser time zone if the profile can't be read", async () => {
  const { fetchImpl } = fakeCanvas({ profile: null });
  const out = await C.fetchCanvasAssignments({ origin: ORIGIN, courseId: "78140", fetchImpl,
                                               fallbackTimeZone: "America/Los_Angeles" });
  assert.equal(out.timeZone, "America/Los_Angeles");
});

test("a Canvas error is reported, not silently replaced by page text", async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, headers: { get: () => null } });
  await assert.rejects(C.fetchCanvasAssignments({ origin: ORIGIN, courseId: "78140", fetchImpl }), /HTTP 401/);
});

test("overlapping page containers are captured once (outermost kept)", () => {
  const el = (name, kids = []) => ({ name, kids, contains(o) { return this.kids.some((k) => k === o || k.contains(o)); } });
  const row1 = el("row1"), row2 = el("row2");
  const list = el("list", [row1, row2]);
  const main = el("main", [list]);
  const other = el("sidebar");
  // selector order as in content.js: rows first, then containers
  assert.deepEqual(C.withoutNested([row1, row2, row1, other, main, list]).map((e) => e.name), ["sidebar", "main"]);
});

test("saved page text is only reused on the same page", () => {
  const cse55 = "https://canvas.ucsd.edu/courses/70001/pages/syllabus";
  assert.equal(C.isSamePage(cse55, cse55), true);
  assert.equal(C.isSamePage(cse55 + "/", cse55 + "?module_item_id=5"), true);
  // Old text from another course (e.g. last quarter's) must not be sent here
  assert.equal(C.isSamePage("https://canvas.ucsd.edu/courses/60001/pages/syllabus", cse55), false);
  assert.equal(C.isSamePage("https://evil.example/courses/70001/pages/syllabus", cse55), false);
  assert.equal(C.isSamePage(undefined, cse55), false);
  assert.equal(C.isSamePage(cse55, undefined), false);
});
