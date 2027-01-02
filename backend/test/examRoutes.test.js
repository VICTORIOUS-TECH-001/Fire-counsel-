import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { PDFDocument } from "pdf-lib";
import { PGlite } from "@electric-sql/pglite";

import { adjudicateExamMark, createExamRouter, safeExamMarkingFailure } from "../src/routes/exams.js";
import { createExamResultsRouter } from "../src/routes/examResults.js";
import { runMigrations } from "../scripts/migrate.js";

const UID = "student-1";
const QUESTIONS = [1, 2, 3, 4, 5].map(number => ({ type: "essay", question: `Explain legal principle ${number} with authority and application.`, marks: number === 1 ? 24 : 23, guide: "Apply the governing Nigerian law." }));

async function fixture(t, currentUid = UID, currentEmail = `${currentUid}@example.test`, { applyMarkingMigration = true, includeResults = false, autoMarking = false, onMarkingRequest = () => {}, beforeQuery = () => {}, pdfRenderer, invitationEmailer } = {}) {
  let activeIdentity = { uid: currentUid, email: currentEmail };
  let activeClock = () => new Date();
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE ai_conversations (id uuid PRIMARY KEY, mode text, course_id uuid, firebase_uid text);
    CREATE TABLE ai_messages (id bigserial PRIMARY KEY, conversation_id uuid, role text, status text, content text, meta jsonb);
  `);
  await db.exec(await readFile(new URL("../migrations/007_examiner_hall.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../migrations/008_exam_upload_review.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../migrations/011_synchronized_exam_schedule.sql", import.meta.url), "utf8"));
  await db.exec(await readFile(new URL("../migrations/012_synchronized_exam_host_start.sql", import.meta.url), "utf8"));
  if (applyMarkingMigration) await db.exec(await readFile(new URL("../migrations/013_persistent_exam_marking_jobs.sql", import.meta.url), "utf8"));
  // Minimal student directory for candidate name search. Real deployments use
  // the full app_users/institution_memberships schema from the migrations.
  await db.exec(`
    CREATE TABLE IF NOT EXISTS app_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), firebase_uid text UNIQUE NOT NULL, email text UNIQUE NOT NULL, full_name text NOT NULL, username text, preferred_name text, account_status text NOT NULL DEFAULT 'active');
    CREATE TABLE IF NOT EXISTS universities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
    CREATE TABLE IF NOT EXISTS institution_memberships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, university_id uuid REFERENCES universities(id) ON DELETE SET NULL, joined_at timestamptz NOT NULL DEFAULT NOW());
  `);
  if (autoMarking) {
    await db.exec(`
      CREATE TABLE ai_settings (key text PRIMARY KEY, value jsonb NOT NULL);
      CREATE TABLE ai_user_limits (firebase_uid text PRIMARY KEY, premium boolean NOT NULL DEFAULT false, paused boolean NOT NULL DEFAULT false);
      CREATE TABLE ai_usage (
        id bigserial PRIMARY KEY, firebase_uid text NOT NULL, feature text NOT NULL,
        status text NOT NULL DEFAULT 'started', provider text, model text,
        created_at timestamptz NOT NULL DEFAULT NOW(), finished_at timestamptz
      );
    `);
    await db.query("INSERT INTO ai_user_limits (firebase_uid,premium) VALUES ($1,true)", [currentUid]);
  }
  const conversationId = "00000000-0000-4000-8000-000000000010";
  await db.query("INSERT INTO ai_conversations (id,mode,course_id,firebase_uid) VALUES ($1,'questions',NULL,$2)", [conversationId, UID]);
  await db.query("INSERT INTO ai_messages (conversation_id,role,status,content,meta) VALUES ($1,'assistant','done','## Practice paper',$2::jsonb)", [conversationId, JSON.stringify({ quiz: { title: "Contract law paper", questions: QUESTIONS }, course: { label: "Contract Law" } })]);
  // PGlite is one connection. Real clients never see each other's half-done
  // transaction, so here each borrowed client keeps the others waiting.
  let tail = Promise.resolve();
  const acquire = async () => {
    const previous = tail;
    let release;
    tail = new Promise(resolve => { release = resolve; });
    await previous;
    return release;
  };
  const run = async (sql, params = []) => { await beforeQuery(sql); return db.query(sql, params); };
  const poolProvider = () => ({
    query: async (sql, params) => { const release = await acquire(); try { return await run(sql, params); } finally { release(); } },
    connect: async () => ({ release: await acquire(), query: run })
  });
  const migrationPool = {
    connect: async () => ({
      query: (sql, params = []) => params.length
        ? db.query(sql, params)
        : db.exec(sql).then(results => results.at(-1) || { rows: [] }),
      release() {}
    })
  };
  const app = express();
  app.use(express.json({ limit: "26mb" }));
  const verifyToken = (req, _res, next) => { req.user = { ...activeIdentity, emailVerified: true, admin: false }; next(); };
  const examRouter = createExamRouter({
    poolProvider,
    configured: () => true,
    verifyToken,
    env: { DATABASE_URL: "test" },
    studioFactory: () => autoMarking
      ? { run: async (_mode, request) => { onMarkingRequest(request); return { content: "Score: 70 / 70\n\nThe saved answer applies the governing rule.", provider: "test-provider", model: "test-model", meta: {} }; } }
      : { run: async () => { throw new Error("AI marking disabled in route test"); } },
    ...(pdfRenderer ? { pdfRenderer } : {}),
    ...(invitationEmailer ? { invitationEmailer } : {}),
    scheduleMarking: autoMarking ? null : () => {},
    clock: () => activeClock()
  });
  app.use("/exams", examRouter);
  if (includeResults) app.use("/results", createExamResultsRouter({ poolProvider, env: { DATABASE_URL: "test" }, verifyToken }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(async () => { examRouter.onClose?.(); await new Promise(resolve => server.close(resolve)); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}/exams`;
  const resultsBase = `http://127.0.0.1:${server.address().port}/results`;
  const call = async (path, method = "GET", body) => {
    const response = await fetch(`${base}${path}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  const callResults = async path => {
    const response = await fetch(`${resultsBase}${path}`);
    return { status: response.status, body: await response.json() };
  };
  return {
    db, call, callResults, pool: migrationPool,
    raw: async path => fetch(`${base}${path}`),
    setIdentity: (uid, email = `${uid}@example.test`) => { activeIdentity = { uid, email }; },
    setClock: value => { activeClock = () => value; }
  };
}

test("uncertain uploaded handwriting withholds the score and requires human review", () => {
  const uncertain = adjudicateExamMark("**Score: 64 / 70**\n\nThe answer contains [unclear] handwriting in the key analysis.", 70, true);
  assert.equal(uncertain.status, "needs_review");
  assert.equal(uncertain.score, null);
  assert.match(uncertain.report, /Score withheld pending human review/);
  assert.equal(uncertain.reviewReason, "uncertain_scan_text");

  const unclear = adjudicateExamMark("**Score: 64 / 70**\n\nSome of the handwriting is not fully legible.", 70, true);
  assert.equal(unclear.status, "needs_review");
  assert.equal(unclear.score, null);

  const clear = adjudicateExamMark("**Score: 64 / 70**\n\nThe handwriting is legible.", 70, true);
  assert.equal(clear.status, "marked");
  assert.equal(clear.score, 64);
});

test("submitted scanned PDFs reach Victorious as page images and save a result", async t => {
  const markingRequests = [];
  const f = await fixture(t, UID, `${UID}@example.test`, {
    autoMarking: true,
    includeResults: true,
    onMarkingRequest: request => markingRequests.push(request)
  });
  const created = await f.call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const exam = created.body.data.exam;
  await f.call(`/${exam.id}/acknowledge`, "POST", {});
  await f.call(`/${exam.id}/host-start`, "POST", {});
  await f.call(`/${exam.id}/launch`, "POST", {});
  const questionIds = exam.questions.map(question => question.id);
  await f.call(`/${exam.id}/selection`, "PUT", { question_ids: questionIds.slice(0, 3) });
  await f.call(`/${exam.id}/answers/${questionIds[0]}`, "PUT", { answer_text: "The student answer is also saved as text." });
  f.setClock(new Date(Date.now() + 105 * 60_000)); // synchronized uploads open after minute 100

  const pdf = await PDFDocument.create();
  pdf.addPage([612, 792]); // empty page simulates a scanned/image-only script
  const scan = Buffer.from(await pdf.save()).toString("base64");
  const upload = await f.call(`/${exam.id}/uploads`, "POST", {
    file_name: "handwritten-script.pdf", mime_type: "application/pdf", question_id: questionIds[0], data: scan
  });
  assert.equal(upload.status, 201, JSON.stringify(upload.body));
  const submitted = await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(submitted.status, 202, JSON.stringify(submitted.body));

  let result;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    result = await f.db.query("SELECT status,score,result_data FROM exam_results WHERE session_id=$1", [exam.session.id]);
    if (["marked", "needs_review", "failed"].includes(result.rows[0]?.status)) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(result.rows[0]?.status, "marked", JSON.stringify(result.rows[0]));
  assert.equal(Number(result.rows[0].score), 70);
  assert.equal(markingRequests.length, 1);
  const [page] = markingRequests[0].attachments;
  assert.match(page.name, /handwritten-script\.pdf.*page 1/i);
  assert.equal(page.mimeType, "image/jpeg");
  assert.deepEqual([...Buffer.from(page.data, "base64").subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.match(markingRequests[0].text, /read the handwriting directly from those original page images/i);
  assert.equal(result.rows[0].result_data.visual_verification.status, "submitted_to_configured_ai");
  assert.equal(result.rows[0].result_data.visual_verification.rendered_pdf_pages, 1);
});

test("exam failure feedback distinguishes access, provider, timeout and schema causes without exposing upstream details", () => {
  assert.match(safeExamMarkingFailure({ code: "PREMIUM_REQUIRED" }), /Premium AI access/i);
  assert.match(safeExamMarkingFailure({ code: "LIMIT_REACHED" }), /daily AI allowance/i);
  assert.match(safeExamMarkingFailure({ code: "PROVIDER_AUTH", message: "secret provider response" }), /server key and model permissions/i);
  assert.doesNotMatch(safeExamMarkingFailure({ code: "PROVIDER_AUTH", message: "secret provider response" }), /secret provider response/i);
  assert.match(safeExamMarkingFailure({ code: "EXAM_MARKING_TIMEOUT" }), /timed out/i);
  assert.match(safeExamMarkingFailure({ code: "42703" }), /schema is out of date/i);
  assert.match(safeExamMarkingFailure({ code: "UNKNOWN" }), /submission is preserved/i);
});

test("automatic exam marking bypasses student Premium/pause/chat entitlements and records usage separately", async t => {
  const f = await fixture(t, UID, `${UID}@example.test`, { autoMarking: true, includeResults: true });
  await f.db.query("UPDATE ai_user_limits SET premium=false, paused=true WHERE firebase_uid=$1", [UID]);
  const created = await f.call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const exam = created.body.data.exam;
  await f.call(`/${exam.id}/acknowledge`, "POST", {});
  await f.call(`/${exam.id}/host-start`, "POST", {});
  await f.call(`/${exam.id}/launch`, "POST", {});
  const questionIds = exam.questions.map(question => question.id);
  await f.call(`/${exam.id}/selection`, "PUT", { question_ids: questionIds.slice(0, 3) });
  await f.call(`/${exam.id}/answers/${questionIds[0]}`, "PUT", { answer_text: "The submitted answer remains saved." });
  const submitted = await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(submitted.status, 202, JSON.stringify(submitted.body));

  let row;
  for (let attempt = 0; attempt < 150; attempt += 1) {
    row = await f.db.query("SELECT status,safe_error,result_data,provider,model FROM exam_results WHERE session_id=$1", [exam.session.id]);
    if (row.rows[0]?.status === "marked") break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.equal(row.rows[0]?.status, "marked", JSON.stringify(row.rows[0]));
  assert.equal(row.rows[0]?.provider, "test-provider");
  assert.equal(row.rows[0]?.model, "test-model");
  assert.equal(row.rows[0]?.safe_error, null);
  const usage = await f.db.query("SELECT feature,status,provider,model FROM ai_usage WHERE firebase_uid=$1", [UID]);
  assert.deepEqual(usage.rows, [{ feature: "extract", status: "completed", provider: "test-provider", model: "test-model" }]);
  const chatUsage = await f.db.query("SELECT count(*)::int AS count FROM ai_usage WHERE firebase_uid=$1 AND feature='chat'", [UID]);
  assert.equal(chatUsage.rows[0].count, 0, "exam marking does not consume the student's chat allowance");
  const resultApi = await f.callResults(`/${exam.session.id}`);
  assert.equal(resultApi.status, 200);
  assert.equal(resultApi.body.data.status, "marked");
  assert.equal(resultApi.body.data.provider, "test-provider");
  assert.equal(resultApi.body.data.model, "test-model");
});

test("schema errors return actionable migration guidance", async t => {
  const makeApp = (code) => {
    const app = express();
    app.use(express.json());
    const examRouter = createExamRouter({
      poolProvider: () => ({ query: async () => { const err = new Error("missing"); err.code = code; throw err; } }),
      configured: () => true,
      verifyToken: (req, _res, next) => { req.user = { uid: UID, email: `${UID}@example.test`, emailVerified: true, admin: false }; next(); },
      env: { DATABASE_URL: "test" }
    });
    app.use("/exams", examRouter);
    const server = app.listen(0, "127.0.0.1");
    return new Promise(resolve => server.once("listening", () => {
      t.after(() => new Promise(r => server.close(r)));
      resolve(`http://127.0.0.1:${server.address().port}/exams`);
    }));
  };

  const missingTableBase = await makeApp("42P01");
  const missingTable = await fetch(`${missingTableBase}/00000000-0000-4000-8000-000000000001`);
  const missingTableBody = await missingTable.json();
  assert.equal(missingTable.status, 503);
  assert.equal(missingTableBody.code, "EXAM_SCHEMA_NOT_READY");
  assert.match(missingTableBody.error, /tables are not installed/i);
  assert.match(missingTableBody.error, /db:migrate/i);

  const outdatedBase = await makeApp("42703");
  const outdated = await fetch(`${outdatedBase}/00000000-0000-4000-8000-000000000001`);
  const outdatedBody = await outdated.json();
  assert.equal(outdated.status, 503);
  assert.equal(outdatedBody.code, "EXAM_SCHEMA_OUTDATED");
  assert.match(outdatedBody.error, /schema is out of date/i);
  assert.match(outdatedBody.error, /008_exam_upload_review/i);
  assert.match(outdatedBody.error, /013_persistent_exam_marking_jobs/i);
});

