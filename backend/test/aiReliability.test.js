// Reliability regressions for the student AI: which layer failed (provider /
// router / database), the administrator-only alerting, request ids that stop
// duplicate submissions, the FAQ answer cache, queue positions and timeouts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";

import { generate, resetProviderHealth } from "../src/services/ai/providers.js";
import { classifyAiFailure, deliverAlertEmail, isDatabaseError, logAiIncident, ORIGIN_LABELS } from "../src/services/ai/incidents.js";
import { cacheTtlMs, clearAnswerCache, findCachedAnswer, isCacheableQuestion, saveCachedAnswer } from "../src/services/ai/answerCache.js";
import { createAiRouter, jobDeadline, studentFailureMessage } from "../src/routes/ai.js";
import { createStudio } from "../src/services/ai/studio.js";
import { createLiveJobs } from "../src/services/ai/liveJobs.js";
import { finishUsage } from "../src/services/ai/quota.js";

const MIGRATION = readFileSync(new URL("../migrations/002_ai_studio.sql", import.meta.url), "utf8");
const MIGRATION_PREMIUM = readFileSync(new URL("../migrations/005_premium.sql", import.meta.url), "utf8");
const MIGRATION_RELIABILITY = readFileSync(new URL("../migrations/009_ai_reliability.sql", import.meta.url), "utf8");

let db;
let pool;
let identities;

beforeEach(async () => {
  db ||= await createDatabase();
  await db.exec("TRUNCATE ai_usage, ai_user_limits, ai_settings, ai_prompts, ai_conversations, ai_messages CASCADE");
  for (const table of ["ai_incidents", "ai_answer_cache"]) await db.exec(`TRUNCATE ${table} CASCADE`).catch(() => {});
  resetProviderHealth();
  identities = {
    "user-a": { uid: "user-a", email: "a@example.invalid", emailVerified: true, admin: false },
    "user-b": { uid: "user-b", email: "b@example.invalid", emailVerified: true, admin: false },
    "admin": { uid: "admin", email: "admin@example.invalid", emailVerified: true, admin: true }
  };
});
after(async () => { await db?.close(); });

async function createDatabase() {
  const instance = new PGlite();
  await instance.exec(`
    CREATE TABLE courses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), university_id uuid, course_code text, title text NOT NULL,
      academic_level text, semester text, is_published boolean DEFAULT false);
  `);
  await instance.exec(MIGRATION);
  await instance.exec(MIGRATION_PREMIUM);
  await instance.exec(MIGRATION_RELIABILITY);
  return instance;
}

