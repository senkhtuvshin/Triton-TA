/**
 * Triton TA for Canvas — Popup Logic
 *
 * Flow:
 *   1. On open: ask content script for scrape data (or load from storage)
 *   2. Display summary: char count, PDF links, Google Doc IDs
 *   3. On "Send to Agent": call background.js → backend /api/calendar/ingest,
 *      authenticated with the user's own Supabase session (sign in above)
 *   4. Show extracted event count and result
 */

import { validateConfig } from "./auth.js";
import { PILOT } from "./config.js";

// ── DOM refs ───────────────────────────────────────────────────────────────

const $ = (id) => document.getElementById(id);

const elDot          = $("status-dot");
const elPageTitle    = $("page-title");
const elPageUrl      = $("page-url");
const elScrapeSummary= $("scrape-summary");
const elCharCount    = $("char-count");
const elPdfCount     = $("pdf-count");
const elGdocCount    = $("gdoc-count");
const elGdocSection  = $("gdoc-section");
const elGdocList     = $("gdoc-list");
const elPdfSection   = $("pdf-section");
const elPdfList      = $("pdf-list");
const elActionSection= $("action-section");
const elNotCanvas    = $("not-canvas");
const elSendBtn      = $("send-btn");
const elSendLabel    = $("send-label");
const elSendSpinner  = $("send-spinner");
const elSendStatus   = $("send-status");
const elResultSection= $("result-section");
const elResultBody   = $("result-body");
const elCourseInput  = $("course-input");
const elApiInput     = $("api-input");

const elSignedIn       = $("signed-in");
const elAccountEmail   = $("account-email");
const elSignoutBtn     = $("signout-btn");
const elSigninForm     = $("signin-form");
const elEmailInput     = $("email-input");
const elPasswordInput  = $("password-input");
const elSigninBtn      = $("signin-btn");
const elProjectDetails = $("project-settings");
const elSupabaseUrl    = $("supabase-url-input");
const elSupabaseKey    = $("supabase-key-input");
const elSaveProjectBtn = $("save-project-btn");
const elResetProjectBtn= $("reset-project-btn");
const elAccountStatus  = $("account-status");

// ── State ──────────────────────────────────────────────────────────────────

let scrapeData = null;
let signedIn   = false;

// ── Account ────────────────────────────────────────────────────────────────

async function refreshAccount() {
  const res = await message("GET_AUTH_STATE").catch(() => null);
  const state = res || { configured: false, signedIn: false };
  signedIn = state.signedIn;
  elSignedIn.style.display  = state.signedIn ? "block" : "none";
  elSigninForm.style.display = !state.signedIn && state.configured ? "block" : "none";
  elAccountEmail.textContent = state.email || "";
  if (!state.configured) elProjectDetails.open = true;
  await loadCourseOptions();
  updateSendButton();
}

const currentApiBase = () => elApiInput.value.trim() || PILOT.apiBase;

/** Fill the course picker with the signed-in student's own Triton TA courses. */
async function loadCourseOptions() {
  const option = (value, label, disabled = false) => Object.assign(document.createElement("option"), { value, textContent: label, disabled });
  if (!signedIn) {
    elCourseInput.replaceChildren(option("", "Sign in to see your courses"));
    return;
  }
  elCourseInput.replaceChildren(option("", "Loading your courses…"));
  try {
    const courses = await message("LIST_COURSES", { apiBase: currentApiBase() });
    if (!courses.length) {
      elCourseInput.replaceChildren(option("", "No courses yet: add one on the website"));
      return;
    }
    const { savedCourseId } = await chrome.storage.local.get("savedCourseId");
    elCourseInput.replaceChildren(
      option("", "Choose a course", true),
      ...courses.map((c) => option(c.id, c.name && c.name !== c.code ? `${c.code}: ${c.name}` : c.code)),
    );
    elCourseInput.value = courses.some((c) => c.id === savedCourseId) ? savedCourseId : "";
  } catch (err) {
    elCourseInput.replaceChildren(option("", "Couldn't load your courses"));
    showAccountStatus("error", `${err.message} The server may be waking up; reopen this in a minute.`);
  }
}