test("a recorded but incomplete exam schema is repaired without losing the rolled-back submission", async t => {
  const f = await fixture(t, UID, `${UID}@example.test`, { applyMarkingMigration: false, includeResults: true, autoMarking: true });
  // Simulate a Neon database whose migration name was recorded before all of
  // 013's additive columns arrived. The runner must inspect the real schema.
  await f.db.query("INSERT INTO schema_migrations (name) VALUES ('013_persistent_exam_marking_jobs')");
  const created = await f.call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201);
  const exam = created.body.data.exam;
  await f.call(`/${exam.id}/acknowledge`, "POST", {});
  await f.call(`/${exam.id}/host-start`, "POST", {});
  await f.call(`/${exam.id}/launch`, "POST", {});
  const ids = exam.questions.map(question => question.id);
  await f.call(`/${exam.id}/selection`, "PUT", { question_ids: ids.slice(0, 3) });
  await f.call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "Saved before the schema repair." });

  const failed = await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(failed.status, 503);
  assert.equal(failed.body.code, "EXAM_SCHEMA_OUTDATED");
  const rolledBack = await f.db.query(`SELECT
    (SELECT COUNT(*)::int FROM exam_submissions WHERE session_id=$1) AS submissions,
    (SELECT COUNT(*)::int FROM exam_results WHERE session_id=$1) AS results,
    (SELECT status FROM exam_sessions WHERE id=$1) AS session_status`, [exam.session.id]);
  assert.deepEqual(rolledBack.rows[0], { submissions: 0, results: 0, session_status: "in_progress" });

  const repaired = await runMigrations({ pool: f.pool, files: ["013_persistent_exam_marking_jobs.sql"], expectedTables: [] });
  assert.deepEqual(repaired.repaired, ["013_persistent_exam_marking_jobs.sql"]);
  const submitted = await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(submitted.status, 202, JSON.stringify(submitted.body));
  assert.equal(submitted.body.data.attempt_id, exam.session.id);
  assert.equal(submitted.body.data.submission.session_id, exam.session.id);
  assert.match(submitted.body.data.submission.receipt_code, /^[A-F0-9]{16}$/);

  const duplicate = await f.call(`/${exam.id}/submit`, "POST", {});
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.data.duplicate, true);
  assert.equal(duplicate.body.data.attempt_id, exam.session.id);

  let marked;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    marked = await f.db.query("SELECT status,score,job_state,current_stage,attempt_count FROM exam_results WHERE session_id=$1", [exam.session.id]);
    if (marked.rows[0]?.status === "marked") break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(marked.rows[0]?.status, "marked", JSON.stringify(marked.rows[0]));
  assert.equal(Number(marked.rows[0].score), 70);
  assert.equal(marked.rows[0].job_state, "COMPLETED");
  assert.equal(marked.rows[0].attempt_count, 1);

  const list = await f.callResults("/?limit=20");
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.results[0].attempt_id, exam.session.id);
  const status = await f.callResults(`/${exam.session.id}/status`);
  assert.equal(status.status, 200, JSON.stringify(status.body));
  assert.equal(status.body.data.current_stage, "Report completed");
  assert.equal(status.body.data.job_state, "COMPLETED");
  const detail = await f.callResults(`/${exam.session.id}`);
  assert.equal(detail.status, 200, JSON.stringify(detail.body));
  assert.equal(detail.body.data.receipt_code, submitted.body.data.submission.receipt_code);
  assert.equal(detail.body.data.answers[0].answer_text, "Saved before the schema repair.");

  f.setIdentity("another-student");
  const outsider = await f.callResults(`/${exam.session.id}`);
  assert.equal(outsider.status, 404, "the repair must not weaken authenticated-student result access");
});

