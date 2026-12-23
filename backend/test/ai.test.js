import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { generate, parseJsonReply, describeProviders, callGemini } from "../src/services/ai/providers.js";
import { assertPublicUrl, checkLink, extractUrls, isPrivateAddress, termsFrom, verifySources } from "../src/services/ai/linkCheck.js";
import { composeSystem, loadPrompt, clearPromptCache, BUILT_IN_PROMPTS } from "../src/services/ai/prompts.js";
import { getAllowance, reserveUsage, finishUsage } from "../src/services/ai/quota.js";
import { validateAttachments } from "../src/services/ai/attachments.js";
import { createStudio, libraryPhrases } from "../src/services/ai/studio.js";
import { createAiRouter } from "../src/routes/ai.js";
import { createAdminAiRouter } from "../src/routes/adminAi.js";
import { createPresenceRouter } from "../src/routes/presence.js";
import { buildDocx, buildPdf, prepareMarkdown, documentFileName } from "../src/services/ai/documents.js";

const MIGRATION = readFileSync(new URL("../migrations/002_ai_studio.sql", import.meta.url), "utf8");
const MIGRATION_PREMIUM = readFileSync(new URL("../migrations/005_premium.sql", import.meta.url), "utf8");
const MIGRATION_RELIABILITY = readFileSync(new URL("../migrations/009_ai_reliability.sql", import.meta.url), "utf8");
const COURSE_A = "11111111-1111-4111-8111-111111111111";
const COURSE_B = "22222222-2222-4222-8222-222222222222";
let db;
let pool;
let identities;

before(async () => {
  db = new PGlite();
  // Minimal models of the live catalog tables the AI reads (live schema has more columns).
  await db.exec(`
    CREATE TABLE universities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, short_name text);
    CREATE TABLE courses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), university_id uuid REFERENCES universities(id), course_code text, title text NOT NULL,
      academic_level text, semester text, is_published boolean DEFAULT false);
    CREATE TABLE course_topics (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid REFERENCES courses(id), title text NOT NULL, topic_order int DEFAULT 0, is_published boolean DEFAULT false);
    CREATE TABLE legal_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_name text NOT NULL, citation text, ratio_decidendi text, verification_status text, created_at timestamptz DEFAULT NOW());
    CREATE TABLE past_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid REFERENCES courses(id), examination_year int, semester text,
      question_number text, question_text text NOT NULL, marks numeric, examination_duration_minutes int, provenance text DEFAULT 'verified_past_question',
      verification_status text DEFAULT 'pending', created_at timestamptz DEFAULT NOW());
  `);
  await db.exec(MIGRATION);
  await db.exec(MIGRATION); // idempotent re-run
  await db.exec(MIGRATION_PREMIUM);
  await db.exec(MIGRATION_PREMIUM); // idempotent re-run
  await db.exec(MIGRATION_RELIABILITY);
  await db.exec(MIGRATION_RELIABILITY); // idempotent re-run
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    return release;
  }
  const query = (text, values = []) => db.query(text, values);
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
});
after(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`TRUNCATE ai_incidents, ai_answer_cache, ai_usage, ai_user_limits, ai_settings, ai_prompts, user_presence, ai_conversations, ai_messages, past_questions, course_topics, legal_cases, courses, universities CASCADE`);
  clearPromptCache();
  identities = {
    "user-a": { uid: "user-a", email: "a@example.invalid", name: "Student A", emailVerified: true, admin: false },
    "user-b": { uid: "user-b", email: "b@example.invalid", name: "Student B", emailVerified: true, admin: false },
    "unverified": { uid: "unverified", email: "u@example.invalid", emailVerified: false, admin: false },
    "admin": { uid: "admin", email: "admin@example.invalid", emailVerified: true, admin: true }
  };
});

const stubVerify = (req, res, next) => {
  const user = identities[(req.headers.authorization || "").replace(/^Bearer /, "")];
  if (!user) return res.status(401).json({ error: "Authentication required." });
  req.user = user;
  return next();
};

async function serve(t, mount) {
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  mount(app);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, { token = "user-a", method = "GET", body } = {}) => fetch(`${base}${path}`, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined
  });
}

function jsonResponse(status, data, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });
}

// ---------------- providers ----------------

test("student search no longer spends Gemini grounding credentials", async () => {
  const calls = [];
  await assert.rejects(generate({ search: true, messages: [{ role: "user", text: "Q" }] }, {
    env: { GEMINI_API_KEY: "synthetic-student-gemini" },
    fetchImpl: async url => { calls.push(url); return jsonResponse(200, {}); }
  }), { code: "SEARCH_NOT_CONFIGURED" });
  assert.deepEqual(calls, []);
});

test("legacy Gemini and OpenRouter keys cannot run student chat", async () => {
  const calls = [];
  await assert.rejects(generate({ messages: [{ role: "user", text: "Q" }] }, {
    env: { GEMINI_API_KEY: "g", OPENROUTER_API_KEY: "or-key", GEMINI_MODELS: "m1,m2" },
    fetchImpl: async url => { calls.push(url); return jsonResponse(200, {}); }
  }), { code: "AI_NOT_CONFIGURED" });
  assert.deepEqual(calls, []);
});

test("online search does not use Gemini grounding or an ungrounded writer", async () => {
  const calls = [];
  await assert.rejects(generate({ search: true, messages: [{ role: "user", text: "Q" }] }, {
    env: { GEMINI_API_KEY: "g", OPENROUTER_API_KEY: "o" },
    fetchImpl: async url => { calls.push(url); return jsonResponse(503, {}); }
  }), { code: "SEARCH_NOT_CONFIGURED" });
  assert.deepEqual(calls, []);
  await assert.rejects(generate({ messages: [{ role: "user", text: "Q" }] }, { env: {}, fetchImpl: async () => jsonResponse(200, {}) }), { code: "AI_NOT_CONFIGURED" });
});

test("provider status never exposes keys and JSON replies tolerate code fences", () => {
  const status = JSON.stringify(describeProviders({ GEMINI_API_KEY: "very-secret", OPENROUTER_API_KEY: "also-secret" }));
  assert.equal(status.includes("secret"), false);
  assert.deepEqual(parseJsonReply("```json\n{\"a\":1}\n```"), { a: 1 });
  assert.deepEqual(parseJsonReply("Sure: {\"b\":2} done"), { b: 2 });
  assert.equal(parseJsonReply("nope"), null);
});

// ---------------- link checking ----------------

test("link checker refuses private and internal addresses", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.4", "169.254.169.254", "172.20.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.equal(isPrivateAddress(ip), true, ip);
  assert.equal(isPrivateAddress("8.8.8.8"), false);
  await assert.rejects(assertPublicUrl("http://localhost/"), /internal/);
  await assert.rejects(assertPublicUrl("https://evil.example/", async () => [{ address: "10.0.0.1" }]), /private/);
  await assert.rejects(assertPublicUrl("https://user:pw@site.example/", async () => [{ address: "8.8.8.8" }]), /credentials/);
  await assert.rejects(assertPublicUrl("https://site.example:8080/", async () => [{ address: "8.8.8.8" }]), /port/);
  await assert.rejects(assertPublicUrl("file:///etc/passwd"), /protocol/);
});

test("links are followed to the real page, verified by case name, and redirects to private hosts are blocked", async () => {
  const lookup = async (host) => [{ address: host === "metadata.example" ? "169.254.169.254" : "93.184.216.34" }];
  const fetchImpl = async (url) => {
    if (url.startsWith("https://redirect.example/")) return new Response(null, { status: 302, headers: { location: "https://lawpavilion.example/case" } });
    if (url === "https://lawpavilion.example/case") return new Response("<title>Carlill v Carbolic</title><p>Carlill v Carbolic Smoke Ball Co</p>", { status: 200, headers: { "content-type": "text/html" } });
    if (url === "https://other.example/") return new Response("<p>unrelated</p>", { status: 200, headers: { "content-type": "text/html" } });
    if (url === "https://blocked.example/") return new Response("", { status: 403 });
    if (url === "https://sneaky.example/") return new Response(null, { status: 301, headers: { location: "http://metadata.example/latest" } });
    return new Response("", { status: 404 });
  };
  const terms = termsFrom("Carlill v Carbolic Smoke Ball Co");
  assert.ok(terms.includes("carlill"));
  const results = await verifySources([
    { url: "https://redirect.example/x", title: "lawpavilion" }, { url: "https://other.example/" }, { url: "https://blocked.example/" },
    { url: "https://sneaky.example/" }, { url: "https://gone.example/" }, { url: "https://other.example/" }
  ], { terms, fetchImpl, lookup });
  assert.deepEqual(results.map(r => [r.url, r.status]), [
    ["https://lawpavilion.example/case", "verified"], ["https://other.example/", "reachable"], ["https://blocked.example/", "restricted"],
    ["https://sneaky.example/", "broken"], ["https://gone.example/", "broken"]
  ]);
  assert.deepEqual(extractUrls("See [x](https://a.example/p). and https://b.example/q, end"), ["https://a.example/p", "https://b.example/q"]);
  assert.equal((await checkLink("http://127.0.0.1/", { fetchImpl })).status, "broken");
});

// ---------------- prompts, uploads, quota ----------------

test("private prompts come from Neon and the public stand-in is used until one is uploaded", async () => {
  assert.equal(await loadPrompt(pool, "case_research"), null);
  assert.match(composeSystem("case_research", null), /Never invent a case/);
  assert.ok(composeSystem("case_research", null).includes(BUILT_IN_PROMPTS.case_research));
  await pool.query("INSERT INTO ai_prompts (kind, content) VALUES ('case_research', 'PRIVATE MASTER PROMPT TEXT FOR TESTING')");
  clearPromptCache();
  const custom = await loadPrompt(pool, "case_research");
  assert.equal(custom, "PRIVATE MASTER PROMPT TEXT FOR TESTING");
  const system = composeSystem("case_research", custom);
  assert.ok(system.includes("PRIVATE MASTER PROMPT"));
  assert.equal(system.includes(BUILT_IN_PROMPTS.case_research), false);
});

test("uploads accept photos, PDFs and text only, with size limits", () => {
  const files = validateAttachments([{ name: "page/1.jpg", mimeType: "image/jpeg", data: "data:image/jpeg;base64,/9j/4AAQ" }]);
  assert.equal(files[0].name, "page_1.jpg");
  assert.equal(files[0].data, "/9j/4AAQ");
  assert.throws(() => validateAttachments([{ mimeType: "application/x-msdownload", data: "AAAA" }]), { code: "UNSUPPORTED_FILE" });
  assert.throws(() => validateAttachments([{ mimeType: "application/pdf", data: "%%%" }]), { code: "VALIDATION_ERROR" });
  assert.throws(() => validateAttachments([{ mimeType: "application/pdf", data: "A".repeat(14_000_000) }]), { code: "FILE_TOO_LARGE" });
  assert.throws(() => validateAttachments(Array.from({ length: 7 }, () => ({ mimeType: "text/plain", data: "AAAA" }))), /at most 6/);
});

