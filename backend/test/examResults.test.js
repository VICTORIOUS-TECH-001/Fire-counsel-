import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import test from "node:test";
import { createExamResultsRouter } from "../src/routes/examResults.js";

const SESSION = "00000000-0000-4000-8000-000000000011";
const UPLOAD = "00000000-0000-4000-8000-000000000012";
const OWNER = "student-1";
const reportRow = {
  result_id: "result-1", job_id: "job-1", job_state: "MARKING", current_stage: "Marking answers",
  attempt_count: 1, safe_error: null, exam_id: "exam-1", session_id: SESSION, student_uid: OWNER,
  score: null, total_marks: 70, status: "processing", report: "", result_data: {}, marked_at: null,
  provider: null, model: null, stage_updated_at: new Date().toISOString(), submitted_at: new Date().toISOString(),
  receipt_code: "receipt-1", started_at: null, deadline_at: null, exam_title: "Saved exam", course_name: "Constitutional Law",
  course_id: null, format_snapshot: {}, submission_id: "submission-1", answers_snapshot: []
};

async function fixture(t, { dbError = null } = {}) {
  const queries = [];
  const db = { async query(sql, params = []) {
    queries.push({ sql, params });
    if (dbError) throw Object.assign(new Error("synthetic database failure"), { code: dbError });
    if (/COUNT\(\*\)/i.test(sql)) return { rows: [{ total: 1, completed: 0, average_percentage: null, best_percentage: null, awaiting_review: 1 }], rowCount: 1 };
    if (/SELECT r\.job_id/i.test(sql) && /FROM exam_results r\s+JOIN exam_sessions/i.test(sql)) return { rows: [{ attempt_id: SESSION, exam_id: reportRow.exam_id, exam_title: reportRow.exam_title, course_name: reportRow.course_name, status: "processing", job_state: "MARKING", current_stage: "Marking answers", score: null, total_marks: 70, marked_at: null, submitted_at: reportRow.submitted_at }], rowCount: 1 };
    if (/FROM exam_results WHERE session_id/i.test(sql) && /SELECT status, job_id/i.test(sql)) return { rows: params[1] === OWNER ? [{ status: "processing", job_id: "job-1", job_state: "MARKING", current_stage: "Marking answers", attempt_count: 1, safe_error: null, score: null, total_marks: 70, report: "", marked_at: null, stage_updated_at: reportRow.stage_updated_at }] : [], rowCount: 1 };
    if (/SELECT r\.id AS result_id/i.test(sql)) return { rows: params[1] === OWNER ? [reportRow] : [], rowCount: params[1] === OWNER ? 1 : 0 };
    if (/FROM exam_results WHERE session_id/i.test(sql)) return { rows: params[1] === OWNER ? [reportRow] : [], rowCount: params[1] === OWNER ? 1 : 0 };
    if (/FROM exam_selections/i.test(sql)) return { rows: [{ question_id: "q-1", question_number: 1, question_content: "Question text", answer_text: "Submitted answer", max_marks: 24, marking_guide: "Saved guide" }], rowCount: 1 };
    if (/FROM exam_uploads u JOIN exam_results/i.test(sql)) return { rows: params[2] === OWNER ? [{ file_name: "page.png", mime_type: "image/png", data: Buffer.from("private-page") }] : [], rowCount: 1 };
    if (/FROM exam_uploads u WHERE/i.test(sql)) return { rows: [{ upload_id: UPLOAD, question_id: "q-1", page_number: 1, file_name: "page.png", mime_type: "image/png", size_bytes: 12, ocr_text: null, ocr_confidence: null, ocr_status: "not_processed" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } };
  const app = express();
  app.use("/results", createExamResultsRouter({ poolProvider: () => db, env: { DATABASE_URL: "test" }, verifyToken: (req, res, next) => {
    const token = req.headers.authorization?.replace(/^Bearer /, "");
    if (!token) return res.status(401).json({ error: "Sign in required." });
    req.user = { uid: token };
    next();
  } }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { base: `http://127.0.0.1:${server.address().port}/results`, queries };
}

test("results page API reads the session attempt ID, returns saved stage, answers and guides", async t => {
  const { base, queries } = await fixture(t);
  const response = await fetch(`${base}/${SESSION}`, { headers: { Authorization: `Bearer ${OWNER}` } });
  assert.equal(response.status, 200);
  const body = (await response.json()).data;
  assert.equal(body.attempt_id, SESSION);
  assert.equal(body.job_state, "MARKING");
  assert.equal(body.answers[0].marking_guide, "Saved guide");
  assert.ok(queries.some(q => /WHERE r\.session_id = \$1::uuid AND r\.student_uid = \$2/.test(q.sql) && q.params[0] === SESSION));
  const reportQuery = queries.find(q => /SELECT r\.id AS result_id/.test(q.sql));
  assert.match(reportQuery.sql, /sub\.receipt_code/);
  assert.doesNotMatch(reportQuery.sql, /\bs\.receipt_code/);
});

test("results status and list enforce authenticated student scope", async t => {
  const { base, queries } = await fixture(t);
  const list = await fetch(`${base}/?limit=20`, { headers: { Authorization: `Bearer ${OWNER}` } });
  assert.equal(list.status, 200);
  assert.equal((await list.json()).data.results[0].attempt_id, SESSION);
  assert.equal(queries.some(q => /WHERE r\.student_uid=\$1/.test(q.sql) && q.params[0] === OWNER), true);
  const status = await fetch(`${base}/${SESSION}/status`, { headers: { Authorization: `Bearer ${OWNER}` } });
  assert.equal((await status.json()).data.current_stage, "Marking answers");
  const outsider = await fetch(`${base}/${SESSION}`, { headers: { Authorization: "Bearer student-2" } });
  assert.equal(outsider.status, 404);
  const unauthenticated = await fetch(`${base}/${SESSION}`);
  assert.equal(unauthenticated.status, 401);
});

test("missing results schema returns safe migration guidance without exposing database details", async t => {
  const { base } = await fixture(t, { dbError: "42703" });
  const response = await fetch(`${base}/${SESSION}`, { headers: { Authorization: `Bearer ${OWNER}` } });
  assert.equal(response.status, 500);
  const body = await response.json();
  assert.equal(body.code, "EXAM_RESULTS_SCHEMA_OUTDATED");
  assert.match(body.error, /Your submission is saved/);
  assert.doesNotMatch(body.error, /synthetic|42703/);
});

test("original answer upload is streamed only for the owning student's attempt", async t => {
  const { base } = await fixture(t);
  const response = await fetch(`${base}/${SESSION}/uploads/${UPLOAD}`, { headers: { Authorization: `Bearer ${OWNER}` } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(await response.text(), "private-page");
  const outsider = await fetch(`${base}/${SESSION}/uploads/${UPLOAD}`, { headers: { Authorization: "Bearer student-2" } });
  assert.equal(outsider.status, 404);
});
