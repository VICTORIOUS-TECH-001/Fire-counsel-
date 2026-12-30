// Full derived-data cleanup for exam deletions (owner decisions, 28 Dec 2026):
// deleting a take/history removes that take's exam learning events, linked
// review items and misconception occurrences, rebuilds affected mastery
// (deleting rows that lose all evidence), and clears stale "latest score"
// exam-focus memory. Also covers the canonical exam-result identity fix
// (one event set per session regardless of caller) and the 7-day sweep of
// abandoned workspace wizard drafts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { recordExamResultEvidence, removeExamResultEvidence } from "../src/services/learning/events.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { APPLY } from "../scripts/migrate.js";

let db;
let pool;

const UID = "student-cleanup-1";

before(async () => {
  db = new PGlite();
  await db.exec("CREATE DOMAIN vector AS text; CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());");
  const migDir = new URL("../migrations/", import.meta.url);
  for (const file of [
    "000_original_tables.sql",
    "001_student_profiles.sql",
    "002_ai_studio.sql",
    "003_site_and_documents.sql",
    "005_premium.sql",
    "006_indexes_and_constraints.sql",
    "007_examiner_hall.sql",
    "008_exam_upload_review.sql",
    "009_ai_reliability.sql",
    "011_synchronized_exam_schedule.sql",
    "012_synchronized_exam_host_start.sql",
    "013_persistent_exam_marking_jobs.sql",
    "014_learner_memory_and_wisdom.sql",
    "015_student_feedback.sql",
    "016_learning_intelligence.sql",
    "018_delete_exam_chats.sql",
    "019_sas_administration.sql",
    "024_student_profile_completion.sql",
    "026_unified_student_social_workspace.sql",
    "028_student_profile_editing.sql",
    "029_social_administration_suite.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({
      query: (text, values = []) => db.query(text, values),
      release() {}
    })
  };
});

after(async () => {
  await db?.close();
});

beforeEach(async () => {
  for (const table of [
    "review_schedule", "review_items", "learner_misconceptions", "misconceptions",
    "skill_mastery", "topic_mastery", "learning_events", "ai_learner_memory"
  ]) {
    await db.query(`DELETE FROM ${table}`).catch(() => {});
  }
  await db.query("DELETE FROM student_workspace.exam_attempts").catch(() => {});
  await db.query("DELETE FROM student_workspace.exams").catch(() => {});
});

function examRow(sessionId, { score = 80, topic = "Contract Law", skills = null, misconceptions = null } = {}) {
  return {
    session_id: sessionId,
    result_id: sessionId,
    status: "marked",
    total_marks: 100,
    score,
    topic,
    exam_title: "Contract Law Examination",
    course_name: "Contract Law",
    result_data: {
      ...(skills ? { skills } : {}),
      ...(misconceptions ? { misconceptions } : {})
    }
  };
}

async function scalar(sql, values = []) {
  const { rows } = await db.query(sql, values);
  return rows[0] ? Object.values(rows[0])[0] : null;
}

test("exam evidence is keyed by session: marking + Results imports record one exam once", async () => {
  const sessionId = randomUUID();
  const marking = await recordExamResultEvidence(pool, UID, examRow(sessionId, { skills: { analysis: 80 } }));
  assert.equal(marking.duplicate, false);

  // The Results Centre passes the exam_results ROW id (plus session_id):
  // it must collide with the marking import, not double-apply mastery.
  const resultsStyle = { ...examRow(sessionId, { skills: { analysis: 80 } }), id: randomUUID(), result_id: randomUUID() };
  const second = await recordExamResultEvidence(pool, UID, resultsStyle);
  assert.equal(second.duplicate, true);

  assert.equal(await scalar("SELECT count(*)::int AS c FROM learning_events WHERE firebase_uid = $1 AND event_type = 'exam'", [UID]), 1);
  assert.equal(await scalar("SELECT sample_count FROM topic_mastery WHERE firebase_uid = $1", [UID]), 1);
});

test("deleting a take removes its events, review items, and rebuilds mastery", async () => {
  const weak = randomUUID();
  const strong = randomUUID();
  await recordExamResultEvidence(pool, UID, examRow(weak, { score: 40, topic: "Tort Law", skills: { analysis: 40 } }));
  await recordExamResultEvidence(pool, UID, examRow(strong, { score: 80, topic: "Tort Law", skills: { analysis: 80 } }));

  // The weak score created a revision card; mastery carries both samples.
  assert.ok(Number(await scalar("SELECT count(*)::int AS c FROM review_items WHERE firebase_uid = $1", [UID])) >= 1);
  assert.equal(await scalar("SELECT sample_count FROM topic_mastery WHERE firebase_uid = $1", [UID]), 2);

  const removed = await removeExamResultEvidence(pool, UID, [weak]);
  assert.ok(removed.events >= 1);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM learning_events WHERE firebase_uid = $1 AND evidence->>'attempt_id' = $2", [UID, weak]), 0);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM review_items WHERE firebase_uid = $1", [UID]), 0);
  // Mastery now reflects only the surviving strong take.
  assert.equal(await scalar("SELECT sample_count FROM topic_mastery WHERE firebase_uid = $1", [UID]), 1);
  assert.equal(Number(await scalar("SELECT raw_score FROM topic_mastery WHERE firebase_uid = $1", [UID])), 80);
  assert.equal(Number(await scalar("SELECT raw_score FROM skill_mastery WHERE firebase_uid = $1", [UID])), 80);

  // Deleting the last take removes the mastery rows entirely.
  await removeExamResultEvidence(pool, UID, [strong]);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM topic_mastery WHERE firebase_uid = $1", [UID]), 0);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM skill_mastery WHERE firebase_uid = $1", [UID]), 0);
});

