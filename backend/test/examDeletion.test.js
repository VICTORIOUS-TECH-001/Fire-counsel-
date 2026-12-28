// Exam deletion & zero-reset behavior.
// Owners can delete an examination, any student can delete their own take,
// and either Exam Hall or Workspace history can be cleared at any time.
// Migration 030 proves the one-time reset to zero (and that a manual re-run
// is a no-op thanks to its schema_migrations marker).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createExamRouter } from "../src/routes/exams.js";
import { createExamResultsRouter } from "../src/routes/examResults.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { APPLY } from "../scripts/migrate.js";

let db;
let pool;
let examRouter;

const USERS = {
  "student-1": { uid: "student-1", email: "ada@law.example", emailVerified: true, admin: false },
  "student-2": { uid: "student-2", email: "tunde@law.example", emailVerified: true, admin: false },
  "student-3": { uid: "student-3", email: "chi@law.example", emailVerified: true, admin: false }
};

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
      query: (text, values = []) => paramsQuery(text, values),
      release() {}
    })
  };
  async function paramsQuery(text, values) {
    return db.query(text, values);
  }
});

after(async () => {
  examRouter?.onClose?.();
  await db?.close();
});

beforeEach(async () => {
  await db.query("DELETE FROM exams");
  await db.query("DELETE FROM student_workspace.exams");
});

async function startHarness(t) {
  const app = express();
  app.use(express.json({ limit: "4mb" }));
  const verifyToken = (req, res, next) => {
    const key = req.get("Authorization")?.replace("Bearer ", "");
    if (!USERS[key]) return res.status(401).json({ error: "Unauthorized" });
    req.user = USERS[key];
    next();
  };
  const env = { DATABASE_URL: "postgres://mock" };
  const configured = () => true;
  examRouter = createExamRouter({ env, poolProvider: () => pool, verifyToken, configured });
  app.use("/api/v1/exams", examRouter);
  app.use("/api/v1/exam-results", createExamResultsRouter({ env, poolProvider: () => pool, verifyToken, configured }));
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, poolProvider: () => pool, verifyToken, configured }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;

  return async (path, { method = "GET", user = "student-1", body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(user ? { Authorization: `Bearer ${user}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

async function seedHallExam(owner, title = "Contract Law Examination") {
  const { rows } = await db.query(
    `INSERT INTO exams (owner_uid, course_name, institution, title, examination_type, format_key, format_snapshot, instructions)
     VALUES ($1, 'Contract Law', 'University of Nigeria, Nsukka', $2, 'Theory', 'unn', '{}'::jsonb, 'Answer all questions.')
     RETURNING id`,
    [owner, title]
  );
  const examId = rows[0].id;
  await db.query(
    "INSERT INTO exam_questions (exam_id, question_number, content, marks) VALUES ($1, 1, 'Explain consideration.', 24)",
    [examId]
  );
  return examId;
}

async function seedSession(examId, uid, { started = false } = {}) {
  const { rows } = await db.query(
    `INSERT INTO exam_sessions (exam_id, student_uid, status, started_at)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [examId, uid, started ? "in_progress" : "instructions", started ? new Date().toISOString() : null]
  );
  return rows[0].id;
}

async function seedResult(examId, sessionId, uid) {
  await db.query(
    `INSERT INTO exam_results (exam_id, session_id, student_uid, total_marks, status, score)
     VALUES ($1, $2, $3, 70, 'marked', 60)`,
    [examId, sessionId, uid]
  );
}

async function countRows(sql, params = []) {
  const { rows } = await db.query(sql, params);
  return Number(rows[0].c);
}

let wsSeq = 0;
async function seedWorkspaceExam(owner, { status = "open", title = "Workspace Examination" } = {}) {
  wsSeq += 1;
  const id = `exam-test-${wsSeq}-${Date.now()}`;
  await db.query(
    `INSERT INTO student_workspace.exams (id, owner_id, title, subject_id, status, duration_minutes, total_marks, pass_mark)
     VALUES ($1, $2, $3, 'contract-law', $4, 60, 100, 50)`,
    [id, owner, title, status]
  );
  return id;
}

async function seedWorkspaceAttempt(examId, studentId, status = "results_ready") {
  wsSeq += 1;
  const id = `att-test-${wsSeq}-${Date.now()}`;
  await db.query(
    `INSERT INTO student_workspace.exam_attempts (id, exam_id, student_id, status, total_awarded_marks, percentage)
     VALUES ($1, $2, $3, $4, 60, 60)`,
    [id, examId, studentId, status]
  );
  return id;
}

test("host can delete their own Exam Hall examination with every take on it", async (t) => {
  const call = await startHarness(t);
  const examId = await seedHallExam("student-1");
  const hostSession = await seedSession(examId, "student-1", { started: true });
  await seedResult(examId, hostSession, "student-1");
  const guestSession = await seedSession(examId, "student-2", { started: true });
  await seedResult(examId, guestSession, "student-2");

  const res = await call(`/api/v1/exams/${examId}`, { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.deleted, "exam");
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [examId]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_sessions WHERE exam_id = $1", [examId]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_results WHERE exam_id = $1", [examId]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_questions WHERE exam_id = $1", [examId]), 0);
});

test("invited candidate deleting an exam removes only their own take", async (t) => {
  const call = await startHarness(t);
  const examId = await seedHallExam("student-2");
  const hostSession = await seedSession(examId, "student-2", { started: true });
  const mySession = await seedSession(examId, "student-1", { started: true });
  await seedResult(examId, mySession, "student-1");

  const res = await call(`/api/v1/exams/${examId}`, { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.deleted, "take");
  assert.equal(res.body.data.session_id, mySession);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [examId]), 1);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_sessions WHERE id = $1", [mySession]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_sessions WHERE id = $1", [hostSession]), 1);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_results WHERE session_id = $1", [mySession]), 0);
});