chrome.storage.local.get(["supabaseUrl", "supabaseAnonKey"], (res) => {
  if (res.supabaseUrl)     elSupabaseUrl.value = res.supabaseUrl;
  if (res.supabaseAnonKey) elSupabaseKey.value = res.supabaseAnonKey;
});

elResetProjectBtn.addEventListener("click", async () => {
  await chrome.storage.local.remove(["supabaseUrl", "supabaseAnonKey", "savedApiBase"]);
  elSupabaseUrl.value = elSupabaseKey.value = elApiInput.value = "";
  await message("SIGN_OUT").catch(() => {});
  showAccountStatus("ok", "Using the Triton TA pilot. Sign in with your pilot account.");
  refreshAccount();
});

elSaveProjectBtn.addEventListener("click", async () => {
  try {
    const config = validateConfig({ supabaseUrl: elSupabaseUrl.value, supabaseAnonKey: elSupabaseKey.value });
    await chrome.storage.local.set(config);
    showAccountStatus("ok", "Project saved.");
    elProjectDetails.open = false;
    refreshAccount();
  } catch (err) {
    showAccountStatus("error", err.message);
  }
});

elSigninForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elSigninBtn.disabled = true;
  try {
    await message("SIGN_IN", { email: elEmailInput.value.trim(), password: elPasswordInput.value });
    elPasswordInput.value = "";
    elAccountStatus.style.display = "none";
  } catch (err) {
    showAccountStatus("error", err.message);
  } finally {
    elPasswordInput.value = "";
    elSigninBtn.disabled = false;
    refreshAccount();
  }
});

elSignoutBtn.addEventListener("click", async () => {
  await message("SIGN_OUT").catch(() => {});
  refreshAccount();
});

function showAccountStatus(type, msg) {
  elAccountStatus.style.display = "block";
  elAccountStatus.className = `status-msg ${type}`;
  elAccountStatus.textContent = msg;
}

refreshAccount();

// ── Restore saved settings ─────────────────────────────────────────────────

chrome.storage.local.get(["savedApiBase"], (res) => {
  if (res.savedApiBase) elApiInput.value = res.savedApiBase;
});

// Persist on change
elCourseInput.addEventListener("change", () => {
  chrome.storage.local.set({ savedCourseId: elCourseInput.value.trim() });
  updateSendButton();
});
elApiInput.addEventListener("change", () =>
  chrome.storage.local.set({ savedApiBase: elApiInput.value.trim() })
);

// ── Ask content script for current scrape ─────────────────────────────────

chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  if (!tab) return;

  elPageTitle.textContent = tab.title || "—";
  elPageUrl.textContent   = tab.url   || "—";

  // canvas.ucsd.edu is NOT an instructure.com subdomain — check it explicitly.
  const isCanvas =
    tab.url?.includes("canvas.ucsd.edu") ||
    tab.url?.includes("instructure.com") ||
    tab.url?.includes("canvas.com");

  if (!isCanvas) {
    setStatus("idle");
    elNotCanvas.style.display = "block";
    return;
  }

  setStatus("canvas");
  elNotCanvas.style.display = "none";

  // ── Always show the action section and summary row on any Canvas page ──
  // The button visibility must NOT depend on whether scrape found content.
  elActionSection.style.display = "block";
  elScrapeSummary.style.display = "block";
  setScrapeStatus("Ready to Sync");   // default until scrape arrives
  updateSendButton();

  // Try messaging the content script first
  chrome.tabs.sendMessage(tab.id, { type: "SCRAPE_NOW" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      // Fall back to last stored scrape
      // Fall back to the saved scrape only if it is from THIS page. Saved text
      // from another page (e.g. last quarter's course) must never be sent.
      chrome.storage.local.get(["lastScrape"], (stored) => {
        const saved = stored.lastScrape;
        if (saved && globalThis.TritonCanvas.isSamePage(saved.pageUrl, tab.url)) {
          displayScrape(saved);
        } else {
          setScrapeStatus("Reload this page first");
          showStatus("error", "Couldn't read this page. Reload the Canvas page, then reopen this popup.");
        }
      });
      return;
    }
    displayScrape(res);
  });

  // Also check for pending Google Doc IDs
  chrome.storage.local.get(["pendingGDocs"], (res) => {
    const ids = res.pendingGDocs || [];
    if (ids.length > 0) renderGdocList(ids);
  });
});

// ── Display scrape results ─────────────────────────────────────────────────

