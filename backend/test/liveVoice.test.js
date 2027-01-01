import assert from "node:assert/strict";
import { test } from "node:test";
import { createLiveVoiceSession, createVoiceSessionHandler, liveVoiceConfig, LIVE_VOICE_TOKEN_URL } from "../src/services/ai/liveVoice.js";

const KEY = "AIzaSyTEST_student_key_1234567890abcdef";
const ADMIN = "AIzaSyADMIN_admin_key_0987654321fedcba";
const on = { GEMINI_LIVE_ENABLED: "true", GEMINI_API_KEY: KEY, GEMINI_LIVE_MODEL: "gemini-live-1" };

function fakeFetch(body = { name: "auth_tokens/abc123" }, init = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    if (init.throws) throw new Error(`network down for ${KEY}`);
    return { ok: init.ok ?? true, status: init.status ?? 200, json: async () => body };
  };
  return { fn, calls };
}

test("voice is off by default and makes no upstream call", async () => {
  const f = fakeFetch();
  await assert.rejects(createLiveVoiceSession({ env: { GEMINI_API_KEY: KEY }, fetchImpl: f.fn }), (e) => e.code === "LIVE_VOICE_DISABLED" && e.status === 404);
  assert.equal(f.calls.length, 0);
});

test("ignores ADMIN_GEMINI_API_KEY and reads only GEMINI_API_KEY", async () => {
  const cfg = liveVoiceConfig({ GEMINI_LIVE_ENABLED: "true", ADMIN_GEMINI_API_KEY: ADMIN });
  assert.equal(cfg.configured, false);
  assert.equal(cfg.apiKey, "");
});

test("mints a single-use token with the server key and returns no key", async () => {
  const f = fakeFetch();
  const now = Date.parse("2027-01-01T10:00:00Z");
  const session = await createLiveVoiceSession({ env: on, fetchImpl: f.fn, now });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, LIVE_VOICE_TOKEN_URL);
  assert.equal(f.calls[0].opts.headers["x-goog-api-key"], KEY);
  const sent = JSON.parse(f.calls[0].opts.body);
  assert.equal(sent.uses, 1);
  assert.equal(sent.expireTime, "2027-01-01T10:30:00.000Z");
  assert.equal(sent.newSessionExpireTime, "2027-01-01T10:01:00.000Z");
  assert.deepEqual(Object.keys(session).sort(), ["expires_at", "model", "new_session_expires_at", "token"]);
  assert.equal(session.token, "auth_tokens/abc123");
  assert.equal(session.model, "gemini-live-1");
  assert.ok(!JSON.stringify(session).includes(KEY));
});

test("upstream failures never echo the key or upstream text", async () => {
  const f = fakeFetch({}, { throws: true });
  await assert.rejects(createLiveVoiceSession({ env: on, fetchImpl: f.fn }), (e) => {
    assert.equal(e.code, "LIVE_VOICE_UNREACHABLE");
    assert.ok(!String(e.message).includes(KEY));
    return true;
  });
});

test("an invalid model name is refused", () => {
  const cfg = liveVoiceConfig({ ...on, GEMINI_LIVE_MODEL: "../../evil" });
  assert.equal(cfg.configured, false);
  assert.equal(cfg.modelState, "invalid_format");
});

test("handler returns JSON with no-store and maps errors without leaking", async () => {
  const headers = {};
  const res = {
    set: (k, v) => { headers[k] = v; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
  const ok = createVoiceSessionHandler({ env: on, fetchImpl: fakeFetch().fn });
  await ok({}, res);
  assert.equal(headers["Cache-Control"], "no-store");
  assert.equal(res.body.token, "auth_tokens/abc123");

  const off = createVoiceSessionHandler({ env: {}, fetchImpl: fakeFetch().fn });
  const res2 = { status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, set() {} };
  await off({}, res2);
  assert.equal(res2.code, 404);
  assert.equal(res2.body.code, "LIVE_VOICE_DISABLED");
  assert.ok(!JSON.stringify(res2.body).includes(KEY));
});
