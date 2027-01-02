// Fire Counsel Study Coach / Tutor community API (/api/v1/coach).
// Shared Firebase session (no separate sign-in or auth gate), Neon PostgreSQL
// for all metadata, Cloudflare R2 via /api/v1/storage for image/document files.
// Public read endpoints allow guests to browse; writes require the verified
// student account already signed into Fire Counsel.
import crypto from "node:crypto";
import { Router } from "express";
import { getPool } from "../config/database.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createPublicReadGate } from "../middleware/requestLimits.js";
import { createStorageService } from "../services/storage/index.js";
import { createCoachTicket } from "../services/coachSignaling.js";

const PAYMENT_SIGNING_SECRET =
  String(process.env.PAYMENT_SIGNING_SECRET || "").trim() || crypto.randomBytes(32).toString("hex");

const clean = (value, max = 4000) =>
  String(value ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
const num = (value) => Number(value ?? 0) || 0;
const iso = (value) => (value instanceof Date ? value.toISOString() : value ? String(value) : null);
const safePhoto = (value) => {
  const text = clean(value, 500);
  return /^https?:\/\//i.test(text) || /^\/src\/assets\/images\//.test(text) || /^r2:/.test(text) ? text : "";
};
const safeMedia = (value) => {
  const text = clean(value, 500);
  return /^https?:\/\//i.test(text) || /^\/src\/assets\/images\//.test(text) || /^r2:/.test(text) ? text : "";
};
const safeTopics = (value) =>
  (Array.isArray(value) ? value : [])
    .map((topic) => clean(topic, 60))
    .filter(Boolean)
    .slice(0, 8);
const makeId = (prefix) => `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(7).toString("hex")}`;
const cleanRole = (value) => (value === "tutor" ? "tutor" : "student");
const cleanCallType = (value) => (["chat", "voice", "video"].includes(value) ? value : "chat");
const cleanStatus = (value) => (["online", "in_call", "offline"].includes(value) ? value : "offline");
const cleanVerification = (value) => (["pending", "approved", "rejected"].includes(value) ? value : "pending");
const money = (value, min = 0, max = 10000) =>
  Math.min(max, Math.max(min, Math.round((Number(value) || 0) * 100) / 100));

function signReceipt(payload) {
  const canonical = `${payload.receiptRef}|${payload.sessionId}|${payload.studentId}|${payload.tutorId}|${payload.amount.toFixed(2)}|${payload.currency}`;
  return crypto.createHmac("sha256", PAYMENT_SIGNING_SECRET).update(canonical).digest("hex");
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function requireAuth(req, res, next) {
  if (!req.user?.uid) return res.status(401).json({ error: "Fire Counsel sign-in is required." });
  return next();
}

function actor(req) {
  return {
    uid: String(req.user.uid),
    email: String(req.user.email || ""),
    displayName: clean(req.user.name || req.user.email?.split("@")[0] || "Member", 80),
    photoURL: safePhoto(req.user.picture),
    admin: req.user.admin === true
  };
}

function mapUser(row) {
  if (!row) return null;
  return {
    uid: row.uid,
    email: row.email || "",
    displayName: row.display_name || "Member",
    photoURL: row.photo_url || "",
    role: row.role || "student",
    institution: row.institution || "",
    bio: row.bio || "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapTutor(row) {
  if (!row) return null;
  return {
    tutorId: row.tutor_id,
    displayName: row.display_name || "",
    photoURL: row.photo_url || "",
    headline: row.headline || "",
    bio: row.bio || "",
    location: row.location || "",
    university: row.university || "",
    degreeSummary: row.degree_summary || "",
    topics: row.topics || [],
    baseRate: num(row.base_rate),
    subscriptionFee: num(row.subscription_fee),
    currency: row.currency || "USD",
    onlineStatus: row.online_status || "offline",
    verificationStatus: row.verification_status || "pending",
    studentsAttending: num(row.students_attending),
    subscribersCount: num(row.subscribers_count),
    materialsCount: num(row.materials_count),
    ratingSum: num(row.rating_sum),
    ratingCount: num(row.rating_count),
    completedSessions: num(row.completed_sessions),
    totalPayouts: num(row.total_payouts),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapApplication(row) {
  if (!row) return null;
  return {
    tutorId: row.tutor_id,
    applicantName: row.applicant_name || "",
    applicantEmail: row.applicant_email || "",
    applicantPhoto: row.applicant_photo || "",
    headline: row.headline || "",
    bio: row.bio || "",
    location: row.location || "",
    university: row.university || "",
    degreeSummary: row.degree_summary || "",
    gpaOrClass: row.gpa_or_class || "",
    barOrLicense: row.bar_or_license || "",
    topics: row.topics || [],
    subscriptionFee: num(row.subscription_fee),
    cvUrl: row.cv_url || "",
    cvFileName: row.cv_file_name || "",
    transcriptUrl: row.transcript_url || "",
    transcriptFileName: row.transcript_file_name || "",
    qualificationDocUrl: row.qualification_doc_url || "",
    qualificationDocName: row.qualification_doc_name || "",
    status: row.status || "pending",
    adminNotes: row.admin_notes || "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapQuestion(row) {
  if (!row) return null;
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name || "",
    authorPhoto: row.author_photo || "",
    topic: row.topic || "General law knowledge",
    title: row.title || "",
    body: row.body || "",
    tags: row.tags || [],
    imageUrl: row.image_url || "",
    repostCount: num(row.repost_count),
    voteCount: num(row.vote_count),
    answerCount: num(row.answer_count),
    acceptedAnswerId: row.accepted_answer_id || "",
    status: row.status || "open",
    isFeaturedStarter: row.is_featured_starter === true,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapAnswer(row) {
  if (!row) return null;
  return {
    id: row.id,
    questionId: row.question_id,
    authorId: row.author_id,
    authorName: row.author_name || "",
    authorPhoto: row.author_photo || "",
    authorRole: row.author_role || "student",
    body: row.body || "",
    voteCount: num(row.vote_count),
    isAccepted: row.is_accepted === true,
    parentAnswerId: row.parent_answer_id || "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapMaterial(row) {
  if (!row) return null;
  return {
    id: row.id,
    tutorId: row.tutor_id,
    tutorName: row.tutor_name || "",
    topic: row.topic || "General law knowledge",
    title: row.title || "",
    summary: row.summary || "",
    isSubscriberOnly: row.is_subscriber_only === true,
    hasAttachment: row.has_attachment === true,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapMaterialBody(row) {
  if (!row) return null;
  return {
    tutorId: row.tutor_id,
    isSubscriberOnly: row.is_subscriber_only === true,
    content: row.content || "",
    attachmentUrl: row.attachment_url || "",
    attachmentName: row.attachment_name || "",
    updatedAt: iso(row.updated_at)
  };
}

function mapSubscription(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name || "",
    tutorId: row.tutor_id,
    tutorName: row.tutor_name || "",
    amount: num(row.amount),
    currency: row.currency || "USD",
    status: row.status || "active",
    paymentMode: row.payment_mode || "free",
    receiptRef: row.receipt_ref || "",
    signature: row.signature || "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapSession(row) {
  if (!row) return null;
  return {
    id: row.id,
    studentId: row.student_id,
    studentName: row.student_name || "",
    studentPhoto: row.student_photo || "",
    tutorId: row.tutor_id,
    tutorName: row.tutor_name || "",
    tutorPhoto: row.tutor_photo || "",
    topic: row.topic || "",
    questionId: row.question_id || "",
    questionTitle: row.question_title || "",
    status: row.status || "open",
    callType: row.call_type || "chat",
    callActive: row.call_active === true,
    bargainAmount: num(row.bargain_amount),
    bargainCurrency: row.bargain_currency || "USD",
    bargainProposedBy: row.bargain_proposed_by || "",
    agreedAmount: num(row.agreed_amount),
    paymentStatus: row.payment_status || "unpaid",
    paymentRef: row.payment_ref || "",
    paymentMode: row.payment_mode || "none",
    studentComment: row.student_comment || "",
    tutorFeedback: row.tutor_feedback || "",
    studentRating: num(row.student_rating),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at)
  };
}

function mapMessage(row) {
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id,
    senderId: row.sender_id,
    senderName: row.sender_name || "",
    senderRole: row.sender_role || "student",
    type: row.type || "text",
    body: row.body || "",
    amount: num(row.amount),
    createdAt: iso(row.created_at)
  };
}

function mapPayment(row) {
  if (!row) return null;
  return {
    id: row.id,
    sessionId: row.session_id,
    studentId: row.student_id,
    tutorId: row.tutor_id,
    amount: num(row.amount),
    currency: row.currency || "USD",
    status: row.status || "completed",
    paymentMode: row.payment_mode || "escrow_test",
    receiptRef: row.receipt_ref || "",
    signature: row.signature || "",
    createdAt: iso(row.created_at)
  };
}

function mapPayout(row) {
  if (!row) return null;
  return {
    id: row.id,
    tutorId: row.tutor_id,
    tutorName: row.tutor_name || "",
    adminEmail: row.admin_email || "",
    amount: num(row.amount),
    currency: row.currency || "USD",
    progressSummary: row.progress_summary || "",
    note: row.note || "",
    payoutRef: row.payout_ref || "",
    signature: row.signature || "",
    status: row.status || "paid",
    createdAt: iso(row.created_at)
  };
}

function mapVote(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    targetType: row.target_type,
    targetId: row.target_id,
    questionId: row.question_id || "",
    value: num(row.value)
  };
}

export function createCoachRouter({
  env = process.env,
  poolProvider = getPool,
  configured = () => Boolean(String(env.DATABASE_URL || "").trim())
} = {}) {
  const router = Router();
  const db = () => poolProvider();
  const storage = createStorageService(env);
  const publicRead = createPublicReadGate({ env });

  function unavailable(res) {
    return res.status(503).json({ error: "Neon database is not configured.", code: "DB_NOT_CONFIGURED" });
  }

  // Resolves `r2:<objectId>` references to public R2 URLs or short-lived signed
  // URLs for private document objects. All other URLs pass through unchanged.
  async function resolveMediaUrl(value, viewer) {
    const text = String(value || "").trim();
    if (!text.startsWith("r2:")) return text;
    const objectId = text.slice(3);
    try {
      const { rows } = await db().query(
        "SELECT * FROM storage_objects WHERE id = $1 AND deleted_at IS NULL LIMIT 1",
        [objectId]
      );
      const record = rows[0];
      if (!record) return "";
      if (record.visibility === "public") {
        return storage.resolvePublicUrl(record.object_key, "public") || "";
      }
      if (viewer && (viewer.admin || viewer.uid === record.owner_user_id)) {
        return storage.createDownloadUrl({ objectKey: record.object_key, expiresInSeconds: 3600 });
      }
      return "";
    } catch {
      return "";
    }
  }

  async function hydrateMedia(item, viewer, fields = []) {
    for (const field of fields) {
      if (item[field]?.startsWith?.("r2:")) {
        item[field] = await resolveMediaUrl(item[field], viewer);
      }
    }
    return item;
  }

  async function ensureUser(viewer) {
    const result = await db().query(
      `INSERT INTO coach_users (uid, email, display_name, photo_url, role)
       VALUES ($1, $2, $3, $4, 'student')
       ON CONFLICT (uid) DO UPDATE SET
         email = EXCLUDED.email,
         updated_at = now()
       RETURNING *`,
      [viewer.uid, viewer.email, viewer.displayName, viewer.photoURL]
    );
    return mapUser(result.rows[0]);
  }

  async function getUserSession(id, viewer) {
    const { rows } = await db().query("SELECT * FROM coach_sessions WHERE id = $1 LIMIT 1", [id]);
    const row = rows[0];
    if (!row) return null;
    if (!viewer.admin && row.student_id !== viewer.uid && row.tutor_id !== viewer.uid) return null;
    return mapSession(row);
  }

  async function getUserQuestion(id) {
    const { rows } = await db().query("SELECT * FROM coach_questions WHERE id = $1 LIMIT 1", [id]);
    return rows[0] ? mapQuestion(rows[0]) : null;
  }

  async function getUserAnswer(id) {
    const { rows } = await db().query("SELECT * FROM coach_answers WHERE id = $1 LIMIT 1", [id]);
    return rows[0] ? mapAnswer(rows[0]) : null;
  }

  async function insertMessage({ sessionId, senderId, senderName, senderRole, type, body, amount }) {
    const id = makeId("msg");
    await db().query(
      `INSERT INTO coach_session_messages
        (id, session_id, sender_id, sender_name, sender_role, type, body, amount)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, sessionId, senderId, clean(senderName, 80) || "Member", cleanRole(senderRole),
        clean(type, 40) || "text", clean(body, 2000) || "...", money(amount)]
    );
    return id;
  }

  async function readPublicData(viewer, topic) {
    const [questions, tutors, materials, presenceRows] = await Promise.all([
      db().query(
        topic
          ? "SELECT * FROM coach_questions WHERE topic = $1 ORDER BY created_at DESC LIMIT 50"
          : "SELECT * FROM coach_questions ORDER BY created_at DESC LIMIT 50",
        topic ? [clean(topic, 60)] : []
      ),
      db().query("SELECT * FROM coach_tutors ORDER BY created_at DESC LIMIT 100"),
      db().query("SELECT * FROM coach_study_materials ORDER BY created_at DESC LIMIT 80"),
      db().query("SELECT tutor_id, online_status FROM coach_tutors WHERE online_status <> 'offline'")
    ]);
    const presence = {};
    for (const row of presenceRows.rows) presence[row.tutor_id] = row.online_status;
    return {
      questions: questions.rows.map(mapQuestion),
      tutors: tutors.rows.map(mapTutor),
      materials: materials.rows.map(mapMaterial),
      presence
    };
  }

  // ---- Public read endpoints (no auth gate; guest browsing is read-only) ----
  router.get("/bootstrap", publicRead, asyncRoute(async (_req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(_req);
    const data = await readPublicData(viewer);
    await Promise.all(data.questions.map((q) => hydrateMedia(q, viewer, ["imageUrl", "authorPhoto"])));
    await Promise.all(data.tutors.map((t) => hydrateMedia(t, viewer, ["photoURL"])));
    return res.json(data);
  }));

  function reqViewer(req) {
    return {
      uid: String(req.user?.uid || ""),
      email: String(req.user?.email || ""),
      displayName: String(req.user?.name || ""),
      admin: req.user?.admin === true
    };
  }

  router.get("/questions", publicRead, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(req);
    const topic = req.query.topic ? clean(req.query.topic, 60) : "";
    const { rows } = await db().query(
      topic
        ? "SELECT * FROM coach_questions WHERE topic = $1 ORDER BY created_at DESC LIMIT 50"
        : "SELECT * FROM coach_questions ORDER BY created_at DESC LIMIT 50",
      topic ? [topic] : []
    );
    const list = rows.map(mapQuestion);
    await Promise.all(list.map((q) => hydrateMedia(q, viewer, ["imageUrl", "authorPhoto"])));
    return res.json({ questions: list });
  }));

  router.get("/questions/:id/answers", publicRead, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(req);
    const { rows } = await db().query(
      "SELECT * FROM coach_answers WHERE question_id = $1 ORDER BY created_at ASC LIMIT 100",
      [clean(req.params.id, 128)]
    );
    const list = rows.map(mapAnswer);
    await Promise.all(list.map((a) => hydrateMedia(a, viewer, ["authorPhoto"])));
    return res.json({ answers: list });
  }));

  router.get("/tutors", publicRead, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(req);
    const { rows } = await db().query("SELECT * FROM coach_tutors ORDER BY created_at DESC LIMIT 100");
    const list = rows.map(mapTutor);
    await Promise.all(list.map((t) => hydrateMedia(t, viewer, ["photoURL"])));
    return res.json({ tutors: list });
  }));

  router.get("/presence", publicRead, asyncRoute(async (_req, res) => {
    if (!configured()) return unavailable(res);
    const { rows } = await db().query(
      "SELECT tutor_id, online_status FROM coach_tutors WHERE online_status <> 'offline'"
    );
    const presence = {};
    for (const row of rows) presence[row.tutor_id] = row.online_status;
    return res.json({ tutors: Object.entries(presence).map(([tutorId, status]) => ({ tutorId, status })) });
  }));

  router.get("/materials", publicRead, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(req);
    const { rows } = await db().query(
      "SELECT * FROM coach_study_materials ORDER BY created_at DESC LIMIT 80"
    );
    const list = rows.map(mapMaterial);
    await Promise.all(list.map((m) => (m.hasAttachment ? null : null)));
    return res.json({ materials: list });
  }));

  router.get("/materials/:id", publicRead, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = reqViewer(req);
    const { rows } = await db().query(
      "SELECT * FROM coach_study_materials WHERE id = $1 LIMIT 1",
      [clean(req.params.id, 128)]
    );
    if (!rows[0]) return res.status(404).json({ error: "Study material not found." });
    const body = mapMaterialBody(rows[0]);
    await hydrateMedia(body, viewer, ["attachmentUrl"]);
    return res.json({ material: body });
  }));

  router.get("/checkout/config", publicRead, (_req, res) => {
    res.json({ gatewayMode: "escrow_test", paymentsEnabled: true });
  });

  router.get("/signaling-ticket", requireAuth, (req, res) => {
    res.json({ ticket: createCoachTicket(actor(req).uid) });
  });

  // ---- Authenticated reads ----
  router.get("/me", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const profile = await ensureUser(viewer);
    const [sessions, payments, votes, subscriptions, application] = await Promise.all([
      db().query(
        "SELECT * FROM coach_sessions WHERE student_id = $1 OR tutor_id = $1 ORDER BY updated_at DESC LIMIT 50",
        [viewer.uid]
      ),
      db().query(
        "SELECT * FROM coach_payments WHERE student_id = $1 OR tutor_id = $1 ORDER BY created_at DESC LIMIT 50",
        [viewer.uid]
      ),
      db().query("SELECT * FROM coach_votes WHERE user_id = $1 LIMIT 200", [viewer.uid]),
      db().query("SELECT * FROM coach_subscriptions WHERE student_id = $1 LIMIT 100", [viewer.uid]),
      db().query("SELECT * FROM coach_tutor_applications WHERE tutor_id = $1 LIMIT 1", [viewer.uid])
    ]);
    await hydrateMedia(profile, viewer, ["photoURL"]);
    return res.json({
      profile,
      sessions: sessions.rows.map(mapSession),
      payments: payments.rows.map(mapPayment),
      votes: Object.fromEntries(votes.rows.map((r) => [r.id, mapVote(r)])),
      subscriptions: subscriptions.rows.map(mapSubscription),
      tutorApplication: application.rows[0] ? mapApplication(application.rows[0]) : null
    });
  }));

  router.get("/sessions/:id/messages", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    const { rows } = await db().query(
      "SELECT * FROM coach_session_messages WHERE session_id = $1 ORDER BY created_at ASC LIMIT 120",
      [session.id]
    );
    return res.json({ messages: rows.map(mapMessage) });
  }));

  router.get("/applications", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const { rows } = await db().query(
      "SELECT * FROM coach_tutor_applications ORDER BY updated_at DESC LIMIT 100"
    );
    const list = rows.map(mapApplication);
    await Promise.all(list.map((a) => hydrateMedia(a, viewer, ["applicantPhoto", "cvUrl", "transcriptUrl", "qualificationDocUrl"])));
    return res.json({ applications: list });
  }));

  router.get("/tutors/:id/application", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const tutorId = clean(req.params.id, 128);
    if (!viewer.admin && viewer.uid !== tutorId) {
      return res.status(403).json({ error: "Only the applicant or an admin can view this application." });
    }
    const { rows } = await db().query(
      "SELECT * FROM coach_tutor_applications WHERE tutor_id = $1 LIMIT 1",
      [tutorId]
    );
    const application = rows[0] ? mapApplication(rows[0]) : null;
    if (application) {
      await hydrateMedia(application, viewer, ["applicantPhoto", "cvUrl", "transcriptUrl", "qualificationDocUrl"]);
    }
    return res.json({ application });
  }));

  router.get("/payouts", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const { rows } = viewer.admin || req.query.tutorId
      ? await db().query("SELECT * FROM coach_payouts ORDER BY created_at DESC LIMIT 100")
      : await db().query("SELECT * FROM coach_payouts WHERE tutor_id = $1 ORDER BY created_at DESC LIMIT 50", [viewer.uid]);
    return res.json({ payouts: rows.map(mapPayout) });
  }));

  // ---- Profile & questions ----
  router.put("/me", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const patch = req.body || {};
    const { rows } = await db().query(
      `UPDATE coach_users SET
         display_name = $2, role = $3, institution = $4, bio = $5,
         photo_url = COALESCE($6, photo_url), updated_at = now()
       WHERE uid = $1 RETURNING *`,
      [
        viewer.uid,
        clean(patch.displayName, 80) || "Member",
        cleanRole(patch.role),
        clean(patch.institution, 120),
        clean(patch.bio, 500),
        patch.photoURL === undefined ? null : safePhoto(patch.photoURL)
      ]
    );
    return res.json({ profile: mapUser(rows[0]) });
  }));

  router.post("/questions", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const input = req.body || {};
    const id = makeId("q");
    await db().query(
      `INSERT INTO coach_questions
        (id, author_id, author_name, author_photo, topic, title, body, tags, image_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        viewer.uid,
        clean(input.displayName || viewer.displayName, 80) || "Student",
        viewer.photoURL,
        clean(input.topic, 60) || "General law knowledge",
        clean(input.title, 180),
        clean(input.body, 4000),
        (Array.isArray(input.tags) ? input.tags : []).map((t) => clean(t, 40)).filter(Boolean).slice(0, 5),
        safeMedia(input.imageUrl)
      ]
    );
    return res.status(201).json({ id });
  }));

  router.post("/questions/:id/repost", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const question = await getUserQuestion(clean(req.params.id, 128));
    if (!question) return res.status(404).json({ error: "Question not found." });
    const { rows } = await db().query(
      "UPDATE coach_questions SET repost_count = repost_count + 1, updated_at = now() WHERE id = $1 RETURNING repost_count",
      [question.id]
    );
    return res.json({ repostCount: num(rows[0]?.repost_count) });
  }));

  router.post("/questions/:id/answers", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const question = await getUserQuestion(clean(req.params.id, 128));
    if (!question) return res.status(404).json({ error: "Question not found." });
    const input = req.body || {};
    const id = makeId("ans");
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coach_answers
          (id, question_id, author_id, author_name, author_photo, author_role, body, parent_answer_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          id, question.id, viewer.uid,
          clean(input.displayName || viewer.displayName, 80) || "Member",
          viewer.photoURL, cleanRole(input.role),
          clean(input.body, 4000), clean(input.parentAnswerId, 128)
        ]
      );
      await client.query(
        `UPDATE coach_questions SET
           answer_count = answer_count + 1,
           status = CASE WHEN status = 'open' THEN 'answered' ELSE status END,
           updated_at = now()
         WHERE id = $1`,
        [question.id]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.status(201).json({ id });
  }));

  router.patch("/answers/:id/accept", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const answer = await getUserAnswer(clean(req.params.id, 128));
    if (!answer) return res.status(404).json({ error: "Answer not found." });
    const question = await getUserQuestion(answer.questionId);
    if (!question || (question.authorId !== viewer.uid && !viewer.admin)) {
      return res.status(403).json({ error: "Only the question author can accept an answer." });
    }
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      if (question.acceptedAnswerId && question.acceptedAnswerId !== answer.id) {
        await client.query(
          "UPDATE coach_answers SET is_accepted = false, updated_at = now() WHERE id = $1",
          [question.acceptedAnswerId]
        );
      }
      await client.query(
        "UPDATE coach_answers SET is_accepted = true, updated_at = now() WHERE id = $1",
        [answer.id]
      );
      await client.query(
        "UPDATE coach_questions SET accepted_answer_id = $2, status = 'resolved', updated_at = now() WHERE id = $1",
        [question.id, answer.id]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  router.post("/votes", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const { targetType, targetId, questionId, desiredValue } = req.body || {};
    if (!["question", "answer"].includes(targetType) || !targetId || ![1, -1].includes(Number(desiredValue))) {
      return res.status(400).json({ error: "Invalid vote payload." });
    }
    const target = targetType === "question"
      ? await getUserQuestion(clean(targetId, 128))
      : await getUserAnswer(clean(targetId, 128));
    if (!target) return res.status(404).json({ error: "Vote target not found." });
    const id = `${targetType}_${target.id}_${viewer.uid}`.slice(0, 128);
    const { rows: existing } = await db().query("SELECT * FROM coach_votes WHERE id = $1 LIMIT 1", [id]);
    const currentValue = existing[0] ? num(existing[0].value) : 0;
    const nextVote = currentValue === Number(desiredValue) ? 0 : Number(desiredValue);
    const nextCount = Math.max(0, num(target.voteCount) + (nextVote - currentValue));
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      if (nextVote === 0) {
        await client.query("DELETE FROM coach_votes WHERE id = $1", [id]);
      } else if (currentValue === 0) {
        await client.query(
          "INSERT INTO coach_votes (id, user_id, target_type, target_id, question_id, value) VALUES ($1,$2,$3,$4,$5,$6)",
          [id, viewer.uid, targetType, target.id, clean(questionId, 128), nextVote]
        );
      } else {
        await client.query("UPDATE coach_votes SET value = $2 WHERE id = $1", [id, nextVote]);
      }
      if (targetType === "question") {
        await client.query(
          "UPDATE coach_questions SET vote_count = $2, updated_at = now() WHERE id = $1",
          [target.id, nextCount]
        );
      } else {
        await client.query(
          "UPDATE coach_answers SET vote_count = $2, updated_at = now() WHERE id = $1",
          [target.id, nextCount]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ nextVote, nextCount });
  }));

  // ---- Tutor applications, presence & study materials ----
  router.post("/tutor-applications", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const input = req.body || {};
    const topics = safeTopics(input.topics);
    const safeTopicsFinal = topics.length ? topics : ["General law knowledge"];
    const fee = money(input.subscriptionFee);
    const name = clean(input.displayName, 80) || viewer.displayName || "Tutor";
    const headline = clean(input.headline, 120) || "Fire Counsel Study Coach";
    const bio = clean(input.bio, 800);
    const location = clean(input.location, 100) || "Remote";
    const university = clean(input.university, 140);
    const degree = clean(input.degreeSummary, 160);
    const gpa = clean(input.gpaOrClass, 80) || "Honours";
    const bar = clean(input.barOrLicense, 140);
    const cvUrl = safeMedia(input.cvUrl);
    const transcriptUrl = safeMedia(input.transcriptUrl);
    const qualificationDocUrl = safeMedia(input.qualificationDocUrl);
    const onlineStatus = cleanStatus(input.onlineStatus);

    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coach_tutor_applications (
           tutor_id, applicant_name, applicant_email, applicant_photo, headline, bio,
           location, university, degree_summary, gpa_or_class, bar_or_license, topics,
           subscription_fee, cv_url, cv_file_name, transcript_url, transcript_file_name,
           qualification_doc_url, qualification_doc_name, status, admin_notes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'pending','')
         ON CONFLICT (tutor_id) DO UPDATE SET
           applicant_name = EXCLUDED.applicant_name,
           applicant_photo = EXCLUDED.applicant_photo,
           headline = EXCLUDED.headline, bio = EXCLUDED.bio,
           location = EXCLUDED.location, university = EXCLUDED.university,
           degree_summary = EXCLUDED.degree_summary, gpa_or_class = EXCLUDED.gpa_or_class,
           bar_or_license = EXCLUDED.bar_or_license, topics = EXCLUDED.topics,
           subscription_fee = EXCLUDED.subscription_fee,
           cv_url = EXCLUDED.cv_url, cv_file_name = EXCLUDED.cv_file_name,
           transcript_url = EXCLUDED.transcript_url, transcript_file_name = EXCLUDED.transcript_file_name,
           qualification_doc_url = EXCLUDED.qualification_doc_url,
           qualification_doc_name = EXCLUDED.qualification_doc_name,
           status = 'pending', updated_at = now()`,
        [
          viewer.uid, name, viewer.email, viewer.photoURL, headline, bio, location,
          university, degree, gpa, bar, safeTopicsFinal, fee, cvUrl,
          clean(input.cvFileName, 160) || "CV.pdf", transcriptUrl,
          clean(input.transcriptFileName, 160) || "Transcript.pdf", qualificationDocUrl,
          clean(input.qualificationDocName, 160)
        ]
      );
      await client.query(
        `INSERT INTO coach_tutors (
           tutor_id, display_name, photo_url, headline, bio, location, university,
           degree_summary, topics, base_rate, subscription_fee, online_status, verification_status
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,'pending')
         ON CONFLICT (tutor_id) DO UPDATE SET
           display_name = EXCLUDED.display_name, photo_url = EXCLUDED.photo_url,
           headline = EXCLUDED.headline, bio = EXCLUDED.bio,
           location = EXCLUDED.location, university = EXCLUDED.university,
           degree_summary = EXCLUDED.degree_summary, topics = EXCLUDED.topics,
           base_rate = EXCLUDED.base_rate, subscription_fee = EXCLUDED.subscription_fee,
           online_status = EXCLUDED.online_status, updated_at = now()`,
        [viewer.uid, name, viewer.photoURL, headline, bio, location, university, degree,
          safeTopicsFinal, fee, onlineStatus]
      );
      await client.query(
        "UPDATE coach_users SET role = 'tutor', updated_at = now() WHERE uid = $1",
        [viewer.uid]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true, tutorId: viewer.uid });
  }));

  router.patch("/tutor-applications/:tutorId/review", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const tutorId = clean(req.params.tutorId, 128);
    const status = cleanVerification(req.body?.status);
    const notes = clean(req.body?.adminNotes, 500);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "UPDATE coach_tutor_applications SET status = $2, admin_notes = $3, updated_at = now() WHERE tutor_id = $1",
        [tutorId, status, notes]
      );
      await client.query(
        "UPDATE coach_tutors SET verification_status = $2, updated_at = now() WHERE tutor_id = $1",
        [tutorId, status]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  router.patch("/tutors/:tutorId/presence", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const tutorId = clean(req.params.tutorId, 128);
    if (!viewer.admin && viewer.uid !== tutorId) {
      return res.status(403).json({ error: "Not your tutor profile." });
    }
    await db().query(
      "UPDATE coach_tutors SET online_status = $2, updated_at = now() WHERE tutor_id = $1",
      [tutorId, cleanStatus(req.body?.status)]
    );
    return res.json({ ok: true });
  }));

  router.post("/materials", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const input = req.body || {};
    const id = makeId("mat");
    const attachmentUrl = safeMedia(input.attachmentUrl);
    const isSubscriberOnly = Boolean(input.isSubscriberOnly);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coach_study_materials
          (id, tutor_id, tutor_name, topic, title, summary, is_subscriber_only,
           has_attachment, content, attachment_url, attachment_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id, viewer.uid,
          clean(input.tutorName || viewer.displayName, 80) || "Tutor",
          clean(input.topic, 60) || "General law knowledge",
          clean(input.title, 160), clean(input.summary, 400),
          isSubscriberOnly, Boolean(attachmentUrl),
          clean(input.content, 12000), attachmentUrl, clean(input.attachmentName, 160)
        ]
      );
      await client.query(
        "UPDATE coach_tutors SET materials_count = materials_count + 1, updated_at = now() WHERE tutor_id = $1",
        [viewer.uid]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.status(201).json({ id });
  }));

  router.delete("/materials/:id", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const id = clean(req.params.id, 128);
    const { rows } = await db().query("SELECT tutor_id FROM coach_study_materials WHERE id = $1 LIMIT 1", [id]);
    if (!rows[0]) return res.status(404).json({ error: "Material not found." });
    if (!viewer.admin && rows[0].tutor_id !== viewer.uid) {
      return res.status(403).json({ error: "Only the author can delete this material." });
    }
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM coach_study_materials WHERE id = $1", [id]);
      await client.query(
        "UPDATE coach_tutors SET materials_count = GREATEST(0, materials_count - 1), updated_at = now() WHERE tutor_id = $1",
        [rows[0].tutor_id]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  // ---- Subscriptions ----
  router.post("/subscriptions", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const input = req.body || {};
    const tutorId = clean(input.tutorId, 128);
    const { rows: tutorRows } = await db().query("SELECT * FROM coach_tutors WHERE tutor_id = $1 LIMIT 1", [tutorId]);
    if (!tutorRows[0]) return res.status(404).json({ error: "Tutor not found." });
    const tutor = mapTutor(tutorRows[0]);
    const id = `${viewer.uid}_${tutorId}`.slice(0, 128);
    const amount = money(input.amount);
    const paymentMode = ["free", "stripe", "escrow_test"].includes(input.paymentMode) ? input.paymentMode : "free";
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      const { rows: existing } = await client.query("SELECT status FROM coach_subscriptions WHERE id = $1 LIMIT 1", [id]);
      const wasActive = existing[0]?.status === "active";
      await client.query(
        `INSERT INTO coach_subscriptions
          (id, student_id, student_name, tutor_id, tutor_name, amount, currency, status,
           payment_mode, receipt_ref, signature)
         VALUES ($1,$2,$3,$4,$5,$6,'USD','active',$7,$8,$9)
         ON CONFLICT (id) DO UPDATE SET
           status = 'active', amount = EXCLUDED.amount, payment_mode = EXCLUDED.payment_mode,
           receipt_ref = EXCLUDED.receipt_ref, signature = EXCLUDED.signature, updated_at = now()`,
        [
          id, viewer.uid, clean(input.studentName || viewer.displayName, 80), tutorId,
          tutor.displayName, amount, paymentMode,
          clean(input.receiptRef, 160), clean(input.signature, 160)
        ]
      );
      if (!wasActive) {
        await client.query(
          "UPDATE coach_tutors SET subscribers_count = subscribers_count + 1, updated_at = now() WHERE tutor_id = $1",
          [tutorId]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  router.delete("/subscriptions/:tutorId", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const tutorId = clean(req.params.tutorId, 128);
    const id = `${viewer.uid}_${tutorId}`.slice(0, 128);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query(
        "UPDATE coach_subscriptions SET status = 'cancelled', updated_at = now() WHERE id = $1 RETURNING status",
        [id]
      );
      if (rows[0]) {
        await client.query(
          "UPDATE coach_tutors SET subscribers_count = GREATEST(0, subscribers_count - 1), updated_at = now() WHERE tutor_id = $1",
          [tutorId]
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  // ---- Coaching sessions, messages & bargaining ----
  router.post("/sessions", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    await ensureUser(viewer);
    const input = req.body || {};
    const tutorId = clean(input.tutorId, 128);
    const { rows: tutorRows } = await db().query("SELECT * FROM coach_tutors WHERE tutor_id = $1 LIMIT 1", [tutorId]);
    if (!tutorRows[0]) return res.status(404).json({ error: "Tutor not found." });
    const tutor = mapTutor(tutorRows[0]);
    const sessionId = makeId("ses");
    const callType = cleanCallType(input.callType);
    const studentName = clean(input.studentName || viewer.displayName, 80) || "Student";
    const topic = clean(input.topic, 80) || tutor.topics[0] || "General law knowledge";
    const questionTitle = clean(input.questionTitle, 180);
    await db().query(
      `INSERT INTO coach_sessions (
         id, student_id, student_name, student_photo, tutor_id, tutor_name, tutor_photo,
         topic, question_id, question_title, call_type
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [sessionId, viewer.uid, studentName, viewer.photoURL, tutorId, tutor.displayName,
        tutor.photoURL, topic, clean(input.questionId, 128), questionTitle, callType]
    );
    if (viewer.uid !== tutorId) {
      await db().query(
        "UPDATE coach_tutors SET students_attending = students_attending + 1, updated_at = now() WHERE tutor_id = $1",
        [tutorId]
      );
    }
    const introText = questionTitle
      ? `Opened a free first-contact ${callType} discussion for "${questionTitle}".`
      : `Opened a free first-contact ${callType} session on ${topic}. Students do not pay on first contact — subscribe on the tutor profile to unlock study materials.`;
    await insertMessage({
      sessionId, senderId: viewer.uid, senderName: studentName, senderRole: "student",
      type: "call_event", body: introText
    });
    return res.status(201).json({ id: sessionId });
  }));

  router.post("/sessions/:id/messages", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    const input = req.body || {};
    const id = await insertMessage({
      sessionId: session.id,
      senderId: viewer.uid,
      senderName: input.senderName || viewer.displayName,
      senderRole: session.tutorId === viewer.uid ? "tutor" : "student",
      type: input.type || "text",
      body: clean(input.body, 2000),
      amount: money(input.amount)
    });
    return res.status(201).json({ id });
  }));

  router.patch("/sessions/:id/bargain", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    const role = session.tutorId === viewer.uid ? "tutor" : "student";
    const action = req.body?.action;
    if (action === "propose") {
      const amount = money(req.body?.amount, 1);
      await db().query(
        "UPDATE coach_sessions SET status = 'bargaining', bargain_amount = $2, bargain_proposed_by = $3, updated_at = now() WHERE id = $1",
        [session.id, amount, viewer.uid]
      );
      await insertMessage({
        sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName, senderRole: role,
        type: "bargain_offer",
        body: clean(req.body?.note, 500) || `Proposed an optional follow-up coaching fee of $${amount.toFixed(2)}.`,
        amount
      });
    } else if (action === "accept") {
      await db().query(
        "UPDATE coach_sessions SET status = 'agreed', agreed_amount = bargain_amount, updated_at = now() WHERE id = $1",
        [session.id]
      );
      await insertMessage({
        sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName, senderRole: role,
        type: "bargain_accept",
        body: `Accepted the agreed amount of $${num(session.bargainAmount).toFixed(2)}.`,
        amount: num(session.bargainAmount)
      });
    } else if (action === "decline") {
      await db().query(
        "UPDATE coach_sessions SET status = 'open', bargain_amount = 0, bargain_proposed_by = '', updated_at = now() WHERE id = $1",
        [session.id]
      );
      await insertMessage({
        sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName, senderRole: role,
        type: "bargain_decline",
        body: "Declined the proposal. First-contact coaching continues free of charge."
      });
    } else {
      return res.status(400).json({ error: "Unknown bargaining action." });
    }
    return res.json({ ok: true });
  }));

  router.patch("/sessions/:id/call", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    await db().query(
      "UPDATE coach_sessions SET call_type = $2, call_active = $3, updated_at = now() WHERE id = $1",
      [session.id, cleanCallType(req.body?.callType), Boolean(req.body?.callActive)]
    );
    return res.json({ ok: true });
  }));

  router.post("/sessions/:id/feedback", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    const kind = req.body?.kind === "tutor" ? "tutor" : "student";
    const feedback = clean(req.body?.comment, 1000);
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      if (kind === "student") {
        const rating = Math.min(5, Math.max(1, Math.round(Number(req.body?.rating) || 5)));
        await client.query(
          "UPDATE coach_sessions SET student_comment = $2, student_rating = $3, updated_at = now() WHERE id = $1",
          [session.id, feedback, rating]
        );
        if (session.studentRating === 0 && session.studentId !== session.tutorId) {
          await client.query(
            `UPDATE coach_tutors SET rating_sum = rating_sum + $2, rating_count = rating_count + 1,
               completed_sessions = completed_sessions + 1, updated_at = now()
             WHERE tutor_id = $1`,
            [session.tutorId, rating]
          );
        }
        await insertMessage({
          sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName,
          senderRole: "student", type: "feedback", body: `Rated ${rating}/5: "${feedback}"`
        });
      } else {
        const markCompleted = Boolean(req.body?.markCompleted) && (session.status === "open" || session.status === "paid");
        await client.query(
          `UPDATE coach_sessions SET tutor_feedback = $2,
             status = CASE WHEN $3 THEN 'completed' ELSE status END,
             updated_at = now()
           WHERE id = $1`,
          [session.id, feedback, markCompleted]
        );
        await insertMessage({
          sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName,
          senderRole: "tutor", type: "feedback", body: `Tutor feedback: "${feedback}"`
        });
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  // ---- Local escrow-test checkout (Stripe is intentionally not enabled) ----
  router.post("/checkout/create", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const input = req.body || {};
    const token = crypto.randomBytes(20).toString("hex");
    await db().query(
      `INSERT INTO coach_checkout_tokens (token, session_id, student_id, tutor_id, amount, purpose, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6, now() + interval '30 minutes')`,
      [token, clean(input.sessionId, 128), viewer.uid, clean(input.tutorId, 128),
        money(input.amount, 0), clean(input.purpose, 40) || "session"]
    );
    return res.json({ mode: "escrow_test", checkoutToken: token });
  }));

  router.post("/checkout/confirm", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const token = clean(req.body?.checkoutToken, 128);
    const { rows } = await db().query(
      "SELECT * FROM coach_checkout_tokens WHERE token = $1 AND used = false AND expires_at > now() LIMIT 1",
      [token]
    );
    const checkout = rows[0];
    if (!checkout || checkout.student_id !== viewer.uid) {
      return res.status(400).json({ error: "Checkout session expired or invalid." });
    }
    const amount = money(checkout.amount);
    const receiptRef = `ESCROW-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const signature = signReceipt({
      receiptRef, sessionId: checkout.session_id, studentId: checkout.student_id,
      tutorId: checkout.tutor_id, amount, currency: "USD"
    });
    await db().query("UPDATE coach_checkout_tokens SET used = true WHERE token = $1", [token]);
    return res.json({ verified: true, paymentMode: "escrow_test", receiptRef, signature, amount });
  }));

  router.post("/checkout/verify-stripe", requireAuth, (_req, res) => {
    return res.status(400).json({ error: "Stripe checkout is not enabled in this workspace." });
  });

  router.post("/sign-payout", requireAuth, requireAdmin, (req, res) => {
    const viewer = actor(req);
    const amount = money(req.body?.amount, 1);
    const tutorId = clean(req.body?.tutorId, 128);
    const payoutRef = `PAY-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const signature = signReceipt({
      receiptRef: payoutRef, sessionId: "payout", studentId: viewer.uid,
      tutorId, amount, currency: "USD"
    });
    return res.json({ verified: true, payoutRef, signature, amount });
  });

  router.post("/sessions/:id/payment", requireAuth, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const session = await getUserSession(clean(req.params.id, 128), viewer);
    if (!session) return res.status(404).json({ error: "Session not found." });
    const input = req.body || {};
    const amount = money(input.amount, 0);
    const receiptRef = clean(input.receiptRef, 160) || `ESCROW-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
    const signature = clean(input.signature, 160) || signReceipt({
      receiptRef, sessionId: session.id, studentId: session.studentId,
      tutorId: session.tutorId, amount, currency: "USD"
    });
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coach_payments
          (id, session_id, student_id, tutor_id, amount, currency, status, payment_mode, receipt_ref, signature)
         VALUES ($1,$2,$3,$4,$5,'USD','completed','escrow_test',$6,$7)`,
        [makeId("pay"), session.id, session.studentId, session.tutorId, amount, receiptRef, signature]
      );
      await client.query(
        `UPDATE coach_sessions SET status = 'paid', payment_status = 'paid',
           payment_ref = $2, payment_mode = 'escrow_test', updated_at = now()
         WHERE id = $1`,
        [session.id, receiptRef]
      );
      await insertMessage({
        sessionId: session.id, senderId: viewer.uid, senderName: viewer.displayName,
        senderRole: "student", type: "payment_receipt",
        body: `Payment of $${amount.toFixed(2)} verified (Escrow Test). Ref: ${receiptRef}`,
        amount
      });
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.json({ ok: true });
  }));

  router.post("/payouts", requireAuth, requireAdmin, asyncRoute(async (req, res) => {
    if (!configured()) return unavailable(res);
    const viewer = actor(req);
    const input = req.body || {};
    const tutorId = clean(input.tutorId, 128);
    const { rows: tutorRows } = await db().query("SELECT * FROM coach_tutors WHERE tutor_id = $1 LIMIT 1", [tutorId]);
    if (!tutorRows[0]) return res.status(404).json({ error: "Tutor not found." });
    const tutor = mapTutor(tutorRows[0]);
    const amount = money(input.amount, 1);
    const payoutRef = clean(input.payoutRef, 160);
    const signature = clean(input.signature, 160);
    const id = makeId("payadm");
    const client = await db().connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO coach_payouts
          (id, tutor_id, tutor_name, admin_email, amount, currency, progress_summary, note, payout_ref, signature, status)
         VALUES ($1,$2,$3,$4,$5,'USD',$6,$7,$8,$9,'paid')`,
        [id, tutorId, tutor.displayName, viewer.email, amount,
          clean(input.progressSummary, 260), clean(input.note, 400), payoutRef, signature]
      );
      await client.query(
        "UPDATE coach_tutors SET total_payouts = total_payouts + $2, updated_at = now() WHERE tutor_id = $1",
        [tutorId, amount]
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return res.status(201).json({
      payout: {
        id, tutorId, tutorName: tutor.displayName, adminEmail: viewer.email, amount,
        currency: "USD", progressSummary: clean(input.progressSummary, 260),
        note: clean(input.note, 400), payoutRef, signature, status: "paid"
      }
    });
  }));

  return router;
}
