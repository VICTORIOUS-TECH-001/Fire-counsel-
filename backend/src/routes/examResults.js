import express from "express";
function httpError(status, code, message) { return Object.assign(new Error(message), { status, code }); }
// httpError defined locally above

import { getPool } from "../config/database.js";
export function createExamResultsRouter({ poolProvider = getPool, verifyToken = () => {}, env = process.env, configured = () => Boolean(env.DATABASE_URL), studioFactory = () => ({ run: async () => ({ content: "", meta: {} }) }) } = {}) {
  const router = express.Router();
  router.use(express.json());
  router.use(verifyToken);

  router.get("/:attemptId", async (req, res) => {
    if (!configured()) return res.status(503).json({ error: "Service not configured.", code: "NOT_CONFIGURED" });
    const db = poolProvider();
    if (!db) throw new Error("DB unavailable");
    const uid = req.user?.uid;
    if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
    try {
      const result = await db.query(`
        SELECT r.id AS result_id, r.exam_id, r.session_id, r.student_uid, r.score, r.total_marks, r.status, r.report, r.result_data, r.marked_at, r.provider, r.model,
               s.submitted_at, s.receipt_code,
               e.title AS exam_title, e.course_name, e.course_id, e.format_snapshot,
               sub.answers_snapshot
        FROM exam_results r
        JOIN exam_sessions s ON s.id = r.session_id
        JOIN exams e ON e.id = r.exam_id
        LEFT JOIN exam_submissions sub ON sub.session_id = r.session_id
        WHERE r.session_id = $1::uuid AND r.student_uid = $2
        `, [req.params.attemptId, uid]);
      if (!result.rows[0]) throw httpError(404, "RESULT_NOT_FOUND", "Examination report not found or not yours.");
      const row = result.rows[0];
      // Security: only allow if student owns it or admin
      if (row.student_uid !== uid && !req.user?.admin) throw httpError(403, "FORBIDDEN", "Not authorized to view this report.");

      // Load answers with OCR
      const answersRes = await db.query(`
        SELECT a.question_id, a.answer_text, a.selected_option, q.question_number, q.content AS question_content, q.marks AS max_marks, q.question_type
        FROM exam_answers a
        JOIN exam_questions q ON q.id = a.question_id
        WHERE a.session_id = $1 ORDER BY q.question_number`, [req.params.attemptId]);

      const uploadsRes = await db.query(`
        SELECT u.question_id, u.page_number, u.file_name, u.mime_type, u.ocr_text, u.ocr_confidence, u.ocr_status
        FROM exam_uploads u WHERE u.session_id = $1 AND u.expires_at > NOW() ORDER BY u.question_id, u.page_number`, [req.params.attemptId]);

      // Build structured response
      const examData = {
        attempt_id: row.session_id,
        exam_title: row.exam_title,
        course_name: row.course_name,
        submitted_at: row.submitted_at,
        receipt_code: row.receipt_code,
        status: row.status,
        score: row.score,
        total_marks: row.total_marks,
        percentage: row.total_marks > 0 ? Math.round((Number(row.score) / Number(row.total_marks)) * 100) : 0,
        marked_at: row.marked_at,
        report_text: row.report || "",
        result_data: row.result_data || {},
        answers: answersRes.rows,
        uploads: uploadsRes.rows,
      };
      res.status(200).json({ data: examData });
    } catch (e) {
      if (e.code === "NOT_CONFIGURED" || e.code === "UNAUTHORIZED") return res.status(e.status || 503).json({ error: e.message, code: e.code });
      console.error("Exam results error:", e);
      res.status(500).json({ error: "Could not load examination results.", code: "SERVER_ERROR" });
    }
  });

  router.get("/:attemptId/status", async (req, res) => {
    try {
      const db = poolProvider();
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: "Unauthorized", code: "UNAUTHORIZED" });
      const r = await db.query("SELECT status, score, total_marks, report FROM exam_results WHERE session_id=$1::uuid AND student_uid=$2", [req.params.attemptId, uid]);
      if (!r.rows[0]) return res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
      res.status(200).json({ data: { status: r.rows[0].status, score: r.rows[0].score, total_marks: r.rows[0].total_marks } });
    } catch (e) { res.status(500).json({ error: e.message, code: "SERVER_ERROR" }); }
  });

  return router;
}
