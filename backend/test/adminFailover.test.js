import assert from "node:assert/strict";
import { test } from "node:test";
import * as admin from "../src/services/documents/adminProviders.js";

const env = { ADMIN_CLOUDFLARE_ACCOUNT_ID: "a".repeat(32), ADMIN_CLOUDFLARE_API_TOKEN: "private-admin-cloudflare",
  ADMIN_GEMINI_API_KEY: "private-admin-gemini", ADMIN_GEMINI_MODEL: "admin-model", ADMIN_GEMINI_MODELS: "admin-model", GEMINI_API_KEY: "never-use-student" };
const request = { system: "Document rules", messages: [{ role: "user", text: "[Page 2]\nOriginal legal source, names and citations." }], maxTokens: 100 };
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const gemini = text => response(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });
const cloudflare = text => response(200, { success: true, result: { response: text } });
const generator = admin.createAdminGenerator;
const flush = () => new Promise(resolve => setImmediate(resolve));

for (const [label, failure] of [["outage", () => response(503, { error: { message: env.ADMIN_GEMINI_API_KEY } })],
  ["quota", () => response(429, {})], ["authentication", () => response(401, {})], ["missing model", () => response(404, {})],
  ["network", () => { throw new Error(`private transport ${env.ADMIN_GEMINI_API_KEY}`); }]]) {
  test(`a preferred Admin Gemini ${label} automatically continues on Cloudflare with the same source`, async () => {
    const calls = [], original = structuredClone(request);
    const result = await generator()(request, { env, provider: "gemini", fetchImpl: async (url, init) => {
      calls.push(url);
      const body = JSON.parse(init.body);
      assert.equal(init.redirect, "error");
      assert.equal(JSON.stringify(body).includes(env.GEMINI_API_KEY), false);
      if (url.includes("generativelanguage")) {
        assert.equal(init.headers["x-goog-api-key"], env.ADMIN_GEMINI_API_KEY);
        assert.equal(body.contents[0].parts.at(-1).text, request.messages[0].text);
        return failure();
      }
      assert.match(url, /^https:\/\/api\.cloudflare\.com\//);
      assert.equal(init.headers.Authorization, `Bearer ${env.ADMIN_CLOUDFLARE_API_TOKEN}`);
      assert.equal(body.messages.at(-1).content, request.messages[0].text);
      return cloudflare("Recovered text");
    } });
    assert.equal(result.provider, "cloudflare"); assert.equal(result.text, "Recovered text");
    assert.equal(result.fallback, true); assert.equal(calls.length, 2);
    assert.deepEqual(request, original);
    assert.match(result.warnings.join(" "), /automatically/i);
    for (const secret of [env.GEMINI_API_KEY, env.ADMIN_GEMINI_API_KEY, env.ADMIN_CLOUDFLARE_API_TOKEN]) assert.equal(JSON.stringify(result).includes(secret), false);
  });
}

test("Cloudflare auth, billing, model, request-size and timeout errors are classified before falling back to admin Gemini", async () => {
  for (const [status, code] of [[401, "ADMIN_PROVIDER_AUTH"], [402, "ADMIN_PROVIDER_QUOTA"], [404, "ADMIN_MODEL_UNAVAILABLE"],
    [408, "ADMIN_PROVIDER_TIMEOUT"], [413, "ADMIN_REQUEST_TOO_LARGE"], [429, "ADMIN_PROVIDER_QUOTA"], [503, "ADMIN_PROVIDER_UNAVAILABLE"]]) {
    const result = await generator()(request, { env, provider: "cloudflare", fetchImpl: async url => url.includes("cloudflare") ? response(status, { error: env.ADMIN_CLOUDFLARE_API_TOKEN }) : gemini("Healthy admin fallback") });
    assert.equal(result.provider, "gemini"); assert.equal(result.attempts[0].code, code); assert.equal(result.attempts.length, 2);
    assert.equal(JSON.stringify(result).includes(env.ADMIN_CLOUDFLARE_API_TOKEN), false);
  }
});

test("an explicit Cloudflare preference falls back, and an unconfigured preference does not disable a configured writer", async () => {
  for (const options of [{ env, provider: "cloudflare" }, { env: { ...env, ADMIN_CLOUDFLARE_API_TOKEN: "" }, provider: "cloudflare" }]) {
    const calls = [];
    const result = await generator()(request, { ...options, fetchImpl: async (url, init) => {
      calls.push(url);
      if (url.includes("cloudflare")) return response(429, {});
      assert.equal(init.headers["x-goog-api-key"], env.ADMIN_GEMINI_API_KEY);
      return gemini("Admin-only result");
    } });
    assert.equal(result.provider, "gemini"); assert.equal(result.fallback, true);
    assert.equal(calls.length, options.env.ADMIN_CLOUDFLARE_API_TOKEN ? 2 : 1);
  }
});

test("malformed, non-object and truncated structured replies try the next provider before importing any questions", async () => {
  for (const [text, finish_reason] of [["Not JSON", "stop"], ["null", "stop"], ["[]", "stop"], ['{"questions":[]}', "length"]]) {
    const calls = [];
    const good = JSON.stringify({ questions: [{ question_text: "Discuss negligence and duty of care." }] });
    const result = await generator()({ ...request, json: true }, { env, provider: "cloudflare", fetchImpl: async url => {
      calls.push(url);
      return url.includes("cloudflare") ? response(200, { success: true, result: { response: text, finish_reason } }) : gemini(good);
    } });
    assert.equal(result.provider, "gemini"); assert.equal(result.text, good); assert.equal(calls.length, 2);
  }
});

test("the importer can reject unusable question JSON inside the provider chain, without altering the prompt", async () => {
  const result = await generator()({ ...request, json: true }, { env, provider: "cloudflare",
    validateReply: reply => Array.isArray(JSON.parse(reply.text).questions) && JSON.parse(reply.text).questions.some(q => typeof q.question_text === "string" && q.question_text.length >= 5),
    fetchImpl: async url => url.includes("cloudflare") ? cloudflare('{"questions":[]}') : gemini('{"questions":[{"question_text":"State the elements of negligence."}]}') });
  assert.equal(result.provider, "gemini"); assert.equal(result.fallback, true);
});

test("all failed writers produce a redacted exhausted-chain error, not a misleading suggestion to switch manually", async () => {
  const calls = [];
  await assert.rejects(generator()(request, { env, fetchImpl: async url => {
    calls.push(url); return response(503, { error: { message: `${env.ADMIN_GEMINI_API_KEY} ${env.ADMIN_CLOUDFLARE_API_TOKEN}` } });
  } }), error => {
    assert.equal(error.code, "ADMIN_PROVIDERS_EXHAUSTED"); assert.equal(error.status, 503);
    assert.match(error.message, /Cloudflare/); assert.match(error.message, /Admin Gemini/);
    assert.doesNotMatch(error.message, /private-admin|use Cloudflare for already extracted/);
    return true;
  });
  assert.equal(calls.length, 2);
});

test("a failed provider cools down for subsequent sections, recovers after expiry, and rotated credentials bypass the old circuit", async () => {
  let now = 1000, primary = false;
  const generate = generator({ now: () => now }), calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(url.includes("cloudflare") ? "cloudflare" : init.headers["x-goog-api-key"]);
    return url.includes("cloudflare") ? cloudflare("Healthy fallback") : primary ? gemini("Primary recovered") : response(503, {});
  };
  await generate(request, { env, provider: "gemini", fetchImpl });
  const second = await generate(request, { env, provider: "gemini", fetchImpl });
  assert.deepEqual(calls, [env.ADMIN_GEMINI_API_KEY, "cloudflare", "cloudflare"]);
  assert.equal(second.fallback, true); assert.match(second.warnings.join(" "), /cooling down/i);
  primary = true;
  const rotated = await generate(request, { env: { ...env, ADMIN_GEMINI_API_KEY: "rotated-admin-key" }, provider: "gemini", fetchImpl });
  assert.equal(rotated.provider, "gemini"); assert.equal(rotated.fallback, false);
  now += 61_000;
  const recovered = await generate(request, { env, provider: "gemini", fetchImpl });
  assert.equal(recovered.provider, "gemini"); assert.equal(recovered.fallback, false);
});

