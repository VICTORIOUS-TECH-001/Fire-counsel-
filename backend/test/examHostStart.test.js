import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";

import { createExamRouter } from "../src/routes/exams.js";

const HOST = "host-1";
const STUDENT = "student-1";
// Anchored to real time: the route also uses SQL NOW() for the session deadline checks.
const START = new Date(Math.floor(Date.now() / 1000) * 1000);
const MIN = 60_000;
const QUESTIONS = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain legal principle ${number} with authority and application.`, marks: number === 1 ? 24 : 23, guide: "Apply the governing Nigerian law." }));

async function fixture(t) {
  let identity = { uid: HOST, email: `${HOST}@example.test` };
  let now = START;
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE ai_conversations (id uuid PRIMARY KEY, mode text, course_id uuid, firebase_uid text);
    CREATE TABLE ai_messages (id bigserial PRIMARY KEY, conversation_id uuid, role text, status text, content text, meta jsonb);
  `);
  for (const file of ["007_examiner_hall.sql", "008_exam_upload_review.sql", "011_synchronized_exam_schedule.sql", "012_synchronized_exam_host_start.sql"]) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  const conversationId = "00000000-0000-4000-8000-000000000010";
  await db.query("INSERT INTO ai_conversations (id,mode,course_id,firebase_uid) VALUES ($1,'questions',NULL,$2)", [conversationId, HOST]);
  await db.query("INSERT INTO ai_messages (conversation_id,role,status,content,meta) VALUES ($1,'assistant','done','## Practice paper',$2::jsonb)", [conversationId, JSON.stringify({ quiz: { title: "Contract law paper", questions: QUESTIONS }, course: { label: "Contract" } })]);
  const poolProvider = () => ({
    query: (sql, params = []) => db.query(sql, params),
    connect: async () => ({ query: (sql, params = []) => db.query(sql, params), release() {} })
  });
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  const examRouter = createExamRouter({
    poolProvider,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { ...identity, emailVerified: true, admin: false }; next(); },
    env: { DATABASE_URL: "test" },
    studioFactory: () => ({ run: async () => { throw new Error("AI marking disabled in route test"); } }),
    scheduleMarking: () => {},
    clock: () => now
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
    asUser: uid => { identity = { uid, email: `${uid}@example.test` }; },
    at: minutesAfterStart => { now = new Date(START.getTime() + minutesAfterStart * MIN); },
    reset: () => { now = START; identity = { uid: HOST, email: `${HOST}@example.test` }; }
  };
}

async function createAndAcknowledge(f) {
  const created = await f.call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const exam = created.body.data.exam;
  assert.equal((await f.call(`/${exam.id}/acknowledge`, "POST", {})).status, 200);
  return exam;
}

test("legacy exams are not synchronized: host start is refused and the per-student timer is unchanged", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);
  // Exams created before this change keep their own timer.
  await f.db.query("UPDATE exams SET synchronized = false WHERE id = $1", [exam.id]);
  const hostStart = await f.call(`/${exam.id}/host-start`, "POST", {});
  assert.equal(hostStart.status, 409);
  assert.equal(hostStart.body.code, "EXAM_NOT_SYNCHRONIZED");

  const launched = await f.call(`/${exam.id}/launch`, "POST", {});
  assert.equal(launched.status, 200, JSON.stringify(launched.body));
  const deadline = new Date(launched.body.data.exam.session.deadline_at).getTime();
  assert.ok(Math.abs(deadline - (Date.now() + 120 * MIN)) < 60_000, "legacy launch keeps its own format duration (7200 s here), not the synchronized schedule");
  assert.equal(launched.body.data.exam.synchronized, false);
  assert.equal(launched.body.data.exam.schedule, null);
});

test("only the host can opt in or start, and a second host start is refused without changing the schedule", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);

  f.asUser(STUDENT);
  const intruder = await f.call(`/${exam.id}/synchronize`, "POST", {});
  assert.notEqual(intruder.status, 200, "a non-host cannot switch the exam to synchronized");
  f.asUser(HOST);

  const enabled = await f.call(`/${exam.id}/synchronize`, "POST", {});
  assert.equal(enabled.status, 200, JSON.stringify(enabled.body));
  assert.equal(enabled.body.data.exam.synchronized, true);

  const started = await f.call(`/${exam.id}/host-start`, "POST", {});
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.data.schedule.writingEndsAt, new Date(START.getTime() + 100 * MIN).toISOString());
  assert.equal(started.body.data.schedule.closesAt, new Date(START.getTime() + 120 * MIN).toISOString());

  f.at(5);
  const again = await f.call(`/${exam.id}/host-start`, "POST", {});
  assert.equal(again.status, 409);
  assert.equal(again.body.code, "EXAM_ALREADY_STARTED");
  const row = (await f.db.query("SELECT host_started_at, closes_at FROM exams WHERE id=$1", [exam.id])).rows[0];
  assert.equal(new Date(row.host_started_at).getTime(), START.getTime(), "the first host start is authoritative");

  const audit = await f.db.query("SELECT action, actor_uid FROM exam_audit_log WHERE exam_id=$1 ORDER BY id", [exam.id]);
  // New exams are synchronized from creation, so only the host start is audited here.
  assert.deepEqual(audit.rows.map(r => r.action), ["HOST_STARTED_EXAM"]);
  assert.equal(audit.rows[0].actor_uid, HOST);
});

