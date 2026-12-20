// Student feedback reaches the administrator: one record per examination,
// ownership checked on the server, and admin-only triage.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";

import { createFeedbackRouter } from "../src/routes/feedback.js";

const EXAM = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

async function fixture(t) {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE exams (id uuid PRIMARY KEY, title text);
    CREATE TABLE exam_sessions (exam_id uuid REFERENCES exams(id), student_uid text);
  `);
  await db.exec(await readFile(new URL("../migrations/015_student_feedback.sql", import.meta.url), "utf8"));
  await db.query("INSERT INTO exams (id, title) VALUES ($1, 'Contract law paper'), ($2, 'Tort law paper')", [EXAM, OTHER]);
  await db.query("INSERT INTO exam_sessions (exam_id, student_uid) VALUES ($1, 'student')", [EXAM]);
  let identity = { uid: "student", email: "student@example.test", admin: false };
  const poolProvider = () => ({ query: (sql, params) => db.query(sql, params) });
  const app = express();
  app.use(express.json());
  app.use("/feedback", createFeedbackRouter({
    poolProvider,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { ...identity, emailVerified: true }; next(); }
  }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}/feedback`;
  const call = async (path, method = "GET", body) => {
    const response = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  return {
    db, call,
    asAdmin: () => { identity = { uid: "admin", email: "admin@example.test", admin: true }; },
    asStudent: () => { identity = { uid: "student", email: "student@example.test", admin: false }; }
  };
}

test("a student's examination feedback is saved once and read back", async t => {
  const f = await fixture(t);
  const first = await f.call("/", "POST", { exam_id: EXAM, source: "exam_result", rating: 4, comment: "The timer was clear, but the upload step needs a bigger hint." });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.data.feedback.rating, 4);
  assert.equal(first.body.data.feedback.status, "new");
  assert.equal(first.body.data.feedback.admin_note, undefined, "the student never receives the administrator's private note");
  const read = await f.call(`/?exam_id=${EXAM}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.data.feedback.comment, first.body.data.feedback.comment);

  const second = await f.call("/", "POST", { exam_id: EXAM, source: "exam_result", rating: 5, comment: "Better on the second look." });
  assert.equal(second.status, 201);
  const rows = await f.db.query("SELECT rating, comment FROM student_feedback WHERE firebase_uid = 'student'");
  assert.equal(rows.rows.length, 1, "one feedback row per student and examination");
  assert.equal(rows.rows[0].rating, 5);
  assert.equal(rows.rows[0].comment, "Better on the second look.");
});

test("feedback for a paper the student did not sit is refused", async t => {
  const f = await fixture(t);
  const response = await f.call("/", "POST", { exam_id: OTHER, rating: 3, comment: "Not my paper." });
  assert.equal(response.status, 404);
  assert.equal(response.body.code, "EXAM_NOT_FOUND");
  assert.equal(Number((await f.db.query("SELECT COUNT(*) AS n FROM student_feedback")).rows[0].n), 0);
});

test("only an administrator can list and triage feedback", async t => {
  const f = await fixture(t);
  await f.call("/", "POST", { exam_id: EXAM, rating: 2, comment: "I lost time finding the upload button." });
  const denied = await f.call("/admin");
  assert.equal(denied.status, 403);

  f.asAdmin();
  const list = await f.call("/admin");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.feedback.length, 1);
  assert.equal(list.body.data.feedback[0].exam_title, "Contract law paper");

  const updated = await f.call(`/admin/${list.body.data.feedback[0].id}`, "PUT", { status: "planned", admin_note: "Add a persistent upload shortcut above the editor." });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.feedback.status, "planned");
  assert.match(updated.body.data.feedback.admin_note, /upload shortcut/);
  const statusOnly = await f.call(`/admin/${list.body.data.feedback[0].id}`, "PUT", { status: "done" });
  assert.equal(statusOnly.body.data.feedback.status, "done");
  assert.match(statusOnly.body.data.feedback.admin_note, /upload shortcut/, "a status-only save keeps the private note");
  f.asStudent();
  const ownNote = await f.call(`/?exam_id=${EXAM}`);
  assert.equal(ownNote.body.data.feedback.status, "done");
  assert.equal(ownNote.body.data.feedback.admin_note, undefined, "the administrator's private note never reaches the student");
  f.asAdmin();
  const filtered = await f.call("/admin?status=new");
  assert.equal(filtered.body.data.feedback.length, 0, "triaged feedback leaves the new queue");
});
