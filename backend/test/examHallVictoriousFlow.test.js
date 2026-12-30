import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createExamRouter } from "../src/routes/exams.js";
import { createStudentWorkspaceRouter } from "../src/routes/studentWorkspace.js";
import { createUnifiedStudentRouter } from "../src/routes/unifiedStudent.js";

let db;
let pool;

before(async () => {
  db = new PGlite();
  await db.exec("CREATE DOMAIN vector AS text; CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());");
  const migDir = new URL("../migrations/", import.meta.url);
  for (const file of [
    "000_original_tables.sql",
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
    "026_unified_student_social_workspace.sql"
  ]) {
    const sql = readFileSync(new URL(file, migDir), "utf8").replace(/CREATE EXTENSION IF NOT EXISTS vector;/gi, "");
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO universities (name, slug, short_name, state, is_active)
    VALUES ('University of Lagos', 'unilag', 'UNILAG', 'Lagos', true);
  `);
  pool = {
    query: (text, values = []) => db.query(text, values),
    connect: async () => ({ query: (text, values = []) => db.query(text, values), release() {} })
  };
});

after(async () => { await db?.close(); });

function makeVictoriousFetchSpy() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const urlStr = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    calls.push({ url: urlStr, model: body.model, auth: init?.headers?.Authorization || init?.headers?.authorization });
    const content = JSON.stringify({
      title: "Nigerian Law of Contract Examination",
      instructions: "Answer all questions clearly with decided Nigerian authorities.",
      questions: [
        {
          questionType: "essay",
          questionText: "Critically evaluate the doctrine of consideration in Nigerian contract law with reference to Currie v Misa and Osman v Ralph Uwechia.",
          marks: 50,
          expectedOutcomes: ["Explain consideration", "Apply Nigerian judicial authorities"],
          sourceReferences: ["Currie v Misa", "Osman v Ralph Uwechia"],
          rubric: {
            modelAnswerOutline: "Consideration is some right, interest, profit or benefit given or suffered.",
            criteria: [
              { criterion: "Statement of legal rule", maxMarks: 20, expectedPoints: ["Currie v Misa definition"] },
              { criterion: "Application of Nigerian authorities", maxMarks: 30, expectedPoints: ["Osman v Ralph Uwechia"] }
            ]
          }
        },
        {
          questionType: "problem",
          questionText: "Ade offers to sell land to Bola for N5m; Bola pays N1m and Ade refuses to convey. Advise Bola.",
          marks: 50,
          expectedOutcomes: ["Analyze part performance and specific performance"],
          sourceReferences: ["Specific Relief Act"],
          rubric: {
            modelAnswerOutline: "Analyze enforceability, part performance, and equitable remedies.",
            criteria: [
              { criterion: "Issue spotting", maxMarks: 25, expectedPoints: ["Contract formation", "Equitable relief"] },
              { criterion: "Conclusion and advice", maxMarks: 25, expectedPoints: ["Remedy available"] }
            ]
          }
        }
      ]
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        id: "vic-resp-1",
        model: "victorious-law-v1",
        choices: [{ message: { role: "assistant", content } }]
      })
    };
  };
  return { calls, fetchImpl };
}

async function startApp(t, { fetchImpl }) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  const verifyToken = (req, res, next) => {
    const token = req.get("Authorization")?.replace("Bearer ", "");
    if (token !== "student-token") return res.status(401).json({ error: "Unauthorized" });
    req.user = { uid: "hall-student-1", email: "ada@law.example", name: "Ada Nwosu", emailVerified: true, admin: false };
    next();
  };
  const env = {
    DATABASE_URL: "postgres://mock",
    AI_API_KEY: "victorious-single-key",
    AI_BASE_URL: "https://new-engine.victorioustechaistudio.workers.dev/v1/chat/completions",
    AI_DEFAULT_MODEL: "auto",
    AI_LEARNER_MEMORY: "true"
  };
  const configured = () => true;

  app.use("/api/v1/exams", createExamRouter({
    env,
    poolProvider: () => pool,
    verifyToken,
    configured,
    fetchImpl,
    scheduleMarking: () => {}
  }));
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({
    env,
    poolProvider: () => pool,
    verifyToken,
    configured,
    fetchImpl
  }));
  app.use("/api/v1/student", createUnifiedStudentRouter({
    env,
    poolProvider: () => pool,
    verifyToken,
    configured
  }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));

  return async (path, { method = "GET", body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: {
        Authorization: "Bearer student-token",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
}

test("Student creates an exam in the built-in Exam Hall with Victorious AI doing all the work", async (t) => {
  const spy = makeVictoriousFetchSpy();
  const request = await startApp(t, { fetchImpl: spy.fetchImpl });

  const created = await request("/api/v1/exams/create-with-ai", {
    method: "POST",
    body: {
      courseName: "Nigerian Law of Contract",
      title: "Contract Law Mock Examination",
      topics: "Consideration, Offer and Acceptance",
      authorities: "Currie v Misa; Osman v Ralph Uwechia",
      questionCount: 2,
      questionType: "mixed",
      durationMinutes: 60,
      totalMarks: 100,
      synchronized: false
    }
  });

  assert.equal(created.status, 201);
  assert.equal(created.body.data.provider, "victorious");
  assert.ok(created.body.data.exam?.id, "Built-in Exam Hall exam ID is returned");
  assert.equal(created.body.data.exam.questions.length, 2);
  assert.equal(spy.calls.length, 1, "Victorious AI was called once to generate the examination");
  assert.match(spy.calls[0].url, /victorioustechaistudio\.workers\.dev\/v1\/chat\/completions/);
  assert.equal(spy.calls[0].auth, "Bearer victorious-single-key");

  // Saved exam appears in GET /api/v1/exams/mine and opens directly in examiner.html via GET /api/v1/exams/:id
  const mine = await request("/api/v1/exams/mine");
  assert.equal(mine.status, 200);
  assert.equal(mine.body.data.exams.length, 1);
  assert.equal(mine.body.data.exams[0].id, created.body.data.exam.id);

  const opened = await request(`/api/v1/exams/${created.body.data.exam.id}`);
  assert.equal(opened.status, 200);
  assert.equal(opened.body.data.exam.id, created.body.data.exam.id);
  assert.equal(opened.body.data.exam.questions.length, 2);

  // Unified Student Dashboard counts only examinations actually started (or
  // scheduled with friends): a freshly created, never-opened paper is not
  // exam history yet, so the dashboard still reads zero.
  const beforeStart = await request("/api/v1/student/dashboard");
  assert.equal(beforeStart.status, 200);
  assert.equal(beforeStart.body.data.examHallCount, 0);
  assert.equal(beforeStart.body.data.examHallExams.length, 0);

  await request(`/api/v1/exams/${created.body.data.exam.id}/acknowledge`, { method: "POST", body: {} });
  const launched = await request(`/api/v1/exams/${created.body.data.exam.id}/launch`, { method: "POST", body: {} });
  assert.equal(launched.status, 200, JSON.stringify(launched.body));

  const dash = await request("/api/v1/student/dashboard");
  assert.equal(dash.status, 200);
  assert.equal(dash.body.data.examHallCount, 1);
  assert.equal(dash.body.data.examHallExams[0].id, created.body.data.exam.id);
  assert.equal(dash.body.data.aiProvider, "victorious");
});

test("Student Workspace exam bridges directly into the built-in Exam Hall via Victorious AI", async (t) => {
  const spy = makeVictoriousFetchSpy();
  const request = await startApp(t, { fetchImpl: spy.fetchImpl });

  // Create a workspace exam without questions yet
  const wsCreated = await request("/api/v1/workspace/exams", {
    method: "POST",
    body: {
      title: "Constitutional Law Practice",
      customCourseName: "Constitutional Law",
      customTopics: "Fundamental Rights, Section 33",
      customStudyNotes: "Discuss right to life under the 1999 Constitution.",
      durationMinutes: 45,
      totalMarks: 100,
      selections: []
    }
  });
  assert.equal(wsCreated.status, 201);
  const wsExamId = wsCreated.body.data.id;

  // Open it in the built-in Exam Hall -> Victorious AI generates questions and syncs into public.exams
  const openedHall = await request(`/api/v1/workspace/exams/${encodeURIComponent(wsExamId)}/open-hall`, {
    method: "POST",
    body: {}
  });
  assert.equal(openedHall.status, 201);
  assert.equal(openedHall.body.data.provider, "victorious");
  assert.ok(openedHall.body.data.hallExamId);
  assert.equal(openedHall.body.data.hallUrl, `/examiner.html?exam_id=${openedHall.body.data.hallExamId}&from=student`);
  assert.equal(spy.calls.length, 1, "Victorious AI generated questions when bridging to Exam Hall");

  // Opening the resulting built-in Exam Hall exam directly succeeds and contains the generated questions
  const hallExam = await request(`/api/v1/exams/${openedHall.body.data.hallExamId}`);
  assert.equal(hallExam.status, 200);
  assert.equal(hallExam.body.data.exam.questions.length, 2);

  // Re-opening the same workspace exam reuses the existing hallExamId without duplicating
  const reopened = await request(`/api/v1/workspace/exams/${encodeURIComponent(wsExamId)}/open-hall`, {
    method: "POST",
    body: {}
  });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.body.data.hallExamId, openedHall.body.data.hallExamId);
  assert.equal(reopened.body.data.created, false);
  assert.equal(spy.calls.length, 1, "Re-opening reuses existing Exam Hall record without redundant AI call");
});