test("daily allowance: 20 chats and 3 case analyses by default, failures not counted, admin overrides and pause", async () => {
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  for (let i = 0; i < 3; i += 1) await finishUsage(pool, await reserveUsage(pool, "user-a", "case"), "completed");
  await assert.rejects(reserveUsage(pool, "user-a", "case"), { code: "LIMIT_REACHED", status: 429 });
  const failed = await reserveUsage(pool, "user-a", "chat");
  await finishUsage(pool, failed, "failed");
  let allowance = await getAllowance(pool, "user-a");
  assert.equal(allowance.features.case.remaining, 0);
  assert.equal(allowance.features.chat.limit, 20);
  assert.equal(allowance.features.chat.used, 0);
  await pool.query("UPDATE ai_user_limits SET case_daily = 5 WHERE firebase_uid = 'user-a'");
  await reserveUsage(pool, "user-a", "case");
  allowance = await getAllowance(pool, "user-a");
  assert.equal(allowance.features.case.limit, 5);
  assert.equal(allowance.features.case.custom, true);
  await pool.query("UPDATE ai_user_limits SET paused = true WHERE firebase_uid = 'user-a'");
  await assert.rejects(reserveUsage(pool, "user-a", "chat"), { code: "AI_PAUSED" });
  assert.ok(await reserveUsage(pool, "admin", "case", { isAdmin: true }));
});

test("quota reads run sequentially on a checked-out PostgreSQL client", async () => {
  let activeQueries = 0;
  let overlappingQueries = 0;
  const client = {
    async query(sql) {
      activeQueries += 1;
      if (activeQueries > 1) overlappingQueries += 1;
      await new Promise(resolve => setTimeout(resolve, 1));
      activeQueries -= 1;
      if (/SELECT value FROM ai_settings/.test(sql)) return { rows: [] };
      if (/SELECT \* FROM ai_user_limits/.test(sql)) return { rows: [] };
      if (/FROM ai_usage/.test(sql)) return { rows: [] };
      throw new Error(`Unexpected allowance query: ${sql}`);
    }
  };
  const allowance = await getAllowance(client, "transaction-client-user");
  assert.equal(allowance.premium, false);
  assert.equal(allowance.features.chat.limit, 20);
  assert.equal(overlappingQueries, 0);
});

test("paywall: AI features need an admin-granted premium plan", async () => {
  // Free plan (no row, or premium = false): every feature is refused.
  await assert.rejects(reserveUsage(pool, "user-a", "chat"), { code: "PREMIUM_REQUIRED", status: 403 });
  assert.equal((await getAllowance(pool, "user-a")).premium, false);
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', false)");
  await assert.rejects(reserveUsage(pool, "user-a", "case"), { code: "PREMIUM_REQUIRED" });
  // The usage table stays clean: a refused request is never counted.
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM ai_usage WHERE firebase_uid = 'user-a'")).rows[0].n, 0);
  // Granting premium opens the normal daily allowance; revoking re-locks.
  await pool.query("UPDATE ai_user_limits SET premium = true WHERE firebase_uid = 'user-a'");
  assert.ok(await reserveUsage(pool, "user-a", "chat"));
  assert.equal((await getAllowance(pool, "user-a")).premium, true);
  await pool.query("UPDATE ai_user_limits SET premium = false WHERE firebase_uid = 'user-a'");
  await assert.rejects(reserveUsage(pool, "user-a", "chat"), { code: "PREMIUM_REQUIRED" });
  // Admins are never paywalled.
  assert.ok(await reserveUsage(pool, "admin", "chat", { isAdmin: true }));
  assert.equal((await getAllowance(pool, "admin", { isAdmin: true })).premium, true);
});

test("parallel requests cannot go over the limit", async () => {
  await pool.query("INSERT INTO ai_settings (key, value) VALUES ('default_limits', '{\"chat\":2,\"case\":3,\"notes\":3,\"questions\":5}')");
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-b', true)");
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => reserveUsage(pool, "user-b", "chat")));
  assert.equal(results.filter(r => r.status === "fulfilled").length, 2);
  assert.ok(results.filter(r => r.status === "rejected").every(r => r.reason.code === "LIMIT_REACHED"));
});

// ---------------- studio pipelines ----------------

async function seedCourses() {
  const uni = (await pool.query("INSERT INTO universities (name, short_name) VALUES ('University of Lagos', 'UNILAG') RETURNING id")).rows[0].id;
  await pool.query(`INSERT INTO courses (id, university_id, course_code, title, is_published) VALUES ($1, $3, 'LAW 201', 'Law of Contract', true), ($2, $3, 'LAW 203', 'Law of Torts', true)`, [COURSE_A, COURSE_B, uni]);
  await pool.query("INSERT INTO courses (university_id, course_code, title, is_published) VALUES ($1, 'LAW 999', 'Hidden draft course', false)", [uni]);
  await pool.query("INSERT INTO course_topics (course_id, title, is_published) VALUES ($1, 'Offer and acceptance', true), ($2, 'Negligence', true)", [COURSE_A, COURSE_B]);
}

function scriptedGenerate(script) {
  const requests = [];
  const fn = async (request) => {
    requests.push(request);
    const step = script.shift();
    assert.ok(step, "unexpected extra AI call");
    return typeof step === "function" ? step(request) : { text: "", sources: [], searchQueries: [], provider: "gemini", model: "test-model", truncated: false, ...step };
  };
  fn.requests = requests;
  return fn;
}

function validExamHallReply(title = "Contract Law Examination") {
  return {
    text: JSON.stringify({
      title,
      instructions: "Answer the required questions.",
      questions: Array.from({ length: 5 }, (_, index) => ({
        type: "essay",
        question: `Discuss contract law principle ${index + 1} with relevant Nigerian authorities and application.`,
        marks: index === 0 ? 24 : 23,
        guide: `Key issues and verified authorities for question ${index + 1}.`
      }))
    }),
    provider: "gemini", model: "test-model", truncated: false
  };
}

test("Exam Hall regenerates a valid schema once when the first JSON paper misses required questions", async () => {
  const incomplete = JSON.parse(validExamHallReply().text);
  incomplete.questions.pop();
  const generateRetry = scriptedGenerate([
    request => ({ text: JSON.stringify(incomplete), provider: "victorious", model: "auto" }),
    request => {
      assert.match(request.system, /SCHEMA CORRECTION/);
      assert.match(request.system, /exactly 5 numbered questions/);
      return validExamHallReply();
    }
  ]);
  const result = await createStudio({ db: pool, generate: generateRetry, verify: async () => [] }).run("questions", {
    text: "Set an examination on auction contract law and remedies for breach.",
    options: { subject: "auction contract law" }
  });
  assert.equal(generateRetry.requests.length, 2);
  assert.equal(result.meta.quiz.questions.length, 5);
  assert.equal(result.meta.exam_hall, true);
});

test("Exam Hall maps problem and multiple-choice labels to essay/mcq instead of failing a complete paper", async () => {
  const { normalizeExamQuestionType } = await import("../src/services/ai/studio.js");
  assert.equal(normalizeExamQuestionType("problem"), "essay");
  assert.equal(normalizeExamQuestionType("Problem Question"), "essay");
  assert.equal(normalizeExamQuestionType("multiple-choice"), "mcq");
  assert.equal(normalizeExamQuestionType("objective"), "mcq");
  const paper = JSON.parse(validExamHallReply("Acceptance Examination").text);
  paper.questions[3].type = "problem";
  paper.questions[4].type = "theory";
  const gen = scriptedGenerate([request => {
    assert.match(request.system, /type MUST be exactly "essay" or "mcq"/);
    return { text: JSON.stringify(paper), provider: "victorious", model: "auto" };
  }]);
  const result = await createStudio({ db: pool, generate: gen, verify: async () => [] }).run("questions", {
    text: "Set exam in acceptance", options: { subject: "acceptance" }
  });
  assert.equal(gen.requests.length, 1, "a type alias does not spend a correction attempt");
  assert.deepEqual(result.meta.quiz.questions.map((question) => question.type), ["essay", "essay", "essay", "essay", "essay"]);
  assert.equal(result.meta.exam_hall, true);
});

test("question setter detects the course, uses only verified past questions for that course, and asks when unsure", async () => {
  await seedCourses();
  await pool.query(`INSERT INTO past_questions (course_id, examination_year, semester, question_number, question_text, marks, examination_duration_minutes, verification_status) VALUES
    ($1, 2023, 'First', '1', 'CONTRACT PAST QUESTION: Ade offered to sell his car...', 20, 180, 'verified'),
    ($1, 2023, 'First', '2', 'UNVERIFIED PENDING CONTRACT QUESTION: Must stay hidden...', 15, 180, 'pending'),
    ($2, 2023, 'First', '1', 'TORT PAST QUESTION: Bola slipped in a shop...', 25, 120, 'verified')`, [COURSE_A, COURSE_B]);
  const generateOk = scriptedGenerate([
    (request) => {
      assert.ok(request.json);
      assert.match(request.messages[0].text, /LAW 201/);
      assert.equal(request.messages[0].text.includes("Hidden draft course"), false);
      return { text: JSON.stringify({ course_id: COURSE_A, confidence: 0.92, reason: "Offer and acceptance" }) };
    },
    (request) => {
      assert.equal(request.json, true, "Question Setter returns structured data, not markdown to stream into chat");
      assert.equal(request.maxTokens, 8192, "Exam Hall stays within the Victorious auto-engine output budget");
      assert.match(request.system, /EXAM HALL OUTPUT CONTRACT/);
      return validExamHallReply();
    }
  ]);
  const result = await createStudio({ db: pool, generate: generateOk, verify: async () => [] }).run("questions", { text: "Notes on offer, acceptance and consideration in contract law.", options: { courseId: "auto" } });
  assert.equal(result.meta.course.id, COURSE_A);
  assert.equal(result.meta.past_questions, 1);
  assert.equal(result.meta.exam_hall, true);
  assert.equal(result.meta.quiz.questions.length, 5);
  assert.equal(result.meta.quiz.questions[0].marks, 24);
  assert.equal(result.meta.quiz.questions[1].marks, 23);
  assert.equal(result.meta.exam_card.total_marks, 70);
  assert.match(result.content, /examination is ready/i);
  assert.doesNotMatch(result.content, /Discuss contract law principle/);
  const brief = generateOk.requests[1].messages.at(-1).text;
  assert.match(brief, /CONTRACT PAST QUESTION/);
  assert.equal(brief.includes("UNVERIFIED PENDING CONTRACT QUESTION"), false);
  assert.equal(brief.includes("TORT PAST QUESTION"), false);
  assert.match(brief, /marks used: 20/);

  const generateUnsure = scriptedGenerate([{ text: JSON.stringify({ course_id: COURSE_B, confidence: 0.4, reason: "Could be contract or tort", alternatives: [COURSE_A] }) }]);
  const unsure = await createStudio({ db: pool, generate: generateUnsure }).run("questions", { text: "Notes on damages and remoteness of loss.", options: { courseId: "auto" } });
  assert.equal(unsure.needsCourse, true);
  assert.deepEqual(unsure.meta.candidates.map(c => c.id), [COURSE_B, COURSE_A]);
});

test("question setter works before any past questions are stored", async () => {
  await seedCourses();
  const gen = scriptedGenerate([(request) => { assert.equal(request.json, true); return validExamHallReply("Torts Examination"); }]);
  const result = await createStudio({ db: pool, generate: gen }).run("questions", { text: "Some notes about negligence and duty of care.", options: { courseId: COURSE_B } });
  assert.equal(result.meta.past_questions, 0);
  assert.equal(result.meta.quiz.questions.length, 5);
  assert.match(gen.requests[0].messages.at(-1).text, /none are stored for this course yet/);
});