test("deleting a take undoes its misconception evidence", async () => {
  const sessionId = randomUUID();
  await recordExamResultEvidence(pool, UID, examRow(sessionId, {
    score: 45,
    misconceptions: [{
      topic: "Contract Law",
      description: "Consideration must always move from the promisee and nobody else may rely on the contract",
      correction: "Consideration must move from the promisee, but a deed or third-party-beneficiary rule can allow reliance."
    }]
  }));
  assert.equal(await scalar("SELECT count(*)::int AS c FROM misconceptions WHERE owner_uid = $1", [UID]), 1);

  await removeExamResultEvidence(pool, UID, [sessionId]);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM misconceptions WHERE owner_uid = $1", [UID]), 0);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM learner_misconceptions WHERE learner_uid = $1", [UID]), 0);
});

test("migration 031 is registered and purges only stale exam-focus facts", async () => {
  assert.ok(APPLY.includes("031_purge_stale_exam_derived.sql"));
  const sql = readFileSync(new URL("../migrations/031_purge_stale_exam_derived.sql", import.meta.url), "utf8");
  assert.match(sql, /DELETE FROM ai_learner_memory[\s\S]*key = 'exam_focus' AND value LIKE '%\(latest score %'/);
  assert.match(sql, /DELETE FROM review_items[\s\S]*source_event_id IS NULL/);
  assert.doesNotMatch(sql, /DELETE FROM (exams|topic_mastery|skill_mastery|learning_events)/);
});

async function startWorkspaceHarness(t) {
  const app = express();
  app.use(express.json({ limit: "4mb" }));
  const verifyToken = (req, res, next) => {
    req.user = { uid: UID, email: "cleanup@law.example", emailVerified: true, admin: false };
    next();
  };
  const env = { DATABASE_URL: "postgres://mock" };
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured: () => true }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  return async (path, { method = "GET", body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { Authorization: "Bearer token", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

test("workspace drafts older than 7 days are swept; attempted papers are protected", async (t) => {
  const call = await startWorkspaceHarness(t);
  const mkExam = async (status, ageDays) => {
    const id = `exm-${randomUUID().slice(0, 12)}`;
    await db.query(
      `INSERT INTO student_workspace.exams (id, owner_id, title, subject_id, status, duration_minutes, total_marks, pass_mark, created_at)
       VALUES ($1, $2, $3, 'contract-law', $4, 60, 100, 50, NOW() - ($5::int * interval '1 day'))`,
      [id, UID, `Paper ${randomUUID().slice(0, 6)}`, status, ageDays]
    );
    return id;
  };
  const staleDraft = await mkExam("draft", 9);
  const freshDraft = await mkExam("draft", 1);
  const attemptedOld = await mkExam("draft", 30);
  await db.query(
    "INSERT INTO student_workspace.exam_attempts (id, exam_id, student_id, status) VALUES ($1, $2, $3, 'submitted')",
    [`att-${randomUUID().slice(0, 12)}`, attemptedOld, UID]
  );

  const res = await call("/api/v1/workspace/exams");
  assert.equal(res.status, 200);

  assert.equal(await scalar("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [staleDraft]), 0, "stale unattempted draft swept");
  assert.equal(await scalar("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [freshDraft]), 1, "fresh draft kept");
  assert.equal(await scalar("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [attemptedOld]), 1, "attempted paper never swept");
});

test("deleting a workspace take clears the stale latest-score memory fact", async (t) => {
  const call = await startWorkspaceHarness(t);
  const examId = `exm-${randomUUID().slice(0, 12)}`;
  await db.query(
    "INSERT INTO student_workspace.exams (id, owner_id, title, subject_id, status, duration_minutes, total_marks, pass_mark) VALUES ($1, $2, 'Memory Paper', 'contract-law', 'ready', 60, 100, 50)",
    [examId, UID]
  );
  const attemptId = `att-${randomUUID().slice(0, 12)}`;
  await db.query(
    "INSERT INTO student_workspace.exam_attempts (id, exam_id, student_id, status) VALUES ($1, $2, $3, 'submitted')",
    [attemptId, examId, UID]
  );
  await db.query(
    "INSERT INTO ai_learner_memory (firebase_uid, key, value) VALUES ($1, 'exam_focus', $2)",
    [UID, "Contract Law (latest score 55%)"]
  );

  const res = await call(`/api/v1/workspace/exam-attempts/${attemptId}`, { method: "DELETE" });
  assert.equal(res.status, 204);
  assert.equal(await scalar("SELECT count(*)::int AS c FROM ai_learner_memory WHERE firebase_uid = $1 AND key = 'exam_focus'", [UID]), 0);
});
