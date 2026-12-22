// On the complete schema: which course passages the AI may use for whom, what
// a deleted chat leaves behind, and what counts towards file storage.
import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

import { runMigrations } from "../scripts/migrate.js";
import { createAiRouter } from "../src/routes/ai.js";
import { createExamResultsRouter } from "../src/routes/examResults.js";
import { createDraftFromAiMessage } from "../src/services/exams/draftFromMessage.js";
import { createStudio } from "../src/services/ai/studio.js";
import { storageBudgetBytes, storageUsedBytes } from "../src/services/storageBudget.js";

const UNN = "11111111-1111-4111-8111-111111111111";
const UNILAG = "22222222-2222-4222-8222-222222222222";
let db;
let pool;
before(async () => {
  db = new PGlite({ extensions: { vector } });
  const query = (text, values) => values?.length ? db.query(text, values) : db.exec(text).then(results => results.at(-1) || { rows: [] });
  pool = { query, connect: async () => ({ query, release() {} }) };
  const { log } = console;
  console.log = () => {};
  try { await runMigrations({ pool }); } finally { console.log = log; }
  await pool.query("INSERT INTO universities (id, name, slug) VALUES ($1, 'University of Nigeria', 'unn'), ($2, 'University of Lagos', 'unilag')", [UNN, UNILAG]);
  const { rows: [admin] } = await pool.query("INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('admin', 'admin@example.invalid', 'Admin') RETURNING id");
  for (const [title, university, scope] of [["Open notes", null, "platform"], ["UNN notes", UNN, "institution"], ["UNILAG notes", UNILAG, "institution"]]) {
    const { rows: [material] } = await pool.query(`INSERT INTO materials (title, material_type, university_id, access_scope, uploaded_by, approval_status, publication_status)
      VALUES ($1, 'lecture_note', $2, $3, $4, 'approved', 'published') RETURNING id`, [title, university, scope, admin.id]);
    const { rows: [version] } = await pool.query("INSERT INTO material_versions (material_id, version_number) VALUES ($1, 1) RETURNING id", [material.id]);
    await pool.query("INSERT INTO material_chunks (material_id, version_id, chunk_number, content) VALUES ($1, $2, 0, $3)", [material.id, version.id, `Estoppel prevents a party from going back on a promise. ${title}.`]);
  }
});
after(() => db.close());

async function passagesFor(uid) {
  let seen = "";
  const studio = createStudio({ db: pool, viewerUid: uid, verify: async () => [], loadInstructions: async () => ({}), env: { AI_API_KEY: "test" },
    generate: async request => { seen += JSON.stringify(request.messages); return { text: "Answer.", sources: [], provider: "victorious", model: "auto" }; } });
  const answer = await studio.run("chat", { text: "Explain estoppel and the promise", options: { webSearch: false } });
  return { titles: ["Open notes", "UNN notes", "UNILAG notes"].filter(title => seen.includes(title)), membersOnly: Boolean(answer.meta.members_only) };
}

test("the course library serves everyone until memberships are recorded, then members only", async () => {
  const everything = { titles: ["Open notes", "UNN notes", "UNILAG notes"], membersOnly: false };
  await db.exec("ALTER TABLE institution_memberships RENAME TO set_aside");
  assert.deepEqual(await passagesFor("ada"), everything, "a database without the membership table");
  await db.exec("ALTER TABLE set_aside RENAME TO institution_memberships");
  assert.deepEqual(await passagesFor("ada"), everything, "a table with no memberships");

  const { rows: [ada] } = await pool.query("INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('ada', 'ada@example.invalid', 'Ada') RETURNING id");
  await pool.query("INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('bola', 'bola@example.invalid', 'Bola')");
  await pool.query("INSERT INTO institution_memberships (user_id, university_id, membership_status) VALUES ($1, $2, 'active')", [ada.id, UNN]);
  assert.deepEqual((await passagesFor("ada")).titles, ["Open notes", "UNN notes"]);
  assert.deepEqual((await passagesFor("bola")).titles, ["Open notes", "UNILAG notes"], "UNILAG records no members yet, UNN does");
  assert.equal((await passagesFor("ada")).membersOnly, true, "an answer on members-only passages is not shared through the cache");
  await pool.query("UPDATE institution_memberships SET membership_status = 'graduated'");
  assert.deepEqual((await passagesFor("ada")).titles, everything.titles);
});