async function startedExam(f) {
  const exam = (await f.call("/from-ai-message", "POST", { message_id: "1" })).body.data.exam;
  for (const step of ["acknowledge", "host-start", "launch"]) assert.equal((await f.call(`/${exam.id}/${step}`, "POST", {})).status, 200, step);
  const ids = exam.questions.map(question => question.id).slice(0, 3);
  assert.equal((await f.call(`/${exam.id}/selection`, "PUT", { question_ids: ids })).status, 200);
  return { exam, ids };
}

test("pages uploaded at the same moment cannot pass the file limit or share a page number", async t => {
  const f = await fixture(t);
  const { exam, ids } = await startedExam(f);
  const data = Buffer.from("%PDF-1.4\nscan").toString("base64");
  const replies = await Promise.all(Array.from({ length: 9 }, (_, i) =>
    f.call(`/${exam.id}/uploads`, "POST", { file_name: `page-${i}.pdf`, mime_type: "application/pdf", question_id: ids[0], data })));
  assert.deepEqual(replies.map(reply => reply.status).sort(), [201, 201, 201, 201, 201, 201, 413, 413, 413]);
  const { rows } = await f.db.query("SELECT page_number FROM exam_uploads WHERE session_id=$1 ORDER BY page_number", [exam.session.id]);
  assert.deepEqual(rows.map(row => row.page_number), [1, 2, 3, 4, 5, 6]);
});

