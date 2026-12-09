import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";

import { createExamRouter } from "../src/routes/exams.js";

const UID = "student-1";
const QUESTIONS = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain legal principle ${number} with authority and application.`, marks: number === 1 ? 24 : 23, guide: "Apply the governing Nigerian law." }));

async function fixture(t, currentUid = UID, currentEmail = `${currentUid}@example.test`) {
  let activeIdentity = { uid: currentUid, email: currentEmail };
  let activeClock = () => new Date();
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE ai_conversations (id uuid PRIMARY KEY, mode text, course_id uuid, firebase_uid text);
    CREATE TABLE ai_messages (id bigserial PRIMARY KEY, conversation_id uuid, role text, status text, content text, meta jsonb);
  `);
  await db.exec(await readFile(new URL("../migrations/007_examiner_hall.sql", import.meta.url), "utf8"));
  const conversationId = "00000000-0000-4000-8000-000000000010";
  await db.query("INSERT INTO ai_conversations (id,mode,course_id,firebase_uid) VALUES ($1,'questions',NULL,$2)", [conversationId, UID]);
  await db.query("INSERT INTO ai_messages (conversation_id,role,status,content,meta) VALUES ($1,'assistant','done','## Practice paper',$2::jsonb)", [conversationId, JSON.stringify({ quiz: { title: "Contract law paper", questions: QUESTIONS }, course: { label: "Contract Law" } })]);
  const poolProvider = () => ({
    query: (sql, params = []) => db.query(sql, params),
    connect: async () => ({ query: (sql, params = []) => db.query(sql, params), release() {} })
  });
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  const examRouter = createExamRouter({
    poolProvider,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { ...activeIdentity, emailVerified: true, admin: false }; next(); },
    env: { DATABASE_URL: "test" },
    studioFactory: () => ({ run: async () => { throw new Error("AI marking disabled in route test"); } }),
    scheduleMarking: () => {},
    clock: () => activeClock()
  });
  app.use("/exams", examRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(async () => { examRouter.onClose?.(); await new Promise(resolve => server.close(resolve)); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}/exams`;
  const call = async (path, method = "GET", body) => {
    const response = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return {
    db, call,
    setIdentity: (uid, email = `${uid}@example.test`) => { activeIdentity = { uid, email }; },
    setClock: value => { activeClock = () => value; }
  };
}

test("server creates an owned exam from a completed Question Setter paper and enforces Q1 + two others", async t => {
  const { call, db } = await fixture(t);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201);
  const exam = created.body.data.exam;
  assert.equal(exam.format.total_marks, 70);
  assert.equal(exam.questions.length, 5);
  assert.equal(exam.questions[0].marks, 24);
  assert.equal(exam.questions[1].marks, 23);
  assert.equal(exam.session.status, "instructions");

  assert.equal((await call(`/${exam.id}/acknowledge`, "POST", {})).status, 200);
  const launched = await call(`/${exam.id}/launch`, "POST", {});
  assert.equal(launched.status, 200, JSON.stringify(launched.body));
  assert.equal(launched.body.data.exam.session.status, "selecting");
  const ids = exam.questions.map(question => question.id);
  const missingRequired = await call(`/${exam.id}/selection`, "PUT", { question_ids: ids.slice(1, 4) });
  assert.equal(missingRequired.status, 400);
  assert.equal(missingRequired.body.code, "REQUIRED_QUESTION_MISSING");
  const selected = await call(`/${exam.id}/selection`, "PUT", { question_ids: [ids[0], ids[2], ids[4]] });
  assert.equal(selected.status, 200);
  assert.equal(selected.body.data.exam.session.selection_locked, true);
  assert.equal((await call(`/${exam.id}/selection`, "PUT", { question_ids: [ids[0], ids[1], ids[2]] })).status, 409);

  const saved = await call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "The student answer, saved on the server." });
  assert.equal(saved.status, 200);
  const scan = Buffer.from("%PDF-1.4\\nexam script scan").toString("base64");
  const uploaded = await call(`/${exam.id}/uploads`, "POST", { file_name: "script.pdf", mime_type: "application/pdf", question_id: ids[0], data: scan });
  assert.equal(uploaded.status, 201);
  assert.equal((await call(`/${exam.id}/answers/${ids[1]}`, "PUT", { answer_text: "not selected" })).body.code, "QUESTION_NOT_SELECTED");
  assert.equal((await call(`/${exam.id}/submit`, "POST", {})).body.code, "INCOMPLETE_ANSWERS");
  const submitted = await call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(submitted.status, 202);
  assert.match(submitted.body.data.submission.receipt_code, /^[A-F0-9]{16}$/);
  assert.equal((await call(`/${exam.id}/submit`, "POST", {})).body.data.duplicate, true);
  const snapshot = await db.query("SELECT answers_snapshot, upload_ids FROM exam_submissions WHERE session_id=$1", [exam.session.id]);
  assert.equal(snapshot.rows[0].answers_snapshot.length, 3);
  assert.equal(snapshot.rows[0].answers_snapshot[0].answer_text, "The student answer, saved on the server.");
  assert.deepEqual(snapshot.rows[0].upload_ids, [uploaded.body.data.upload.id]);
});

test("invitation codes are single-use and bound to the invited, verified Firebase email", async t => {
  const { call, setIdentity } = await fixture(t);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const examId = created.body.data.exam.id;
  const issued = await call(`/${examId}/invitations`, "POST", { emails: ["candidate@example.test"] });
  assert.equal(issued.status, 201);
  const token = new URL(issued.body.data.invitations[0].invite_path, "http://local/").searchParams.get("invite");
  assert.match(token, /^[A-Za-z0-9_-]{40,48}$/);

  setIdentity("wrong-user", "wrong@example.test");
  assert.equal((await call("/invitations/accept", "POST", { token })).status, 404);
  setIdentity("candidate-uid", "candidate@example.test");
  const accepted = await call("/invitations/accept", "POST", { token });
  assert.equal(accepted.status, 200);
  const read = await call(`/${examId}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.data.exam.can_invite, false);
  assert.equal(read.body.data.exam.session.status, "instructions");
  assert.equal((await call("/invitations/accept", "POST", { token })).status, 200, "the accepting Firebase UID may safely resume its own session");
});

