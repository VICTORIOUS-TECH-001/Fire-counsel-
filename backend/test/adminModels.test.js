import assert from "node:assert/strict";
import { test } from "node:test";
import { adminProviderConfig, createAdminGenerator, describeAdminProviders, testAdminProvider } from "../src/services/documents/adminProviders.js";

const env = { ADMIN_GEMINI_API_KEY: "isolated-admin-google", GEMINI_API_KEY: "student-google-never", GROQ_API_KEY: "student-groq-never",
  ADMIN_GEMINI_MODELS: "first-model,second-model", ADMIN_CLOUDFLARE_ACCOUNT_ID: "c".repeat(32), ADMIN_CLOUDFLARE_API_TOKEN: "isolated-admin-cloudflare" };
const request = { system: "Faithful admin document processing. No search.", messages: [{ role: "user", text: "[Page 21]\n4(b) Keep these facts and all subparts." }], maxTokens: 1024 };
const response = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const google = text => response(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });
const cf = text => response(200, { success: true, result: { response: text } });

test("Auto tries the explicit admin Gemini model chain before Cloudflare with identical text and independent circuits", async () => {
  const calls = [], generate = createAdminGenerator();
  const fetchImpl = async (url, init) => {
    calls.push(url); assert.equal(init.redirect, "error");
    const body = JSON.parse(init.body);
    assert.equal(body.tools, undefined); assert.equal(JSON.stringify(body).includes(env.GEMINI_API_KEY), false);
    if (url.includes("first-model")) return response(503, { error: { status: "UNAVAILABLE", message: "high demand" } });
    assert.equal(body.contents[0].parts[0].text, request.messages[0].text);
    assert.equal(init.headers["x-goog-api-key"], env.ADMIN_GEMINI_API_KEY);
    return google("Retained original source");
  };
  const reply = await generate(request, { env, fetchImpl });
  assert.equal(reply.provider, "gemini"); assert.equal(reply.model, "second-model"); assert.equal(reply.fallback, true);
  assert.equal(calls.length, 2); assert.match(reply.warnings.join(" "), /first-model.*second-model/);
  assert.equal(reply.attempts[0].http_status, 503);
  await generate(request, { env, fetchImpl });
  assert.equal(calls.length, 3, "only the failed MODEL cools down, not the healthy Gemini provider");
});