test("case analysis combines database records, live research and checked links in the private prompt format", async () => {
  await pool.query("INSERT INTO legal_cases (case_name, citation, ratio_decidendi, verification_status) VALUES ('Carlill v Carbolic Smoke Ball Co', '[1893] 1 QB 256', 'An advertisement can be an offer', 'verified')");
  await pool.query("INSERT INTO ai_prompts (kind, content) VALUES ('case_research', 'MASTER CASE RESEARCH PROMPT (private)')");
  const gen = scriptedGenerate([
    (request) => { assert.equal(request.search, true); return { text: "Research notes", sources: [{ url: "https://redirect.example/1", title: "lawteacher" }], searchQueries: ["carlill"] }; },
    (request) => {
      assert.match(request.system, /MASTER CASE RESEARCH PROMPT/);
      const brief = request.messages.at(-1).text;
      assert.match(brief, /\[1893\] 1 QB 256/);
      assert.match(brief, /https:\/\/real\.example\/carlill \(CHECKED/);
      assert.equal(brief.includes("https://dead.example"), false);
      return { text: "## Carlill\nSee https://real.example/carlill and https://invented.example/x" };
    }
  ]);
  const verify = async (sources) => sources.map(s => s.url === "https://redirect.example/1"
    ? { url: "https://real.example/carlill", title: "lawteacher", origin: "google_search", status: "verified" }
    : s.url === "https://invented.example/x" ? { url: s.url, origin: "answer", status: "broken" } : { url: "https://dead.example", status: "broken" });
  const result = await createStudio({ db: pool, generate: gen, verify }).run("case", { text: "Carlill v Carbolic Smoke Ball Co" });
  assert.equal(result.meta.database_matches, 1);
  assert.deepEqual(result.sources.map(s => [s.url, s.status]), [["https://real.example/carlill", "verified"], ["https://invented.example/x", "broken"]]);
});

test("exam notes need real material and use only it unless research is authorised", async () => {
  const studio = createStudio({ db: pool, generate: scriptedGenerate([{ text: "# Notes" }]) });
  await assert.rejects(studio.run("notes", { text: "short" }), { code: "VALIDATION_ERROR" });
  const gen = scriptedGenerate([{ text: "# Notes" }]);
  await createStudio({ db: pool, generate: gen }).run("notes", { text: "Lecture notes. ".repeat(30), options: { topic: "Offer" } });
  assert.equal(gen.requests.length, 1);
  assert.equal(gen.requests[0].search, undefined);
  assert.match(gen.requests[0].messages[0].text, /EXTERNAL RESEARCH AUTHORISED: NO/);
});

// ---------------- student routes ----------------

async function waitForMessage(request, conversationId) {
  for (let i = 0; i < 50; i += 1) {
    const body = await (await request(`/api/v1/ai/conversations/${conversationId}`)).json();
    const last = body.data.messages.at(-1);
    if (last.status !== "pending") return last;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("job did not finish");
}

test("students send AI messages as background jobs, see results, and cannot read others' conversations", async t => {
  const runs = [];
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true), ('user-b', true)");
  const studioFactory = () => ({ run: async (mode, input) => { runs.push({ mode, input }); return { content: `Answer to ${input.text}`, sources: [{ url: "https://a.example", status: "verified" }], provider: "gemini", model: "m", meta: {} }; }, listCourses: async () => [] });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true })));

  const me = await (await request("/api/v1/ai/me")).json();
  assert.equal(me.data.allowance.features.chat.limit, 20);
  assert.equal(me.data.allowance.features.case.limit, 3);

  const sent = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "What is consideration?", attachments: [{ name: "n.txt", mimeType: "text/plain", data: Buffer.from("notes").toString("base64") }] } });
  assert.equal(sent.status, 202);
  const { data } = await sent.json();
  assert.equal(data.messages[1].status, "pending");
  const done = await waitForMessage(request, data.conversation.id);
  assert.equal(done.status, "done");
  assert.equal(done.content, "Answer to What is consideration?");
  assert.equal(runs[0].input.attachments[0].mimeType, "text/plain");
  const stored = await pool.query("SELECT attachments FROM ai_messages WHERE role = 'user'");
  assert.equal(JSON.stringify(stored.rows[0].attachments).includes("data"), false, "file contents are not stored");
  assert.equal((await pool.query("SELECT status FROM ai_usage")).rows[0].status, "completed");

  assert.equal((await request(`/api/v1/ai/conversations/${data.conversation.id}`, { token: "user-b" })).status, 404);
  assert.equal((await request("/api/v1/ai/messages", { token: "user-b", method: "POST", body: { mode: "chat", text: "hi", conversation_id: data.conversation.id } })).status, 404);
  assert.equal((await request("/api/v1/ai/messages", { method: "POST", body: { mode: "case", text: "x", conversation_id: data.conversation.id } })).status, 400);
  const pdf = await request(`/api/v1/ai/messages/${done.id}/export`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get("content-type"), "application/pdf");
  assert.match(pdf.headers.get("content-disposition"), /attachment; filename="Chat-What-is-consideration\.pdf"/);
  assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
  const word = await request(`/api/v1/ai/messages/${done.id}/export?format=docx`);
  assert.equal(word.status, 200);
  assert.equal(Buffer.from(await word.arrayBuffer()).subarray(0, 2).toString(), "PK");
  assert.equal((await request(`/api/v1/ai/messages/${done.id}/export`, { token: "user-b" })).status, 404, "other students cannot download");
  assert.equal((await request(`/api/v1/ai/messages/${data.messages[0].id}/export`)).status, 404, "only AI answers export");
  const list = await (await request("/api/v1/ai/conversations")).json();
  assert.equal(list.data.length, 1);
  assert.equal((await request(`/api/v1/ai/conversations/${data.conversation.id}`, { token: "user-b", method: "DELETE" })).status, 404);
  assert.equal((await request(`/api/v1/ai/conversations/${data.conversation.id}`, { method: "DELETE" })).status, 204);
});

test("explicit exam requests in chat use the Question Setter, charge the questions quota and expose only a launch card", async t => {
  const runs = [];
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const privateQuiz = { title: "Constitutional Law", questions: [{ type: "essay", question: "SECRET FULL QUESTION", marks: 24, guide: "SECRET MARKING GUIDE" }] };
  const studioFactory = () => ({
    run: async (mode, input) => {
      runs.push({ mode, input });
      return {
        content: "SECRET GENERATED PAPER BODY",
        sources: [], provider: "gemini", model: "m",
        meta: { exam_hall: true, exam_card: { title: "Constitutional Law", question_count: 5, answer_count: 3, duration_minutes: 120, total_marks: 70 }, course: { label: "LAW 201 Constitutional Law" }, past_questions: 2, library_passages: 3, library_search: "searched", quiz: privateQuiz }
      };
    },
    listCourses: async () => []
  });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true })));
  const sentResponse = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Set exam for me in constitutional law for 45 minutes", options: { webSearch: true } } });
  assert.equal(sentResponse.status, 202);
  const sent = (await sentResponse.json()).data;
  assert.equal(sent.messages[1].meta.exam_hall, true);
  assert.equal(sent.messages[1].content, "", "the live paper is never streamed into the chat");
  const done = await waitForMessage(request, sent.conversation.id);
  assert.equal(done.status, "done");
  // This harness has no Examiner tables, so the draft cannot be saved. The chat
  // says so in one line and the paper text is never part of the message.
  assert.ok(done.meta.exam_draft_error, "an unsaved draft is reported, not hidden");
  assert.doesNotMatch(done.content, /SECRET/, "the paper text never reaches the chat");
  assert.equal(done.meta.exam_hall, true);
  assert.equal(done.meta.exam_card.total_marks, 70);
  assert.equal(done.meta.course.label, "LAW 201 Constitutional Law");
  assert.equal(done.meta.past_questions, 2);
  assert.equal(done.meta.library_passages, 3);
  assert.equal(done.meta.library_search, "searched");
  assert.equal(done.meta.quiz, undefined, "answer keys and marking guides stay private");
  assert.deepEqual(runs.map(run => run.mode), ["questions"]);
  assert.match(runs[0].input.text, /Set exam for me/);
  assert.equal(runs[0].input.options.durationMinutes, 45, "the stated time reaches the paper");
  const stored = await pool.query("SELECT content, meta FROM ai_messages WHERE role='assistant' AND status='done'");
  assert.doesNotMatch(stored.rows[0].content, /SECRET GENERATED PAPER BODY/, "chat content holds no paper body");
  assert.match(JSON.stringify(stored.rows[0].meta), /SECRET MARKING GUIDE/, "the structured paper stays in server-side meta");
  assert.equal((await pool.query("SELECT feature FROM ai_usage")).rows[0].feature, "questions");
  const exported = await request(`/api/v1/ai/messages/${done.id}/export`);
  assert.equal(exported.status, 409, "exam paper exports are served only by the protected Examiner flow");

  const ordinary = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Give me five questions on constitutional supremacy", options: { webSearch: false }, conversation_id: sent.conversation.id } });
  assert.equal(ordinary.status, 202);
  await waitForMessage(request, sent.conversation.id);
  assert.deepEqual(runs.map(run => run.mode), ["questions", "chat"], "practice-question requests stay in ordinary chat");
});

test("an exam that states its own count and duration is drafted in the Examiner, not practised in chat", async t => {
  const runs = [];
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const studioFactory = () => ({
    run: async (mode, input) => {
      runs.push({ mode, input });
      return {
        content: "SECRET GENERATED PAPER BODY", sources: [], provider: "test-provider", model: "test-model",
        meta: { exam_hall: true, exam_card: { title: "Tort Law", question_count: 5, answer_count: 3, duration_minutes: 120, total_marks: 70 }, course: { label: "Tort Law" } }
      };
    },
    listCourses: async () => []
  });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true })));
  const sentResponse = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Set an exam on tort law with five questions, two hours" } });
  assert.equal(sentResponse.status, 202);
  const sent = (await sentResponse.json()).data;
  assert.equal(sent.messages[1].meta.exam_hall, true);
  const done = await waitForMessage(request, sent.conversation.id);
  assert.equal(done.status, "done");
  assert.equal(done.meta.duration_minutes, 120);
  assert.match(JSON.stringify(done.meta.routing), /"action":"EXAM_DRAFT"/);
  assert.deepEqual(runs.map(run => run.mode), ["questions"], "the Question Setter builds the paper");
  assert.deepEqual([runs[0].input.options.subject, runs[0].input.options.durationMinutes], ["tort law", 120]);
  assert.doesNotMatch(done.content, /SECRET/, "the paper is never printed in chat");
  assert.ok(done.meta.exam_draft_error, "the Examiner draft save is attempted and reported");
  // The paper is not counted as practice questions.
  assert.equal((await pool.query("SELECT feature FROM ai_usage")).rows[0].feature, "questions");
});

test("AI routes enforce verified email, limits, and do not count failed jobs", async t => {
  let fail = true;
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const studioFactory = () => ({ run: async () => { if (fail) throw new Error("boom"); return { content: "ok", sources: [], provider: "gemini", model: "m", meta: {} }; } });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true })));
  assert.equal((await request("/api/v1/ai/messages", { token: "unverified", method: "POST", body: { mode: "chat", text: "hi" } })).status, 403);
  assert.equal((await request("/api/v1/ai/messages", { method: "POST", body: { mode: "bogus", text: "hi" } })).status, 400);
  const first = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "case", text: "Donoghue v Stevenson" } })).json();
  const failed = await waitForMessage(request, first.data.conversation.id);
  assert.equal(failed.status, "failed");
  assert.match(failed.content, /not counted/);
  assert.equal(failed.content.includes("boom"), false, "internal errors are not shown");
  fail = false;
  for (let i = 0; i < 3; i += 1) {
    const r = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "case", text: `Case ${i}` } })).json();
    await waitForMessage(request, r.data.conversation.id);
  }
  const blocked = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "case", text: "Case 4" } });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).code, "LIMIT_REACHED");
  assert.equal((await request("/api/v1/ai/messages", { token: "admin", method: "POST", body: { mode: "case", text: "Admin case" } })).status, 202);
});