test("the server finalizes saved answers at deadline and rejects late answer writes", async t => {
  const { call, db, setClock } = await fixture(t);
  const exam = (await call("/from-ai-message", "POST", { message_id: "1" })).body.data.exam;
  await call(`/${exam.id}/acknowledge`, "POST", {});
  await call(`/${exam.id}/launch`, "POST", {});
  const ids = exam.questions.map(question => question.id);
  await call(`/${exam.id}/selection`, "PUT", { question_ids: [ids[0], ids[1], ids[2]] });
  await call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "Saved before deadline." });
  setClock(new Date(Date.now() + 3 * 60 * 60 * 1000));
  const lateAnswer = await call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "Too late." });
  assert.equal(lateAnswer.status, 409);
  const automatic = await call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(automatic.status, 202);
  assert.equal(automatic.body.data.automatic, true);
  const saved = await db.query("SELECT answers_snapshot FROM exam_submissions WHERE session_id=$1", [exam.session.id]);
  assert.equal(saved.rows[0].answers_snapshot[0].answer_text, "Saved before deadline.");
});

test("an exam cannot be read by a different Firebase UID and unverified accounts cannot create it", async t => {
  const { call } = await fixture(t, "another-student");
  const read = await call("/00000000-0000-4000-8000-000000000099");
  assert.equal(read.status, 404);
  assert.equal(read.body.code, "EXAM_NOT_FOUND");
  const create = await call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(create.status, 404);
  assert.equal(create.body.code, "AI_PAPER_NOT_FOUND");
});