test("new defaults are explicit models, legacy singular preferences still get model fallback, and explicit lists stay exact", () => {
  assert.deepEqual(adminProviderConfig({}).gemini.models, ["gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  assert.deepEqual(adminProviderConfig({ ADMIN_GEMINI_MODEL: "old-preference" }).gemini.models, ["old-preference", "gemini-3.5-flash-lite", "gemini-4-hydrogen"]);
  assert.deepEqual(adminProviderConfig({ ADMIN_GEMINI_MODEL: "old", ADMIN_GEMINI_MODELS: "second,first,second" }).gemini.models, ["second", "first"]);
  assert.equal(describeAdminProviders({ ADMIN_GEMINI_API_KEY: "admin", ADMIN_GEMINI_MODELS: "https://not-a-model?key=private" }).gemini.configured, false);
  assert.doesNotMatch(JSON.stringify(describeAdminProviders(env)), /isolated-admin|student-google|cccccccc/);
});

test("a failed JSON validator moves to the next MODEL before another provider", async () => {
  const calls = [];
  const reply = await createAdminGenerator()({ ...request, json: true }, { env,
    validateReply: reply => JSON.parse(reply.text).questions?.length > 0,
    fetchImpl: async url => { calls.push(url); return google(url.includes("first-model") ? '{"questions":[]}' : '{"questions":[{"question_text":"Complete source"}]}'); }
  });
  assert.equal(reply.model, "second-model"); assert.equal(calls.length, 2);
});

for (const [status, upstream, message, expected] of [
  [403, "PERMISSION_DENIED", "Free tier unavailable for this project", "ADMIN_FREE_TIER_UNAVAILABLE"],
  [403, "PERMISSION_DENIED", "FREE_TIER_VERIFICATION_REQUIRED", "ADMIN_VERIFICATION_REQUIRED"],
  [400, "FAILED_PRECONDITION", "Gemini API free tier is not available in your country. Please enable billing.", "ADMIN_FREE_TIER_UNAVAILABLE"],
  [429, "RESOURCE_EXHAUSTED", "Quota exceeded", "ADMIN_PROVIDER_QUOTA"],
  [504, "DEADLINE_EXCEEDED", "Upstream deadline", "ADMIN_PROVIDER_TIMEOUT"],
  [503, "UNAVAILABLE", "High demand", "ADMIN_PROVIDER_UNAVAILABLE"]
]) test(`admin diagnostics distinguish HTTP ${status} ${expected} without echoing upstream data`, async () => {
  await assert.rejects(testAdminProvider("gemini", { env, model: "second-model", fetchImpl: async url => {
    assert.match(url, /second-model/);
    return response(status, { error: { status: upstream, message: `${message}; ${env.ADMIN_GEMINI_API_KEY}; private document text` } });
  } }), error => {
    assert.equal(error.code, expected); assert.match(error.message, new RegExp(`HTTP ${status}`));
    assert.doesNotMatch(error.message, /isolated-admin|private document/); return true;
  });
});

test("a project-wide restriction skips sibling models but still tries a different admin provider", async () => {
  const calls = [];
  const reply = await createAdminGenerator()(request, { env, fetchImpl: async url => {
    calls.push(url); return url.includes("cloudflare") ? cf("Text fallback") : response(403, { error: { message: "Your project has been denied access. Free tier unavailable." } });
  } });
  assert.equal(reply.provider, "cloudflare"); assert.equal(calls.length, 2);
  assert.ok(reply.attempts.some(attempt => attempt.model === "second-model" && attempt.status === "skipped"));
});

test("model probes are pinned to the allowlisted model, reject arbitrary models/URLs and never substitute a healthy sibling", async () => {
  let calls = 0;
  await assert.rejects(testAdminProvider("gemini", { env, model: "first-model", fetchImpl: async () => { calls++; return response(503, {}); } }), { code: "ADMIN_PROVIDER_UNAVAILABLE" });
  assert.equal(calls, 1);
  for (const model of ["not-configured", "https://other.example/key", env.ADMIN_GEMINI_API_KEY]) {
    await assert.rejects(testAdminProvider("gemini", { env, model, fetchImpl: () => assert.fail() }), { code: "VALIDATION_ERROR" });
  }
});

test("optional Groq requires a distinct admin key and never discovers student aliases; raw attachments still use Gemini only", async () => {
  assert.equal(describeAdminProviders({ GROQ_API_KEY: "student-groq", GROQ_KEY: "another-student" }).configured, false);
  assert.equal(describeAdminProviders({ GROQ_API_KEY: "student-groq", ADMIN_GROQ_API_KEY: "student-groq" }).groq.setting_state, "same_as_student");
  const groqEnv = { ...env, ADMIN_GEMINI_API_KEY: "", ADMIN_CLOUDFLARE_API_TOKEN: "", ADMIN_GROQ_API_KEY: "separate-admin-groq", ADMIN_GROQ_MODELS: "openai/gpt-oss-20b" };
  const reply = await createAdminGenerator()({ ...request, json: true }, { env: groqEnv, fetchImpl: async (url, init) => {
    assert.equal(url, "https://api.groq.com/openai/v1/chat/completions");
    assert.equal(init.headers.Authorization, "Bearer separate-admin-groq");
    assert.equal(JSON.parse(init.body).response_format.type, "json_object");
    return response(200, { choices: [{ finish_reason: "stop", message: { content: '{"text":"admin only"}' } }] });
  } });
  assert.equal(reply.provider, "groq");
  await assert.rejects(createAdminGenerator()({ messages: [{ role: "user", text: "Read", attachments: [{ data: "AA==", mimeType: "image/jpeg" }] }] },
    { env: groqEnv, fetchImpl: () => assert.fail() }), { code: "ADMIN_OCR_REQUIRED" });
});

test("student discovery cannot spend an admin Groq key even by alias or gsk prefix when its own key is missing", async () => {
  const { aiConfig, generate: studentGenerate } = await import("../src/services/ai/providers.js");
  const key = "gsk_OnlyForAdminDocuments1234567890";
  const isolated = { ADMIN_GROQ_API_KEY: key, ADMIN_GROQ_MODELS: "openai/gpt-oss-20b", ADMIN_GEMINI_API_KEY: "admin-google" };
  assert.equal(aiConfig(isolated).configured, false);
  assert.equal(aiConfig({ ...isolated, GROQ_KEY: "gsk_SeparateStudentKey1234567890" }).groq.key, "gsk_SeparateStudentKey1234567890");
  await assert.rejects(studentGenerate(request, { env: isolated, fetchImpl: () => assert.fail("no student discovery of admin key") }), { code: "AI_NOT_CONFIGURED" });
  assert.equal(describeAdminProviders({ ADMIN_GROQ_API_KEY: key, GROQ_KEY: key }).groq.setting_state, "same_as_student");
  assert.equal(describeAdminProviders({ ADMIN_GEMINI_API_KEY: "admin-google", ADMIN_GEMINI_MODELS: "same-model", GEMINI_MODELS: "same-model" }).gemini.configured, true, "models may coincide; only credentials must be distinct");
});

test("Groq has model fallback, isolated token budgets and terminal safety refusals", async () => {
  const groqEnv = { ADMIN_GROQ_API_KEY: "dedicated-admin-groq", ADMIN_GROQ_MODELS: "openai/gpt-oss-20b,openai/gpt-oss-120b", GROQ_TOKENS_PER_MINUTE: 1_000_000 };
  const calls = [];
  const result = await createAdminGenerator()(request, { env: groqEnv, provider: "groq", fetchImpl: async (_url, init) => {
    const model = JSON.parse(init.body).model; calls.push(model);
    return model === "openai/gpt-oss-20b" ? response(404, {}) : response(200, { choices: [{ message: { content: "Full admin source" }, finish_reason: "stop" }] });
  } });
  assert.deepEqual(calls, ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]); assert.equal(result.fallback, true);
  assert.equal(adminProviderConfig(groqEnv).groq.tokensPerMinute, 8000, "student budget cannot override admin budget");
  await assert.rejects(createAdminGenerator()({ ...request, messages: [{ role: "user", text: "x".repeat(35_000) }] }, { env: { ...groqEnv, ADMIN_GROQ_MODELS: "openai/gpt-oss-20b" }, provider: "groq", fetchImpl: () => assert.fail("oversized prompt refused locally") }), { code: "ADMIN_REQUEST_TOO_LARGE" });
  let refused = 0;
  await assert.rejects(createAdminGenerator()(request, { env: groqEnv, provider: "groq", fetchImpl: async () => {
    refused++; return response(200, { choices: [{ message: { refusal: "Policy restriction" }, finish_reason: "content_filter" }] });
  } }), { code: "ADMIN_PROVIDER_SAFETY" });
  assert.equal(refused, 1);
});

test("all configured models/providers still share one total deadline, not a fresh budget per model", async t => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const calls = [];
  const work = createAdminGenerator()(request, { env: { ...env, ADMIN_AI_TIMEOUT_MS: 5000, ADMIN_GROQ_API_KEY: "dedicated-groq" }, fetchImpl: async (url, init) => {
    calls.push({ url, signal: init.signal }); return { ok: true, json: () => new Promise(() => {}) };
  } });
  const checked = assert.rejects(work, { code: "ADMIN_PROVIDERS_EXHAUSTED" });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush(); assert.equal(calls.length, 1);
  for (const expected of [2, 3, 4]) { t.mock.timers.tick(1250); await flush(); assert.equal(calls.length, expected); }
  t.mock.timers.tick(1250); await checked;
  assert.equal(Date.now(), 6000); assert.ok(calls.every(call => call.signal.aborted));
});

