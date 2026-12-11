// Exam paper generation: a named subject drafts a paper, one corrective retry
// fixes a formatting slip, a paper that is still invalid is recorded for the
// administrator with its reasons, and the job deadlines leave room for retries.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

import { examPaperProblems, createStudio } from "../src/services/ai/studio.js";
import { AiError } from "../src/services/ai/providers.js";
import { jobDeadline, studentFailureMessage } from "../src/routes/ai.js";
import { incidentDetail, logAiIncident } from "../src/services/ai/incidents.js";

const SQL = name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), "utf8");
const FORMAT = { question_count: 5, required_question_number: 1, required_question_marks: 24, other_question_marks: 23, duration_seconds: 7200, answer_count: 3, instructions: "Answer as directed.", institution_name: "Fire Counsel examination" };
const QUESTIONS = Array.from({ length: 5 }, (_, i) => ({ type: "essay", question: `Discuss principle ${i + 1} of the supremacy of the constitution with authorities.`, marks: i === 0 ? 24 : 23, guide: "Key points and authorities." }));
const reply = (overrides = {}) => ({ text: JSON.stringify({ title: "Constitutional Law", instructions: "Answer.", questions: QUESTIONS, ...overrides }), provider: "gemini", model: "m", truncated: false });

async function database() {
  const db = new PGlite();
  await db.exec(`CREATE TABLE universities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, short_name text);
    CREATE TABLE courses (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), university_id uuid REFERENCES universities(id), course_code text, title text NOT NULL, academic_level text, semester text, is_published boolean DEFAULT false);
    CREATE TABLE course_topics (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid REFERENCES courses(id), title text NOT NULL, topic_order int DEFAULT 0, is_published boolean DEFAULT false);
    CREATE TABLE legal_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_name text NOT NULL, citation text, ratio_decidendi text, verification_status text, created_at timestamptz DEFAULT NOW());
    CREATE TABLE past_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid REFERENCES courses(id), examination_year int, semester text, question_number text, question_text text NOT NULL, marks numeric, examination_duration_minutes int, provenance text DEFAULT 'verified_past_question', verification_status text DEFAULT 'pending', created_at timestamptz DEFAULT NOW());`);
  await db.exec(SQL("002_ai_studio.sql"));
  await db.exec(SQL("005_premium.sql"));
  await db.exec(SQL("007_examiner_hall.sql"));
  await db.exec(SQL("008_exam_upload_review.sql"));
  return { db, pool: { query: (text, values) => db.query(text, values) } };
}

const request = { text: "Set exam for me in constitutional law 271 supremacy of the constitution", options: { subject: "constitutional law", webSearch: false } };

test("a named subject with no catalogue course drafts a paper from one valid reply", async t => {
  const { db, pool } = await database();
  t.after(() => db.close());
  const calls = [];
  const result = await createStudio({ db: pool, generate: async req => { calls.push(req); return reply(); }, verify: async () => [] }).run("questions", request);
  assert.equal(calls.length, 1, "a valid first reply is not retried");
  assert.equal(result.meta.exam_hall, true);
  assert.equal(result.meta.quiz.questions.length, 5);
});

test("a tolerated field-name slip is accepted without a retry, and the marking guide is kept", async t => {
  const { db, pool } = await database();
  t.after(() => db.close());
  const slipped = QUESTIONS.map(({ guide, ...rest }) => ({ ...rest, marking_guide: guide }));
  slipped[2] = { ...slipped[2], type: undefined };
  const calls = [];
  const result = await createStudio({ db: pool, generate: async req => { calls.push(req); return reply({ questions: slipped }); }, verify: async () => [] }).run("questions", request);
  assert.equal(calls.length, 1, "no retry for a paper that is usable");
  assert.equal(result.meta.quiz.questions[0].guide, "Key points and authorities.", "marking_guide is read as the guide");
});

test("a real defect gets one corrective retry that names the defect", async t => {
  const { db, pool } = await database();
  t.after(() => db.close());
  const missingGuide = QUESTIONS.map((q, i) => (i === 3 ? { ...q, guide: "" } : q));
  const calls = [];
  const generate = async req => { calls.push(req); return calls.length === 1 ? reply({ questions: missingGuide }) : reply(); };
  const result = await createStudio({ db: pool, generate, verify: async () => [] }).run("questions", request);
  assert.equal(calls.length, 2, "exactly one retry");
  assert.match(calls[1].system, /YOUR PREVIOUS REPLY WAS REJECTED: question 4 has no marking guide/);
  assert.equal(result.meta.exam_hall, true);
});

test("a paper that is still invalid after the retry fails with its reasons, and nothing is returned", async t => {
  const { db, pool } = await database();
  t.after(() => db.close());
  const short = QUESTIONS.slice(0, 4);
  const calls = [];
  const generate = async req => { calls.push(req); return reply({ questions: short }); };
  await assert.rejects(
    createStudio({ db: pool, generate, verify: async () => [] }).run("questions", request),
    error => error instanceof AiError && error.code === "EXAM_PAPER_INVALID" && error.status === 502
      && error.reasons.some(reason => /had 4 questions, expected 5/.test(reason))
  );
  assert.equal(calls.length, 2, "one attempt, one corrective retry, then stop");
  assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM exams")).rows[0].n), 0, "no draft is created from an invalid paper");
});

test("a cut-off reply is reported as a reason", () => {
  const problems = examPaperProblems(null, FORMAT, { truncated: true });
  assert.ok(problems.some(reason => /cut off/.test(reason)));
  assert.deepEqual(examPaperProblems({ questions: QUESTIONS }, FORMAT, {}), []);
});

test("the student is told the paper was not saved and the problem was recorded, without a generic message", () => {
  const message = studentFailureMessage(new AiError(502, "x", "EXAM_PAPER_INVALID"), { stage: "writing" });
  assert.match(message, /recorded for the administrator/);
  assert.match(message, /Nothing was saved/);
  assert.match(message, /This request was not counted/);
  assert.doesNotMatch(message, /^Fire Counsel AI could not finish this answer/);
});

test("the administrator record carries the reasons, in the list message and in the detail", async () => {
  const error = Object.assign(new AiError(502, "Could not produce a paper.", "EXAM_PAPER_INVALID"), { reasons: ["the reply had 4 questions, expected 5"] });
  assert.deepEqual(incidentDetail(error).reasons, ["the reply had 4 questions, expected 5"]);
  const record = await logAiIncident(null, { error, code: "EXAM_PAPER_INVALID", stage: "writing", mode: "questions", env: {} });
  assert.match(record.message, /Reasons: the reply had 4 questions, expected 5/);
});

test("job deadlines leave room for chat web search and for two full paper attempts", () => {
  assert.equal(jobDeadline("chat", {}), 7 * 60_000);
  assert.equal(jobDeadline("questions", {}), 20 * 60_000);
  assert.equal(jobDeadline("chat", { AI_CHAT_DEADLINE_MS: "120000" }), 120_000, "still configurable");
});