test("a report that could not be saved completely is not half-saved, and can be marked again", async t => {
  let failures = 1;
  const f = await fixture(t, UID, `${UID}@example.test`, { autoMarking: true, beforeQuery: sql => {
    if (failures && /UPDATE exam_sessions SET status='marked'/.test(sql)) { failures -= 1; throw Object.assign(new Error("connection lost"), { code: "08006" }); }
  } });
  const { exam, ids } = await startedExam(f);
  await f.call(`/${exam.id}/answers/${ids[0]}`, "PUT", { answer_text: "The saved answer." });
  assert.equal((await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true })).status, 202);
  const settled = async status => {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows: [row] } = await f.db.query("SELECT r.status, r.score, s.status AS session FROM exam_results r JOIN exam_sessions s ON s.id=r.session_id WHERE r.session_id=$1", [exam.session.id]);
      if (row.status === status) return { ...row, score: row.score && Number(row.score) };
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error(`never became ${status}`);
  };
  assert.deepEqual(await settled("failed"), { status: "failed", score: null, session: "marking" });
  assert.equal((await f.call(`/${exam.id}/retry-marking`, "POST", {})).status, 202);
  assert.deepEqual(await settled("marked"), { status: "marked", score: 70, session: "marked" });
});

test("scripts left 'marking' by an earlier half-saved report are finished on start", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const f = await fixture(t);
  const { exam } = await startedExam(f);
  assert.equal((await f.call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true })).status, 202);
  await f.db.query("UPDATE exam_results SET status='marked', score=50 WHERE session_id=$1", [exam.session.id]);
  t.mock.timers.tick(10_000);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const { rows } = await f.db.query("SELECT status FROM exam_sessions WHERE id=$1", [exam.session.id]);
    if (rows[0].status === "marked") return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail("the session still says marking");
});

