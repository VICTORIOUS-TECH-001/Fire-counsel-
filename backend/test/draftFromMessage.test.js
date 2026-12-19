import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

import { createDraftFromAiMessage } from "../src/services/exams/draftFromMessage.js";

const UID = "student-draft";
const QUESTIONS = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain constitutional principle ${number} with authority.`, marks: number === 1 ? 24 : 23, guide: "Apply the governing Nigerian law." }));

async function database(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE ai_conversations (id uuid PRIMARY KEY, mode text, course_id uuid, firebase_uid text);
    CREATE TABLE ai_messages (id bigserial PRIMARY KEY, conversation_id uuid, role text, status text, content text, meta jsonb);
  `);
  for (const file of ["007_examiner_hall.sql", "008_exam_upload_review.sql", "011_synchronized_exam_schedule.sql", "012_synchronized_exam_host_start.sql"]) {
    await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  }
  const conversation = "00000000-0000-4000-8000-000000000042";
  await db.query("INSERT INTO ai_conversations (id, mode, course_id, firebase_uid) VALUES ($1, 'chat', NULL, $2)", [conversation, UID]);
  // The app passes a pool; this adapter gives PGlite the same connect()/query() shape.
  return {
    query: (sql, params = []) => db.query(sql, params),
    connect: async () => ({ query: (sql, params = []) => db.query(sql, params), release() {} })
  };
}

const paperRow = (id, meta) => ({ id, role: "assistant", status: "done", content: "", meta, mode: "questions", course_id: null });

test("a validated paper is saved as one synchronized draft, and saving it again returns the same exam", async t => {
  const db = await database(t);
  const meta = { exam_hall: true, quiz: { title: "Constitutional law supremacy", questions: QUESTIONS }, course: { id: null, label: "Constitutional Law" } };

  await db.query("INSERT INTO ai_messages (id, conversation_id, role, status, content, meta) VALUES (1, '00000000-0000-4000-8000-000000000042', 'assistant', 'done', '', $1::jsonb)", [JSON.stringify(meta)]);

  const first = await createDraftFromAiMessage(db, UID, "1", { row: paperRow(1, meta) });
  assert.equal(first.created, true);
  const exam = (await db.query("SELECT id, owner_uid, course_name, title, synchronized, source_ai_message_id FROM exams WHERE id = $1", [first.examId])).rows[0];
  assert.equal(exam.owner_uid, UID);
  assert.equal(exam.course_name, "Constitutional Law", "the named subject becomes the course label when the catalogue has no match");
  assert.equal(exam.synchronized, true, "new exams are synchronized");
  assert.equal(Number(exam.source_ai_message_id), 1);
  assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM exam_questions WHERE exam_id = $1", [first.examId])).rows[0].n), 5);

  const again = await createDraftFromAiMessage(db, UID, "1", { row: paperRow(1, meta) });
  assert.equal(again.created, false, "a second save does not create a second draft");
  assert.equal(again.examId, first.examId);
  assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM exams WHERE source_ai_message_id = '1'")).rows[0].n), 1);
});

test("a paper with the wrong number of questions is refused and no draft is created", async t => {
  const db = await database(t);
  const meta = { quiz: { title: "Short paper", questions: QUESTIONS.slice(0, 3) }, course: { label: "Torts" } };
  await assert.rejects(
    createDraftFromAiMessage(db, UID, "2", { row: paperRow(2, meta) }),
    error => error.code === "EXAM_PAPER_INVALID" && error.status === 422
  );
  assert.equal(Number((await db.query("SELECT COUNT(*) AS n FROM exams")).rows[0].n), 0);
});

test("a stored message owned by another student is not found", async t => {
  const db = await database(t);
  await assert.rejects(createDraftFromAiMessage(db, "someone-else", "1"), error => error.code === "AI_PAPER_NOT_FOUND" && error.status === 404);
});