test("a student with no place on an examination cannot delete it", async (t) => {
  const call = await startHarness(t);
  const examId = await seedHallExam("student-2");
  await seedSession(examId, "student-2");

  const res = await call(`/api/v1/exams/${examId}`, { method: "DELETE", user: "student-3" });
  assert.equal(res.status, 404, JSON.stringify(res.body));
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [examId]), 1);
});

test("clearing Exam Hall history removes owned exams and takes on other people's exams only", async (t) => {
  const call = await startHarness(t);
  const mine = await seedHallExam("student-1", "My Own Paper");
  await seedSession(mine, "student-1", { started: true });
  const theirs = await seedHallExam("student-2", "Shared Paper");
  await seedSession(theirs, "student-2", { started: true });
  const myTake = await seedSession(theirs, "student-1", { started: true });
  await seedResult(theirs, myTake, "student-1");
  const untouched = await seedHallExam("student-3", "Someone Else Entirely");
  await seedSession(untouched, "student-3");

  const res = await call("/api/v1/exams/mine/history", { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.deleted_exams, 1);
  assert.equal(res.body.data.deleted_takes, 1);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [mine]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [theirs]), 1);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_sessions WHERE exam_id = $1 AND student_uid = 'student-1'", [theirs]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [untouched]), 1);
});

test("/mine reports host ownership and whether writing actually started", async (t) => {
  const call = await startHarness(t);
  const examId = await seedHallExam("student-1");
  await seedSession(examId, "student-1");

  const beforeStart = await call("/api/v1/exams/mine", { user: "student-1" });
  assert.equal(beforeStart.status, 200);
  const row = beforeStart.body.data.exams.find((e) => e.id === examId);
  assert.equal(row.is_host, true);
  assert.equal(row.started, false);

  await db.query("UPDATE exam_sessions SET started_at = now(), status = 'in_progress' WHERE exam_id = $1", [examId]);
  const afterStart = await call("/api/v1/exams/mine", { user: "student-1" });
  assert.equal(afterStart.body.data.exams.find((e) => e.id === examId).started, true);
});