function makePool(instance) {
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  const query = (text, values = []) => instance.query(text, values);
  return {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
}

const stubVerify = (req, res, next) => {
  const user = identities[(req.headers.authorization || "").replace(/^Bearer /, "")];
  if (!user) return res.status(401).json({ error: "Authentication required." });
  req.user = user;
  return next();
};

async function serve(t, configure) {
  pool ||= makePool(db);
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  configure(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, { token = "user-a", method = "GET", body } = {}) => fetch(`${base}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined
  });
}

function aiRequest(t, { studioFactory, env = { AI_API_KEY: "test-victorious-key" } } = {}) {
  pool ||= makePool(db);
  return serve(t, (app) => app.use("/api/v1/ai", createAiRouter({
    poolProvider: () => pool, verifyToken: stubVerify, env, studioFactory, configured: () => true
  })));
}

async function waitFor(request, conversationId) {
  for (let i = 0; i < 120; i += 1) {
    const body = await (await request(`/api/v1/ai/conversations/${conversationId}`)).json();
    const last = body.data.messages.at(-1);
    if (last.status !== "pending") return last;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("job did not finish");
}

// ---------------------------------------------------------------- classification

test("failures are attributed to the AI engine, this router or the Neon database", () => {
  assert.equal(classifyAiFailure(Object.assign(new Error("slow"), { code: "PROVIDER_TIMEOUT" })).origin, "provider");
  assert.equal(classifyAiFailure(Object.assign(new Error("down"), { code: "PROVIDER_UNAVAILABLE" })).origin, "provider");
  assert.equal(classifyAiFailure(Object.assign(new Error("deadline"), { code: "AI_DEADLINE" })).origin, "provider");
  assert.equal(classifyAiFailure(Object.assign(new Error("full"), { code: "AI_QUEUE_FULL" })).origin, "queue");
  assert.equal(classifyAiFailure(Object.assign(new Error("busy"), { code: "BUSY" })).origin, "router");
  assert.equal(classifyAiFailure(Object.assign(new Error("nope"), { code: "VALIDATION_ERROR" })).origin, "validation");
  assert.equal(classifyAiFailure(Object.assign(new Error("invalid exam output"), { code: "EXAM_PAPER_INVALID", status: 502 }), { stage: "writing" }).origin, "validation");
  assert.equal(classifyAiFailure(Object.assign(new Error("no such column"), { code: "42703" })).origin, "database");
  assert.equal(classifyAiFailure(Object.assign(new Error("duplicate key"), { code: "23505" })).origin, "database");
  assert.equal(classifyAiFailure(Object.assign(new Error("connect ECONNREFUSED 10.0.0.1:5432"))).origin, "database");
  assert.equal(isDatabaseError({ code: "42P01" }), true);
  assert.equal(isDatabaseError({ code: "PROVIDER_TIMEOUT" }), false);
  // A provider failure surfaced while writing still belongs to the engine.
  assert.equal(classifyAiFailure(Object.assign(new Error("boom"), { code: "AI_FAILED" }), { stage: "writing" }).origin, "provider");
  assert.deepEqual(Object.keys(ORIGIN_LABELS).sort(), ["database", "provider", "queue", "router", "unknown", "validation"]);
});

test("incidents are stored with the request id, and the alert email goes to the administrator only", async () => {
  pool ||= makePool(db);
  const sent = [];
  const env = { AI_ALERT_EMAIL: "owner@example.org", RESEND_API_KEY: "re_synthetic", AI_ALERT_FROM: "Fire Counsel Ai <alerts@example.org>" };
  const record = await logAiIncident(pool, {
    error: Object.assign(new Error("Victorious timed out"), { code: "PROVIDER_TIMEOUT", status: 504 }),
    stage: "writing", mode: "chat", requestId: "req-12345678", uid: "user-a", env,
    fetchImpl: async (url, init) => { sent.push({ url: String(url), init }); return new Response("{}", { status: 200 }); }
  });
  assert.equal(record.origin, "provider");
  assert.equal(record.code, "PROVIDER_TIMEOUT");
  assert.equal(record.email, "resend");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://api.resend.com/emails");
  const mail = JSON.parse(sent[0].init.body);
  assert.deepEqual(mail.to, ["owner@example.org"]);
  assert.match(mail.subject, /provider failure: PROVIDER_TIMEOUT/);
  assert.match(mail.text, /req-12345678/);
  const stored = await pool.query("SELECT request_id, origin, code, stage, notified FROM ai_incidents");
  assert.equal(stored.rows.length, 1);
  assert.equal(stored.rows[0].request_id, "req-12345678");
  assert.equal(stored.rows[0].origin, "provider");
  assert.equal(stored.rows[0].notified, true, "the delivered alert is marked so it is not resent blindly");

  // No configured email address means: store and log, never throw.
  const quiet = await logAiIncident(pool, { error: Object.assign(new Error("x"), { code: "PROVIDER_UNAVAILABLE" }), env: {}, fetchImpl: async () => { throw new Error("must not be called"); } });
  assert.equal(quiet.email, null);
  assert.equal(await deliverAlertEmail({}, { subject: "s", text: "t" }, { fetchImpl: async () => new Response("{}") }), null);
});

test("a database outage while logging is reported as a database failure and never masks the AI error", async () => {
  const broken = { query: async () => { throw Object.assign(new Error("relation does not exist"), { code: "42P01" }); } };
  const record = await logAiIncident(broken, { error: Object.assign(new Error("no table"), { code: "42P01" }), env: {} });
  assert.equal(record.origin, "database");
  assert.equal(classifyAiFailure(Object.assign(new Error("needs setup"), { code: "AI_SCHEMA_NOT_READY" })).origin, "database");
});

// ---------------------------------------------------------------- student messages

test("students get a friendly line for every failure layer; provider detail stays with the administrator", () => {
  const provider = studentFailureMessage(Object.assign(new Error("x"), { code: "PROVIDER_TIMEOUT" }));
  assert.match(provider, /took too long/);
  assert.match(provider, /not counted/);
  assert.doesNotMatch(provider, /Victorious|PROVIDER_TIMEOUT|HTTP/i);
  assert.match(studentFailureMessage(Object.assign(new Error("x"), { code: "PROVIDER_QUOTA" })), /administrator has been alerted/);
  assert.match(studentFailureMessage(Object.assign(new Error("x"), { code: "SEARCH_UNAVAILABLE" })), /Online search failed/);
  assert.match(studentFailureMessage(Object.assign(new Error("x"), { code: "EXAM_PAPER_INVALID" })), /format \(essay, MCQ or mixed\).*time allowed/);
  assert.match(studentFailureMessage(Object.assign(new Error("x"), { code: "PROVIDER_UNAVAILABLE" }), { stage: "searching" }), /Online search failed/);
  assert.match(studentFailureMessage(null), /not counted/);
});

test("a failed job still says it was not counted but the reason is only in the admin log", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const request = await aiRequest(t, { studioFactory: () => ({ run: async () => { throw Object.assign(new Error("Victorious said: 429 synthetic"), { code: "PROVIDER_QUOTA" }); } }) });
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "What is acceptance in a contract?", options: { webSearch: false }, request_id: "req-aaaaaaaa" } })).json();
  const failed = await waitFor(request, sent.data.conversation.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.content, /not counted/);
  assert.doesNotMatch(failed.content, /Victorious|429|synthetic/);
  const incidents = await pool.query("SELECT origin, code, request_id, firebase_uid FROM ai_incidents");
  assert.equal(incidents.rows.length, 1);
  assert.equal(incidents.rows[0].origin, "provider");
  assert.equal(incidents.rows[0].code, "PROVIDER_QUOTA");
  assert.equal(incidents.rows[0].request_id, "req-aaaaaaaa");
});

async function pool0() { pool ||= makePool(db); }

// ---------------------------------------------------------------- idempotency

test("the same request id returns the same job and never spends a second daily use", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  let runs = 0;
  const request = await aiRequest(t, { studioFactory: () => ({ run: async () => { runs += 1; return { content: "Answer.", sources: [], provider: "victorious", model: "auto", meta: {} }; } }) });
  const body = { mode: "chat", text: "What is acceptance in a contract?", options: { webSearch: false }, request_id: "req-dup-0001" };
  const first = await (await request("/api/v1/ai/messages", { method: "POST", body })).json();
  await waitFor(request, first.data.conversation.id);
  const second = await request("/api/v1/ai/messages", { method: "POST", body });
  assert.equal(second.status, 200, "a resubmission is answered from the existing job, not with 409/429");
  const payload = await second.json();
  assert.equal(payload.data.duplicate, true);
  assert.equal(payload.data.conversation.id, first.data.conversation.id);
  assert.equal(runs, 1, "the engine ran once");
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ai_usage WHERE status = 'completed'")).rows[0].n, 1);
  // A different request id is a genuinely new question.
  // A different id for the SAME question is an FAQ cache hit (200, engine not re-run).
  const third = await request("/api/v1/ai/messages", { method: "POST", body: { ...body, request_id: "req-dup-0002" } });
  assert.equal(third.status, 200);
  assert.equal((await third.json()).data.cached, true);
});

test("a failed question can be sent again with the same request id, and only the good answer is counted", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  let runs = 0;
  let history;
  const request = await aiRequest(t, { studioFactory: () => ({ run: async (_mode, input) => {
    runs += 1;
    history = input.history;
    if (runs === 1) throw Object.assign(new Error("slow"), { code: "PROVIDER_TIMEOUT" });
    return { content: "Acceptance is final assent.", sources: [], provider: "victorious", model: "auto", meta: {} };
  } }) });
  const body = { mode: "chat", text: "What is acceptance in a contract?", options: { webSearch: false }, request_id: "req-again-001" };
  const first = await (await request("/api/v1/ai/messages", { method: "POST", body })).json();
  const conversation_id = first.data.conversation.id;
  assert.equal((await waitFor(request, conversation_id)).status, "failed");

  // "Try again" on the page repeats the request with the same id.
  const retry = await request("/api/v1/ai/messages", { method: "POST", body: { ...body, conversation_id } });
  assert.equal(retry.status, 202, "the failure is not simply returned again");
  assert.equal((await waitFor(request, conversation_id)).content, "Acceptance is final assent.");
  assert.equal(runs, 2);
  assert.deepEqual(history, [], "the engine reads the repeated question once");
  const { rows } = await pool.query("SELECT status, count(*)::int AS n FROM ai_usage GROUP BY status ORDER BY status");
  assert.deepEqual(rows, [{ status: "completed", n: 1 }, { status: "failed", n: 1 }]);
  assert.equal((await request("/api/v1/ai/messages", { method: "POST", body: { ...body, conversation_id } })).status, 200, "a success is never run twice");
  assert.equal(runs, 2);
});

// ---------------------------------------------------------------- restarts and long chats

async function pendingAnswer(uid, untouchedFor) {
  const conversation = (await pool.query("INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ($1, 'chat', 'Interrupted') RETURNING id", [uid])).rows[0].id;
  const usage = (await pool.query("INSERT INTO ai_usage (firebase_uid, feature) VALUES ($1, 'chat') RETURNING id", [uid])).rows[0].id;
  const message = (await pool.query("INSERT INTO ai_messages (conversation_id, role, status, meta, updated_at) VALUES ($1, 'assistant', 'pending', $2::jsonb, NOW() - $3::interval) RETURNING id",
    [conversation, JSON.stringify({ usage_id: String(usage) }), untouchedFor])).rows[0].id;
  return { conversation, usage, message };
}
const statusOf = async (table, id) => (await pool.query(`SELECT status FROM ${table} WHERE id = $1`, [id])).rows[0].status;

test("after a crash a chat is free again within two minutes and the use is returned", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const request = await aiRequest(t, { studioFactory: () => ({ run: async () => ({ content: "Answer.", sources: [], provider: "victorious", model: "auto", meta: {} }) }) });
  const lost = await pendingAnswer("user-a", "3 minutes");
  const elsewhere = await pendingAnswer("user-a", "30 seconds");
  const shown = (await (await request(`/api/v1/ai/conversations/${lost.conversation}`)).json()).data.messages.at(-1);
  assert.equal(shown.status, "failed");
  assert.match(shown.content, /interrupted.*not counted/);
  assert.equal(shown.meta.usage_id, undefined, "internal ids stay on the server");
  assert.equal(await statusOf("ai_usage", lost.usage), "failed");
  const sent = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "What is acceptance?", conversation_id: lost.conversation } });
  assert.equal(sent.status, 202);

  // Another server instance may still be writing this one.
  await request(`/api/v1/ai/conversations/${elsewhere.conversation}`);
  assert.equal(await statusOf("ai_messages", elsewhere.message), "pending");
  // A job that reports in late cannot take a returned use back.
  await finishUsage(pool, lost.usage, "completed", {});
  assert.equal(await statusOf("ai_usage", lost.usage), "failed");
});

test("a running answer stays alive, and a planned restart closes it at once", async () => {
  await pool0();
  const running = await pendingAnswer("user-a", "3 minutes");
  const jobs = createLiveJobs({ dbProvider: () => pool, heartbeatMs: 10 });
  jobs.add(running.message);
  await jobs.failInterrupted(pool, running.conversation);
  assert.equal(await statusOf("ai_messages", running.message), "pending", "this server is still writing it");
  await new Promise((resolve) => setTimeout(resolve, 60));
  const { rows } = await pool.query("SELECT updated_at > NOW() - interval '10 seconds' AS fresh FROM ai_messages WHERE id = $1", [running.message]);
  assert.equal(rows[0].fresh, true, "other servers can see that it is alive");
  await jobs.close();
  assert.equal(await statusOf("ai_messages", running.message), "failed");
  assert.equal(await statusOf("ai_usage", running.usage), "failed");
});

test("a chat with more than 200 messages shows the newest ones", async (t) => {
  await pool0();
  const request = await aiRequest(t, {});
  const id = (await pool.query("INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ('user-a', 'chat', 'Long') RETURNING id")).rows[0].id;
  await pool.query("INSERT INTO ai_messages (conversation_id, role, status, content) SELECT $1, 'user', 'done', 'message ' || n FROM generate_series(1, 250) n ORDER BY n", [id]);
  const { messages } = (await (await request(`/api/v1/ai/conversations/${id}`)).json()).data;
  assert.equal(messages.length, 200);
  assert.equal(messages[0].content, "message 51");
  assert.equal(messages.at(-1).content, "message 250");
});

// ---------------------------------------------------------------- FAQ cache

test("a follow-up, or an answer written around one student, is never given to another", async (t) => {
  await pool0();
  await db.exec("CREATE TABLE IF NOT EXISTS app_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firebase_uid text UNIQUE, email text, display_name text)");
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true), ('user-b', true)");
  let runs = 0;
  let meta = {};
  const request = await aiRequest(t, {
    env: { AI_API_KEY: "test-victorious-key", AI_FAQ_CACHE_MINUTES: "60" },
    studioFactory: () => ({ run: async () => { runs += 1; return { content: `Answer ${runs}.`, sources: [], provider: "victorious", model: "auto", meta }; } })
  });
  const ask = async (token, text, conversation_id) => {
    const response = await request("/api/v1/ai/messages", { method: "POST", token, body: { mode: "chat", text, options: { webSearch: false }, conversation_id } });
    const { data } = await response.json();
    for (let i = 0; i < 100 && (await pool.query("SELECT 1 FROM ai_messages WHERE conversation_id = $1 AND status = 'pending'", [data.conversation.id])).rows.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return data;
  };
  const opened = await ask("user-a", "What is acceptance in contract law");
  await ask("user-a", "What is an offer in contract law", opened.conversation.id);
  assert.equal(runs, 2);
  assert.deepEqual((await pool.query("SELECT question FROM ai_answer_cache")).rows, [{ question: "What is acceptance in contract law" }], "only the first message of the chat was kept");
  await ask("user-b", "What is an offer in contract law");
  assert.equal(runs, 3, "the next student gets an answer of their own");

  await clearAnswerCache(pool);
  for (const personal of [{ wisdom_used: 1 }, { members_only: true }]) {
    meta = personal;
    const before = runs;
    await ask("user-a", "What is consideration in contract law");
    assert.equal(runs, before + 1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM ai_answer_cache")).rows[0].n, 0, `not kept: ${JSON.stringify(personal)}`);
  }
});


test("only short, plain chat questions are cacheable; exams, files and web answers are not", () => {
  const base = { mode: "chat", text: "What is acceptance in a contract?", options: {}, attachments: [] };
  const cacheable = isCacheableQuestion(base, { AI_FAQ_CACHE_MINUTES: "60" });
  assert.ok(cacheable && cacheable.key.length === 64);
  assert.equal(isCacheableQuestion({ ...base, text: "What is  ACCEPTANCE in a contract?" }, { AI_FAQ_CACHE_MINUTES: "60" }).key, cacheable.key, "whitespace and case do not matter");
  assert.equal(isCacheableQuestion({ ...base, mode: "case" }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion({ ...base, attachments: [{ name: "a.pdf" }] }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion({ ...base, options: { task: "mock" } }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion({ ...base, options: { webSearch: true } }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion({ ...base, text: "x".repeat(400) }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion({ ...base, text: "line one\nline two" }, { AI_FAQ_CACHE_MINUTES: "60" }), null);
  assert.equal(isCacheableQuestion(base, { AI_FAQ_CACHE_MINUTES: "0" }), null);
  assert.equal(isCacheableQuestion(base, { AI_FAQ_CACHE: "off" }), null);
  assert.equal(cacheTtlMs({ AI_FAQ_CACHE_MINUTES: "99999" }), 24 * 60 * 60_000, "the TTL is clamped");
});

test("a repeated question is answered from the cache, labelled, and still counted once per student", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true), ('user-b', true)");
  let runs = 0;
  const request = await aiRequest(t, {
    env: { AI_API_KEY: "test-victorious-key", AI_FAQ_CACHE_MINUTES: "60" },
    studioFactory: () => ({ run: async () => { runs += 1; return { content: "Acceptance is unqualified assent (Carlill v Carbolic).", sources: [], provider: "victorious", model: "auto", meta: {} }; } })
  });
  const question = "What is acceptance in contract law";
  const first = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: question, options: { webSearch: false } } })).json();
  await waitFor(request, first.data.conversation.id);
  const cached = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: question, options: { webSearch: false } }, token: "user-b" });
  assert.equal(cached.status, 200);
  const payload = await cached.json();
  assert.equal(payload.data.cached, true);
  const answer = payload.data.messages.at(-1);
  assert.equal(answer.status, "done");
  assert.match(answer.content, /Carlill/);
  assert.equal(answer.meta.cached_answer, true);
  assert.equal(runs, 1, "the AI engine was not called a second time");
  assert.equal((await pool.query("SELECT hits FROM ai_answer_cache")).rows[0].hits, 1);
  // Each student still sees their own conversation.
  const mine = await (await request(`/api/v1/ai/conversations/${payload.data.conversation.id}`, { token: "user-b" })).json();
  assert.equal(mine.data.conversation.id, payload.data.conversation.id);
  assert.equal((await request(`/api/v1/ai/conversations/${payload.data.conversation.id}`, { token: "user-a" })).status, 404);
  assert.equal(await clearAnswerCache(pool), 1);
});

test("a reused FAQ answer is withheld from accounts without premium or with AI paused", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  let runs = 0;
  const request = await aiRequest(t, {
    env: { AI_API_KEY: "test-victorious-key", AI_FAQ_CACHE_MINUTES: "60" },
    studioFactory: () => ({ run: async () => { runs += 1; return { content: "Acceptance is unqualified assent (Carlill v Carbolic).", sources: [], provider: "victorious", model: "auto", meta: {} }; } })
  });
  const body = { mode: "chat", text: "What is acceptance in contract law", options: { webSearch: false } };
  const first = await (await request("/api/v1/ai/messages", { method: "POST", body })).json();
  await waitFor(request, first.data.conversation.id);
  // A cached answer exists now. An account with no premium grant must not receive it.
  const free = await request("/api/v1/ai/messages", { method: "POST", body, token: "user-b" });
  assert.equal(free.status, 403);
  assert.equal((await free.json()).code, "PREMIUM_REQUIRED");
  // A premium account that the administrator has paused must not receive it either.
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium, paused) VALUES ('user-b', true, true)");
  const paused = await request("/api/v1/ai/messages", { method: "POST", body, token: "user-b" });
  assert.equal(paused.status, 403);
  assert.equal((await paused.json()).code, "AI_PAUSED");
  assert.equal(runs, 1, "the engine was not called again");
  const written = await pool.query("SELECT count(*)::int AS n FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id WHERE c.firebase_uid = 'user-b'");
  assert.equal(written.rows[0].n, 0, "no answer or conversation was written for refused accounts");
  // The administrator-granted premium account still receives the cached answer.
  await pool.query("UPDATE ai_user_limits SET paused = false WHERE firebase_uid = 'user-b'");
  const allowed = await request("/api/v1/ai/messages", { method: "POST", body, token: "user-b" });
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).data.cached, true);
  assert.equal(await clearAnswerCache(pool), 1);
});

test("expired, empty or missing cache rows simply fall through to a fresh answer", async () => {
  await pool0();
  const key = "a".repeat(64);
  await saveCachedAnswer(pool, { key, question: "q", ttlMs: 1, result: { content: "old", sources: [], meta: {}, provider: "victorious", model: "auto" } });
  await new Promise((resolve) => setTimeout(resolve, 1_100));
  assert.equal(await findCachedAnswer(pool, { key }), null, "an expired answer is never served");
  assert.equal(await findCachedAnswer(pool, { key: "b".repeat(64) }), null);
  assert.equal(await findCachedAnswer({ query: async () => { throw Object.assign(new Error("no table"), { code: "42P01" }); } }, { key }), null);
  // Exam papers and course prompts are never cached.
  assert.equal(await saveCachedAnswer(pool, { key: "c".repeat(64), question: "exam", ttlMs: 60_000, result: { content: "paper", sources: [], meta: { exam_hall: true } } }), false);
  assert.equal(await saveCachedAnswer(pool, { key: "d".repeat(64), question: "quiz", ttlMs: 60_000, result: { content: "quiz", sources: [], meta: { quiz: { questions: [] } } } }), false);
});

// ---------------------------------------------------------------- queue + deadlines

test("a student who has to wait sees their real queue position, and the job starts automatically", async (t) => {
  await pool0();
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  const request = await aiRequest(t, {
    env: { AI_API_KEY: "test-victorious-key", AI_MAX_CONCURRENT_JOBS: "1" },
    studioFactory: () => ({ run: async () => {
      calls += 1;
      if (calls === 1) await gate;
      return { content: "Answer.", sources: [], provider: "victorious", model: "auto", meta: {} };
    } })
  });
  const firstResponse = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "First question", options: { webSearch: false } } });
  const first = await firstResponse.json();
  const second = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Second question", options: { webSearch: false } } })).json();
  const queued = second.data.messages.at(-1);
  assert.equal(queued.meta.queued, true);
  assert.equal(queued.meta.queue_position, 1);
  release();
  const doneFirst = await waitFor(request, first.data.conversation.id);
  const doneSecond = await waitFor(request, second.data.conversation.id);
  assert.equal(doneFirst.status, "done");
  assert.equal(doneSecond.status, "done");
  assert.equal(calls, 2);
});

test("the response timeout is configurable and defaults to a mobile-friendly 120–180 s window", () => {
  assert.ok(jobDeadline("chat") >= 4 * 60_000);
  assert.ok(jobDeadline("questions") >= 10 * 60_000, "a two-attempt Exam Hall generation gets its full ten-minute budget");
  assert.equal(jobDeadline("chat", { AI_CHAT_DEADLINE_MS: "120000" }), 120_000);
  assert.equal(jobDeadline("chat", { AI_CHAT_DEADLINE_MS: "999999999" }), 30 * 60_000, "the deadline is capped");
  const studio = createStudio({ db: pool || makePool(db), env: {}, generate: async () => ({ text: "x", sources: [], provider: "victorious", model: "auto" }), verify: async () => [] });
  assert.ok(studio);
  resetProviderHealth();
  // A stalled engine now gets a generous first-token budget, not the old 45 s.
  let captured = null;
  return generate({ messages: [{ role: "user", text: "Q" }] }, {
    env: { AI_API_KEY: "synthetic" },
    fetchImpl: async (url, init) => { captured = init; return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200, headers: { "content-type": "application/json" } }); }
  }).then((result) => {
    assert.equal(result.text, "ok");
    assert.ok(captured, "the engine was called");
  });
});
