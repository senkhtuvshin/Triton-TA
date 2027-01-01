/**
 * Canvas helpers shared by content.js, popup.js and the tests.
 *
 * Loaded as a classic script (content scripts can't be ES modules), so it
 * only sets globalThis.TritonCanvas and uses no import/export.
 *
 * Why this exists: on a Canvas Assignments page the old scrape flattened the
 * page into text, with each row repeated by several overlapping selectors,
 * and asked an LLM to pair titles with dates. "Due" and "Available until"
 * dates sat next to each other with no structure, so they were mismatched.
 * Canvas's own assignments API gives each assignment's id, name and exact
 * timestamps together, so that is what gets imported instead.
 */
(function () {
  "use strict";

  const MAX_PAGES = 20;   // 20 × 100 assignments

  /** Canvas course id if `pathname` is a course's Assignments list, else null. */
  function assignmentsPageCourseId(pathname) {
    const m = /^\/courses\/(\d+)\/assignments\/?$/.exec(pathname || "");
    return m ? m[1] : null;
  }

  /**
   * True only if saved page text came from the page open now (same site and
   * path). Stops old text from another course being sent under this one.
   */
  function isSamePage(savedUrl, currentUrl) {
    try {
      const a = new URL(savedUrl), b = new URL(currentUrl);
      return a.origin === b.origin && a.pathname.replace(/\/$/, "") === b.pathname.replace(/\/$/, "");
    } catch {
      return false;
    }
  }

  /** Canvas may prefix JSON with "while(1);" to stop JSON hijacking. */
  function parseCanvasJson(text) {
    return JSON.parse(String(text).replace(/^\s*while\(1\);/, ""));
  }

  /** The rel="next" URL from a Link header, only if it stays on `origin`. */
  function nextPageUrl(linkHeader, origin) {
    for (const part of String(linkHeader || "").split(",")) {
      const m = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
      if (!m) continue;
      try {
        const url = new URL(m[1], origin);
        return url.origin === origin ? url.href : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Canvas API assignment objects → the backend's import items (one per id). */
  function toImportItems(apiAssignments) {
    const byId = new Map();
    for (const a of apiAssignments || []) {
      if (a == null || a.id == null) continue;
      byId.set(String(a.id), {
        canvas_assignment_id: String(a.id),
        title:     String(a.name ?? "").trim(),
        due_at:    a.due_at ?? null,      // "Due"
        lock_at:   a.lock_at ?? null,     // "Available until" — never a due date
        unlock_at: a.unlock_at ?? null,
      });
    }
    return [...byId.values()];
  }

  async function getJson(fetchImpl, url) {
    const res = await fetchImpl(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Canvas returned HTTP ${res.status} for ${new URL(url).pathname}`);
    return { data: parseCanvasJson(await res.text()), link: res.headers.get("Link") };
  }

  /**
   * Read every assignment in a course with the signed-in Canvas session, plus
   * the user's Canvas time zone (what Canvas shows dates in).
   */
  async function fetchCanvasAssignments({ origin, courseId, fetchImpl, fallbackTimeZone }) {
    const all = [];
    let url = `${origin}/api/v1/courses/${courseId}/assignments?per_page=100&order_by=due_at`;
    for (let page = 0; url; page++) {
      if (page >= MAX_PAGES) throw new Error("Too many assignment pages; stopped.");
      const { data, link } = await getJson(fetchImpl, url);
      if (!Array.isArray(data)) throw new Error("Unexpected response from Canvas assignments API.");
      all.push(...data);
      url = nextPageUrl(link, origin);
    }
    let timeZone = fallbackTimeZone || null;
    try {
      const { data } = await getJson(fetchImpl, `${origin}/api/v1/users/self/profile`);
      if (data && typeof data.time_zone === "string" && data.time_zone) timeZone = data.time_zone;
    } catch {/* keep the browser's time zone */}
    if (!timeZone) throw new Error("Could not determine your Canvas time zone.");
    return { assignments: toImportItems(all), timeZone };
  }

  /**
   * Drop elements nested inside another candidate, keeping the outermost one,
   * so each part of the page is captured once rather than once per matching
   * container (.ig-row inside #content inside #main ...). Order is kept.
   */
  function withoutNested(candidates) {
    const unique = [...new Set(candidates)];
    return unique.filter((el) => !unique.some((other) => other !== el && other.contains(el)));
  }

  globalThis.TritonCanvas = {
    assignmentsPageCourseId, parseCanvasJson, nextPageUrl, toImportItems,
    fetchCanvasAssignments, withoutNested, isSamePage,
  };
})();