test("a 60-minute paper gives every participant a 50-minute writing window and a 10-minute upload window", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);
  await f.db.query(`UPDATE exams SET format_snapshot = jsonb_set(format_snapshot, '{duration_seconds}', '3600'::jsonb) WHERE id = $1`, [exam.id]);
  const started = await f.call(`/${exam.id}/host-start`, "POST", {});
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.data.schedule.writingEndsAt, new Date(START.getTime() + 50 * MIN).toISOString());
  assert.equal(started.body.data.schedule.closesAt, new Date(START.getTime() + 60 * MIN).toISOString());
  assert.equal(started.body.data.exam.format.duration_seconds, 3600);
  assert.equal(started.body.data.exam.schedule.phase, "writing");
  f.at(51);
  const refreshed = await f.call(`/${exam.id}`);
  assert.equal(refreshed.body.data.exam.schedule.phase, "upload", "the server derives the phase from the chosen total");
  const late = await f.call(`/${exam.id}/answers/${exam.questions[0].id}`, "PUT", { answer_text: "Too late." });
  assert.equal(late.body.code, "EXAM_WRITING_CLOSED");
  assert.match(late.body.error, /minute 50/);
  assert.match(late.body.error, /minute 60/);
});

test("launch waits for the host, late joiners share the server closing time, and writing stops at minute 100", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);
  await f.call(`/${exam.id}/synchronize`, "POST", {});

  const early = await f.call(`/${exam.id}/launch`, "POST", {});
  assert.equal(early.status, 409);
  assert.equal(early.body.code, "EXAM_NOT_STARTED");

  assert.equal((await f.call(`/${exam.id}/host-start`, "POST", {})).status, 200);
  f.at(30);
  const launched = await f.call(`/${exam.id}/launch`, "POST", {});
  assert.equal(launched.status, 200, JSON.stringify(launched.body));
  assert.equal(new Date(launched.body.data.exam.session.deadline_at).getTime(), START.getTime() + 120 * MIN, "late joiner ends at the exam closing time, not 120 minutes after the late launch");

  const ids = exam.questions.map(q => q.id);
  const sel = await f.call(`/${exam.id}/selection`, "PUT", { question_ids: [ids[0], ids[1], ids[2]] });
  assert.equal(sel.status, 200, JSON.stringify(sel.body));
  const saved = await f.call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "Written inside the window." });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));

  // Handwritten pages can be added during the writing window, not only after it.
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=";
  const earlyUpload = await f.call(`/${exam.id}/uploads`, "POST", { mime_type: "image/png", file_name: "a.png", question_id: ids[0], data: png });
  assert.equal(earlyUpload.status, 201, JSON.stringify(earlyUpload.body));
  assert.equal(earlyUpload.body.data.upload.page_number, 1);

  f.at(101);
  const late = await f.call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "After minute 100." });
  assert.equal(late.status, 409);
  assert.equal(late.body.code, "EXAM_WRITING_CLOSED");
});

test("uploads are accepted before and after minute 100 and stop when the session closes at minute 120", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);
  await f.call(`/${exam.id}/synchronize`, "POST", {});
  await f.call(`/${exam.id}/host-start`, "POST", {});
  f.at(1);
  await f.call(`/${exam.id}/launch`, "POST", {});
  const ids = exam.questions.map(q => q.id);
  const sel = await f.call(`/${exam.id}/selection`, "PUT", { question_ids: [ids[0], ids[1], ids[2]] });
  assert.equal(sel.status, 200, JSON.stringify(sel.body));

  f.at(105);
  // Invalid payload: the phase check passes and the request fails on file validation (400), not on the phase (409).
  const upload = await f.call(`/${exam.id}/uploads`, "POST", { mime_type: "text/plain", file_name: "a.txt", data: "" });
  assert.equal(upload.status, 400, JSON.stringify(upload.body));
  assert.equal(upload.body.code, "UPLOAD_INVALID");

  f.at(121);
  const closed = await f.call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "Too late." });
  assert.equal(closed.status, 409);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=";
  const lateUpload = await f.call(`/${exam.id}/uploads`, "POST", { mime_type: "image/png", file_name: "late.png", question_id: ids[0], data: png });
  assert.equal(lateUpload.status, 409, JSON.stringify(lateUpload.body));
  assert.equal(lateUpload.body.code, "EXAM_CLOSED");
});

test("the host reviews and edits the title and instructions before the start only; the paper stays fixed", async t => {
  const f = await fixture(t);
  const exam = await createAndAcknowledge(f);
  const questionsBefore = exam.questions.map(q => `${q.number}:${q.marks}:${q.text}`);

  const blankTitle = await f.call(`/${exam.id}/details`, "PUT", { title: " ", instructions: "" });
  assert.equal(blankTitle.status, 400);
  assert.equal(blankTitle.body.code, "VALIDATION_ERROR");

  f.asUser(STUDENT);
  const intruder = await f.call(`/${exam.id}/details`, "PUT", { title: "Changed by a student", instructions: "" });
  assert.notEqual(intruder.status, 200, "only the host can edit the examination");
  f.asUser(HOST);

  const saved = await f.call(`/${exam.id}/details`, "PUT", { title: "  Contract law mock  ", instructions: "Answer Question 1 first." });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  assert.equal(saved.body.data.exam.title, "Contract law mock");
  assert.equal(saved.body.data.exam.instructions, "Answer Question 1 first.");
  assert.deepEqual(saved.body.data.exam.questions.map(q => `${q.number}:${q.marks}:${q.text}`), questionsBefore, "the saved paper does not change");
  assert.equal(saved.body.data.exam.questions[0].answer_key, undefined, "answer keys are never returned");

  assert.equal((await f.call(`/${exam.id}/host-start`, "POST", {})).status, 200);
  const locked = await f.call(`/${exam.id}/details`, "PUT", { title: "Too late to change", instructions: "" });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.code, "EXAM_ALREADY_STARTED");
});