test("AI routes explain when the server has no AI key", async t => {
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: {}, configured: () => true })));
  const response = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "hi" } });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "AI_NOT_CONFIGURED");
});

// ---------------- admin routes and presence ----------------

test("admin AI studio: admin only, private prompts, default limits, per-user limits and active/offline badges", async t => {
  const authProvider = () => ({
    listUsers: async () => ({ users: [
      { uid: "user-a", email: "a@example.invalid", displayName: "Student A", emailVerified: true, metadata: {}, providerData: [{ providerId: "google.com" }] },
      { uid: "user-b", email: "b@example.invalid", emailVerified: true, metadata: {}, providerData: [] }
    ] }),
    getUser: async (uid) => { if (!["user-a", "user-b"].includes(uid)) { const e = new Error("missing"); e.code = "auth/user-not-found"; throw e; } return { uid }; }
  });
  const request = await serve(t, app => {
    app.use("/api/v1/presence", createPresenceRouter({ poolProvider: () => pool, verifyToken: stubVerify, configured: () => true }));
    app.use("/api/v1/admin/ai", createAdminAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, authProvider, env: { GEMINI_API_KEY: "secret-gemini" }, configured: () => true }));
  });
  assert.equal((await request("/api/v1/admin/ai/status")).status, 403);

  const status = await request("/api/v1/admin/ai/status", { token: "admin" });
  const statusText = await status.text();
  assert.equal(statusText.includes("secret-gemini"), false);
  const studioStatus = JSON.parse(statusText).data;
  assert.equal(studioStatus.schema_ready, true);
  assert.ok(studioStatus.missing_tables.includes("learning_sessions"), "the panel names what a complete installation still lacks");

  await pool.query(`INSERT INTO ai_incidents (request_id, firebase_uid, mode, stage, origin, code, provider, http_status, message, detail)
    VALUES ('request-exam-1', 'user-a', 'questions', 'writing', 'validation', 'EXAM_PAPER_INVALID', 'victorious', 502,
      'Could not validate a complete examination paper.', '{"attempts":[{"provider":"victorious","code":"PROVIDER_OUTPUT_LIMIT"}]}'::jsonb)`);
  assert.equal((await request("/api/v1/admin/ai/incidents")).status, 403);
  const incidentResponse = await request("/api/v1/admin/ai/incidents?limit=10", { token: "admin" });
  assert.equal(incidentResponse.status, 200);
  const incidentData = (await incidentResponse.json()).data;
  assert.equal(incidentData.incidents[0].request_id, "request-exam-1");
  assert.equal(incidentData.incidents[0].origin_label, "Request validation");
  assert.equal(incidentData.incidents[0].detail.attempts[0].code, "PROVIDER_OUTPUT_LIMIT");
  assert.equal(JSON.stringify(incidentData).includes("user-a"), false);
  assert.equal((await request("/api/v1/admin/ai/incidents/not-an-id", { token: "admin", method: "DELETE" })).status, 400);
  assert.equal((await request("/api/v1/admin/ai/incidents/1", { token: "user-a", method: "DELETE" })).status, 403);
  const deleted = await request("/api/v1/admin/ai/incidents/request-exam-1", { token: "admin", method: "DELETE" });
  assert.equal(deleted.status, 400, "the API accepts database IDs, not request IDs");
  const deletedIncident = await request(`/api/v1/admin/ai/incidents/${incidentData.incidents[0].id}`, { token: "admin", method: "DELETE" });
  assert.equal(deletedIncident.status, 200);
  assert.equal((await deletedIncident.json()).data.deleted, 1);
  assert.equal(((await (await request("/api/v1/admin/ai/incidents", { token: "admin" })).json()).data.incidents).length, 0);

  assert.equal((await request("/api/v1/admin/ai/prompts/case_research", { token: "admin", method: "PUT", body: { content: "short" } })).status, 400);
  assert.equal((await request("/api/v1/admin/ai/prompts/case_research", { token: "admin", method: "PUT", body: { content: "My private master case research prompt text." } })).status, 200);
  assert.equal((await request("/api/v1/admin/ai/prompts/case_research")).status, 403);
  const prompt = await (await request("/api/v1/admin/ai/prompts/case_research", { token: "admin" })).json();
  assert.equal(prompt.data.custom, true);
  assert.equal(await loadPrompt(pool, "case_research"), "My private master case research prompt text.");

  const limits = await request("/api/v1/admin/ai/limits", { token: "admin", method: "PUT", body: { chat: 30, case: 4, notes: "", questions: 5 } });
  assert.deepEqual((await limits.json()).data, { chat: 30, case: 4, notes: 3, questions: 5 });
  assert.equal((await request("/api/v1/admin/ai/limits", { token: "admin", method: "PUT", body: { chat: -1 } })).status, 400);

  assert.equal((await request("/api/v1/admin/ai/users/user-b/limits", { token: "admin", method: "PUT", body: { case: 10, paused: false, premium: true, note: "Exam week" } })).status, 200);
  assert.equal((await request("/api/v1/admin/ai/users/nobody/limits", { token: "admin", method: "PUT", body: { case: 1 } })).status, 404);
  assert.equal((await getAllowance(pool, "user-b")).features.case.limit, 10);
  assert.equal((await getAllowance(pool, "user-b")).premium, true);
  assert.equal((await getAllowance(pool, "user-a")).features.chat.limit, 30);
  assert.equal((await getAllowance(pool, "user-a")).premium, false);

  assert.equal((await request("/api/v1/presence", { method: "POST", body: { page: "study" } })).status, 204);
  await pool.query(`INSERT INTO ai_usage (firebase_uid, feature, status, created_at) VALUES
    ('user-a', 'chat', 'completed', NOW()), ('user-a', 'chat', 'completed', NOW()),
    ('user-a', 'case', 'started', NOW()), ('user-a', 'notes', 'failed', NOW()),
    ('user-a', 'questions', 'completed', NOW() - INTERVAL '2 days'),
    ('user-b', 'notes', 'completed', NOW())`);
  assert.equal((await request("/api/v1/admin/ai/users")).status, 403);
  const users = (await (await request("/api/v1/admin/ai/users", { token: "admin" })).json()).data;
  assert.equal(users.total, 2);
  assert.equal(users.online, 1);
  assert.deepEqual(users.users.map(u => [u.uid, u.online]), [["user-a", true], ["user-b", false]]);
  assert.equal(users.users[1].limits.case, 10);
  assert.equal(users.users[1].note, "Exam week");
  assert.equal(users.users[1].premium, true);
  assert.equal(users.users[0].premium, false);
  assert.deepEqual(users.users[0].usage_today, { chat: 2, case: 1 });
  assert.deepEqual(users.users[1].usage_today, { notes: 1 });
  assert.deepEqual(users.users[0].providers, ["google.com"]);
  const search = (await (await request("/api/v1/admin/ai/users?q=student%20a", { token: "admin" })).json()).data;
  assert.deepEqual(search.users.map(u => u.uid), ["user-a"]);
});

test("AI routes refuse free-plan accounts with PREMIUM_REQUIRED until an admin grants premium", async t => {
  const studioFactory = () => ({ run: async () => ({ content: "ok", sources: [], provider: "gemini", model: "m", meta: {} }) });
  const authProvider = () => ({
    getUser: async (uid) => { if (uid !== "user-a") { const e = new Error("missing"); e.code = "auth/user-not-found"; throw e; } return { uid }; },
    listUsers: async () => ({ users: [] })
  });
  const request = await serve(t, app => {
    app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true }));
    app.use("/api/v1/admin/ai", createAdminAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, authProvider, env: { AI_API_KEY: "test-victorious-key" }, configured: () => true }));
  });
  // Free plan: the paywall refuses before any AI spend, and /me says why.
  const me = await (await request("/api/v1/ai/me")).json();
  assert.equal(me.data.allowance.premium, false);
  const refused = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "hi" } });
  assert.equal(refused.status, 403);
  assert.equal((await refused.json()).code, "PREMIUM_REQUIRED");
  // Only an admin can grant premium; the same request then passes the paywall.
  assert.equal((await request("/api/v1/admin/ai/users/user-a/limits", { method: "PUT", body: { premium: true } })).status, 403);
  assert.equal((await request("/api/v1/admin/ai/users/user-a/limits", { token: "admin", method: "PUT", body: { premium: true } })).status, 200);
  assert.equal((await (await request("/api/v1/ai/me")).json()).data.allowance.premium, true);
  const accepted = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "hi" } });
  assert.equal(accepted.status, 202);
});

// ---------------- documents ----------------

test("documents: footnotes, links and verification table make it into the PDF and Word files", async () => {
  const markdown = "# Case\n\n**Carlill** [1893] 1 QB 256.[^1] See [BAILII](https://www.bailii.org/x) and [bad](javascript:alert(1)).\n\n> Tip\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[^1]: Court of Appeal, BAILII.";
  const prepared = prepareMarkdown(markdown);
  assert.deepEqual([...prepared.footnotes.keys()], ["1"]);
  const pdf = await buildPdf({ title: "Case analysis", markdown, sources: [{ url: "https://www.bailii.org/x", title: "BAILII", status: "verified" }] });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  const raw = pdf.toString("latin1");
  assert.match(raw, /\/URI \(https:\/\/www\.bailii\.org\/x\)/);
  assert.equal(raw.includes("javascript:"), false, "unsafe links are dropped");
  const word = await buildDocx({ title: "Notes", markdown });
  assert.equal(word.subarray(0, 2).toString(), "PK");
  assert.equal(documentFileName("Case analysis: Carlill v. Carbolic!", "pdf"), "Case-analysis-Carlill-v-Carbolic.pdf");
});

// ---------------- reliability: model health, time limits, progress, deadlines ----------------