function displayScrape(data) {
  scrapeData = data;

  // ── Update summary badges ────────────────────────────────────────────
  // Always update — never hide the action section or return early.
  elScrapeSummary.style.display = "block";

  const charLen = data?.text?.length || 0;
  if (data?.canvasImport) {
    const ci = data.canvasImport;
    setScrapeStatus(ci.error ? "Couldn't read assignments"
                             : `${ci.assignments.length} assignment${ci.assignments.length === 1 ? "" : "s"}`);
  } else if (charLen >= 200) {
    setScrapeStatus(`${charLen.toLocaleString()} characters of text`);
  } else {
    // Scrape ran but found little or nothing — still show the button,
    // just reflect the low character count so the user knows.
    setScrapeStatus(charLen > 0 ? `Only ${charLen} characters: try scrolling` : "Ready");
  }

  elPdfCount.textContent  = `${data?.pdfLinks?.length || 0} PDFs`;
  elGdocCount.textContent = `${data?.gdocIds?.length  || 0} Google Docs`;

  // Google Docs list
  if (data?.gdocIds?.length) {
    elGdocSection.style.display = "block";
    renderGdocList(data.gdocIds);
  }

  // PDF list
  if (data?.pdfLinks?.length) {
    elPdfSection.style.display = "block";
    elPdfList.replaceChildren(...data.pdfLinks.slice(0, 6).map((p) => listItem(p.text, p.url, "PDF")));
  }

  // Note: elActionSection visibility is already set in the Canvas detection
  // block — we do NOT touch it here so the button always stays visible.
  updateSendButton();
}

function renderGdocList(ids) {
  elGdocSection.style.display = "block";
  elGdocList.replaceChildren(...ids.map((id) => listItem(`Doc: ${String(id).slice(0, 20)}…`, String(id), "GDoc")));
}

/**
 * Build a list row with textContent only. Link text, URLs and doc ids come from
 * the scraped page, so they must never be parsed as HTML in the popup (which can
 * ask the background worker to act as the signed-in user).
 */
function listItem(text, title, badge) {
  const li = document.createElement("li");
  const name = document.createElement("span");
  name.className = "item-name";
  name.title = title || "";
  name.textContent = text || "";
  const tag = document.createElement("span");
  tag.className = "item-badge";
  tag.textContent = badge;
  li.append(name, tag);
  return li;
}

function updateSendButton() {
  // Only require a course ID to be entered — do NOT gate on scrapeData.
  // If scrapeData is empty when the user clicks, we show an alert instead.
  const hasCourse = elCourseInput.value.trim().length > 0;
  elSendBtn.disabled = !hasCourse || !signedIn;
}


// ── Send to Agent ─────────────────────────────────────────────────────────

