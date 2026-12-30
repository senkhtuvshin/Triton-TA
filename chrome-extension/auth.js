/**
 * Triton TA for Canvas — Supabase sign-in for the extension.
 *
 * The extension signs in as the user with their own Supabase session and sends
 * that session's access token to the backend, which verifies it like any web
 * request. No development bypass, no X-User-ID, no privileged keys.
 *
 * Keys: only the project's PUBLISHABLE (anon) key is accepted. It is public by
 * design (the web app ships it too) and grants nothing without a user session.
 * Secret / service-role keys are refused outright.
 *
 * Storage:
 *   chrome.storage.local    — Supabase URL, publishable key, backend URL (not secret)
 *   chrome.storage.session  — the session (access + refresh token). Session storage
 *                             is readable only by extension pages and the service
 *                             worker (not content scripts running on Canvas pages)
 *                             and is cleared when the browser closes, so the user
 *                             signs in again after a restart. The password is never stored.
 */

import { PILOT } from "./config.js";

const SESSION_KEY = "supabaseSession";
const REFRESH_MARGIN_SECONDS = 60;

export class AuthError extends Error {}

// ── Configuration ──────────────────────────────────────────────────────────

function decodeJwtPayload(token) {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    return JSON.parse(atob(b64));
  } catch {
    return null;
  }
}

/** Validate and normalize { supabaseUrl, supabaseAnonKey }. Throws AuthError if unusable or unsafe. */
export function validateConfig({ supabaseUrl, supabaseAnonKey } = {}) {
  let url;
  try {
    url = new URL((supabaseUrl || "").trim());
  } catch {
    throw new AuthError("Enter your Supabase project URL (https://<project>.supabase.co).");
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(isLocal && url.protocol === "http:")) {
    throw new AuthError("The Supabase URL must use https.");
  }

  const key = (supabaseAnonKey || "").trim();
  if (!key) throw new AuthError("Enter the project's publishable (anon) key.");
  if (key.startsWith("sb_secret_")) {
    throw new AuthError("That is a secret key. Use the publishable (anon) key; secret keys must never be put in an extension.");
  }
  if (key.split(".").length === 3) {
    const role = decodeJwtPayload(key)?.role;
    if (role !== "anon") {
      throw new AuthError(role === "service_role"
        ? "That is the service-role key. Use the anon key; the service-role key must never be put in an extension."
        : "That key is not the project's anon key.");
    }
  } else if (!key.startsWith("sb_publishable_")) {
    throw new AuthError("That doesn't look like a Supabase publishable (anon) key.");
  }
  return { supabaseUrl: url.origin, supabaseAnonKey: key };
}

/** The project saved under Developer settings, or else the built-in pilot project (config.js). */
async function loadConfig() {
  const stored = await chrome.storage.local.get(["supabaseUrl", "supabaseAnonKey"]);
  const custom = stored.supabaseUrl && stored.supabaseAnonKey;
  return validateConfig(custom ? stored : { supabaseUrl: PILOT.supabaseUrl, supabaseAnonKey: PILOT.supabaseAnonKey });
}

// ── Session storage ────────────────────────────────────────────────────────

async function loadSession() {
  const stored = await chrome.storage.session.get(SESSION_KEY);
  return stored[SESSION_KEY] || null;
}

async function saveSession(data) {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const session = {
    access_token:  data.access_token,
    refresh_token: data.refresh_token,
    expires_at:    data.expires_at ?? nowSeconds + (data.expires_in ?? 3600),
    user:          { id: data.user?.id, email: data.user?.email },
  };
  await chrome.storage.session.set({ [SESSION_KEY]: session });
  return session;
}

async function clearSession() {
  await chrome.storage.session.remove(SESSION_KEY);
}

async function authErrorMessage(res, fallback) {
  const body = await res.json().catch(() => ({}));
  return body.error_description || body.msg || body.message || `${fallback} (HTTP ${res.status})`;
}

// ── Sign in / out ──────────────────────────────────────────────────────────

export async function signIn(email, password) {
  const { supabaseUrl, supabaseAnonKey } = await loadConfig();
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    method:  "POST",
    headers: { apikey: supabaseAnonKey, "Content-Type": "application/json" },
    body:    JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new AuthError(await authErrorMessage(res, "Sign-in failed"));
  const session = await saveSession(await res.json());
  return { email: session.user.email };
}

export async function signOut() {
  const session = await loadSession();
  await clearSession();
  if (!session) return;
  try {
    const { supabaseUrl, supabaseAnonKey } = await loadConfig();
    // Revokes the refresh token on the server; the access token expires on its own.
    await fetch(`${supabaseUrl}/auth/v1/logout`, {
      method:  "POST",
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${session.access_token}` },
    });
  } catch {/* signed out locally either way */}
}

export async function authState() {
  let configured = true;
  try { await loadConfig(); } catch { configured = false; }
  const session = await loadSession();
  return { configured, signedIn: Boolean(session), email: session?.user?.email || null };
}

// ── Access tokens ──────────────────────────────────────────────────────────

let refreshInFlight = null;   // Supabase rotates refresh tokens, so refresh only once at a time

async function refresh(session) {
  const { supabaseUrl, supabaseAnonKey } = await loadConfig();
  const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method:  "POST",
    headers: { apikey: supabaseAnonKey, "Content-Type": "application/json" },
    body:    JSON.stringify({ refresh_token: session.refresh_token }),
  });
  if (!res.ok) {
    await clearSession();
    throw new AuthError("Your session expired. Sign in again.");
  }
  return saveSession(await res.json());
}

/** A valid access token for the signed-in user, refreshing it first if it is about to expire. */
export async function getAccessToken() {
  const session = await loadSession();
  if (!session) throw new AuthError("Sign in to send pages to Triton TA.");
  if (session.expires_at - REFRESH_MARGIN_SECONDS > Math.floor(Date.now() / 1000)) {
    return session.access_token;
  }
  refreshInFlight = refreshInFlight || refresh(session).finally(() => { refreshInFlight = null; });
  return (await refreshInFlight).access_token;
}

/** fetch() to the Triton backend with the user's access token. */
export async function authorizedFetch(url, options = {}) {
  const token = await getAccessToken();
  const headers = { ...(options.headers || {}), Authorization: `Bearer ${token}` };
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401) {
    await clearSession();
    throw new AuthError("The server rejected your session. Sign in again.");
  }
  return res;
}

// ── Message trust ──────────────────────────────────────────────────────────

/**
 * Only this extension's own popup may trigger sign-in or authenticated requests.
 * Content scripts (which run inside Canvas pages) and other extensions may not.
 */
export function isFromPopup(sender, runtime = chrome.runtime) {
  return Boolean(
    sender &&
    sender.id === runtime.id &&
    !sender.tab &&
    typeof sender.url === "string" &&
    sender.url.startsWith(runtime.getURL("popup.html"))
  );
}