test("one slow answer never blocks the only engine; repeated failures pause it for 30 seconds at most", async () => {
  const { resetProviderHealth, providerHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  let calls = 0;
  const env = { AI_API_KEY: "synthetic-engine", AI_FIRST_TOKEN_MS: "10", AI_WRITER_PROVIDER_TIMEOUT_MS: "25", AI_TIMEOUT_MS: "25" };
  const hanging = async () => { calls += 1; return new Promise(() => {}); };
  const ask = (fetchImpl = hanging, signal) => generate({ messages: [{ role: "user", text: "Q" }] }, { env, fetchImpl, signal });
  const answers = async () => { calls += 1; return jsonResponse(200, { choices: [{ message: { content: "Answer." }, finish_reason: "stop" }] }); };

  await assert.rejects(ask(), { code: "PROVIDER_TIMEOUT" });
  assert.deepEqual(providerHealth(), [], "the next student is served at once");
  await assert.rejects(ask());
  assert.equal((await ask(answers)).text, "Answer.");
  assert.equal(calls, 3);

  // A good answer in between starts the count again.
  await assert.rejects(ask());
  await assert.rejects(ask());
  assert.deepEqual(providerHealth(), []);
  await assert.rejects(ask());
  const [paused] = providerHealth();
  assert.equal(paused.provider, "victorious");
  assert.ok(paused.retry_in_seconds <= 30, `paused for ${paused.retry_in_seconds} s`);
  calls = 0;
  await assert.rejects(ask(answers));
  assert.equal(calls, 0, "while paused the engine is left alone");

  // Empty replies and jobs that were stopped say nothing about the engine.
  resetProviderHealth();
  for (let index = 0; index < 4; index += 1) await assert.rejects(ask(async () => jsonResponse(200, { choices: [{ message: { content: "" }, finish_reason: "stop" }] })));
  for (let index = 0; index < 4; index += 1) {
    const controller = new AbortController();
    const pending = ask(hanging, controller.signal);
    controller.abort();
    await assert.rejects(pending);
  }
  assert.deepEqual(providerHealth(), []);
  resetProviderHealth();
});

test("explicit retry clears only the configured writer cooldown and can make a fresh call", async () => {
  const { clearWriterCooldowns, providerHealth, resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const env = { AI_API_KEY: "synthetic-engine", AI_WRITER_PROVIDER_TIMEOUT_MS: "25", AI_TIMEOUT_MS: "25" };
  let calls = 0;
  const hangingFetch = async () => { calls += 1; return new Promise(() => {}); };
  for (let index = 0; index < 3; index += 1) await assert.rejects(generate({ messages: [{ role: "user", text: "Mark this answer." }] }, { env, fetchImpl: hangingFetch }), { code: "PROVIDER_TIMEOUT" });
  assert.equal(providerHealth().some(item => item.provider === "victorious" && item.code === "PROVIDER_TIMEOUT"), true);
  assert.equal(clearWriterCooldowns(env), 1);
  assert.equal(providerHealth().some(item => item.provider === "victorious"), false);

  const responseFetch = async () => {
    calls += 1;
    return jsonResponse(200, { choices: [{ message: { content: "Score: 7 / 10" }, finish_reason: "stop" }] });
  };
  const result = await generate({ messages: [{ role: "user", text: "Mark this answer." }] }, { env, fetchImpl: responseFetch });
  assert.equal(result.text, "Score: 7 / 10");
  assert.equal(calls, 4);
  resetProviderHealth();
});

test("a failed Test AI connection never stops the student engine or search for ten minutes", async (t) => {
  const { resetProviderHealth, providerHealth, testModels } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  const env = { AI_API_KEY: "synthetic-engine", AI_BASE_URL: "https://engine.example.test/v1", TAVILY_API_KEY: "tvly-synthetic" };
  const down = async () => jsonResponse(503, { error: "temporarily down" });
  const up = async (url) => url.includes("tavily")
    ? jsonResponse(200, { results: [{ title: "Node.js", url: "https://nodejs.org", content: "x" }] })
    : jsonResponse(200, { choices: [{ message: { content: "FIRE COUNSEL Ai is connected." }, finish_reason: "stop" }] });

  // One failed probe is one failed request: nothing is paused.
  await testModels({ env, fetchImpl: down, search: true, deadlineMs: 3_000 });
  assert.deepEqual(providerHealth(), [], "one failed test leaves the engine and search alone");

  // Three failed probes in a row pause them only briefly.
  await testModels({ env, fetchImpl: down, search: true, deadlineMs: 3_000 });
  await testModels({ env, fetchImpl: down, search: true, deadlineMs: 3_000 });
  const paused = providerHealth();
  assert.deepEqual(paused.map((item) => item.provider).sort(), ["tavily", "victorious"]);
  for (const item of paused) assert.ok(item.retry_in_seconds <= 30, `${item.provider} paused for ${item.retry_in_seconds} s`);

  // A successful test clears the pause and the failure count.
  const rows = await testModels({ env, fetchImpl: up, search: true, deadlineMs: 3_000 });
  assert.equal(rows.every((row) => row.ok), true);
  assert.deepEqual(providerHealth(), [], "a successful test clears the pause");
  await testModels({ env, fetchImpl: down, search: true, deadlineMs: 3_000 });
  assert.deepEqual(providerHealth(), [], "and also the failures before it");
});

test("admin AI test reports every model separately", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const fetchImpl = async (url) => {
    if (url.includes("/bad:")) return jsonResponse(404, { error: { message: "model gone" } });
    if (url.includes("openrouter")) return jsonResponse(200, { model: "free-model", choices: [{ message: { content: "FIRE COUNSEL Ai is connected." } }] });
    return jsonResponse(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "FIRE COUNSEL Ai is connected." }] } }] });
  };
  const env = { GEMINI_API_KEY: "g", OPENROUTER_API_KEY: "o", GEMINI_MODELS: "bad,good" };
  const request = await serve(t, app => app.use("/api/v1/admin/ai", createAdminAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, fetchImpl, configured: () => true })));
  const body = await (await request("/api/v1/admin/ai/test", { token: "admin", method: "POST", body: {} })).json();
  assert.equal(body.data.ok, true);
  assert.equal(body.data.model, "good");
  assert.deepEqual(body.data.models.map((item) => [item.model, item.ok]), [["bad", false], ["good", true], ["free-model", true]]);
  assert.match(body.data.models[0].error, /model not available/);
  const status = await (await request("/api/v1/admin/ai/status", { token: "admin" })).json();
  assert.deepEqual(status.data.skipped_models.map((item) => item.model), ["bad"]);
  resetProviderHealth();
});

test("chat tasks shape the answer, and the studio reports progress stages", async () => {
  const requests = [];
  const stages = [];
  const studio = createStudio({ db: pool, env: {}, generate: async (request) => { requests.push(request); return { text: "**FAT** mnemonic", sources: [], provider: "gemini", model: "m" }; }, verify: async () => [] });
  const result = await studio.run("chat", { text: "Elements of a valid contract", options: { webSearch: false, task: "mnemonics" }, onProgress: (stage) => stages.push(stage) });
  assert.match(requests.at(-1).system, /TASK — MNEMONICS/);
  assert.equal(requests.at(-1).timeoutMs, 180_000, "chat gives the writer a generous, mobile-friendly time limit");
  assert.equal(result.meta.task, "mnemonics");
  assert.deepEqual(stages, ["library", "writing", "finishing"]);
});

test("AI jobs show live progress, stop at the deadline without counting, and ignore late answers", async t => {
  let release;
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const gate = new Promise((resolve) => { release = resolve; });
  const seenOptions = [];
  const studioFactory = () => ({ run: async (mode, input) => {
    seenOptions.push(input.options);
    input.onProgress("searching");
    await gate;
    return { content: "late answer", sources: [], provider: "gemini", model: "m", meta: {} };
  } });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key", AI_CHAT_DEADLINE_MS: "1200" }, studioFactory, configured: () => true })));
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Explain estoppel", options: { task: "explain", webSearch: false } } })).json();
  const id = sent.data.conversation.id;
  let stage = null;
  for (let i = 0; i < 50 && !stage; i += 1) {
    const body = await (await request(`/api/v1/ai/conversations/${id}`)).json();
    stage = body.data.messages.at(-1).meta.stage || null;
    if (!stage) await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal(stage, "searching");
  assert.equal(seenOptions[0].task, "explain");
  let last;
  for (let i = 0; i < 100; i += 1) {
    last = (await (await request(`/api/v1/ai/conversations/${id}`)).json()).data.messages.at(-1);
    if (last.status !== "pending") break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(last.status, "failed");
  assert.match(last.content, /took too long.*not counted/);
  release();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const after = (await (await request(`/api/v1/ai/conversations/${id}`)).json()).data.messages.at(-1);
  assert.equal(after.status, "failed", "a late answer does not overwrite the failure");
  assert.equal((await pool.query("SELECT status FROM ai_usage ORDER BY id DESC LIMIT 1")).rows[0].status, "failed");
  // Unknown tasks are dropped.
  await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "hi", options: { task: "hack" } } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(seenOptions.at(-1).task, undefined);
});

test("mock exams are validated, timed and stored for the timed-exam screen", async () => {
  const { normalizeQuiz } = await import("../src/services/ai/studio.js");
  const quiz = normalizeQuiz({ title: "Contract", questions: [
    { type: "mcq", question: "What is consideration?", options: ["Price for a promise", "A gift", "A deed", "An offer"], answer: 0, explanation: "Currie v Misa" },
    { type: "mcq", question: "Bad answer index", options: ["a", "b"], answer: 5 },
    { type: "essay", question: "Discuss offer and acceptance.", marks: 15, guide: "Carlill; Hyde v Wrench" },
    { question: "" }
  ] }, { type: "mixed", count: 10 });
  assert.equal(quiz.questions.length, 3);
  assert.deepEqual(quiz.questions.map((q) => q.type), ["mcq", "essay", "essay"]);
  assert.equal(quiz.total_marks, 1 + 10 + 15);
  assert.equal(normalizeQuiz({ questions: [] }), null);
  assert.equal(normalizeQuiz({ questions: [{ question: "only mcq", options: ["a"], answer: 0 }] }, { type: "mcq" }), null);

  const requests = [];
  const studio = createStudio({ db: pool, env: {}, verify: async () => [], generate: async (request) => {
    requests.push(request);
    return { text: JSON.stringify({ title: "Torts mock", questions: [{ type: "mcq", question: "Duty of care case?", options: ["Donoghue v Stevenson", "Salomon", "Carlill", "Hadley"], answer: 0, explanation: "Neighbour principle" }] }), provider: "gemini", model: "m" };
  } });
  const result = await studio.run("chat", { text: "Negligence", options: { task: "mock", webSearch: false, quiz: { count: 5, type: "mcq", minutes: 7 } } });
  assert.equal(requests[0].json, true);
  assert.equal(result.meta.quiz.minutes, 7);
  assert.equal(result.meta.quiz.questions[0].answer, 0);
  assert.match(result.content, /Time allowed: \*\*7 minutes\*\*/);
  assert.match(result.content, /Answer key/);
  const broken = createStudio({ db: pool, env: {}, generate: async () => ({ text: "not json", provider: "gemini", model: "m" }) });
  await assert.rejects(broken.run("chat", { text: "x", options: { task: "mock", quiz: {} } }), { code: "QUIZ_FAILED" });
  // The marker task uses the lecturer-marking instruction.
  await studio.run("chat", { text: "Q: ... A: ...", options: { task: "marker", webSearch: false } });
  assert.match(requests.at(-1).system, /MARK MY ANSWER/);
});

// ---------------- speed-ups: streaming, parallel research, smarter search ----------------

function sseResponse(events, { hangAfter = false, signal } = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      signal?.addEventListener("abort", () => controller.error(signal.reason || new Error("aborted")));
      for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\r\n\r\n`));
      if (!hangAfter) controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

test("Victorious retries a non-JSON reply once without unsupported response_format extensions", async () => {
  const bodies = [];
  const fetchImpl = async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    const content = bodies.length === 1
      ? "Estoppel stops a party going back on its word."
      : bodies.length === 2 ? "Here is the answer: {not valid JSON}"
        : JSON.stringify({ ok: true });
    return jsonResponse(200, { choices: [{ message: { content, reasoning_content: "private reasoning must not be exposed" }, finish_reason: "stop" }] });
  };
  const result = await generate({ messages: [{ role: "user", text: "Q" }] }, { env: { AI_API_KEY: "synthetic-victorious" }, fetchImpl });
  assert.equal(result.text, "Estoppel stops a party going back on its word.");
  assert.equal(result.provider, "victorious");
  const jsonResult = await generate({ json: true, messages: [{ role: "user", text: "Q" }] }, { env: { AI_API_KEY: "synthetic-victorious" }, fetchImpl });
  assert.equal(jsonResult.text, JSON.stringify({ ok: true }));
  assert.equal(jsonResult.attempts[0].status, "invalid_json");
  assert.equal(jsonResult.attempts.at(-1).json_retries, 1);
  assert.match(bodies[2].messages[0].content, /STRICT JSON RETRY/);
  assert.deepEqual(bodies.map(body => Boolean(body.response_format)), [false, false, false]);
  assert.doesNotMatch(JSON.stringify(result), /private reasoning/);
});

test("a stream that goes silent fails fast instead of waiting the full time limit", async () => {
  const started = Date.now();
  await assert.rejects(
    callGemini("m1", { messages: [{ role: "user", text: "Q" }], onText: () => {} }, { key: "k", timeoutMs: 5_000, idleMs: 80,
      fetchImpl: async (url, init) => sseResponse([{ candidates: [{ content: { parts: [{ text: "Half an answ" }] } }] }], { hangAfter: true, signal: init.signal }) }),
    (error) => error.code === "PROVIDER_TIMEOUT" && /middle of the answer/.test(error.message));
  assert.ok(Date.now() - started < 2_000);
});

test("several cases are researched at the same time, with a cap for the free quota", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const researched = [];
  const generateFn = async (request) => {
    if (request.json) return { text: JSON.stringify({ subject: "Contract", cases: [{ name: "Carlill v Carbolic" }, { name: "Balfour v Balfour" }, { name: "Hyde v Wrench" }, { name: "Felthouse v Bindley" }] }), sources: [], provider: "gemini", model: "m" };
    if (request.search) {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 40));
      inFlight -= 1;
      const name = request.messages[0].text.match(/: ([A-Z]\w+ v \w+)/)[1];
      researched.push(name);
      return { text: `Notes on ${name}`, sources: [{ url: `https://src.example/${name.split(" ")[0]}` }], searchQueries: [], provider: "gemini", model: "m" };
    }
    request.onText?.("## Partial");
    const brief = request.messages.at(-1).text;
    for (const name of ["Carlill", "Balfour", "Hyde", "Felthouse"]) assert.match(brief, new RegExp(`Notes on ${name}`));
    return { text: "## Four cases", sources: [], provider: "gemini", model: "m" };
  };
  const partial = [];
  const stages = [];
  const started = Date.now();
  const result = await createStudio({ db: pool, env: { AI_RESEARCH_PARALLEL: "2" }, generate: generateFn, verify: async (sources) => sources.map((s) => ({ ...s, status: "verified" })) })
    .run("case", { text: "", attachments: [{ name: "page.png", mimeType: "image/png", data: "AA==" }], onPartial: (text) => partial.push(text), onProgress: (stage, detail) => stages.push(`${stage}:${detail}`) });
  assert.equal(maxInFlight, 2, "two at a time, not one by one and not all at once");
  assert.equal(researched.length, 4);
  assert.ok(Date.now() - started < 4 * 40 + 60, "faster than one after another");
  assert.equal(result.content.startsWith("## Four cases"), true);
  assert.deepEqual(partial, ["## Partial"]);
  assert.ok(stages.includes("researching_case:4 of 4 done"));
  assert.equal(result.sources.length, 4);
});

