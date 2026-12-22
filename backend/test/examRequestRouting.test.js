// Route-level checks for the chat intelligence layer: a clear exam request is
// saved as a draft and handed to Examiner setup; an unclear course gets one
// question in chat; practice questions and explanations stay in chat.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";

import { createAiRouter } from "../src/routes/ai.js";
import { EXAM_DRAFT_CARD_TEXT } from "../src/services/intelligence/orchestrator.js";

const SQL = name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");
const PAPER_BODY = "SECRET PAPER BODY";
const QUESTIONS = Array.from({ length: 5 }, (_, index) => ({
  type: "essay", question: `${PAPER_BODY} ${index + 1}: discuss the supremacy of the constitution.`, marks: index === 0 ? 24 : 23, guide: "SECRET GUIDE"
}));

let db;
let pool;
let runs;
const UNIVERSITY = "33333333-3333-4333-8333-333333333333";

before(async () => {
  db = new PGlite();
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
  await db.exec(SQL("002_ai_studio.sql"));
  await db.exec(SQL("005_premium.sql"));
  for (const name of ["007_examiner_hall.sql", "008_exam_upload_review.sql", "011_synchronized_exam_schedule.sql", "012_synchronized_exam_host_start.sql"]) {
    await db.exec(SQL(name));
  }
  let tail = Promise.resolve();
  const serialise = async (text, values) => {
    let release;
    const previous = tail;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    try { return await db.query(text, values); } finally { release(); }
  };
  pool = {
    query: (text, values) => serialise(text, values),
    connect: async () => ({ query: (text, values) => serialise(text, values), release() {} })
  };
});
after(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec("TRUNCATE ai_usage, ai_user_limits, ai_settings, ai_prompts, ai_conversations, ai_messages, exam_events, exam_sessions, exam_questions, exams, courses, universities CASCADE");
  await db.exec(`INSERT INTO ai_user_limits (firebase_uid, premium) VALUES ('student', true)`);
  await db.exec(`INSERT INTO universities (id, name, short_name) VALUES ('${UNIVERSITY}', 'University of Port Harcourt', 'UNIPORT')`);
  runs = [];
});

// A studio that behaves like the real one for routing: it uses the named
// subject when there is no catalogue course, and returns a paper with answers.
function studioFactory() {
  return {
    listCourses: async () => (await db.query("SELECT id, course_code, title, is_published FROM courses WHERE is_published = true")).rows,
    run: async (mode, input) => {
      runs.push({ mode, input });
      if (mode !== "questions") return { content: "A constitution is supreme over other laws.", sources: [], provider: "gemini", model: "m", meta: {} };
      const subject = input.options?.subject || "General law";
      return {
        content: `${PAPER_BODY} 1 2 3`, sources: [], provider: "gemini", model: "m",
        meta: { exam_hall: true, quiz: { title: `${subject} examination`, questions: QUESTIONS }, course: { id: input.options?.courseId || null, label: subject }, exam_card: { title: subject, question_count: 5, duration_minutes: 60 } }
      };
    }
  };
}

