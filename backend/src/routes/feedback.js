import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SOURCES = new Set(["exam_result", "chat", "general"]);
const STATUSES = new Set(["new", "reviewing", "planned", "done"]);

const httpError = (status, code, message) => Object.assign(new Error(message), { status, code });

function feedbackRow(row) {
  return {
    id: row.id,
    exam_id: row.exam_id,
    source: row.source,
    rating: row.rating == null ? null : Number(row.rating),
    comment: row.comment,
    status: row.status,
    admin_note: row.admin_note || "",
    email: row.email || "",
    exam_title: row.exam_title || "",
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// A student sees their own rating, comment and status; the administrator's
// private note is never part of the student response.
function studentFeedbackRow(row) {
  const value = feedbackRow(row);
  delete value.admin_note;
  delete value.email;
  return value;
}

/**
 * Student feedback. A student may comment on one examination once (the
 * partial unique index enforces it) and leave general notes at any time.
 * Administrators read the same rows through /api/v1/feedback/admin and can
 * mark them reviewing, planned or done with a private note.
 */
export function createFeedbackRouter({ poolProvider = getPool, verifyToken = verifyFirebaseToken, configured = () => Boolean(process.env.DATABASE_URL) } = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!configured()) return res.status(503).json({ error: "Feedback storage is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });
  router.use(verifyToken);
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false, keyGenerator: req => `feedback:${req.user.uid}`, validate: false }));

  async function ownedExam(examId, uid, db) {
    if (!UUID_RE.test(String(examId || ""))) throw httpError(400, "EXAM_INVALID", "That examination reference is not valid.");
    const found = await db.query(`SELECT e.id, e.title FROM exams e
                                    JOIN exam_sessions s ON s.exam_id = e.id
                                   WHERE e.id = $1 AND s.student_uid = $2 LIMIT 1`, [examId, uid]);
    if (!found.rows[0]) throw httpError(404, "EXAM_NOT_FOUND", "That examination is not in your results.");
    return found.rows[0];
  }

  // The Results Centre asks whether this student already commented on the paper.
  router.get("/", async (req, res) => {
    const examId = typeof req.query.exam_id === "string" && req.query.exam_id ? req.query.exam_id : null;
    try {
      const db = poolProvider();
      let row = null;
      if (examId) {
        const exam = await ownedExam(examId, req.user.uid, db);
        const found = await db.query(`SELECT f.*, $2::text AS exam_title FROM student_feedback f
                                       WHERE f.firebase_uid = $1 AND f.exam_id = $3 LIMIT 1`, [req.user.uid, exam.title, examId]);
        row = found.rows[0] || null;
      }
      return res.json({ data: { feedback: row ? studentFeedbackRow(row) : null } });
    } catch (error) {
      return res.status(error.status || 503).json({ error: error.status ? error.message : "Feedback could not be loaded.", code: error.code || "FEEDBACK_UNAVAILABLE" });
    }
  });

  router.post("/", async (req, res) => {
    const source = SOURCES.has(req.body?.source) ? req.body.source : "general";
    const ratingValue = req.body?.rating;
    const rating = ratingValue == null || ratingValue === "" ? null : Number(ratingValue);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
      return res.status(400).json({ error: "Choose a rating from 1 to 5 stars.", code: "FEEDBACK_RATING_INVALID" });
    }
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim().slice(0, 2000) : "";
    if (!comment && rating === null) return res.status(400).json({ error: "Add a comment or a rating before sending.", code: "FEEDBACK_EMPTY" });
    const examId = typeof req.body?.exam_id === "string" && req.body.exam_id ? req.body.exam_id : null;
    try {
      const db = poolProvider();
      if (examId) await ownedExam(examId, req.user.uid, db);
      const saved = await db.query(`INSERT INTO student_feedback (firebase_uid, email, exam_id, source, rating, comment)
                                     VALUES ($1,$2,$3,$4,$5,$6)
                                     ON CONFLICT (firebase_uid, exam_id) WHERE exam_id IS NOT NULL
                                     DO UPDATE SET source = EXCLUDED.source, rating = EXCLUDED.rating,
                                       comment = EXCLUDED.comment, email = EXCLUDED.email, status = 'new', admin_note = NULL, updated_at = NOW()
                                     RETURNING *`,
        [req.user.uid, req.user.email || null, examId, source, rating, comment]);
      return res.status(201).json({ data: { feedback: studentFeedbackRow(saved.rows[0]) } });
    } catch (error) {
      return res.status(error.status || 503).json({ error: error.status ? error.message : "Your feedback could not be saved. Please try again.", code: error.code || "FEEDBACK_UNAVAILABLE" });
    }
  });

  router.get("/admin", requireAdmin, async (req, res) => {
    const status = STATUSES.has(req.query.status) ? req.query.status : null;
    try {
      const db = poolProvider();
      const found = await db.query(`SELECT f.*, e.title AS exam_title FROM student_feedback f
                                      LEFT JOIN exams e ON e.id = f.exam_id
                                     WHERE ($1::text IS NULL OR f.status = $1)
                                     ORDER BY f.created_at DESC LIMIT 200`, [status]);
      return res.json({ data: { feedback: found.rows.map(feedbackRow) } });
    } catch (error) {
      return res.status(503).json({ error: "Feedback could not be loaded.", code: "FEEDBACK_UNAVAILABLE" });
    }
  });

  router.put("/admin/:feedbackId", requireAdmin, async (req, res) => {
    if (!UUID_RE.test(String(req.params.feedbackId || ""))) return res.status(400).json({ error: "Feedback reference is invalid.", code: "VALIDATION_ERROR" });
    const status = req.body?.status;
    if (!STATUSES.has(status)) return res.status(400).json({ error: "Choose a valid feedback status.", code: "FEEDBACK_STATUS_INVALID" });
    const hasNote = typeof req.body?.admin_note === "string";
    const adminNote = hasNote ? req.body.admin_note.trim().slice(0, 2000) : null;
    try {
      const db = poolProvider();
      const saved = await db.query(`UPDATE student_feedback SET status = $2,
                                     admin_note = CASE WHEN $3::boolean THEN $4 ELSE admin_note END, updated_at = NOW()
                                     WHERE id = $1 RETURNING *`, [req.params.feedbackId, status, hasNote, adminNote]);
      if (!saved.rowCount) return res.status(404).json({ error: "Feedback was not found.", code: "NOT_FOUND" });
      return res.json({ data: { feedback: feedbackRow(saved.rows[0]) } });
    } catch (error) {
      return res.status(503).json({ error: "Feedback could not be updated.", code: "FEEDBACK_UNAVAILABLE" });
    }
  });

  return router;
}