test("chat searches the library and the web at the same time and streams the answer", async () => {
  const log = [];
  const slowDb = { query: async (text, values) => {
    if (!/material_chunks/.test(text)) return pool.query(text, values);
    log.push("library start");
    await new Promise((resolve) => setTimeout(resolve, 30));
    log.push("library end");
    return { rows: [] };
  } };
  const generateFn = async (request) => {
    if (request.search) {
      log.push("web start");
      await new Promise((resolve) => setTimeout(resolve, 30));
      log.push("web end");
      return { text: "notes", sources: [{ url: "https://synthetic.example/report" }], searchQueries: [], provider: "gemini", model: "m" };
    }
    request.onText("Partial answer");
    return { text: "Full answer", sources: [], provider: "gemini", model: "m" };
  };
  const partial = [];
  const result = await createStudio({ db: slowDb, env: {}, generate: generateFn, verify: async () => [] })
    .run("chat", { text: "What is the rule in Carlill v Carbolic Smoke Ball Co?", onPartial: (text) => partial.push(text) });
  assert.ok(log.indexOf("web start") < log.indexOf("library end"), `library and web overlap: ${log.join(", ")}`);
  assert.deepEqual(partial, ["Partial answer"]);
  assert.match(result.content, /Full answer/);
});

test("chat reports when Fire Counsel Ai library retrieval failed instead of implying no matching material", async () => {
  const studio = createStudio({
    db: { query: async (sql) => {
      if (/material_chunks/.test(sql)) throw new Error("library query unavailable");
      return { rows: [] };
    } },
    generate: async () => ({ text: "Answer", sources: [], provider: "victorious", model: "auto" })
  });
  const result = await studio.run("chat", { text: "Explain constitutional supremacy", options: { webSearch: false } });
  assert.equal(result.meta.library_search, "unavailable");
  assert.equal(result.meta.library_passages, 0);
});

test("an exam paper searches the Fire Counsel Ai library even when no course matches", async () => {
  const sqls = [];
  const studio = createStudio({
    db: { query: async (sql) => { sqls.push(sql); return { rows: [] }; } },
    generate: async () => ({ text: "{}", sources: [], provider: "victorious", model: "auto" })
  });
  await studio.run("questions", { text: "Set an exam on Carlill v Carbolic Smoke Ball Co", attachments: [] }).catch(() => {});
  assert.ok(sqls.some(sql => /material_chunks/.test(sql)), "a paper with no matching course must still be grounded in the library");
});

test("library search also looks for the exact case names, sections and quotes in the question", () => {
  assert.deepEqual(libraryPhrases("Explain Carlill v. Carbolic Smoke Ball Co and section 36 of the Constitution."), ["Carlill Carbolic Smoke Ball", "section 36 Constitution"]);
  assert.deepEqual(libraryPhrases('What does "consideration must move from the promisee" mean?'), ["consideration must move from the promisee"]);
  assert.deepEqual(libraryPhrases("hello"), []);
});

test("link checks keep their order, run a few at a time and share recent results", async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const fetchImpl = async (url) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, url.endsWith("/0") ? 60 : 5));
    inFlight -= 1;
    return new Response("<title>Carlill</title> Carlill", { status: 200, headers: { "content-type": "text/html" } });
  };
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const sources = Array.from({ length: 10 }, (_, i) => ({ url: `https://site${i}.example/${i}` }));
  const checked = await verifySources(sources, { terms: ["carlill"], fetchImpl, lookup, concurrency: 3 });
  assert.deepEqual(checked.map((c) => c.url), sources.map((s) => s.url));
  assert.equal(maxInFlight, 3);
  assert.ok(checked.every((c) => c.status === "verified"));
});

test("while the AI is writing, the partial answer is saved so the page can show it", async t => {
  let release;
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const gate = new Promise((resolve) => { release = resolve; });
  const studioFactory = () => ({ run: async (mode, input) => {
    input.onPartial("The rule in Carlill");
    input.onPartial("The rule in Carlill is that an advert can be an offer");
    await gate;
    return { content: "The rule in Carlill is that an advert can be an offer. Done.", sources: [], provider: "gemini", model: "m", meta: {} };
  } });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env: { AI_API_KEY: "test-victorious-key" }, studioFactory, configured: () => true })));
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Carlill?", options: { webSearch: false } } })).json();
  const id = sent.data.conversation.id;
  let last;
  for (let i = 0; i < 60; i += 1) {
    last = (await (await request(`/api/v1/ai/conversations/${id}`)).json()).data.messages.at(-1);
    if (last.content) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(last.status, "pending");
  assert.equal(last.content, "The rule in Carlill is that an advert can be an offer", "only the latest text is saved, not every word");
  assert.equal(last.meta.streaming, true);
  release();
  for (let i = 0; i < 60; i += 1) {
    last = (await (await request(`/api/v1/ai/conversations/${id}`)).json()).data.messages.at(-1);
    if (last.status !== "pending") break;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  assert.equal(last.status, "done");
  assert.match(last.content, /Done\.$/);
});

// ---------------- Independent Groq writer and Tavily retrieval ----------------

test("legacy Groq/OpenRouter credentials are never used by student generation", async () => {
  const seen = [];
  await assert.rejects(generate({ messages: [{ role: "user", text: "Explain estoppel" }] }, {
    env: { GROQ_API_KEY: "gsk_synthetic", OPENROUTER_API_KEY: "synthetic-openrouter" },
    fetchImpl: async url => { seen.push(new URL(url).host); return jsonResponse(200, {}); }
  }), { code: "AI_NOT_CONFIGURED" });
  assert.deepEqual(seen, []);
});

test("Tavily retrieves real links/extracts without an extra writer; exhausted monthly quota is cooled down", async () => {
  const { resetProviderHealth, providerHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const calls = [];
  let tavilyStatus = 200;
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ host: new URL(url).host, body, auth: init.headers.Authorization });
    if (url.includes("generativelanguage")) return jsonResponse(429, { error: { message: "search quota" } });
    if (url.includes("tavily")) {
      if (tavilyStatus !== 200) return jsonResponse(tavilyStatus, { detail: { error: "This request exceeds your plan's set usage limit." } });
      return jsonResponse(200, { results: [
        { title: "Carlill v Carbolic Smoke Ball Co", url: "https://en.wikipedia.org/wiki/Carlill_v_Carbolic_Smoke_Ball_Co", content: "An advertisement can be a unilateral offer.", score: 0.9 },
        { title: "bad", url: "javascript:alert(1)", content: "x" }] });
    }
    assert.match(body.messages.at(-1).content, /WEB SEARCH RESULTS \(Tavily/);
    assert.match(body.messages.at(-1).content, /unilateral offer/);
    return jsonResponse(200, { model: "openai/gpt-oss-120b", choices: [{ message: { content: "Research notes on Carlill" }, finish_reason: "stop" }] });
  };
  const env = { GEMINI_API_KEY: "g", GEMINI_SEARCH_MODELS: "s1", GEMINI_MODELS: "w1", GROQ_API_KEY: "gsk_x", TRIVILY_API_KEY: "tvly-abc" };
  // Dedicated retrieval runs first and needs no writer to summarise snippets.
  const result = await generate({ search: true, searchQuery: "Carlill v Carbolic case", system: "R", messages: [{ role: "user", text: "Research this case: Carlill v Carbolic" }] }, { env, fetchImpl });
  assert.equal(result.provider, "tavily");
  assert.match(result.text, /An advertisement can be a unilateral offer/);
  assert.deepEqual(calls.map((c) => c.host), ["api.tavily.com"], "no Gemini or Groq call is needed for retrieval");
  assert.deepEqual(result.sources, [{ url: "https://en.wikipedia.org/wiki/Carlill_v_Carbolic_Smoke_Ball_Co", title: "Carlill v Carbolic Smoke Ball Co", origin: "tavily" }]);
  const tavily = calls.find((c) => c.host === "api.tavily.com");
  assert.equal(tavily.auth, "Bearer tvly-abc");
  assert.equal(tavily.body.query, "Carlill v Carbolic case");
  assert.equal(tavily.body.search_depth, "basic");
  // Monthly free credits used up: Tavily is paused for hours, not retried on every request.
  resetProviderHealth();
  tavilyStatus = 432;
  await assert.rejects(generate({ search: true, messages: [{ role: "user", text: "Research: Donoghue v Stevenson" }] }, { env, fetchImpl }), /Tavily monthly search allowance is exhausted/);
  assert.ok(providerHealth().some((item) => item.model === "tavily" && item.code === "PROVIDER_MONTHLY_QUOTA" && item.retry_in_seconds > 3600));
  const before = calls.filter((c) => c.host === "api.tavily.com").length;
  await assert.rejects(generate({ search: true, messages: [{ role: "user", text: "Research: Hyde v Wrench" }] }, { env, fetchImpl }));
  assert.equal(calls.filter((c) => c.host === "api.tavily.com").length, before);
  resetProviderHealth();
});