async function startServer(t) {
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  app.use("/api/v1/ai", createAiRouter({
    poolProvider: () => pool, verifyToken: (req, res, next) => { req.user = { uid: "student", email: "s@example.invalid", emailVerified: true, admin: false }; next(); },
    env: { AI_API_KEY: "test-key" }, studioFactory, configured: () => true
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

async function send(base, text, extra = {}) {
  const response = await fetch(`${base}/api/v1/ai/messages`, {
    method: "POST", headers: { Authorization: "Bearer student", "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "chat", text, options: { webSearch: false }, ...extra })
  });
  // 202: a background job. 200: answered at once (clarification or a fixed pointer).
  assert.ok([200, 202].includes(response.status), await response.clone().text());
  const data = (await response.json()).data;
  if (response.status === 200) return { ...data, immediate: true };
  return data;
}

async function settled(base, conversationId, sent) {
  if (sent?.immediate) return sent.messages.at(-1);
  for (let i = 0; i < 100; i += 1) {
    const body = await (await fetch(`${base}/api/v1/ai/conversations/${conversationId}`, { headers: { Authorization: "Bearer student" } })).json();
    const last = body.data.messages.at(-1);
    if (last.status !== "pending") return last;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("job did not finish");
}

const draftCount = async () => Number((await db.query("SELECT COUNT(*) AS n FROM exams")).rows[0].n);

test("the constitutional supremacy request with 'Time it 1 hours' is saved as a draft and sent to Examiner setup", async t => {
  const base = await startServer(t);
  await db.exec(`INSERT INTO courses (university_id, course_code, title, is_published) VALUES ('${UNIVERSITY}', 'LAW 271', 'Constitutional Law', true)`);
  const sent = await send(base, "Set exam for me in constitutional law on the supremacy of the constitution. Time it 1 hours");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.status, "done");
  assert.equal(reply.content, EXAM_DRAFT_CARD_TEXT, "chat shows the saved-draft card, not the paper");
  assert.equal(reply.meta.destination, "EXAMINER_SETUP");
  assert.ok(reply.meta.exam_draft_id, "the draft id is returned with the reply");
  assert.equal(reply.meta.exam_draft_error, undefined);
  const exam = (await db.query("SELECT owner_uid, course_name, synchronized, format_snapshot FROM exams WHERE id = $1", [reply.meta.exam_draft_id])).rows[0];
  assert.equal(exam.owner_uid, "student");
  assert.equal(exam.course_name, "LAW 271 — Constitutional Law", "the catalogue course is used when it matches");
  assert.equal(exam.synchronized, true);
  assert.equal(Number(exam.format_snapshot.duration_seconds), 3600, "the requested one-hour paper keeps its own time");
  assert.match(String(exam.format_snapshot.instructions), /60 minutes/, "the saved instructions state the chosen time");
  assert.equal(reply.meta.duration_minutes, 60);
  assert.equal(await draftCount(), 1);
});

test("'constitutional law 271' with the open-hall wording resolves the course by its number", async t => {
  const base = await startServer(t);
  await db.exec(`INSERT INTO courses (university_id, course_code, title, is_published) VALUES ('${UNIVERSITY}', 'LAW 271', 'Constitutional Law', true), ('${UNIVERSITY}', 'LAW 203', 'Law of Torts', true)`);
  const sent = await send(base, "Set a question for me in constitutional law 271 open the exam hall");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.content, EXAM_DRAFT_CARD_TEXT);
  assert.equal(reply.meta.destination, "EXAMINER_SETUP");
  assert.doesNotMatch(JSON.stringify(reply), /Choose the course first/);
  assert.equal(await draftCount(), 1);
});

test("an ambiguous course gets one question in chat with the choices, and no draft or model call", async t => {
  const base = await startServer(t);
  await db.exec(`INSERT INTO courses (university_id, course_code, title, is_published) VALUES ('${UNIVERSITY}', 'LAW 271', 'Constitutional Law', true), ('${UNIVERSITY}', 'LAW 272', 'Constitutional Law', true)`);
  const sent = await send(base, "Set exam for me in constitutional law");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.match(reply.content, /More than one course matches/);
  assert.match(reply.content, /LAW 271/);
  assert.match(reply.content, /LAW 272/);
  assert.equal(await draftCount(), 0);
  assert.equal(runs.filter(run => run.mode === "questions").length, 0);
});

test("a request with no subject asks one question in chat", async t => {
  const base = await startServer(t);
  const sent = await send(base, "Set an exam for me");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.match(reply.content, /Which subject or topic/);
  assert.equal(await draftCount(), 0);
  assert.equal(runs.length, 0);
});

test("a short unmatched exam topic asks for the format, count and time instead of generating a paper", async t => {
  const base = await startServer(t);
  const sent = await send(base, "Set exam in acceptance");
  assert.equal(sent.immediate, true, "requirements are a direct reply, not a background job");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.status, "done");
  assert.match(reply.content, /format do you need/);
  assert.match(reply.content, /how many questions and how long/);
  assert.match(reply.content, /reply here with those details/i);
  assert.equal(await draftCount(), 0);
  assert.equal(runs.length, 0, "no model call is spent asking for requirements");
});

test("an exam request with format, count and time still goes straight to the draft", async t => {
  const base = await startServer(t);
  const sent = await send(base, "Set exam in acceptance with 10 MCQs and 30 minutes");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.content, EXAM_DRAFT_CARD_TEXT);
  assert.equal(reply.meta.destination, "EXAMINER_SETUP");
  assert.equal(await draftCount(), 1);
  assert.equal(runs[0].input.options.subject, "acceptance");
  assert.equal(runs[0].input.options.durationMinutes, 30);
});

test("a named subject with no catalogue entry still becomes a draft instead of 'Choose the course first'", async t => {
  const base = await startServer(t);
  const sent = await send(base, "Set exam for me in maritime law for one hour");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.content, EXAM_DRAFT_CARD_TEXT);
  assert.equal(reply.meta.destination, "EXAMINER_SETUP");
  assert.doesNotMatch(reply.content, /Choose the course first/);
});

test("'questions to revise' stays in chat as practice, with no draft", async t => {
  const base = await startServer(t);
  await db.exec(`INSERT INTO courses (university_id, course_code, title, is_published) VALUES ('${UNIVERSITY}', 'LAW 271', 'Constitutional Law', true)`);
  const sent = await send(base, "Give me five questions on constitutional supremacy to revise");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.status, "done");
  assert.equal(reply.meta.routing.action, "PRACTICE_CHAT");
  assert.equal(reply.meta.exam_draft_id, undefined);
  assert.equal(await draftCount(), 0, "practice questions never create a timed exam");
  assert.deepEqual(runs.map(run => run.mode), ["chat"]);
});

