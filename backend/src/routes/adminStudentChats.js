// Administrator read access to a student's saved AI chats. Administrators may
// read chats (a decision recorded for this service), but only with the verified
// admin claim, a written reason, and an audit record for every read.
import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { recordSasAudit } from "../services/sas/audit.js";

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_CONVERSATIONS = 100;
const MAX_MESSAGES = 200;

export function createAdminStudentChatsRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  configured = () => Boolean(String(process.env.DATABASE_URL || "").trim())
} = {}) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (!configured()) return res.status(503).json({ error: "Chat storage is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });
  router.use(verifyToken, requireAdmin);
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false, keyGenerator: req => `admin-chats:${req.user?.uid}`, validate: false }));
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  // GET /api/v1/admin/student-chats/:uid?reason=...
  router.get("/:uid", async (req, res) => {
    const uid = String(req.params.uid || "");
    if (!UID_RE.test(uid)) return res.status(400).json({ error: "Student reference is not valid.", code: "VALIDATION_ERROR" });
    const reason = typeof req.query.reason === "string" ? req.query.reason.trim().slice(0, 300) : "";
    if (reason.length < 10) {
      return res.status(400).json({ error: "Give a reason of at least 10 characters for reading a student's chats.", code: "REASON_REQUIRED" });
    }
    try {
      const db = poolProvider();
      // The audit record is written before the content is returned, so every
      // read that succeeds is recorded.
      await recordSasAudit(db, {
        actorUid: req.user.uid,
        actorEmail: req.user.email,
        actorRole: "administrator",
        action: "student_chats_read",
        entityType: "student_ai_chats",
        entityId: uid,
        reason,
        metadata: { conversations_limit: MAX_CONVERSATIONS, messages_limit: MAX_MESSAGES }
      });
      const conversations = await db.query(
        `SELECT id, mode, title, course_id, created_at, updated_at
           FROM ai_conversations WHERE firebase_uid = $1
          ORDER BY updated_at DESC LIMIT $2`, [uid, MAX_CONVERSATIONS]);
      const result = [];
      for (const conversation of conversations.rows) {
        const messages = await db.query(
          `SELECT role, status, content, sources, created_at FROM ai_messages
            WHERE conversation_id = $1 ORDER BY id LIMIT $2`, [conversation.id, MAX_MESSAGES]);
        result.push({ ...conversation, messages: messages.rows });
      }
      return res.json({ data: { student_uid: uid, conversations: result } });
    } catch (error) {
      console.error("Admin student chat read failed:", error?.code || error?.name || "unknown");
      return res.status(503).json({ error: "Student chats could not be loaded.", code: "CHATS_UNAVAILABLE" });
    }
  });

  return router;
}
