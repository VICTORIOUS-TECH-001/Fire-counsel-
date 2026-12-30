import express from "express";
import { getPool } from "../config/database.js";
import { recordExamResultEvidence, removeExamResultEvidence } from "../services/learning/events.js";
import { FEEDBACK_HELD_SQL, FEEDBACK_HELD_TEXT, heldResultData } from "../services/exams/feedbackRelease.js";

function httpError(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function sendError(res, error) {
  const sqlCode = error?.code;
  const status = Number(error?.status) || (sqlCode === "22P02" ? 400 : 500);
  if (status >= 500) console.error("Exam results request failed:", sqlCode || error?.name || "unknown");
  const schemaMessage = sqlCode === "42P01"
    ? "The results database is missing required tables. Your submission is saved; ask the administrator to apply the pending Neon migrations."
    : sqlCode === "42703"
      ? "The results database is missing required columns. Your submission is saved; ask the administrator to apply the pending Neon migrations."
      : "Could not load examination results.";
  const code = sqlCode === "42P01" || sqlCode === "42703" ? "EXAM_RESULTS_SCHEMA_OUTDATED" : error?.code || "SERVER_ERROR";
  return res.status(status).json({ error: status >= 500 ? schemaMessage : error.message, code });
}

export function createExamResultsRouter({ poolProvider = getPool, verifyToken = () => {}, env = process.env, configured = () => Boolean(env.DATABASE_URL) } = {}) {
  const router = express.Router();
  router.use(express.json());
  router.use(verifyToken);

  function database(res) {
    if (!configured()) { res.status(503).json({ error: "Service not configured.", code: "NOT_CONFIGURED" }); return null; }
    const db = poolProvider();
    if (!db) { res.status(503).json({ error: "Database is unavailable.", code: "DATABASE_UNAVAILABLE" }); return null; }
    return db;
  }

  // Results Centre list: all rows are scoped to the authenticated student in SQL.
  router.get("/", async (req, res) => {
    const db = database(res);
    if (!db) return;
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 50);
    const offset = Math.max(Number.parseInt(req.query.offset, 10) || 0, 0);
    try {
      const result = await db.query(`SELECT r.job_id, r.session_id AS attempt_id, r.exam_id, r.score, r.total_marks, r.status,
               r.job_state, r.current_stage, r.marked_at, s.submitted_at, e.title AS exam_title, e.course_name, e.examination_type
        FROM exam_results r JOIN exam_sessions s ON s.id=r.session_id JOIN exams e ON e.id=r.exam_id
        WHERE r.student_uid=$1 AND r.expires_at>NOW()
        ORDER BY COALESCE(s.submitted_at, r.marked_at) DESC NULLS LAST, r.session_id
        LIMIT $2 OFFSET $3`, [uid, limit, offset]);
      const summary = await db.query(`SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE status='marked' AND score IS NOT NULL)::int AS completed,
          ROUND(AVG(score*100/NULLIF(total_marks,0)) FILTER (WHERE status='marked' AND score IS NOT NULL),2) AS average_percentage,
          ROUND(MAX(score*100/NULLIF(total_marks,0)) FILTER (WHERE status='marked' AND score IS NOT NULL),2) AS best_percentage,
          COUNT(*) FILTER (WHERE status IN ('pending','processing','needs_review'))::int AS awaiting_review
        FROM exam_results WHERE student_uid=$1 AND expires_at>NOW()`, [uid]);
      return res.json({ data: { results: result.rows, summary: summary.rows[0] || {}, total: summary.rows[0]?.total || 0, limit, offset } });
    } catch (error) { return sendError(res, error); }
  });

  router.get("/:attemptId/status", async (req, res) => {
    const db = database(res);
    if (!db) return;
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    try {
      const result = await db.query(`SELECT status, job_id, job_state, current_stage, attempt_count, safe_error,
          score, total_marks, marked_at, stage_updated_at
        FROM exam_results WHERE session_id=$1::uuid AND student_uid=$2 AND expires_at>NOW()`, [req.params.attemptId, uid]);
      if (!result.rows[0]) return res.status(404).json({ error: "Examination result not found.", code: "RESULT_NOT_FOUND" });
      const row = result.rows[0];
      return res.json({ data: { ...row, safe_error: row.safe_error || null } });
    } catch (error) { return sendError(res, error); }
  });

  // Original submitted bytes remain private and are only streamed to their owner.
  router.get("/:attemptId/uploads/:uploadId", async (req, res) => {
    const db = database(res);
    if (!db) return;
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    try {
      const found = await db.query(`SELECT u.file_name, u.mime_type, u.data
        FROM exam_uploads u JOIN exam_results r ON r.session_id=u.session_id
        WHERE u.id=$1::uuid AND u.session_id=$2::uuid AND r.student_uid=$3 AND u.expires_at>NOW()`,
      [req.params.uploadId, req.params.attemptId, uid]);
      if (!found.rows[0]) return res.status(404).json({ error: "Original examination page not found.", code: "UPLOAD_NOT_FOUND" });
      const row = found.rows[0];
      const filename = String(row.file_name || "answer").replace(/[\r\n"\\]/g, "_").slice(0, 160);
      res.set({ "Content-Type": row.mime_type, "Content-Disposition": `inline; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
      return res.send(row.data);
    } catch (error) { return sendError(res, error); }
  });

  router.get("/:attemptId", async (req, res) => {
    const db = database(res);
    if (!db) return;
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    try {
      // `attemptId` is the session ID, not the exam ID. The Examiner redirects
      // using the persisted session ID so a refresh always reopens this record.
      const result = await db.query(`
        SELECT r.id AS result_id, r.job_id, r.job_state, r.current_stage, r.attempt_count, r.safe_error,
               r.exam_id, r.session_id, r.student_uid, r.score, r.total_marks, r.status, r.report,
               r.result_data, r.marked_at, r.provider, r.model, r.stage_updated_at,
               s.submitted_at, sub.receipt_code, s.started_at, s.deadline_at,
               e.title AS exam_title, e.course_name, e.course_id, e.format_snapshot,
               sub.id AS submission_id, ${FEEDBACK_HELD_SQL} AS feedback_held
        FROM exam_results r
        JOIN exam_sessions s ON s.id = r.session_id
        JOIN exams e ON e.id = r.exam_id
        LEFT JOIN exam_submissions sub ON sub.session_id = r.session_id
        WHERE r.session_id = $1::uuid AND r.student_uid = $2 AND r.expires_at>NOW()`, [req.params.attemptId, uid]);
      if (!result.rows[0]) throw httpError(404, "RESULT_NOT_FOUND", "Examination report not found or not yours.");
      const row = result.rows[0];
      const [answersRes, uploadsRes] = await Promise.all([
        // Every selected question, so one left blank is reviewed as blank.
        db.query(`SELECT q.id AS question_id, COALESCE(a.answer_text, '') AS answer_text, a.selected_option, q.question_number,
            q.content AS question_content, q.marks AS max_marks, q.question_type,
            q.options, q.marking_guide, q.answer_key, q.source_references
          FROM exam_selections sel JOIN exam_questions q ON q.id = sel.question_id
          LEFT JOIN exam_answers a ON a.session_id = sel.session_id AND a.question_id = sel.question_id
          WHERE sel.session_id = $1 ORDER BY q.question_number`, [req.params.attemptId]),
        db.query(`SELECT u.id AS upload_id, u.question_id, u.page_number, u.file_name, u.mime_type,
            u.size_bytes, u.ocr_text, u.ocr_confidence, u.ocr_status, u.ocr_provider
          FROM exam_uploads u WHERE u.session_id = $1 AND u.expires_at > NOW()
          ORDER BY u.question_id, u.page_number`, [req.params.attemptId])
      ]);
      const total = Number(row.total_marks) || 0;
      // Lazy, idempotent evidence import: opening a marked result feeds the
      // learning profile once. It never changes the result or marking report.
      if (["marked", "needs_review"].includes(row.status) && !row.feedback_held) {
        recordExamResultEvidence(db, uid, row, answersRes.rows).catch(() => {});
      }
      // Marks for each question were saved with the report. Until every other
      // candidate has finished, the guides, key and report stay sealed.
      const held = Boolean(row.feedback_held);
      const savedMarks = Array.isArray(row.result_data?.question_marks) ? row.result_data.question_marks : [];
      const marksById = new Map(savedMarks.map(item => [String(item.question_id), item]));
      const answers = answersRes.rows.map(answer => {
        if (held) { const { marking_guide: _guide, answer_key: _key, source_references: _refs, ...own } = answer; return { ...own, feedback_held: true }; }
        const mark = marksById.get(String(answer.question_id));
        return mark ? { ...answer, marks_awarded: Number(mark.awarded) } : answer;
      });
      return res.status(200).json({ data: {
        attempt_id: row.session_id, result_id: row.result_id, job_id: row.job_id, job_state: row.job_state,
        current_stage: row.current_stage, attempt_count: row.attempt_count, safe_error: row.safe_error || null,
        exam_id: row.exam_id, submission_id: row.submission_id, exam_title: row.exam_title,
        course_name: row.course_name, course_id: row.course_id, format_snapshot: row.format_snapshot || {},
        submitted_at: row.submitted_at, receipt_code: row.receipt_code, started_at: row.started_at,
        deadline_at: row.deadline_at, status: row.status, score: row.score, total_marks: total,
        percentage: total > 0 && row.score != null ? Math.round((Number(row.score) / total) * 10000) / 100 : null,
        marked_at: row.marked_at, stage_updated_at: row.stage_updated_at,
        report_text: held ? FEEDBACK_HELD_TEXT : row.report || "", feedback_held: held,
        result_data: held ? heldResultData(row.result_data) : row.result_data || {}, provider: row.provider, model: row.model,
        answers, uploads: uploadsRes.rows
      } });
    } catch (error) { return sendError(res, error); }
  });

  // Delete one submitted take (the student's own session) from the Results
  // Centre. The session cascades to its selections, answers, uploads,
  // submission and result. The examination paper itself is kept, so a host
  // can remove their own take without deleting a shared synchronized paper.
  router.delete("/:attemptId", async (req, res) => {
    const db = database(res);
    if (!db) return;
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(req.params.attemptId || ""))) {
      return res.status(404).json({ error: "Examination result not found.", code: "RESULT_NOT_FOUND" });
    }
    try {
      const removed = await db.query(
        "DELETE FROM exam_sessions WHERE id = $1::uuid AND student_uid = $2 RETURNING id",
        [req.params.attemptId, uid]
      );
      if (!removed.rowCount) return res.status(404).json({ error: "Examination result not found.", code: "RESULT_NOT_FOUND" });
      // Full cleanup: the deleted take's learning evidence and mastery go too.
      try { await removeExamResultEvidence(db, uid, [req.params.attemptId]); }
      catch (error) { console.warn("Exam evidence cleanup failed:", error?.code || error?.name || "unknown"); }
      return res.json({ data: { deleted: true, attempt_id: req.params.attemptId } });
    } catch (error) { return sendError(res, error); }
  });

  return router;
}