test("Results Centre delete removes one take but keeps the shared paper", async (t) => {
  const call = await startHarness(t);
  const examId = await seedHallExam("student-2");
  await seedSession(examId, "student-2", { started: true });
  const mySession = await seedSession(examId, "student-1", { started: true });
  await seedResult(examId, mySession, "student-1");

  const outsider = await call(`/api/v1/exam-results/${mySession}`, { method: "DELETE", user: "student-3" });
  assert.equal(outsider.status, 404, JSON.stringify(outsider.body));

  const res = await call(`/api/v1/exam-results/${mySession}`, { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.deleted, true);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_sessions WHERE id = $1", [mySession]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exam_results WHERE session_id = $1", [mySession]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM exams WHERE id = $1", [examId]), 1);
});

test("workspace exam delete removes the exam and its takes; strangers get 404", async (t) => {
  const call = await startHarness(t);
  const examId = await seedWorkspaceExam("student-1");
  const attemptId = await seedWorkspaceAttempt(examId, "student-1");

  const stranger = await call(`/api/v1/workspace/exams/${examId}`, { method: "DELETE", user: "student-2" });
  assert.equal(stranger.status, 404, JSON.stringify(stranger.body));

  const res = await call(`/api/v1/workspace/exams/${examId}`, { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [examId]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exam_attempts WHERE id = $1", [attemptId]), 0);
});

test("workspace take delete keeps the examination paper", async (t) => {
  const call = await startHarness(t);
  const examId = await seedWorkspaceExam("student-1");
  const attemptId = await seedWorkspaceAttempt(examId, "student-1");

  const res = await call(`/api/v1/workspace/exam-attempts/${attemptId}`, { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 204, JSON.stringify(res.body));
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exam_attempts WHERE id = $1", [attemptId]), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [examId]), 1);

  const again = await call(`/api/v1/workspace/exam-attempts/${attemptId}`, { method: "DELETE", user: "student-1" });
  assert.equal(again.status, 404);
});

test("clearing workspace history removes only the caller's examinations", async (t) => {
  const call = await startHarness(t);
  const mineA = await seedWorkspaceExam("student-1", { title: "Mine A" });
  await seedWorkspaceAttempt(mineA, "student-1");
  const mineB = await seedWorkspaceExam("student-1", { status: "draft", title: "Mine Draft" });
  const theirs = await seedWorkspaceExam("student-2", { title: "Theirs" });

  const res = await call("/api/v1/workspace/exams/history", { method: "DELETE", user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.deleted_exams, 2);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exams WHERE owner_id = 'student-1'"), 0);
  assert.equal(await countRows("SELECT count(*)::int AS c FROM student_workspace.exams WHERE id = $1", [theirs]), 1);
  assert.ok(mineB);
});

test("workspace exam list hides never-started wizard drafts", async (t) => {
  const call = await startHarness(t);
  const draftId = await seedWorkspaceExam("student-1", { status: "draft", title: "Abandoned Wizard Draft" });
  const awaitingId = await seedWorkspaceExam("student-1", { status: "awaiting_approval", title: "Never Approved" });
  const openId = await seedWorkspaceExam("student-1", { status: "open", title: "Real Open Exam" });
  const startedDraftId = await seedWorkspaceExam("student-1", { status: "draft", title: "Started Draft" });
  await seedWorkspaceAttempt(startedDraftId, "student-1", "in_progress");

  const res = await call("/api/v1/workspace/exams", { user: "student-1" });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const ids = res.body.data.exams.map((e) => e.id);
  assert.ok(!ids.includes(draftId), "unstarted draft is hidden");
  assert.ok(!ids.includes(awaitingId), "unapproved paper with no attempt is hidden");
  assert.ok(ids.includes(openId), "open examination is listed");
  assert.ok(ids.includes(startedDraftId), "a draft the student actually started stays listed");
});

test("migration 030 zeroes dummy exams once and a manual re-run is a no-op", async () => {
  assert.ok(APPLY.includes("030_zero_dummy_exams.sql"), "migration runner applies 030");
  const mdb = new PGlite();
  try {
    await mdb.exec(`
      CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE exams (id int PRIMARY KEY);
      CREATE SCHEMA student_workspace;
      CREATE TABLE student_workspace.exams (id text PRIMARY KEY);
      CREATE TABLE learning_events (id int PRIMARY KEY, event_type text NOT NULL);
      CREATE TABLE topic_mastery (id int PRIMARY KEY);
      CREATE TABLE skill_mastery (id int PRIMARY KEY);
      CREATE TABLE exam_formats (format_key text PRIMARY KEY);
      INSERT INTO exam_formats VALUES ('unn'), ('default');
      INSERT INTO exams VALUES (1), (2);
      INSERT INTO student_workspace.exams VALUES ('exam-1');
      INSERT INTO learning_events VALUES (1, 'exam'), (2, 'flashcard');
      INSERT INTO topic_mastery VALUES (1);
      INSERT INTO skill_mastery VALUES (1);
    `);
    const sql = readFileSync(new URL("../migrations/030_zero_dummy_exams.sql", import.meta.url), "utf8");
    await mdb.exec(sql);
    const counts = async (q) => Number((await mdb.query(q)).rows[0].c);
    assert.equal(await counts("SELECT count(*)::int AS c FROM exams"), 0);
    assert.equal(await counts("SELECT count(*)::int AS c FROM student_workspace.exams"), 0);
    assert.equal(await counts("SELECT count(*)::int AS c FROM learning_events WHERE event_type = 'exam'"), 0);
    assert.equal(await counts("SELECT count(*)::int AS c FROM learning_events WHERE event_type = 'flashcard'"), 1, "non-exam learning evidence survives");
    assert.equal(await counts("SELECT count(*)::int AS c FROM topic_mastery"), 0);
    assert.equal(await counts("SELECT count(*)::int AS c FROM skill_mastery"), 0);
    assert.equal(await counts("SELECT count(*)::int AS c FROM exam_formats"), 2, "reference formats are preserved");

    await mdb.query("INSERT INTO exams VALUES (3)");
    await mdb.exec(sql);
    assert.equal(await counts("SELECT count(*)::int AS c FROM exams"), 1, "re-running 030 after the reset must not wipe new exams");
  } finally {
    await mdb.close();
  }
});
