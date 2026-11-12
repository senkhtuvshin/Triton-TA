"use client";
import { useState, useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { CourseContext } from "@/lib/CourseContext";
import { useAuth } from "@/lib/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  loadCourses,
  addCourse  as registryAdd,
  removeCourse as registryRemove,
  saveCourses,
  codeToId,
} from "@/lib/courseRegistry";
import { DEFAULT_COURSES, type Course } from "@/lib/types";
import TopBar from "@/components/layout/TopBar";
import Sidebar from "@/components/layout/Sidebar";
import AuthModal from "@/components/auth/AuthModal";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const ACTIVE_COURSE_KEY = "ucsd_agent_active_course";

function postCourse(id: string, code: string, name: string) {
  fetch(`${API_URL}/api/courses`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, code, name }),
  }).catch(() => {/* non-critical — localStorage is the primary store */});
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [courses,    setCourses]    = useState<Course[]>(DEFAULT_COURSES);
  const [courseId,   setCourseIdState] = useState<string>("math20c");

  // Every course switch is remembered, so a page refresh doesn't switch courses.
  // (Written here rather than in an effect: Strict Mode's double-mount would
  // otherwise persist the default before the saved value is restored.)
  const setCourseId = (id: string) => {
    setCourseIdState(id);
    try { localStorage.setItem(ACTIVE_COURSE_KEY, id); } catch {/* ignore */}
  };
  const [refreshKey, setRefreshKey] = useState(0);
  // False until the saved course list / active course are loaded. Pages and the
  // sidebar wait for it so they don't fetch data for the default course first.
  const [hydrated,   setHydrated]   = useState(false);

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  const router   = useRouter();
  const pathname = usePathname();
  const { user, loading } = useAuth();

  // Hydrate course list from localStorage on mount, then reconcile with the
  // backend registry. The backend list wins, so a course deleted anywhere stays
  // deleted (local-only leftovers are dropped instead of being re-registered).
  useEffect(() => {
    const local = loadCourses();
    setCourses(local);
    // Restore the last active course so a page refresh doesn't switch courses
    try {
      const saved = localStorage.getItem(ACTIVE_COURSE_KEY);
      if (saved && !/^\/course\//.test(window.location.pathname)) setCourseIdState(saved);
    } catch {/* storage unavailable — keep default */}
    setHydrated(true);
    fetch(`${API_URL}/api/courses`)
      .then((r) => (r.ok ? r.json() : { courses: [] }))
      .then(({ courses: remote }: { courses: Course[] }) => {
        if (!remote.length) {
          // Fresh backend: seed it from this browser's list
          local.forEach((c) => postCourse(c.id, c.code, c.name));
          return;
        }
        // Keep this browser's ordering for courses both sides know about
        const remoteIds = new Set(remote.map((c) => c.id));
        const localIds  = new Set(local.map((c) => c.id));
        const merged = [
          ...local.filter((c) => remoteIds.has(c.id)),
          ...remote.filter((c) => !localIds.has(c.id)),
        ];
        setCourses(saveCourses(merged));
      })
      .catch(() => {/* backend offline — localStorage list still works */});
  }, []);

  // If the active course was removed (or never existed), fall back to the first one
  useEffect(() => {
    if (courses.length && !courses.some((c) => c.id === courseId)) {
      setCourseId(courses[0].id);
    }
  }, [courses, courseId]);

  // Sync active courseId from the URL when navigating to /course/[id].
  // This keeps state correct on hard-reload, bookmark, or browser back/forward.
  useEffect(() => {
    const match = pathname.match(/^\/course\/([^/]+)/);
    if (match) {
      const idFromUrl = match[1];
      // Only accept it if it's a real course the user has added
      const exists = courses.find((c) => c.id === idFromUrl);
      if (exists && idFromUrl !== courseId) {
        setCourseId(idFromUrl);
      }
    }
  }, [pathname, courses]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Course management ───────────────────────────────────────────────────────

  const handleAddCourse = (code: string, name: string) => {
    const updated = registryAdd(courses, code, name);
    setCourses(updated);
    const id = codeToId(code);
    setCourseId(id);
    // Mirror the new course into the backend registry (fire-and-forget)
    postCourse(id, code.toUpperCase(), name);
    router.push(`/course/${id}`);
  };

  const handleRemoveCourse = (id: string) => {
    const updated = registryRemove(courses, id);
    setCourses(updated);
    // Always redirect home; if the sidebar is now empty the user can add a course
    if (courseId === id) {
      setCourseId(updated[0]?.id ?? "");
      router.push("/home");
    }
  };

  // ── Practice problem shortcut ───────────────────────────────────────────────

  const handleProblemClick = (problem: string, source: string) => {
    const message = `Can you help me with ${source} problem #${problem}?`;
    if (pathname === "/chat") {
      window.dispatchEvent(new CustomEvent("prefill-chat", { detail: { message } }));
    } else {
      router.push(`/chat?q=${encodeURIComponent(message)}`);
    }
  };

  // ── Auth gate ───────────────────────────────────────────────────────────────

  const showAuthModal = isSupabaseConfigured && !loading && !user;
  const currentCourse = courses.find((c) => c.id === courseId);

  return (
    <CourseContext.Provider value={{ courseId, courses, currentCourse, refreshKey, triggerRefresh }}>
      <div className="flex flex-col h-screen bg-[#0F1D30]">
        <TopBar courseId={courseId} />
        <div className="flex flex-1 overflow-hidden">
          {hydrated && (
            <Sidebar
              courses={courses}
              courseId={courseId}
              onCourseChange={setCourseId}
              onAddCourse={handleAddCourse}
              onRemoveCourse={handleRemoveCourse}
              onProblemClick={handleProblemClick}
            />
          )}
          <main className="flex-1 overflow-hidden flex flex-col">
            {hydrated && children}
          </main>
        </div>
      </div>
      {showAuthModal && <AuthModal />}
    </CourseContext.Provider>
  );
}