test("safe diagnostics use explicit Google signals, not generic failures or another provider's error wording", async () => {
  for (const [provider, status, body, code] of [
    ["gemini", 400, { error: { message: "A generic FAILED_PRECONDITION", details: {} } }, "ADMIN_PROVIDER_FAILED"],
    ["gemini", 403, { error: { message: "Permission denied" } }, "ADMIN_PROVIDER_AUTH"],
    ["gemini", 403, { error: { message: "Project access is restricted" } }, "ADMIN_PROJECT_RESTRICTED"],
    ["gemini", 403, { error: { details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "FREE_TIER_VERIFICATION_REQUIRED" }] } }, "ADMIN_VERIFICATION_REQUIRED"],
    ["cloudflare", 429, { errors: [{ code: 3040, message: "Temporary capacity" }] }, "ADMIN_PROVIDER_UNAVAILABLE"],
    ["cloudflare", 403, { errors: [{ message: "Free tier unavailable" }] }, "ADMIN_PROVIDER_AUTH"]
  ]) await assert.rejects(testAdminProvider(provider, { env, fetchImpl: async () => response(status, body) }), { code });
});

test("mis-pasted credential-shaped models stay private and Cloudflare model IDs cannot traverse API paths", () => {
  const misplaced = { ADMIN_GROQ_API_KEY: "distinct-admin-key", ADMIN_GROQ_MODELS: "gsk_AccidentallyPastedIntoTheModel123456789" };
  const state = describeAdminProviders(misplaced);
  assert.equal(state.groq.configured, false); assert.equal(state.groq.model_state, "invalid_format");
  assert.doesNotMatch(JSON.stringify(state), /gsk_|AccidentallyPasted/);
  const path = describeAdminProviders({ ...env, ADMIN_CLOUDFLARE_MODEL: "@cf/meta/../../../accounts/account-id" });
  assert.equal(path.cloudflare.configured, false); assert.deepEqual(path.cloudflare.models, []);
});