test("bad JSON is document-specific, not a global outage; healthy subsequent primary work is not mislabeled", async () => {
  const generate = generator(); let bad = true;
  const fetchImpl = async url => url.includes("cloudflare") ? cloudflare(bad ? "invalid JSON" : '{"text":"fine"}') : gemini('{"text":"fallback"}');
  assert.equal((await generate({ ...request, json: true }, { env, provider: "cloudflare", fetchImpl })).provider, "gemini");
  bad = false;
  const good = await generate({ ...request, json: true }, { env, provider: "cloudflare", fetchImpl });
  assert.equal(good.provider, "cloudflare"); assert.equal(good.fallback, false);
});

test("a stalled preferred provider has only its share of one total deadline, leaving the fallback a real chance", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const calls = [], signals = [];
  const pending = generator()(request, { env: { ...env, ADMIN_AI_TIMEOUT_MS: 5000 }, provider: "gemini", fetchImpl: async (url, init) => {
    calls.push(url); signals.push(init.signal);
    return url.includes("cloudflare") ? cloudflare("After timeout") : { ok: true, json: () => new Promise(() => {}) };
  } });
  const outcome = pending.then(result => ({ result }), error => ({ error }));
  try {
    await flush(); assert.equal(calls.length, 1);
    t.mock.timers.tick(2499); await flush(); assert.equal(calls.length, 1);
    t.mock.timers.tick(1); await flush(); assert.equal(calls.length, 2);
    const { result, error } = await outcome;
    assert.ifError(error); assert.equal(result.provider, "cloudflare"); assert.equal(signals[0].aborted, true);
  } finally { t.mock.timers.tick(10_000); await outcome; }
});