test("server creates an owned exam from a completed Question Setter paper and enforces Q1 + two others", async t => {
  const { call, raw, db, setClock } = await fixture(t);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  assert.equal(created.status, 201);
  const exam = created.body.data.exam;
  assert.equal(exam.format.total_marks, 70);
  assert.equal(exam.questions.length, 5);
  assert.equal(exam.questions[0].marks, 24);
  assert.equal(exam.questions[1].marks, 23);
  assert.equal(exam.session.status, "instructions");

  assert.equal((await call(`/${exam.id}/acknowledge`, "POST", {})).status, 200);
  assert.equal((await call(`/${exam.id}/host-start`, "POST", {})).status, 200, "new exams wait for the host to start them");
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
  assert.equal((await call(`/${exam.id}/answers/${ids[1]}`, "PUT", { answer_text: "not selected" })).body.code, "QUESTION_NOT_SELECTED");
  // A handwritten page can be uploaded during the writing window itself.
  const scan = Buffer.from("%PDF-1.4\\nexam script scan").toString("base64");
  const uploaded = await call(`/${exam.id}/uploads`, "POST", { file_name: "script.pdf", mime_type: "application/pdf", question_id: ids[0], data: scan });
  assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
  // Uploads also stay open after writing locks at minute 100.
  setClock(new Date(Date.now() + 105 * 60_000));
  assert.equal(uploaded.body.data.upload.page_number, 1);
  const originalUpload = await db.query("SELECT data, mime_type FROM exam_uploads WHERE id=$1", [uploaded.body.data.upload.id]);
  assert.equal(originalUpload.rows[0].mime_type, "application/pdf");
  assert.equal(Buffer.from(originalUpload.rows[0].data).equals(Buffer.from(scan, "base64")), true, "the server retains the original scan bytes");
  const preview = await raw(`/${exam.id}/uploads/${uploaded.body.data.upload.id}/content`);
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
  assert.equal(Buffer.from(await preview.arrayBuffer()).equals(Buffer.from(scan, "base64")), true, "authenticated preview returns the unchanged original file");
  const secondPage = await call(`/${exam.id}/uploads`, "POST", { file_name: "script-page-2.pdf", mime_type: "application/pdf", question_id: ids[0], data: scan });
  assert.equal(secondPage.body.data.upload.page_number, 2);
  const reordered = await call(`/${exam.id}/uploads/order`, "PUT", { question_id: ids[0], upload_ids: [secondPage.body.data.upload.id, uploaded.body.data.upload.id] });
  assert.equal(reordered.status, 200);
  const pageOrder = await db.query("SELECT id,page_number FROM exam_uploads WHERE session_id=$1 AND question_id=$2 ORDER BY page_number", [exam.session.id, ids[0]]);
  assert.deepEqual(pageOrder.rows.map(row => [row.id, row.page_number]), [[secondPage.body.data.upload.id, 1], [uploaded.body.data.upload.id, 2]]);
  assert.equal((await call(`/${exam.id}/submit`, "POST", {})).body.code, "INCOMPLETE_ANSWERS");
  const submitted = await call(`/${exam.id}/submit`, "POST", { confirm_incomplete: true });
  assert.equal(submitted.status, 202);
  assert.match(submitted.body.data.submission.receipt_code, /^[A-F0-9]{16}$/);
  assert.equal((await call(`/${exam.id}/submit`, "POST", {})).body.data.duplicate, true);
  const snapshot = await db.query("SELECT answers_snapshot, upload_ids FROM exam_submissions WHERE session_id=$1", [exam.session.id]);
  assert.equal(snapshot.rows[0].answers_snapshot.length, 3);
  assert.equal(snapshot.rows[0].answers_snapshot[0].answer_text, "The student answer, saved on the server.");
  assert.deepEqual([...snapshot.rows[0].upload_ids].sort(), [uploaded.body.data.upload.id, secondPage.body.data.upload.id].sort());
});

