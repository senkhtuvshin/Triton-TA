/**
 * Triton TA for Canvas — Background Service Worker
 *
 * Holds the user's Supabase session (see auth.js) and makes authenticated
 * calls to the Triton backend on behalf of the popup. Only the popup may send
 * these messages; content scripts running in Canvas pages are refused.
 */
import { authState, authorizedFetch, isFromPopup, signIn, signOut } from "./auth.js";
import { PILOT } from "./config.js";

const DEFAULT_API = PILOT.apiBase;

const handlers = {
  GET_AUTH_STATE: () => authState(),
  SIGN_IN:        ({ email, password }) => signIn(email, password),
  SIGN_OUT:       () => signOut(),
  SEND_TO_AGENT:  (payload) => handleSendToAgent(payload),
  IMPORT_CANVAS:  (payload) => handleImportCanvas(payload),
  FETCH_PDF:      (payload) => handleFetchPdf(payload),
  LIST_COURSES:   (payload) => handleListCourses(payload),
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  if (!isFromPopup(sender)) {
    sendResponse({ ok: false, error: "Not allowed from this context." });
    return false;
  }
  Promise.resolve(handler(msg.payload || {}))
    .then((data) => sendResponse({ ok: true, data }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;   // keep message channel open for async response
});

// ── Send raw text to /api/calendar/ingest ─────────────────────────────

async function handleSendToAgent({ text, courseId, source, googleDocId, apiBase }) {
  const base = (apiBase || DEFAULT_API).replace(/\/+$/, "");
  const res = await authorizedFetch(`${base}/api/calendar/ingest`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({
      text:          text || "",
      course_id:     courseId,
      source:        source || "scraped",
      google_doc_id: googleDocId || null,
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: "Unknown error" }));
    throw new Error(typeof detail.detail === "string" ? detail.detail : `HTTP ${res.status}`);
  }
  return res.json();
}

// ── The signed-in user's Triton TA courses, for the course picker ─────

async function handleListCourses({ apiBase }) {
  const base = (apiBase || DEFAULT_API).replace(/\/+$/, "");
  const res = await authorizedFetch(`${base}/api/courses`);
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: "Unknown error" }));
    throw new Error(typeof detail.detail === "string" ? detail.detail : `HTTP ${res.status}`);
  }
  return (await res.json()).courses || [];
}

// ── Structured Canvas assignment import ───────────────────────────────

async function handleImportCanvas({ apiBase, courseId, host, canvasCourseId, timeZone, assignments }) {
  const base = (apiBase || DEFAULT_API).replace(/\/+$/, "");
  const res = await authorizedFetch(`${base}/api/calendar/import/canvas`, {
    method:  "POST",
    headers: { "Content-Type": "application/json" },
    body:    JSON.stringify({
      course_id:        courseId,
      canvas_host:      host,
      canvas_course_id: canvasCourseId,
      timezone:         timeZone,
      assignments:      assignments || [],
    }),
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({ detail: "Unknown error" }));
    throw new Error(typeof detail.detail === "string" ? detail.detail : `HTTP ${res.status}`);
  }
  return res.json();
}

// ── Fetch a PDF URL and return its contents (base64) ──────────────────

async function handleFetchPdf({ url }) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not fetch PDF: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  bytes.forEach((b) => (binary += String.fromCharCode(b)));
  return { base64: btoa(binary), url };
}