test("two stalled providers exhaust one total deadline, and a late failed-primary body cannot change fallback/circuit state", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const calls = [], signals = [];
  const generate = generator();
  const pending = generate(request, { env: { ...env, ADMIN_AI_TIMEOUT_MS: 5000 }, fetchImpl: async (url, init) => {
    calls.push(url); signals.push(init.signal); return { ok: true, json: () => new Promise(() => {}) };
  } });
  const checked = assert.rejects(pending, { code: "ADMIN_PROVIDERS_EXHAUSTED" });
  await flush(); t.mock.timers.tick(2500); await flush(); assert.equal(calls.length, 2);
  t.mock.timers.tick(2500); await checked;
  assert.equal(Date.now(), 6000); assert.ok(signals.every(signal => signal.aborted));

  let release;
  const late = new Promise(resolve => { release = resolve; });
  const other = generator(); let primaryCalls = 0;
  const fetchImpl = async url => {
    if (url.includes("cloudflare")) return cloudflare("Fallback completed");
    primaryCalls++; return { ok: true, json: () => late };
  };
  const work = other(request, { env: { ...env, ADMIN_AI_TIMEOUT_MS: 5000 }, provider: "gemini", fetchImpl });
  await flush(); t.mock.timers.tick(2500); await flush();
  assert.equal((await work).provider, "cloudflare");
  release({ candidates: [{ content: { parts: [{ text: "Late old-primary body" }] } }] }); await flush();
  assert.equal((await other(request, { env, provider: "gemini", fetchImpl })).provider, "cloudflare");
  assert.equal(primaryCalls, 1, "a late primary success cannot clear its timed-out circuit or replace accepted text");
});

test("all cooling providers fail fast without retrying HTTP, but an explicit diagnostic still tests its selected service", async () => {
  const generate = generator(); let calls = 0;
  const fetchImpl = async () => { calls++; return response(503, {}); };
  await assert.rejects(generate(request, { env, fetchImpl })); assert.equal(calls, 2);
  await assert.rejects(generate(request, { env, fetchImpl }), { code: "ADMIN_PROVIDERS_EXHAUSTED" });
  assert.equal(calls, 2);
  await assert.rejects(admin.testAdminProvider("gemini", { env, fetchImpl }), { code: "ADMIN_PROVIDER_UNAVAILABLE" });
  assert.equal(calls, 3);
});

test("safety rejections stop rather than routing around the provider's content policy", async () => {
  const calls = [];
  await assert.rejects(generator()(request, { env, provider: "gemini", fetchImpl: async url => {
    calls.push(url); return response(200, { promptFeedback: { blockReason: "SAFETY" } });
  } }), { code: "ADMIN_PROVIDER_SAFETY", status: 422 });
  assert.equal(calls.length, 1);
});

test("an explicit Cloudflare safety finish reason is terminal, not mistaken for an empty provider outage", async () => {
  let calls = 0;
  await assert.rejects(generator()(request, { env, provider: "cloudflare", fetchImpl: async () => {
    calls++; return response(200, { success: true, result: { finish_reason: "content_filter", response: "" } });
  } }), { code: "ADMIN_PROVIDER_SAFETY", status: 422 });
  assert.equal(calls, 1);
});

test("raw scan/photo requests never go to the text-only Cloudflare adapter or student credentials", async () => {
  const calls = [];
  const vision = { messages: [{ role: "user", text: "Read page 1", attachments: [{ mimeType: "image/jpeg", data: "AA==" }] }] };
  await assert.rejects(generator()(vision, { env, fetchImpl: async url => { calls.push(url); return response(503, {}); } }), { code: "ADMIN_PROVIDER_UNAVAILABLE" });
  assert.equal(calls.length, 1); assert.match(calls[0], /generativelanguage/);
  await assert.rejects(generator()(request, { env: { GEMINI_API_KEY: "student-only" }, fetchImpl: () => assert.fail() }), { code: "ADMIN_AI_NOT_CONFIGURED" });
});
