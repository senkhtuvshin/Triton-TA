/**
 * Browser-saved course lists, one per account.
 *
 * Each list is stored under a key that includes its owner: the Supabase user id,
 * or "local-dev" when Supabase isn't configured (the backend's dev-bypass user).
 * A list is only ever read back for the same owner, so one account is never
 * seeded from another account's saved state. A brand-new owner starts from the
 * static DEFAULT_COURSES, never from whatever the browser last showed.
 *
 * Keys from before lists were per-account ("ucsd_agent_courses",
 * "ucsd_agent_active_course") have no owner and are deliberately never read.
 *
 * The browser list is a cache; for signed-in users the backend list is the
 * source of truth (see reconcileCourses).
 */
import { DEFAULT_COURSES, type Course } from "./types";

export const LOCAL_DEV_OWNER = "local-dev";

const COURSES_PREFIX = "ucsd_agent_courses:";
const ACTIVE_PREFIX = "ucsd_agent_active_course:";

/** The subset of the Web Storage API used here, so tests can pass a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStore(): KeyValueStore | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;   // storage blocked (private mode, disabled site data)
  }
}

export const coursesKey = (owner: string) => `${COURSES_PREFIX}${owner}`;
export const activeCourseKey = (owner: string) => `${ACTIVE_PREFIX}${owner}`;

/** This owner's saved list, or the static defaults if they have none yet. */
export function loadCourses(owner: string, store: KeyValueStore | null = browserStore()): Course[] {
  try {
    const raw = store?.getItem(coursesKey(owner));
    return raw ? (JSON.parse(raw) as Course[]) : [...DEFAULT_COURSES];
  } catch {
    return [...DEFAULT_COURSES];
  }
}

/** Save this owner's list and return it. */
export function saveCourses(owner: string, courses: Course[],
                            store: KeyValueStore | null = browserStore()): Course[] {
  try {
    store?.setItem(coursesKey(owner), JSON.stringify(courses));
  } catch {/* storage full or blocked: the in-memory list still works */}
  return courses;
}

/**
 * Add a course and return the updated list.
 * Slug is derived from the course code: "CSE 105" → "cse_105".
 * If a course with that slug already exists the list is returned unchanged.
 */
export function addCourse(owner: string, current: Course[], code: string, name: string,
                          store: KeyValueStore | null = browserStore()): Course[] {
  const id = codeToId(code);
  if (current.some((c) => c.id === id)) return current;
  return saveCourses(owner, [...current, { id, code: code.toUpperCase(), name }], store);
}

/** Remove a course by id and return the updated list. */
export function removeCourse(owner: string, current: Course[], id: string,
                             store: KeyValueStore | null = browserStore()): Course[] {
  return saveCourses(owner, current.filter((c) => c.id !== id), store);
}

export function loadActiveCourse(owner: string, store: KeyValueStore | null = browserStore()): string | null {
  try {
    return store?.getItem(activeCourseKey(owner)) ?? null;
  } catch {
    return null;
  }
}

export function saveActiveCourse(owner: string, id: string, store: KeyValueStore | null = browserStore()): void {
  try {
    store?.setItem(activeCourseKey(owner), id);
  } catch {/* ignore */}
}

/**
 * Merge this owner's cached list with their backend list.
 * - Backend has courses: it wins (a course deleted elsewhere stays deleted),
 *   keeping the cached order for courses both sides know about.
 * - Backend is empty (new account): keep the cached list and register it.
 *   The cache belongs to the same owner, or is the static defaults.
 */
export function reconcileCourses(cached: Course[], remote: Course[]): { courses: Course[]; toRegister: Course[] } {
  if (!remote.length) return { courses: cached, toRegister: cached };
  const remoteIds = new Set(remote.map((c) => c.id));
  const cachedIds = new Set(cached.map((c) => c.id));
  return {
    courses: [
      ...cached.filter((c) => remoteIds.has(c.id)),
      ...remote.filter((c) => !cachedIds.has(c.id)),
    ],
    toRegister: [],
  };
}

/** Compute the slug that addCourse would generate for a given code. */
export function codeToId(code: string): string {
  return code
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
}