test("the authenticated Exams API can materialize an explicit free-chat exam card, not ordinary chat", async t => {
  const { call, db } = await fixture(t);
  const chatId = "00000000-0000-4000-8000-000000000011";
  await db.query("INSERT INTO ai_conversations (id,mode,course_id,firebase_uid) VALUES ($1,'chat',NULL,$2)", [chatId, UID]);
  await db.query("INSERT INTO ai_messages (conversation_id,role,status,content,meta) VALUES ($1,'assistant','done','Your examination is ready.', $2::jsonb)", [chatId, JSON.stringify({
    exam_hall: true,
    quiz: { title: "Free-chat constitutional law paper", questions: QUESTIONS }
  })]);
  const created = await call("/from-ai-message", "POST", { message_id: "2" });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.exam.title, "Free-chat constitutional law paper");
  assert.equal(created.body.data.exam.questions.length, 5);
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
  const mismatch = await call("/invitations/accept", "POST", { token });
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.body.code, "INVITATION_EMAIL_MISMATCH");
  assert.match(mismatch.body.error, /c\*\*\*@example\.test/, "the invitee address is masked");
  assert.doesNotMatch(mismatch.body.error, /candidate@example\.test/);
  setIdentity("candidate-uid", "candidate@example.test");
  const accepted = await call("/invitations/accept", "POST", { token });
  assert.equal(accepted.status, 200);
  const read = await call(`/${examId}`);
  assert.equal(read.status, 200);
  assert.equal(read.body.data.exam.can_invite, false);
  assert.equal(read.body.data.exam.session.status, "instructions");
  assert.equal((await call("/invitations/accept", "POST", { token })).status, 200, "the accepting Firebase UID may safely resume its own session");
});

