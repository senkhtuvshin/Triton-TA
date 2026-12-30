// Unit tests for auth.js with a fake chrome.storage and a fake fetch.
// MOCKED: no real Supabase project or backend is contacted.
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

// ── Fakes ──────────────────────────────────────────────────────────────────

function fakeArea() {
  const data = {};
  return {
    data,
    async get(keys) {
      const list = typeof keys === "string" ? [keys] : keys;
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]]));
    },
    async set(obj) { Object.assign(data, obj); },
    async remove(key) { delete data[key]; },
  };
}

const SUPABASE = "https://test-project.supabase.co";
const PUBLISHABLE = "sb_publishable_test_123";
let calls;
let responder;

function jwt(payload) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc(payload)}.sig`;
}

function tokenResponse(n, expiresIn = 3600) {
  return {
    access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: expiresIn,
    user: { id: "11111111-1111-4111-8111-111111111111", email: "alice@example.com" },
  };
}

function json(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

beforeEach(() => {
  calls = [];
  responder = () => json(200, {});
  globalThis.chrome = {
    storage: { local: fakeArea(), session: fakeArea() },
    runtime: { id: "ext-id", getURL: (p) => `chrome-extension://ext-id/${p}` },
  };
  globalThis.chrome.storage.local.data.supabaseUrl = SUPABASE;
  globalThis.chrome.storage.local.data.supabaseAnonKey = PUBLISHABLE;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    return responder(url, options);
  };
});

const auth = await import("../auth.js");

// ── Config validation ──────────────────────────────────────────────────────

describe("validateConfig", () => {
  it("accepts a publishable key and an anon JWT", () => {
    assert.equal(auth.validateConfig({ supabaseUrl: SUPABASE + "/", supabaseAnonKey: PUBLISHABLE }).supabaseUrl, SUPABASE);
    assert.ok(auth.validateConfig({ supabaseUrl: SUPABASE, supabaseAnonKey: jwt({ role: "anon" }) }));
  });

  it("refuses secret and service-role keys", () => {
    assert.throws(() => auth.validateConfig({ supabaseUrl: SUPABASE, supabaseAnonKey: "sb_secret_abc" }), /secret key/);
    assert.throws(() => auth.validateConfig({ supabaseUrl: SUPABASE, supabaseAnonKey: jwt({ role: "service_role" }) }), /service-role/);
    assert.throws(() => auth.validateConfig({ supabaseUrl: SUPABASE, supabaseAnonKey: "random" }), /publishable/);
  });

  it("requires https except for a local Supabase", () => {
    assert.throws(() => auth.validateConfig({ supabaseUrl: "http://evil.example", supabaseAnonKey: PUBLISHABLE }), /https/);
    assert.ok(auth.validateConfig({ supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: PUBLISHABLE }));
  });
});

// ── Sign in / tokens ───────────────────────────────────────────────────────