test("web search still works with Groq + Tavily even when the Gemini key is wrong", async () => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const fetchImpl = async (url) => {
    if (url.includes("generativelanguage")) return jsonResponse(400, { error: { message: "API key not valid" } });
    if (url.includes("tavily")) return jsonResponse(200, { results: [{ title: "NigeriaLII", url: "https://nigerialii.org/", content: "Judgments" }] });
    return jsonResponse(200, { choices: [{ message: { content: "notes" } }] });
  };
  const result = await generate({ search: true, messages: [{ role: "user", text: "Q" }] }, { env: { GEMINI_API_KEY: "bad", GEMINI_MODELS: "w1", GEMINI_SEARCH_MODELS: "s1", GROQ_API_KEY: "gsk_x", TAVILY_API_KEY: "tvly-x" }, fetchImpl });
  assert.equal(result.sources[0].url, "https://nigerialii.org/");
  resetProviderHealth();
});

test("a nonempty unprefixed Tavily credential is sent unchanged, not rejected as missing", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  t.after(resetProviderHealth);
  const bare = "synthetic-unprefixed-tavily-credential";
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, authorization: init.headers.Authorization });
    if (url.includes("api.tavily.com")) return jsonResponse(200, { results: [{ url: "https://example.org/report", title: "Synthetic report", content: "Verified test content" }] });
    return jsonResponse(200, { model: "synthetic-model", choices: [{ message: { content: "Answer with sources" } }] });
  };
  const env = { GROQ_API_KEY: "gsk_synthetic", TAVILY_API_KEY: bare };
  const result = await generate({ search: true, messages: [{ role: "user", text: "Find a report" }] }, { env, fetchImpl });
  assert.equal(result.searchProvider, "tavily");
  assert.equal(calls.find(call => call.url.includes("api.tavily.com")).authorization, `Bearer ${bare}`);
  const info = describeProviders(env);
  assert.equal(info.tavily.configured, true);
  assert.deepEqual(info.tavily.runtime_setting, { name: "TAVILY_API_KEY", state: "present" });
  assert.doesNotMatch(JSON.stringify(info), /synthetic-unprefixed/);
});

test("key names are forgiving, wrong keys are explained, and no key is ever shown", () => {
  const xai = describeProviders({ GROK_API_KEY: "xai-secret", TAVILY_KEY: "secret-no-prefix", GEMINI_API_KEY: "g" });
  assert.equal(xai.groq.configured, false);
  assert.match(xai.groq.warning, /xAI Grok key/);
  assert.equal(xai.tavily.configured, true);
  assert.equal(xai.tavily.key_name, "TAVILY_KEY");
  assert.match(xai.tavily.warning, /tvly-/);
  assert.equal(JSON.stringify(xai).includes("secret"), false);
  const good = describeProviders({ GROQ_API_KEY: "gsk_abc", TAVILY_API_KEY: "tvly-abc" });
  assert.equal(good.configured, false, "Groq is no longer a student writer");
  assert.deepEqual([good.groq.configured, good.groq.warning, good.tavily.warning], [true, null, null]);
  assert.deepEqual(good.groq.models, ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
});

test("admin AI test checks configured writers and explicitly requested search providers", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const fetchImpl = async (url, init) => {
    if (url.includes("tavily")) return jsonResponse(200, { results: [{ title: "Supreme Court of Nigeria", url: "https://supremecourt.gov.ng/", content: "Official site" }] });
    if (url.includes("groq")) {
      const model = JSON.parse(init.body).model;
      if (model === "openai/gpt-oss-20b") return jsonResponse(401, { error: { message: "Invalid API Key" } });
      return jsonResponse(200, { model, choices: [{ message: { content: "FIRE COUNSEL Ai is connected." } }] });
    }
    if (url.includes("openrouter")) return jsonResponse(200, { model: "free-model", choices: [{ message: { content: "FIRE COUNSEL Ai is connected." } }] });
    return jsonResponse(429, { error: { message: "quota" } });
  };
  const env = { GEMINI_API_KEY: "g", GEMINI_MODELS: "w1", GEMINI_SEARCH_MODELS: "w1", GROQ_API_KEY: "gsk_x", OPENROUTER_API_KEY: "o", TAVILY_API_KEY: "tvly-x" };
  const request = await serve(t, app => app.use("/api/v1/admin/ai", createAdminAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, fetchImpl, configured: () => true })));
  const status = await (await request("/api/v1/admin/ai/status", { token: "admin" })).json();
  assert.deepEqual([status.data.providers.groq.configured, status.data.providers.tavily.configured], [true, true]);
  const body = await (await request("/api/v1/admin/ai/test", { token: "admin", method: "POST", body: { search: true } })).json();
  assert.deepEqual(body.data.models.map((m) => [m.provider, m.model, m.ok]), [
    ["gemini", "w1", false], ["gemini", "w1", false], ["groq", "openai/gpt-oss-120b", true], ["groq", "openai/gpt-oss-20b", false], ["openrouter", "free-model", true], ["tavily", "tavily", true]]);
  assert.match(body.data.models[3].error, /Groq rejected this request with HTTP 401/);
  assert.equal(body.data.provider, "groq", "the first healthy diagnostic writer, not Tavily");
  assert.equal(body.data.fallback, false, "admin probes do not imply student fallback");
  assert.equal(body.data.student_writer, "victorious");
  assert.deepEqual(body.data.search, { ok: true, provider: "tavily", model: "tavily", sources: 1 });
  resetProviderHealth();
});

test("the admin AI test checks every service at the same time and never runs past its deadline", async () => {
  const { resetProviderHealth, testModels } = await import("../src/services/ai/providers.js");
  resetProviderHealth();
  const fetchImpl = async (url) => {
    if (url.includes("/hang:")) return new Promise(() => {}); // never answers, ignores the abort signal
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (url.includes("tavily")) return jsonResponse(200, { results: [{ title: "SC", url: "https://supremecourt.gov.ng/", content: "x" }] });
    if (url.includes("groq") || url.includes("openrouter")) return jsonResponse(200, { model: "m", choices: [{ message: { content: "FIRE COUNSEL Ai is connected." } }] });
    return jsonResponse(200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "FIRE COUNSEL Ai is connected." }] }, groundingMetadata: { groundingChunks: [{ web: { uri: "https://example.org/report", title: "Supplied report" } }] } }] });
  };
  const env = { GEMINI_API_KEY: "g", GEMINI_MODELS: "a,b,c,hang", GEMINI_SEARCH_MODELS: "gemini-2.5-flash-lite", GROQ_API_KEY: "gsk_x", OPENROUTER_API_KEY: "o", TAVILY_API_KEY: "tvly-x" };
  const started = Date.now();
  const results = await testModels({ env, fetchImpl, search: true, deadlineMs: 600 });
  const took = Date.now() - started;
  assert.ok(took < 1_000, `finished in ${took} ms (one after another would take over 1 s)`);
  assert.deepEqual(results.map((r) => [r.provider, r.model, r.ok]), [
    ["gemini", "a", true], ["gemini", "b", true], ["gemini", "c", true], ["gemini", "hang", false], ["gemini", "gemini-2.5-flash-lite", true],
    ["groq", "m", true], ["groq", "m", true], ["openrouter", "m", true], ["tavily", "tavily", true]]);
  assert.equal(results[3].code, "TEST_TIMEOUT");
  assert.match(results[3].error, /No reply within/);
  resetProviderHealth();
});

test("keys are found even under unusual Render setting names, or by their gsk_ / tvly- prefix", () => {
  const odd = describeProviders({ "Groq key": "gsk_abcdefghijklmnop", MY_SEARCH: "tvly-abcdefghijklmnop", GROQ_MODELS: "x" });
  assert.deepEqual([odd.groq.configured, odd.groq.key_name, odd.tavily.configured, odd.tavily.key_name], [true, "Groq key", true, "MY_SEARCH"]);
  const none = describeProviders({ GEMINI_API_KEY: "AIzaSomething", GROQ_MODELS: "openai/gpt-oss-120b" });
  assert.deepEqual([none.groq.configured, none.tavily.configured], [false, false]);
});

test("Gemini credentials cannot be used for student web retrieval or writing", async () => {
  const calls = [];
  const env = { GEMINI_API_KEY: "AIzaSyA0123456789abcdefghijklmnopqrstuv" };
  await assert.rejects(generate({ search: true, messages: [{ role: "user", text: "Find a case" }] }, {
    env, fetchImpl: async url => { calls.push(url); return jsonResponse(200, {}); }
  }), { code: "SEARCH_NOT_CONFIGURED" });
  await assert.rejects(generate({ messages: [{ role: "user", text: "Q" }] }, { env, fetchImpl: async url => { calls.push(url); return jsonResponse(200, {}); } }), { code: "AI_NOT_CONFIGURED" });
  assert.deepEqual(calls, []);
});

test("Bearer wrapping is cleaned for the Victorious student key without exposing it", async () => {
  const seen = [];
  const fetchImpl = async (_url, init) => { seen.push(init.headers.Authorization); return jsonResponse(200, { choices: [{ message: { content: "ok" } }] }); };
  await generate({ messages: [{ role: "user", text: "hi" }] }, { env: { AI_API_KEY: "Bearer synthetic-victorious-key" }, fetchImpl });
  assert.deepEqual(seen, ["Bearer synthetic-victorious-key"]);
  assert.doesNotMatch(JSON.stringify(describeProviders({ AI_API_KEY: "synthetic-victorious-key" })), /synthetic-victorious-key/);
});

test("Victorious diagnostics identify the key setting actually selected without exposing credential data", async () => {
  const { describeProviders } = await import("../src/services/ai/providers.js");
  const alias = describeProviders({ AI_API_KEY: "", VICTORIOUS_API_KEY: "secret-alias" });
  assert.deepEqual(alias.victorious.runtime_setting, { name: "VICTORIOUS_API_KEY", state: "present" });
  const canonical = describeProviders({ AI_API_KEY: "secret-direct", VICTORIOUS_API_KEY: "secret-alias" });
  assert.deepEqual(canonical.victorious.runtime_setting, { name: "AI_API_KEY", state: "present" });
  const placeholder = describeProviders({ AI_API_KEY: "${VICTORIOUS_API_KEY}", VICTORIOUS_API_KEY: "secret-alias" });
  assert.deepEqual(placeholder.victorious.runtime_setting, { name: "VICTORIOUS_API_KEY", state: "present" });
  assert.doesNotMatch(JSON.stringify([alias, canonical, placeholder]), /secret-(?:alias|direct)/);
});