test("issued invitation links are emailed to each candidate, and a mail failure never fails the invites", async t => {
  const sent = [];
  const { call } = await fixture(t, UID, undefined, {
    invitationEmailer: async (args) => { sent.push(args); return { delivered: args.invitations.length }; }
  });
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const examId = created.body.data.exam.id;
  const issued = await call(`/${examId}/invitations`, "POST", { emails: ["candidate@example.test", "second@example.test"] });
  assert.equal(issued.status, 201);
  assert.equal(issued.body.data.invitations.length, 2);
  // Emailing is fire-and-forget like the phone push: wait for it to run.
  for (let i = 0; i < 50 && !sent.length; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(sent.length, 1, "the emailer ran once for the issued batch");
  assert.deepEqual(
    sent[0].invitations.map((item) => item.invitee_email).sort(),
    ["candidate@example.test", "second@example.test"]
  );
  assert.ok(sent[0].invitations.every((item) => /^.\/examiner\?invite=[A-Za-z0-9_-]{40,48}$/.test(item.invite_path)));
  assert.equal(sent[0].title, created.body.data.exam.title);
});

test("a throwing invitation emailer cannot fail or delay invitation creation", async t => {
  const { call } = await fixture(t, UID, undefined, {
    invitationEmailer: async () => { throw new Error("mail transport down"); }
  });
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const issued = await call(`/${created.body.data.exam.id}/invitations`, "POST", { emails: ["candidate@example.test"] });
  assert.equal(issued.status, 201);
  assert.equal(issued.body.data.invitations.length, 1);
});

async function seedStudents(db) {
  await db.exec(`
    INSERT INTO universities (id, name) VALUES ('00000000-0000-4000-8000-0000000000aa', 'University of Lagos');
    INSERT INTO app_users (firebase_uid, email, full_name, username, account_status) VALUES
      ('student-1', 'student-1@example.test', 'Exam Owner', 'owner', 'active'),
      ('candidate-uid', 'candidate@example.test', 'Adaeze Okafor', 'adaeze', 'active'),
      ('second-uid', 'second@example.test', 'Bola Adeyemi', 'bola', 'active'),
      ('suspended-uid', 'ada.suspended@example.test', 'Ada Suspended', 'ada2', 'suspended');
    INSERT INTO institution_memberships (user_id, university_id)
      SELECT id, '00000000-0000-4000-8000-0000000000aa' FROM app_users WHERE firebase_uid = 'candidate-uid';
  `);
}

test("candidate search finds students by name without exposing their emails", async t => {
  const { call, db } = await fixture(t);
  await seedStudents(db);
  const found = await call("/candidate-search?q=ADA");
  assert.equal(found.status, 200);
  assert.deepEqual(found.body.data.candidates.map(candidate => candidate.firebase_uid), ["candidate-uid"]);
  assert.equal(found.body.data.candidates[0].full_name, "Adaeze Okafor");
  assert.equal(found.body.data.candidates[0].institution_name, "University of Lagos");
  assert.doesNotMatch(JSON.stringify(found.body), /candidate@example\.test|ada\.suspended@example\.test/, "email addresses are never exposed to the searcher");
  assert.equal((await call("/candidate-search?q=a")).body.data.candidates.length, 0, "one letter is too little to search");
  assert.deepEqual((await call("/candidate-search?q=exam")).body.data.candidates, [], "your own account never appears in results");
  const byUsername = await call("/candidate-search?q=bola");
  assert.deepEqual(byUsername.body.data.candidates.map(candidate => candidate.full_name), ["Bola Adeyemi"]);
});

test("an invitation issued by searched student uid reaches that student's email and can be accepted", async t => {
  const emailed = [];
  const { call, db, setIdentity } = await fixture(t, UID, undefined, {
    invitationEmailer: async ({ invitations }) => { emailed.push(...invitations.map(item => item.invitee_email)); }
  });
  await seedStudents(db);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const examId = created.body.data.exam.id;
  const issued = await call(`/${examId}/invitations`, "POST", { student_uids: ["candidate-uid"] });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  assert.equal(issued.body.data.invitations[0].invitee_email, "candidate@example.test");
  for (let i = 0; i < 50 && !emailed.length; i++) await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(emailed, ["candidate@example.test"], "the link is emailed to the searched student's account address");
  const token = new URL(issued.body.data.invitations[0].invite_path, "http://local/").searchParams.get("invite");
  setIdentity("candidate-uid", "candidate@example.test");
  assert.equal((await call("/invitations/accept", "POST", { token })).status, 200);
});

test("unknown, suspended, self, or empty student selections cannot be invited", async t => {
  const { call, db } = await fixture(t);
  await seedStudents(db);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const examId = created.body.data.exam.id;
  const unknown = await call(`/${examId}/invitations`, "POST", { student_uids: ["nobody-uid"] });
  assert.deepEqual([unknown.status, unknown.body.code], [400, "STUDENT_NOT_FOUND"]);
  const suspended = await call(`/${examId}/invitations`, "POST", { student_uids: ["suspended-uid"] });
  assert.equal(suspended.body.code, "STUDENT_NOT_FOUND");
  const self = await call(`/${examId}/invitations`, "POST", { student_uids: [UID] });
  assert.deepEqual([self.status, self.body.code], [400, "INVITATION_SELF_NOT_ALLOWED"]);
  assert.equal((await call(`/${examId}/invitations`, "POST", {})).status, 400, "at least one candidate is required");
});

test("typed emails and searched students are combined once when they are the same person", async t => {
  const { call, db } = await fixture(t);
  await seedStudents(db);
  const created = await call("/from-ai-message", "POST", { message_id: "1" });
  const issued = await call(`/${created.body.data.exam.id}/invitations`, "POST", {
    emails: ["candidate@example.test"], student_uids: ["candidate-uid", "second-uid"]
  });
  assert.equal(issued.status, 201, JSON.stringify(issued.body));
  assert.deepEqual(
    issued.body.data.invitations.map(item => item.invitee_email).sort(),
    ["candidate@example.test", "second@example.test"]
  );
});

test("the server finalizes saved answers at deadline and rejects late answer writes", async t => {
  const { call, db, setClock } = await fixture(t);
  const exam = (await call("/from-ai-message", "POST", { message_id: "1" })).body.data.exam;
  await call(`/${exam.id}/acknowledge`, "POST", {});
  await call(`/${exam.id}/host-start`, "POST", {});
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
  assert.equal(automatic.body.data.attempt_id, exam.session.id);
  assert.equal(automatic.body.data.submission.session_id, exam.session.id);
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