describe("session handling", () => {
  it("signs in against Supabase and keeps the session out of local storage", async () => {
    responder = () => json(200, tokenResponse(1));
    await auth.signIn("alice@example.com", "hunter2-password");

    assert.equal(calls[0].url, `${SUPABASE}/auth/v1/token?grant_type=password`);
    assert.equal(calls[0].options.headers.apikey, PUBLISHABLE);
    const session = chrome.storage.session.data.supabaseSession;
    assert.equal(session.access_token, "access-1");
    const everythingStored = JSON.stringify([chrome.storage.local.data, chrome.storage.session.data]);
    assert.ok(!everythingStored.includes("hunter2-password"), "password must never be stored");
    assert.ok(!JSON.stringify(chrome.storage.local.data).includes("access-1"), "tokens must not be in local storage");
  });

  it("reports a failed sign-in without storing anything", async () => {
    responder = () => json(400, { error_description: "Invalid login credentials" });
    await assert.rejects(auth.signIn("alice@example.com", "wrong"), /Invalid login credentials/);
    assert.equal(chrome.storage.session.data.supabaseSession, undefined);
  });

  it("calls the backend with the access token and nothing else that identifies the user", async () => {
    responder = () => json(200, tokenResponse(1));
    await auth.signIn("alice@example.com", "pw");
    responder = () => json(200, { events_extracted: 2 });

    await auth.authorizedFetch("http://localhost:8000/api/calendar/ingest", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    const headers = calls.at(-1).options.headers;
    assert.equal(headers.Authorization, "Bearer access-1");
    assert.equal(headers["X-User-ID"], undefined);
    assert.equal(headers.apikey, undefined, "the Supabase key is not sent to the backend");
  });

  it("refuses to call the backend when signed out", async () => {
    await assert.rejects(auth.authorizedFetch("http://localhost:8000/api/x"), /Sign in/);
    assert.equal(calls.length, 0);
  });

  it("refreshes an expiring token once, even for concurrent requests, and stores the rotated refresh token", async () => {
    responder = () => json(200, tokenResponse(1, 30));       // expires inside the refresh margin
    await auth.signIn("alice@example.com", "pw");
    let refreshes = 0;
    responder = (url) => {
      if (url.includes("grant_type=refresh_token")) { refreshes += 1; return json(200, tokenResponse(2)); }
      return json(200, {});
    };

    const [a, b] = await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    assert.deepEqual([a, b], ["access-2", "access-2"]);
    assert.equal(refreshes, 1);
    assert.equal(JSON.parse(calls.find((c) => c.url.includes("refresh_token")).options.body).refresh_token, "refresh-1");
    assert.equal(chrome.storage.session.data.supabaseSession.refresh_token, "refresh-2");
  });

  it("clears the session when refresh fails", async () => {
    responder = () => json(200, tokenResponse(1, 0));
    await auth.signIn("alice@example.com", "pw");
    responder = () => json(400, { error_description: "Invalid Refresh Token" });
    await assert.rejects(auth.getAccessToken(), /Sign in again/);
    assert.equal(chrome.storage.session.data.supabaseSession, undefined);
  });

  it("clears the session when the backend rejects the token", async () => {
    responder = () => json(200, tokenResponse(1));
    await auth.signIn("alice@example.com", "pw");
    responder = () => json(401, { detail: "Invalid access token." });
    await assert.rejects(auth.authorizedFetch("http://localhost:8000/api/x"), /Sign in again/);
    assert.equal(chrome.storage.session.data.supabaseSession, undefined);
  });

  it("signs out locally and revokes the session on the server", async () => {
    responder = () => json(200, tokenResponse(1));
    await auth.signIn("alice@example.com", "pw");
    await auth.signOut();
    assert.equal(calls.at(-1).url, `${SUPABASE}/auth/v1/logout`);
    assert.equal(calls.at(-1).options.headers.Authorization, "Bearer access-1");
    assert.equal(chrome.storage.session.data.supabaseSession, undefined);
  });
});

// ── Message trust ──────────────────────────────────────────────────────────

describe("isFromPopup", () => {
  const runtime = { id: "ext-id", getURL: (p) => `chrome-extension://ext-id/${p}` };

  it("accepts the extension's own popup", () => {
    assert.equal(auth.isFromPopup({ id: "ext-id", url: "chrome-extension://ext-id/popup.html" }, runtime), true);
  });

  it("refuses content scripts, other extensions and other pages", () => {
    const tab = { id: 3, url: "https://canvas.ucsd.edu/courses/1" };
    assert.equal(auth.isFromPopup({ id: "ext-id", tab, url: tab.url }, runtime), false);
    assert.equal(auth.isFromPopup({ id: "other-ext", url: "chrome-extension://other-ext/popup.html" }, runtime), false);
    assert.equal(auth.isFromPopup({ id: "ext-id", url: "chrome-extension://ext-id/options.html" }, runtime), false);
    assert.equal(auth.isFromPopup(undefined, runtime), false);
  });
});

// ── Built-in pilot settings (config.js) ────────────────────────────────────

describe("built-in pilot project", () => {
  it("is used when nothing is set up, so students only need to sign in", async () => {
    const { PILOT } = await import("../config.js");
    delete chrome.storage.local.data.supabaseUrl;
    delete chrome.storage.local.data.supabaseAnonKey;
    responder = () => json(200, tokenResponse(1));

    assert.equal((await auth.authState()).configured, true);
    await auth.signIn("alice@example.com", "pw");
    assert.ok(calls[0].url.startsWith(`${PILOT.supabaseUrl}/auth/v1/token`), calls[0].url);
    assert.equal(calls[0].options.headers.apikey, PILOT.supabaseAnonKey);
  });

  it("is overridden by a project saved under Developer settings", async () => {
    responder = () => json(200, tokenResponse(1));
    await auth.signIn("alice@example.com", "pw");
    assert.ok(calls[0].url.startsWith(`${SUPABASE}/auth/v1/token`), calls[0].url);
  });

  it("only ever contains public values: https addresses and a publishable key", async () => {
    const { PILOT } = await import("../config.js");
    assert.deepEqual(auth.validateConfig(PILOT), { supabaseUrl: PILOT.supabaseUrl, supabaseAnonKey: PILOT.supabaseAnonKey });
    assert.ok(PILOT.supabaseAnonKey.startsWith("sb_publishable_"));
    assert.ok(PILOT.apiBase.startsWith("https://"));
  });
});