test("a chat that made an examination can be deleted; the examination and its result stay", async t => {
  const { rows: [chat] } = await pool.query("INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ('ada', 'chat', 'Paper') RETURNING id");
  const questions = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain principle ${number}.`, marks: number === 1 ? 24 : 23, guide: "Apply the law." }));
  const { rows: [message] } = await pool.query("INSERT INTO ai_messages (conversation_id, role, status, content, meta) VALUES ($1, 'assistant', 'done', 'Saved.', $2::jsonb) RETURNING id",
    [chat.id, JSON.stringify({ exam_hall: true, quiz: { title: "Contract", questions } })]);
  await createDraftFromAiMessage(pool, "ada", String(message.id));
  const { rows: [{ id: examId }] } = await pool.query("SELECT id FROM exams WHERE source_ai_message_id = $1", [message.id]);
  const { rows: [session] } = await pool.query(`INSERT INTO exam_sessions (exam_id, student_uid, status) VALUES ($1, 'ada', 'marked')
    ON CONFLICT (exam_id, student_uid) DO UPDATE SET status = 'marked' RETURNING id`, [examId]);
  await pool.query("INSERT INTO exam_submissions (exam_id, session_id, student_uid, receipt_code, answers_snapshot) VALUES ($1, $2, 'ada', 'RECEIPT1', '[]'::jsonb)", [examId, session.id]);
  await pool.query("INSERT INTO exam_results (exam_id, session_id, student_uid, status, score, total_marks, report) VALUES ($1, $2, 'ada', 'marked', 50, 70, 'Good work.')", [examId, session.id]);

  const verifyToken = (req, _res, next) => { req.user = { uid: "ada", email: "ada@example.invalid", emailVerified: true, admin: false }; next(); };
  const app = express().use(express.json());
  app.use("/ai", createAiRouter({ poolProvider: () => pool, verifyToken, env: {}, configured: () => true }));
  app.use("/results", createExamResultsRouter({ poolProvider: () => pool, env: { DATABASE_URL: "test" }, verifyToken }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  assert.equal((await fetch(`${base}/ai/conversations/${chat.id}`, { method: "DELETE" })).status, 204);
  const { rows: [exam] } = await pool.query("SELECT source_ai_message_id FROM exams WHERE id = $1", [examId]);
  assert.deepEqual(exam, { source_ai_message_id: null });
  const result = await (await fetch(`${base}/results/${session.id}`)).json();
  assert.equal(result.data.report_text, "Good work.");
});

test("before 018 the database refuses the delete; the student gets 409, never a 503", async t => {
  // The live database still has the older constraint (ON DELETE RESTRICT).
  await db.exec("ALTER TABLE exams DROP CONSTRAINT exams_source_ai_message_id_fkey");
  await db.exec("ALTER TABLE exams ADD CONSTRAINT exams_source_ai_message_id_fkey FOREIGN KEY (source_ai_message_id) REFERENCES ai_messages(id) ON DELETE RESTRICT");
  t.after(() => db.exec("ALTER TABLE exams DROP CONSTRAINT exams_source_ai_message_id_fkey")
    .then(() => db.exec("ALTER TABLE exams ADD CONSTRAINT exams_source_ai_message_id_fkey FOREIGN KEY (source_ai_message_id) REFERENCES ai_messages(id) ON DELETE SET NULL")));

  const { rows: [chat] } = await pool.query("INSERT INTO ai_conversations (firebase_uid, mode, title) VALUES ('ada', 'chat', 'Kept') RETURNING id");
  const questions = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain principle ${number}.`, marks: 14, guide: "Apply the law." }));
  const { rows: [message] } = await pool.query("INSERT INTO ai_messages (conversation_id, role, status, content, meta) VALUES ($1, 'assistant', 'done', 'Saved.', $2::jsonb) RETURNING id",
    [chat.id, JSON.stringify({ exam_hall: true, quiz: { title: "Tort", questions } })]);
  await createDraftFromAiMessage(pool, "ada", String(message.id));

  const verifyToken = (req, _res, next) => { req.user = { uid: "ada", email: "ada@example.invalid", emailVerified: true, admin: false }; next(); };
  const app = express().use(express.json());
  app.use("/ai", createAiRouter({ poolProvider: () => pool, verifyToken, env: {}, configured: () => true }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));

  const response = await fetch(`http://127.0.0.1:${server.address().port}/ai/conversations/${chat.id}`, { method: "DELETE" });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "CHAT_HAS_EXAM");
});

test("pages students upload in an examination count towards the storage limit", async () => {
  const { rows: [session] } = await pool.query("SELECT s.id, s.exam_id, q.id AS question_id FROM exam_sessions s JOIN exam_questions q ON q.exam_id = s.exam_id ORDER BY q.question_number LIMIT 1");
  const before = await storageUsedBytes(pool);
  await pool.query("INSERT INTO exam_uploads (exam_id, session_id, question_id, file_name, mime_type, size_bytes, sha256, data) VALUES ($1, $2, $3, 'page.jpg', 'image/jpeg', 5000, repeat('0', 64), '\\x00'::bytea)", [session.exam_id, session.id, session.question_id]);
  assert.equal(await storageUsedBytes(pool) - before, 5000);
  assert.equal(storageBudgetBytes({}), 350 * 1024 * 1024);
  assert.equal(storageBudgetBytes({ FILE_STORAGE_LIMIT_MB: "20" }), 20 * 1024 * 1024);
  assert.equal(await storageUsedBytes({ query: async () => ({ rows: [{ uploaded_files: false, site_images: false, exam_uploads: false }] }) }), 0, "nothing installed yet");
});