test("an explanation request is answered in chat and never prints a paper", async t => {
  const base = await startServer(t);
  const sent = await send(base, "Explain the supremacy of the constitution");
  const reply = await settled(base, sent.conversation.id, sent);
  assert.equal(reply.meta.routing.action, "ANSWER_CHAT");
  assert.equal(await draftCount(), 0);
  assert.doesNotMatch(reply.content, /SECRET|PAPER BODY/);
});

test("the planner asks how long, suggests a time, and the student's answer decides", async t => {
  const base = await startServer(t);
  await db.exec(`INSERT INTO courses (university_id, course_code, title, is_published) VALUES ('${UNIVERSITY}', 'LAW 271', 'Constitutional Law', true)`);

  // No time stated: the planner asks first and offers a suggestion.
  const sent = await send(base, "Set exam for me in constitutional law on the supremacy of the constitution");
  assert.equal(sent.immediate, true, "asking for the time is a direct reply");
  const question = await settled(base, sent.conversation.id, sent);
  assert.match(question.content, /How long should this/);
  assert.match(question.content, /I suggest about \d+ minutes/);
  assert.match(question.content, /3 minutes to 2 hours/);
  assert.ok(question.meta.routing.suggested_duration_minutes > 0, "the suggestion travels with the question");
  assert.equal(await draftCount(), 0, "no paper is drafted before the student answers");

  // Their answer decides the time.
  const answered = await send(base, "for 45 minutes", { conversation_id: sent.conversation.id });
  const reply = await settled(base, sent.conversation.id, answered);
  assert.equal(reply.content, EXAM_DRAFT_CARD_TEXT);
  assert.equal(await draftCount(), 1);
  assert.equal(runs[0].input.options.durationMinutes, 45, "the time they answered with is used");

  // Accepting the suggestion uses the suggested time.
  const sent2 = await send(base, "Set exam for me in constitutional law on federalism");
  const question2 = await settled(base, sent2.conversation.id, sent2);
  const suggested = question2.meta.routing.suggested_duration_minutes;
  const accepted = await send(base, "use your suggestion", { conversation_id: sent2.conversation.id });
  const reply2 = await settled(base, sent2.conversation.id, accepted);
  assert.equal(reply2.content, EXAM_DRAFT_CARD_TEXT);
  assert.equal(runs[1].input.options.durationMinutes, suggested, "accepting the suggestion uses it");

  // A time outside 3 minutes – 2 hours is not silently accepted.
  const sent3 = await send(base, "Set exam for me in constitutional law on revenue allocation");
  await settled(base, sent3.conversation.id, sent3);
  const reasked = await send(base, "300 minutes", { conversation_id: sent3.conversation.id });
  const question3 = await settled(base, sent3.conversation.id, reasked);
  assert.match(question3.content, /3 minutes to 2 hours/);
  assert.equal(await draftCount(), 2);
});