test("legacy Gemini-first web-search order is ignored; retrieval stays on independent search providers", async () => {
  const calls = [];
  const env = { GEMINI_API_KEY: "synthetic-gemini", TAVILY_API_KEY: "tvly-synthetic", WEB_SEARCH_PROVIDER_ORDER: "gemini,tavily,brave" };
  const result = await generate({ search: true, messages: [{ role: "user", text: "Q" }] }, {
    env,
    fetchImpl: async (url) => {
      calls.push(new URL(url).hostname);
      return jsonResponse(200, { results: [{ title: "Supplied report", url: "https://example.org/report", content: "Evidence", score: 0.9 }] });
    }
  });
  assert.equal(result.searchProvider, "tavily");
  assert.deepEqual(calls, ["api.tavily.com"]);
});

test("a Gemini model list cannot enable student chat", async () => {
  const calls = [];
  await assert.rejects(generate({ messages: [{ role: "user", text: "hi" }] }, {
    env: { GEMINI_API_KEY: "synthetic-gemini", GEMINI_MODELS: "old,busy,good" },
    fetchImpl: async url => { calls.push(url); return jsonResponse(200, {}); }
  }), { code: "AI_NOT_CONFIGURED" });
  assert.deepEqual(calls, []);
});

// Full application paths: synthetic HTTP/DB/providers, never live credentials.
test("online assistant completes a Brave failover + Groq job and reports sources without Gemini", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const env = { AI_API_KEY: "synthetic-victorious", TAVILY_API_KEY: "tvly-synthetic", BRAVE_SEARCH_API_KEY: "brave-synthetic" };
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push(new URL(url).hostname);
    if (String(url).includes("tavily")) return jsonResponse(401, { error: "Synthetic authentication denial" });
    if (String(url).includes("brave")) return jsonResponse(200, { web: { results: [{ url: "https://example.org/report", title: "Supplied synthetic report", description: "Synthetic content" }] } });
    assert.match(JSON.parse(init.body).messages.at(-1).content, /Synthetic content/);
    return jsonResponse(200, { model: "synthetic-writer", choices: [{ message: { content: "See [supplied report](https://example.org/report)." } }] });
  };
  const studioFactory = options => createStudio({ ...options, fetchImpl, researchCache: false, verify: async sources => sources.map(s => ({ ...s, status: "reachable" })) });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, studioFactory, configured: () => true })));
  const me = (await (await request("/api/v1/ai/me")).json()).data;
  assert.equal(me.configured, true);
  assert.equal(me.web_search, true);
  assert.deepEqual(me.search_providers, ["tavily", "brave"]);
  assert.doesNotMatch(JSON.stringify(me), /gsk_synthetic|tvly-synthetic|brave-synthetic/);
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Explain the supplied synthetic report", options: { webSearch: true } } })).json();
  const done = await waitForMessage(request, sent.data.conversation.id);
  assert.equal(done.status, "done", done.content);
  assert.equal(done.provider, "victorious");
  assert.equal(done.meta.web_search, true);
  assert.deepEqual(done.meta.search_providers, ["brave"]);
  assert.equal(done.sources[0].origin, "brave");
  assert.equal(done.sources[0].url, "https://example.org/report");
  assert.deepEqual(calls, ["api.tavily.com", "api.search.brave.com", "new-engine.victorioustechaistudio.workers.dev"]);
  assert.equal((await getAllowance(pool, "user-a")).features.chat.used, 1);
});

test("when online search fails, the queued job fails clearly, never calls the writer and refunds daily usage", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const env = { AI_API_KEY: "synthetic-victorious", TAVILY_API_KEY: "tvly-synthetic", BRAVE_API_KEY: "brave-synthetic" };
  const calls = [];
  const studioFactory = options => createStudio({ ...options, researchCache: false, verify: async () => [], fetchImpl: async url => {
    calls.push(new URL(url).hostname);
    return jsonResponse(503, { error: "Synthetic outage" });
  } });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, studioFactory, configured: () => true })));
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Explain the supplied report", options: { webSearch: true } } })).json();
  const done = await waitForMessage(request, sent.data.conversation.id);
  assert.equal(done.status, "failed");
  assert.equal(done.meta.code, "PROVIDER_UNAVAILABLE");
  assert.match(done.content, /Online search failed/);
  assert.match(done.content, /not counted/);
  assert.deepEqual(calls, ["api.tavily.com", "api.search.brave.com"]);
  assert.equal((await getAllowance(pool, "user-a")).features.chat.used, 0);
});

test("search-only admin diagnostics work without Neon or a writer and remain Google/admin protected", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  const env = { BRAVE_SEARCH_API_KEY: "brave-private-synthetic" };
  let calls = 0;
  const request = await serve(t, app => app.use("/api/v1/admin/ai", createAdminAiRouter({ verifyToken: stubVerify, env, configured: () => false,
    fetchImpl: async () => { calls += 1; return jsonResponse(200, { web: { results: [{ url: "https://example.org/report", title: "Supplied report", description: "Synthetic" }] } }); }
  })));
  assert.equal((await request("/api/v1/admin/ai/test", { token: "missing", method: "POST", body: { search: true } })).status, 401);
  assert.equal((await request("/api/v1/admin/ai/test", { method: "POST", body: { search: true } })).status, 403);
  assert.equal(calls, 0);
  const status = (await (await request("/api/v1/admin/ai/status", { token: "admin" })).json()).data;
  assert.equal(status.providers.configured, false);
  assert.equal(status.providers.brave.configured, true);
  assert.equal(status.providers.search.configured, true);
  assert.equal(status.schema_ready, false);
  const result = await request("/api/v1/admin/ai/test", { token: "admin", method: "POST", body: { search: true } });
  assert.equal(result.status, 200);
  const body = await result.json();
  assert.equal(body.data.ok, false, "do not claim a writer is working when only search was tested");
  assert.deepEqual(body.data.search, { ok: true, provider: "brave", model: "brave", sources: 1 });
  assert.equal(calls, 1);
  assert.doesNotMatch(JSON.stringify(body), /brave-private-synthetic/);
});

test("queued RAG job retrieves from SerpAPI once, fails over DeepSeek to Groq and preserves sources/ownership", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const env = { AI_API_KEY: "synthetic-victorious", DEEPSEEK_API_KEY: "sk-synthetic-private-deepseek", GROQ_API_KEY: "gsk_synthetic", SERPAPI_API_KEY: "synthetic-private-serpapi", AI_WRITER_PROVIDER_ORDER: "deepseek,groq" };
  const calls = [];
  const studioFactory = options => createStudio({ ...options, researchCache: false, verify: async sources => sources.map(source => ({ ...source, status: "reachable" })), fetchImpl: async (url, init) => {
    calls.push(new URL(url).hostname);
    if (String(url).includes("serpapi")) return jsonResponse(200, { search_metadata: { status: "Success" }, organic_results: [{ link: "https://example.org/report", title: "Supplied report", snippet: "Synthetic retrieved evidence" }] });
    assert.match(JSON.parse(init.body).messages.at(-1).content, /Synthetic retrieved evidence/);
    if (String(url).includes("deepseek")) return jsonResponse(402, { error: { message: `No credit ${env.DEEPSEEK_API_KEY}` } });
    return jsonResponse(200, { model: "synthetic-backup", choices: [{ message: { content: "See [supplied report](https://example.org/report)." } }] });
  } });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, studioFactory, configured: () => true })));
  const me = (await (await request("/api/v1/ai/me")).json()).data;
  assert.equal(me.configured, true);
  assert.deepEqual(me.search_providers, ["serpapi"]);
  const response = await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Explain the supplied report", options: { webSearch: true } } });
  assert.equal(response.status, 202);
  const sent = await response.json();
  const done = await waitForMessage(request, sent.data.conversation.id);
  assert.equal(done.status, "done", done.content);
  assert.equal(done.provider, "victorious");
  assert.equal(done.meta.fallback, false);
  assert.deepEqual(done.meta.writer_attempts.map(item => [item.provider, item.status]), [["victorious", "completed"]]);
  assert.deepEqual(done.meta.search_providers, ["serpapi"]);
  assert.equal(done.sources[0].origin, "serpapi");
  assert.equal((await getAllowance(pool, "user-a")).features.chat.used, 1);
  assert.equal((await request(`/api/v1/ai/conversations/${sent.data.conversation.id}`, { token: "user-b" })).status, 404);
  assert.doesNotMatch(JSON.stringify(done), /synthetic-private|No credit/);
  assert.deepEqual(calls, ["serpapi.com", "new-engine.victorioustechaistudio.workers.dev"]);
});

test("an exhausted DeepSeek-only writer fails the queued job, refunds usage and never stores reasoning", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  await pool.query("INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('user-a', true)");
  const env = { AI_API_KEY: "synthetic-victorious", DEEPSEEK_API_KEY: "sk-synthetic-private-deepseek" };
  const studioFactory = options => createStudio({ ...options, fetchImpl: async () => jsonResponse(200, { choices: [{ finish_reason: "length", message: { content: "", reasoning_content: "PRIVATE REASONING" } }] }) });
  const request = await serve(t, app => app.use("/api/v1/ai", createAiRouter({ poolProvider: () => pool, verifyToken: stubVerify, env, studioFactory, configured: () => true })));
  const sent = await (await request("/api/v1/ai/messages", { method: "POST", body: { mode: "chat", text: "Supplied question", options: { webSearch: false } } })).json();
  const done = await waitForMessage(request, sent.data.conversation.id);
  assert.equal(done.status, "failed");
  assert.equal(done.meta.code, "PROVIDER_OUTPUT_LIMIT");
  assert.match(done.content, /not counted/);
  assert.doesNotMatch(JSON.stringify(done), /PRIVATE REASONING|synthetic-private/);
  assert.equal((await getAllowance(pool, "user-a")).features.chat.used, 0);
});

test("protected admin diagnostics support DeepSeek/SerpAPI without Neon and only search when selected", async t => {
  const { resetProviderHealth } = await import("../src/services/ai/providers.js");
  resetProviderHealth(); t.after(resetProviderHealth);
  const calls = [];
  const env = { DEEPSEEK_API_KEY: "sk-synthetic-private-deepseek", SERPAPI_API_KEY: "synthetic-private-serpapi" };
  const request = await serve(t, app => app.use("/api/v1/admin/ai", createAdminAiRouter({ verifyToken: stubVerify, env, configured: () => false,
    fetchImpl: async url => { calls.push(new URL(url).hostname); return String(url).includes("serpapi")
      ? jsonResponse(200, { search_metadata: { status: "Success" }, organic_results: [{ link: "https://example.org/report", title: "Supplied report", snippet: "Synthetic evidence" }] })
      : jsonResponse(200, { choices: [{ message: { content: "FIRE COUNSEL Ai is connected." } }] }); }
  })));
  assert.equal((await request("/api/v1/admin/ai/test", { token: "missing", method: "POST", body: { search: true } })).status, 401);
  assert.equal((await request("/api/v1/admin/ai/test", { token: "user-a", method: "POST", body: { search: true } })).status, 403);
  assert.deepEqual(calls, []);
  const writers = (await (await request("/api/v1/admin/ai/test", { token: "admin", method: "POST", body: { search: false } })).json()).data;
  assert.equal(writers.provider, "deepseek");
  assert.equal(writers.search, null);
  assert.deepEqual(calls, ["api.deepseek.com"]);
  const all = (await (await request("/api/v1/admin/ai/test", { token: "admin", method: "POST", body: { search: true } })).json()).data;
  assert.equal(all.ok, true);
  assert.equal(all.search.provider, "serpapi");
  assert.equal(all.search.sources, 1);
  assert.doesNotMatch(JSON.stringify(all), /synthetic-private/);
});
