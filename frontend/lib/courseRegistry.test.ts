import { describe, expect, it } from "vitest";
import {
  type KeyValueStore,
  LOCAL_DEV_OWNER,
  addCourse,
  coursesKey,
  loadActiveCourse,
  loadCourses,
  reconcileCourses,
  removeCourse,
  saveActiveCourse,
} from "./courseRegistry";
import { DEFAULT_COURSES, type Course } from "./types";

class MemoryStore implements KeyValueStore {
  data = new Map<string, string>();
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) { this.data.set(key, value); }
}

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const math18: Course = { id: "math_18", code: "MATH 18", name: "Linear Algebra" };

describe("per-account course lists", () => {
  it("never shows one account's saved courses to another account", () => {
    const store = new MemoryStore();
    addCourse(ALICE, loadCourses(ALICE, store), "HIUS 146", "Race, riots", store);

    expect(loadCourses(ALICE, store).map((c) => c.id)).toContain("hius_146");
    expect(loadCourses(BOB, store)).toEqual([]);   // a new account starts empty, never with Alice's list
  });

  it("ignores the old shared key from before lists were per-account", () => {
    const store = new MemoryStore();
    store.setItem("ucsd_agent_courses", JSON.stringify([math18]));
    store.setItem("ucsd_agent_active_course", "math_18");

    expect(loadCourses(ALICE, store)).toEqual([]);
    expect(loadActiveCourse(ALICE, store)).toBeNull();
  });

  it("keeps the dev-bypass owner separate from real accounts", () => {
    const store = new MemoryStore();
    addCourse(LOCAL_DEV_OWNER, [], "MATH 18", "", store);
    expect(loadCourses(ALICE, store)).toEqual([]);
    expect(store.data.has(coursesKey(LOCAL_DEV_OWNER))).toBe(true);
  });

  it("removing a course only changes that account's list", () => {
    const store = new MemoryStore();
    const alice = addCourse(ALICE, [], "MATH 18", "", store);
    addCourse(BOB, [], "MATH 18", "", store);
    removeCourse(ALICE, alice, "math_18", store);

    expect(loadCourses(ALICE, store)).toEqual([]);
    expect(loadCourses(BOB, store).map((c) => c.id)).toEqual(["math_18"]);
  });

  it("remembers the active course per account", () => {
    const store = new MemoryStore();
    saveActiveCourse(ALICE, "cse12", store);
    expect(loadActiveCourse(ALICE, store)).toBe("cse12");
    expect(loadActiveCourse(BOB, store)).toBeNull();
  });

  it("starts empty when storage is unavailable or corrupt", () => {
    const store = new MemoryStore();
    store.setItem(coursesKey(ALICE), "{not json");
    expect(loadCourses(ALICE, store)).toEqual([]);
    expect(loadCourses(ALICE, null)).toEqual([]);
  });
});

describe("reconcileCourses", () => {
  it("backend list wins and keeps cached order for shared courses", () => {
    const cse12: Course = { id: "cse12", code: "CSE 12", name: "" };
    const result = reconcileCourses([math18, cse12], [cse12, math18, { id: "cse_21", code: "CSE 21", name: "" }]);
    expect(result.courses.map((c) => c.id)).toEqual(["math_18", "cse12", "cse_21"]);
    expect(result.toRegister).toEqual([]);
  });

  it("drops cached courses the backend no longer has", () => {
    const result = reconcileCourses([math18], [{ id: "math20c", code: "MATH 20C", name: "" }]);
    expect(result.courses.map((c) => c.id)).toEqual(["math20c"]);
  });

  it("registers only the same account's cache when its backend list is empty", () => {
    const result = reconcileCourses([math18], []);
    expect(result.toRegister).toEqual([math18]);
  });
});

describe("new accounts", () => {
  it("start with no courses (not MATH 20C and CSE 12)", () => {
    expect(DEFAULT_COURSES).toEqual([]);
    expect(loadCourses(ALICE, new MemoryStore())).toEqual([]);
  });
});
