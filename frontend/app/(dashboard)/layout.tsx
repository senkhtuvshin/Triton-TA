"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter, usePathname } from "next/navigation";
import { CourseContext } from "@/lib/CourseContext";
import { useAuth } from "@/lib/AuthContext";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  LOCAL_DEV_OWNER,
  loadCourses,
  addCourse  as registryAdd,
  removeCourse as registryRemove,
  saveCourses,
  loadActiveCourse,
  saveActiveCourse,
  reconcileCourses,
  codeToId,
} from "@/lib/courseRegistry";
import type { Course } from "@/lib/types";
import { listCourses, registerCourse } from "@/lib/api";
import MenuTab from "@/components/layout/MenuTab";
import { display, reading } from "@/lib/fonts";
import Sidebar from "@/components/layout/Sidebar";
import AuthModal from "@/components/auth/AuthModal";
import FirstCourse from "@/components/onboarding/FirstCourse";

function postCourse(id: string, code: string, name: string) {
  registerCourse(id, code, name).catch(() => {/* non-critical — the next sync retries */});
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [courses,    setCourses]    = useState<Course[]>([]);
  const [courseId,   setCourseIdState] = useState<string>("");
  const { user, loading } = useAuth();

  // Whose browser-saved state to use: the signed-in Supabase user, or the
  // dev-bypass user when Supabase isn't configured. undefined = auth still
  // loading; null = signed out (no saved state is shown at all).
  const owner: string | null | undefined =
    !isSupabaseConfigured ? LOCAL_DEV_OWNER : loading ? undefined : (user?.id ?? null);

  // Every course switch is remembered per account, so a page refresh doesn't
  // switch courses. (Written here rather than in an effect: Strict Mode's
  // double-mount would otherwise persist the default before the saved value is restored.)
  const setCourseId = useCallback((id: string) => {
    setCourseIdState(id);
    if (owner) saveActiveCourse(owner, id);
  }, [owner]);
  const [refreshKey, setRefreshKey] = useState(0);
  // False until the saved course list / active course are loaded. Pages and the
  // sidebar wait for it so they don't fetch data for the default course first.
  const [hydrated,   setHydrated]   = useState(false);
  // True once the backend's course list has been checked (or couldn't be), so a
  // returning student on a new browser doesn't see the first-course screen.
  const [synced,     setSynced]     = useState(false);

  const triggerRefresh = () => setRefreshKey((k) => k + 1);

  const router   = useRouter();
  const pathname = usePathname();

  // Load the current account's saved courses whenever the account changes, then
  // reconcile with that account's backend list. Nothing carries over from a
  // previous account: signing out clears the list, and each owner has its own key.
  useEffect(() => {
    if (owner === undefined) return;          // auth still loading
    if (owner === null) {                      // signed out
      setCourses([]);
      setHydrated(false);
      setSynced(false);
      return;
    }
    let cancelled = false;
    const cached = loadCourses(owner);
    setCourses(cached);
    const saved = loadActiveCourse(owner);
    if (saved && !/^\/course\//.test(window.location.pathname)) setCourseIdState(saved);
    setHydrated(true);

    listCourses()
      .then(({ courses: remote }) => {
        if (cancelled) return;                 // account changed mid-request
        const { courses: merged, toRegister } = reconcileCourses(cached, remote);
        toRegister.forEach((c) => postCourse(c.id, c.code, c.name));
        setCourses(saveCourses(owner, merged));
        setSynced(true);
      })
      .catch(() => { if (!cancelled) setSynced(true); /* backend offline — this account's saved list still works */ });
    return () => { cancelled = true; };
  }, [owner]);

  // If the active course was removed (or never existed), fall back to the first one
  useEffect(() => {
    if (courses.length && !courses.some((c) => c.id === courseId)) {
      setCourseId(courses[0].id);
    }
  }, [courses, courseId, setCourseId]);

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
    if (!owner) return;
    const updated = registryAdd(owner, courses, code, name);
    setCourses(updated);
    const id = codeToId(code);
    setCourseId(id);
    // Mirror the new course into the backend registry (fire-and-forget)
    postCourse(id, code.toUpperCase(), name);
    router.push(`/course/${id}`);
  };

  const handleRemoveCourse = (id: string) => {
    if (!owner) return;
    const updated = registryRemove(owner, courses, id);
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

  // ── Menu drawer ─────────────────────────────────────────────────────────────

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef    = useRef<HTMLElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>();
  const cancelClose = () => clearTimeout(closeTimer.current);
  const openMenu    = () => { cancelClose(); setMenuOpen(true); };
  const closeMenu   = useCallback(() => { cancelClose(); setMenuOpen(false); }, []);
  // A short grace period so moving the pointer from the tab into the drawer doesn't close it.
  const closeSoon   = () => { cancelClose(); closeTimer.current = setTimeout(() => setMenuOpen(false), 250); };

  useEffect(() => {
    // Keep the closed drawer out of the tab order and away from screen readers.
    menuRef.current?.toggleAttribute("inert", !menuOpen);
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeMenu(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, closeMenu]);
  const currentCourse = courses.find((c) => c.id === courseId);

  return (
    <CourseContext.Provider value={{ courseId, courses, currentCourse, refreshKey, triggerRefresh }}>
      <div
        id="app-root"
        className={`${display.variable} ${reading.variable} relative h-screen bg-[#F5F7FC]`}
        style={{ ["--page" as string]: "#F5F7FC" }}
      >
        {/* The menu stays out of the way: hover (or tap) the tab in the corner to slide it in. */}
        {hydrated && (
          <>
            <MenuTab
              label={currentCourse?.code ?? "Menu"}
              open={menuOpen}
              onOpen={openMenu}
              onToggle={() => (menuOpen ? closeMenu() : openMenu())}
            />
            <div
              aria-hidden="true"
              onClick={closeMenu}
              className={`fixed inset-0 z-40 bg-[#0F1D30]/30 transition-opacity duration-200 ${menuOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
            />
            <nav
              id="app-menu"
              ref={menuRef}
              aria-label="Main menu"
              onPointerEnter={cancelClose}
              onPointerLeave={closeSoon}
              className={`fixed inset-y-0 left-0 z-50 shadow-[6px_0_0_#FFCD00] transition-transform duration-300 ease-out ${menuOpen ? "translate-x-0" : "-translate-x-[calc(100%+8px)]"}`}
            >
              <Sidebar
                courses={courses}
                courseId={courseId}
                onCourseChange={setCourseId}
                onAddCourse={handleAddCourse}
                onRemoveCourse={handleRemoveCourse}
                onProblemClick={handleProblemClick}
                onClose={closeMenu}
              />
            </nav>
          </>
        )}
        <main className="flex h-full flex-col overflow-hidden">
          {hydrated && (courses.length > 0
            ? children
            : synced && !showAuthModal && <FirstCourse onAdd={handleAddCourse} />)}
        </main>
      </div>
      {showAuthModal && <AuthModal />}
    </CourseContext.Provider>
  );
}