elSendBtn.addEventListener("click", async () => {
  const courseId = elCourseInput.value.trim();
  const apiBase  = currentApiBase();
  if (!courseId) return;

  // Save settings (the server only if a developer typed one in)
  chrome.storage.local.set({ savedCourseId: courseId, savedApiBase: elApiInput.value.trim() });

  setSending(true);
  elSendStatus.style.display = "none";
  elResultSection.style.display = "none";

  // ── Never send text captured on a different page ───────────────────
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (scrapeData && !globalThis.TritonCanvas.isSamePage(scrapeData.pageUrl, activeTab?.url)) {
    showStatus("error", "That text is from a different page. Reload this Canvas page, then reopen this popup.");
    setSending(false);
    return;
  }

  // ── Canvas Assignments page: structured import, never page text ─────
  if (canvasAssignmentsPage(scrapeData)) {
    await importCanvasAssignments(courseId, apiBase);
    return;
  }

  // Collect pending Google Doc IDs
  const pendingGDocs = await new Promise((resolve) =>
    chrome.storage.local.get(["pendingGDocs"], (r) => resolve(r.pendingGDocs || []))
  );

  // ── Guard: nothing to send ─────────────────────────────────────────
  const hasPageText = scrapeData?.hasContent || (scrapeData?.text?.length >= 200);
  const hasGDocs    = pendingGDocs.length > 0;

  if (!hasPageText && !hasGDocs) {
    alert(
      "No text captured yet.\n\n" +
      "Try:\n" +
      "• Scrolling down so Canvas fully loads the syllabus\n" +
      "• Reloading the page, then reopening this popup\n\n" +
      "Check DevTools → Console and filter by [Triton] to see what was scraped."
    );
    setSending(false);
    return;
  }

  // Send main page text
  const results = [];
  let totalEvents = 0;

  try {
    if (hasPageText) {
      const res = await sendToBackground({
        text:     scrapeData.text,
        courseId,
        source:   "scraped",
        apiBase,
      });
      totalEvents += res.data.events_extracted;
      results.push(`Page text → ${res.data.events_extracted} events`);
    }

    // Send each pending Google Doc
    for (const docId of pendingGDocs) {
      const res = await sendToBackground({
        text:        "",
        courseId,
        source:      "google_doc",
        googleDocId: docId,
        apiBase,
      });
      totalEvents += res.data.events_extracted;
      results.push(`Google Doc ${String(docId).slice(0, 8)}… → ${res.data.events_extracted} events`);
    }

    // Clear pending docs
    chrome.storage.local.set({ pendingGDocs: [] });

    showStatus("ok", `Found ${totalEvents} event${totalEvents !== 1 ? "s" : ""} for ${courseId}. They're on your calendar.`);
    setStatus("success");

    if (results.length) {
      elResultSection.style.display = "block";
      elResultBody.replaceChildren(...results.flatMap((line, i) =>
        i ? [document.createElement("br"), document.createTextNode(line)] : [document.createTextNode(line)]));
    }
  } catch (err) {
    showStatus("error", err.message);
    refreshAccount();          // a rejected session signs the popup out
  } finally {
    setSending(false);
  }
});

// ── Canvas Assignments import ─────────────────────────────────────────────

function canvasAssignmentsPage(data) {
  try {
    return Boolean(globalThis.TritonCanvas.assignmentsPageCourseId(new URL(data?.pageUrl).pathname));
  } catch {
    return false;
  }
}

/**
 * Send the assignments read from Canvas's API, one item per assignment.
 * If they couldn't be read, stop: falling back to flattened page text is
 * what mismatched titles and dates before.
 */
async function importCanvasAssignments(courseId, apiBase) {
  const ci = scrapeData?.canvasImport;
  try {
    if (!ci || ci.error) {
      throw new Error(`Couldn't read assignments from Canvas${ci?.error ? ` (${ci.error})` : ""}. ` +
                      "Reload the Canvas page, then reopen this popup.");
    }
    const r = await message("IMPORT_CANVAS", {
      apiBase, courseId,
      host: ci.host, canvasCourseId: ci.canvasCourseId, timeZone: ci.timeZone,
      assignments: ci.assignments,
    });
    const skipped = r.skipped_no_due_date ? ` Skipped ${r.skipped_no_due_date} with no due date.` : "";
    showStatus("ok", `${courseId}: added ${r.created}, updated ${r.updated}, ${r.unchanged} already up to date.${skipped}`);
    setStatus("success");
  } catch (err) {
    showStatus("error", err.message);
    setStatus("error");
    refreshAccount();          // a rejected session signs the popup out
  } finally {
    setSending(false);
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────

function message(type, payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, payload }, (res) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else if (!res?.ok) {
        reject(new Error(res?.error || "Unknown error"));
      } else {
        resolve(res.data);
      }
    });
  });
}

async function sendToBackground(payload) {
  return { ok: true, data: await message("SEND_TO_AGENT", payload) };
}

function setStatus(state) {
  elDot.className = "dot dot-" + state;
  elDot.title = {
    idle:    "Not on a Canvas page",
    canvas:  "Canvas page detected",
    success: "Events extracted successfully",
    error:   "Error occurred",
  }[state] || "";
}

function setSending(sending) {
  elSendBtn.disabled  = sending;
  elSendLabel.style.display  = sending ? "none"  : "inline";
  elSendSpinner.style.display = sending ? "inline-block" : "none";
}

function showStatus(type, msg) {
  elSendStatus.style.display = "block";
  elSendStatus.className = `status-msg ${type}`;
  elSendStatus.textContent = msg;
}

/**
 * Update the char-count badge in the summary row.
 * Falls back to "Ready" when scrapeData is null/empty.
 */
function setScrapeStatus(text) {
  elCharCount.textContent = text ?? "Ready";
}
