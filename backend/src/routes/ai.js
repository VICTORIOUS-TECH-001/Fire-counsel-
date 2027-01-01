import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { rateLimitReply } from "../middleware/adminRateLimit.js";
import { AiError, aiConfig } from "../services/ai/providers.js";
import { describeUnifiedAi } from "../services/ai/victorious.js";
import { createVoiceSessionHandler } from "../services/ai/liveVoice.js";
import { CHAT_TASKS, createStudio } from "../services/ai/studio.js";
import { assembleAwareness, awarenessBrief } from "../services/learning/awareness.js";
import { captureAuthorityMentions } from "../services/learning/authorities.js";
import { recordTutorExchange } from "../services/learning/events.js";
import { ACTIONS, EXAM_DRAFT_CARD_TEXT, PAPER_BLOCKED_TEXT, directReplyFor as planDirectReply, guardReply, looksLikeTimedPaper, mergeClarificationAnswer, planMeta, planRequest } from "../services/intelligence/orchestrator.js";
import { createDraftFromAiMessage } from "../services/exams/draftFromMessage.js";
import {
  MEMORY_KEYS, extractMemories, firstNameOf, forgetLearnerMemory, learnerBrief, listLearnerMemory, loadLearnerProfile, saveLearnerMemories
} from "../services/intelligence/learnerMemory.js";
import { assessClarity, followUpsFor, personalOpening } from "../services/intelligence/tutorDialogue.js";
import { WisdomError, deleteWisdom, listWisdom, normalizeWisdomInput, saveWisdom } from "../services/intelligence/wisdom.js";

// Short, fixed replies for routing decisions the chat must not answer with a paper.
// Published course catalogue for the router. Unavailable catalogue means an
// empty list: a named subject is still used, so the request is never refused.
async function routingCourses(studioFactory, db, env) {
  try {
    return await studioFactory({ db, env }).listCourses();
  } catch {
    return [];
  }
}

export function directReplyFor(routing) {
  const meta = { intent: routing.intent, destination: routing.destination, confidence: routing.confidenceBand };
  if (routing.requiresClarification && routing.clarificationQuestion) {
    return { content: routing.clarificationQuestion, routing: { ...meta, clarification: true } };
  }
  if (routing.destination === "EXAM_WAITING_ROOM") {
    return {
      content: "A scheduled examination opens from its invitation link or from the Examiner. Open the [Examiner](examiner) to join the waiting room. The timer starts only when the examination is started.",
      routing: { ...meta, clarification: false }
    };
  }
  return null;
}
import { FEATURES, MAX_JOB_DEADLINE_MS, assertAiEntitlement, finishUsage, getAllowance, reserveUsage } from "../services/ai/quota.js";
import { attachmentSummary, validateAttachments } from "../services/ai/attachments.js";
import { buildDocx, buildPdf, documentFileName } from "../services/ai/documents.js";
import { logAiIncident } from "../services/ai/incidents.js";
import { findCachedAnswer, isCacheableQuestion, saveCachedAnswer } from "../services/ai/answerCache.js";
import { createLiveJobs } from "../services/ai/liveJobs.js";

// Non-critical writes (memory, usage, progress) must not fail the request, but a
// dropped write should leave a trace for operators instead of disappearing.
const warnFailure = (label) => (error) => {
  console.warn(`[AI] ${label} failed:`, error?.code || error?.name || "error");
};

const DEFAULT_FORMAT = { case: "pdf", notes: "docx", questions: "docx", chat: "pdf" };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODES = Object.keys(FEATURES);
const MODE_TITLES = { chat: "Chat", case: "Case analysis", notes: "Exam-ready notes", questions: "Question set" };

export function publicAiError(res, error) {
  if (error instanceof AiError) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error instanceof WisdomError) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error?.message === "DATABASE_URL is not configured.") return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
  if (error?.code === "42P01" || error?.code === "42703") return res.status(503).json({ error: "The AI database tables are not installed yet. Run the database migration workflow.", code: "AI_SCHEMA_NOT_READY" });
  console.error("AI route failed:", error?.code || error?.name || "unknown", error?.message);
  return res.status(503).json({ error: "The AI service is temporarily unavailable. Please try again.", code: "AI_UNAVAILABLE" });
}

// Persist partial output frequently enough for the chat poller to feel live,
// while still batching token updates to avoid a database write per token.
const PARTIAL_SAVE_MS = 800;
const MAX_QUEUED_JOBS = 40;

// The most recent messages, oldest first. A long conversation must always
// show its newest answer.
const LATEST_MESSAGES = "SELECT * FROM (SELECT * FROM ai_messages WHERE conversation_id = $1 ORDER BY id DESC LIMIT 200) latest ORDER BY id";

export const messageRow = (row) => {
  const { usage_id: _usageId, ...meta } = row.meta || {};
  if (meta.exam_hall === true) {
    const publicMeta = Object.fromEntries(["exam_hall", "exam_card", "duration_minutes", "needs_course", "candidates", "detection", "course", "past_questions", "library_passages", "library_search", "stage", "stage_detail", "queued", "exam_draft_id", "exam_draft_error", "destination", "routing", "guard" ]
      .filter(key => meta[key] !== undefined)
      .map(key => [key, meta[key]]));
    return {
      id: String(row.id), role: row.role, status: row.status,
      // The authoritative paper/answer guide stays server-side; chat gets a
      // compact launch card and opens the owned paper through the Exams API.
      content: row.status === "failed" || meta.needs_course === true || meta.exam_draft_error ? row.content
        : (meta.exam_draft_id && row.content === EXAM_DRAFT_CARD_TEXT ? row.content : ""),
      sources: [], attachments: row.attachments || [], meta: publicMeta,
      provider: row.provider, model: row.model, created_at: row.created_at
    };
  }
  // Rows written before the intelligence layer carry no routing metadata. A
  // timed paper stored in one of them is withheld here as well.
  const legacyPaper = !meta.routing && row.role === "assistant" && row.status === "done" && looksLikeTimedPaper(row.content, "strict");
  return {
    id: String(row.id), role: row.role, status: row.status, content: legacyPaper ? PAPER_BLOCKED_TEXT : row.content,
    sources: row.sources || [], attachments: row.attachments || [], meta,
    provider: row.provider, model: row.model, created_at: row.created_at
  };
};

function cleanOptions(mode, raw = {}) {
  const options = {};
  if (mode === "chat") {
    options.webSearch = raw.webSearch !== false;
    if (typeof raw.task === "string" && Object.hasOwn(CHAT_TASKS, raw.task)) options.task = raw.task;
    if (options.task === "mock") {
      const quiz = raw.quiz && typeof raw.quiz === "object" ? raw.quiz : {};
      options.webSearch = false;
      options.quiz = {
        count: Number.isInteger(quiz.count) ? Math.min(Math.max(quiz.count, 1), 30) : 10,
        type: ["mcq", "essay", "mixed"].includes(quiz.type) ? quiz.type : "mcq",
        minutes: Number.isInteger(quiz.minutes) ? Math.min(Math.max(quiz.minutes, 2), 180) : null
      };
    }
  }
  if (mode === "case" && typeof raw.caseQuery === "string") options.caseQuery = raw.caseQuery.trim().slice(0, 500);
  if (typeof raw.courseId === "string" && (raw.courseId === "auto" || UUID_RE.test(raw.courseId))) options.courseId = raw.courseId;
  if (mode === "notes") {
    options.allowResearch = raw.allowResearch === true;
    options.questionBank = raw.questionBank === true;
    if (typeof raw.topic === "string") options.topic = raw.topic.trim().slice(0, 300);
  }
  if (mode === "questions" && Number.isInteger(raw.count)) options.count = Math.min(Math.max(raw.count, 1), 20);
  return options;
}

// Hard limits per request. Past this the student gets a clear "try again"
// message instead of a reply that spins forever (and the use is not counted).
const DEADLINE_MS = { chat: 4 * 60_000, case: 14 * 60_000, notes: 12 * 60_000, questions: 10 * 60_000 };
export function jobDeadline(mode, env = process.env) {
  const custom = Number(env[`AI_${mode.toUpperCase()}_DEADLINE_MS`]);
  return Number.isFinite(custom) && custom >= 1_000 ? Math.min(custom, MAX_JOB_DEADLINE_MS) : DEADLINE_MS[mode] || 10 * 60_000;
}
const STAGES = new Set(["reading", "library", "searching", "checking", "researching_case", "detecting_course", "writing", "finishing"]);

/**
 * Runs a limited number of AI jobs at once on this (small) server with a hard
 * queue ceiling. `push(job, onStart)` reports back when the job actually leaves
 * the queue, so the page can show a real queue position instead of guessing.
 */
function createJobQueue(max, maxTotal = MAX_QUEUED_JOBS) {
  let running = 0;
  const waiting = [];
  const next = () => {
    if (running >= max || !waiting.length) return;
    running += 1;
    const { job, start } = waiting.shift();
    try { start?.(); } catch { /* display only */ }
    Promise.resolve().then(job).catch(() => {}).finally(() => { running -= 1; next(); });
  };
  return {
    push(job, onStart) {
      if (running + waiting.length >= maxTotal) return false;
      waiting.push({ job, start: onStart });
      next();
      return true;
    },
    /** How many jobs are ahead of a newly accepted request. */
    get position() { return waiting.length; },
    get full() { return running + waiting.length >= maxTotal; },
    get size() { return running + waiting.length; },
    get running() { return running; },
    get max() { return max; }
  };
}

// A browser-generated id lets the server recognise a resubmission (double tap,
// retry after a dropped connection) instead of spending the allowance twice.
const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{8,80}$/;

/**
 * What the STUDENT is shown when a job fails. Provider names, upstream reasons,
 * HTTP codes and stack traces are never included — they go to the administrator
 * (server log + alert email). Every message states that the use was refunded,
 * which the server guarantees by marking the reservation "failed".
 */
export function studentFailureMessage(error, { stage = null } = {}) {
  const code = String(error?.code || "");
  const notCounted = " This request was not counted.";
  const searchFailed = "Online search failed, so no unverified answer was written. Send it again, or turn off \"Search the web & check links\" for an answer from the AI's own knowledge.";
  // A provider outage during the retrieval step is explained as a search
  // failure, because that is the step the student can actually change.
  if (["searching", "researching_case", "checking"].includes(String(stage || ""))
    && ["PROVIDER_UNAVAILABLE", "PROVIDER_TIMEOUT", "PROVIDERS_UNAVAILABLE"].includes(code)) {
    return `${searchFailed}${notCounted}`;
  }
  if (["AI_DEADLINE", "PROVIDER_TIMEOUT", "TEST_TIMEOUT"].includes(code)) {
    return `Fire Counsel Ai took too long to finish this answer — the AI engine is busy or the connection was slow. Please send it again.${notCounted}`;
  }
  if (["PROVIDERS_UNAVAILABLE", "PROVIDER_UNAVAILABLE", "AI_UNAVAILABLE"].includes(code)) {
    return `Fire Counsel Ai could not reach its AI engine just now. The administrator has been alerted. Please send it again in a moment.${notCounted}`;
  }
  if (["PROVIDER_QUOTA", "PROVIDER_MONTHLY_QUOTA", "SEARCH_QUOTA"].includes(code)) {
    return `The AI service has reached its usage limit for the moment. The administrator has been alerted.${notCounted}`;
  }
  if (code === "PROVIDER_AUTH" || code === "AI_NOT_CONFIGURED") {
    return `The AI service is not set up correctly on the server right now. The administrator has been alerted.${notCounted}`;
  }
  if (["SEARCH_NOT_CONFIGURED", "SEARCH_UNAVAILABLE", "SEARCH_NO_RESULTS", "SEARCH_UNSUPPORTED"].includes(code)) {
    return `${searchFailed}${notCounted}`;
  }
  if (code === "EXAM_PAPER_INVALID") {
    return `I could not build a valid examination paper from that request. Tell me the topic, format (essay, MCQ or mixed), number of questions and time allowed together, then send it again.${notCounted}`;
  }
  if (code === "PROVIDER_SAFETY") return "Fire Counsel Ai declined this request for safety reasons. Please rephrase the question.";
  if (code === "PROVIDER_TOO_LARGE" || code === "PROVIDER_UNSUPPORTED") {
    return `This request was too large or too complex for the AI engine. Try a shorter message or fewer pages.${notCounted}`;
  }
  if (["PROVIDER_EMPTY", "PROVIDER_OUTPUT_LIMIT", "PROVIDER_INVALID_RESPONSE", "QUIZ_FAILED"].includes(code)) {
    return `Fire Counsel Ai could not produce a complete answer this time. Please send it again.${notCounted}`;
  }
  if (["AI_SCHEMA_NOT_READY", "DATABASE_NOT_CONFIGURED"].includes(code)) {
    return `Fire Counsel Ai is not fully set up on the server right now. The administrator has been alerted.${notCounted}`;
  }
  return `Fire Counsel Ai could not finish this answer. Please send it again.${notCounted}`;
}

export function createAiRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  env = process.env,
  studioFactory = createStudio,
  configured = () => Boolean(env.DATABASE_URL),
  parseBody = (_req, _res, next) => next()
} = {}) {
  const router = express.Router();
  const queue = createJobQueue(
    Math.min(Math.max(Number(env.AI_MAX_CONCURRENT_JOBS ?? 3) || 3, 1), 10),
    Math.min(Math.max(Number(env.AI_MAX_QUEUED_JOBS) || MAX_QUEUED_JOBS, 5), 200)
  );
  const activeConversations = new Set();
  const liveJobs = createLiveJobs({ dbProvider: () => poolProvider() });
  // Administrators can switch personal memory off (AI_LEARNER_MEMORY=false).
  // Retrieval, clarifications and saved notes keep working; only the durable
  // facts are not read or written.
  const learnerMemoryEnabled = !/^\s*(?:false|0|no|off)\s*$/i.test(String(env.AI_LEARNER_MEMORY ?? "true"));
  router.use(verifyToken);
  router.use(rateLimit({ windowMs: 15 * 60_000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false, keyGenerator: (req) => `ai:${req.user.uid}`, validate: false,
    handler: rateLimitReply("AI_RATE_LIMIT", "Too many AI requests from this account. Please wait a moment; nothing was counted.") }));
  // Photos and PDFs are read only now: the account is verified and inside its limit.
  router.use(parseBody);
  router.use((req, res, next) => {
    if (!configured()) return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });

  // Gemini Live voice: returns a short-lived token only; the key never leaves the server.
  router.post("/voice/session", createVoiceSessionHandler({ env }));

  router.get("/me", async (req, res) => {
    try {
      const config = aiConfig(env);
      const db = poolProvider();
      // A first name lets the page greet the student warmly. It is optional:
      // a brand-new account or an older database simply gets null.
      const [allowance, learner] = await Promise.all([
        getAllowance(db, req.user.uid, { env, isAdmin: req.user.admin }),
        loadLearnerProfile(db, req.user.uid).catch(() => null)
      ]);
      res.json({ data: {
        configured: config.configured,
        unified_ai: describeUnifiedAi(env),
        web_search: config.search.configured,
        search_providers: config.search.order.filter((name) => config[name].configured),
        email_verified: req.user.emailVerified,
        admin: req.user.admin,
        allowance,
        learner: learner ? { first_name: learner.firstName || null, name: learner.name || null, memory_count: learner.memoryCount || 0 } : null
      } });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/courses", async (req, res) => {
    try {
      const courses = await studioFactory({ db: poolProvider(), env }).listCourses();
      res.json({ data: courses.map((c) => ({ id: c.id, course_code: c.course_code, title: c.title, university: c.short_name || c.university || null })) });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/conversations", async (req, res) => {
    try {
      const mode = MODES.includes(req.query.mode) ? req.query.mode : null;
      const result = await poolProvider().query(
        `SELECT id, mode, title, updated_at FROM ai_conversations
          WHERE firebase_uid = $1 AND ($2::text IS NULL OR mode = $2) ORDER BY updated_at DESC LIMIT 50`, [req.user.uid, mode]);
      res.json({ data: result.rows });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/conversations/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Conversation not found.", code: "NOT_FOUND" });
    try {
      const db = poolProvider();
      const conversation = await db.query("SELECT id, mode, title, course_id, created_at, updated_at FROM ai_conversations WHERE id = $1 AND firebase_uid = $2", [req.params.id, req.user.uid]);
      if (!conversation.rows[0]) return res.status(404).json({ error: "Conversation not found.", code: "NOT_FOUND" });
      // A server restart can interrupt a job; never leave it spinning forever.
      await liveJobs.failInterrupted(db, req.params.id);
      const messages = await db.query(LATEST_MESSAGES, [req.params.id]);
      res.json({ data: { conversation: conversation.rows[0], messages: messages.rows.map(messageRow) } });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/conversations/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Conversation not found.", code: "NOT_FOUND" });
    try {
      const result = await poolProvider().query("DELETE FROM ai_conversations WHERE id = $1 AND firebase_uid = $2", [req.params.id, req.user.uid]);
      if (!result.rowCount) return res.status(404).json({ error: "Conversation not found.", code: "NOT_FOUND" });
      res.status(204).end();
    } catch (error) {
      // Without migration 018 the database keeps a chat that made an examination.
      // PostgreSQL 17+ reports a RESTRICT violation as 23001 (23503 before that).
      if (["23503", "23001"].includes(String(error?.code || ""))) return res.status(409).json({ error: "This chat created an examination, so it cannot be deleted while that examination is kept.", code: "CHAT_HAS_EXAM" });
      publicAiError(res, error);
    }
  });

  // Download an answer as a document: case analyses default to the casebook
  // PDF, exam notes and question papers to Word. Either format can be chosen.
  // The 009_ai_reliability migration adds ai_messages.request_id. Probing it
  // once means the site keeps working (without real idempotency) on a database
  // where the migration has not been run yet, instead of returning 503.
  let requestIdColumnReady = null;
  async function supportsRequestIds(db) {
    if (requestIdColumnReady !== null) return requestIdColumnReady;
    try {
      const result = await db.query("SELECT 1 AS ok FROM information_schema.columns WHERE table_name = 'ai_messages' AND column_name = 'request_id' LIMIT 1");
      requestIdColumnReady = Boolean(result.rows?.length);
    } catch (error) {
      if (error?.code !== "42P01") console.warn("[AI] could not check for ai_messages.request_id:", error?.code || error?.name);
      requestIdColumnReady = false;
    }
    return requestIdColumnReady;
  }

  // The conversation for an answer that did not need the AI engine: the open
  // one when the page names it, otherwise a new chat of its own.
  async function conversationForCachedAnswer({ seed, mode: conversationMode, courseId, conversationId, uid }) {
    const db = poolProvider();
    if (conversationId) {
      const found = await db.query("SELECT id, mode, title, course_id, created_at, updated_at FROM ai_conversations WHERE id = $1 AND firebase_uid = $2", [conversationId, uid]);
      if (found.rows[0]) return found.rows[0];
    }
    const created = await db.query(
      "INSERT INTO ai_conversations (firebase_uid, mode, title, course_id) VALUES ($1, $2, $3, $4) RETURNING id, mode, title, course_id, created_at, updated_at",
      [uid, conversationMode, String(seed || MODE_TITLES[conversationMode]).replace(/\s+/g, " ").trim().slice(0, 120) || MODE_TITLES[conversationMode], UUID_RE.test(courseId || "") ? courseId : null]);
    return created.rows[0];
  }

  router.get("/messages/:id/export", async (req, res) => {
    if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).json({ error: "Answer not found.", code: "NOT_FOUND" });
    try {
      const result = await poolProvider().query(
        `SELECT m.content, m.sources, m.status, m.role, m.model, m.meta, m.created_at, c.mode, c.title
           FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
          WHERE m.id = $1 AND c.firebase_uid = $2`, [req.params.id, req.user.uid]);
      const row = result.rows[0];
      if (!row || row.role !== "assistant" || row.status !== "done") return res.status(404).json({ error: "Answer not found.", code: "NOT_FOUND" });
      if (row.meta?.exam_hall === true) return res.status(409).json({ error: "Open the protected Examiner Hall card to review this paper.", code: "EXAM_PAPER_IN_EXAM_HALL" });
      const format = ["pdf", "docx"].includes(req.query.format) ? req.query.format : DEFAULT_FORMAT[row.mode] || "pdf";
      const title = `${MODE_TITLES[row.mode]}: ${row.title}`.slice(0, 160);
      const input = { title, markdown: row.content, sources: row.sources || [], generatedAt: new Date(row.created_at) };
      const buffer = format === "pdf" ? await buildPdf({ ...input, profile: row.mode === "case" ? "casebook" : "notes" }) : await buildDocx(input);
      res.set({
        "Content-Type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${documentFileName(title, format)}"`,
        "Content-Length": String(buffer.length),
        "X-Content-Type-Options": "nosniff"
      });
      return res.end(buffer);
    } catch (error) { return publicAiError(res, error); }
  });

  // ---- What Fire remembers (student-visible, student-deletable) -----------
  // The tutor's personalisation is not a black box: a student can read every
  // stored fact, remove one, or clear the whole memory.
  router.get("/memory", async (req, res) => {
    try {
      const facts = await listLearnerMemory(poolProvider(), req.user.uid);
      res.json({ data: { facts, labels: MEMORY_KEYS } });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/memory", async (req, res) => {
    try {
      const removed = await forgetLearnerMemory(poolProvider(), req.user.uid);
      res.json({ data: { removed } });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/memory/:key", async (req, res) => {
    if (!Object.hasOwn(MEMORY_KEYS, req.params.key)) return res.status(404).json({ error: "That memory does not exist.", code: "NOT_FOUND" });
    try {
      const removed = await forgetLearnerMemory(poolProvider(), req.user.uid, req.params.key);
      res.json({ data: { removed } });
    } catch (error) { publicAiError(res, error); }
  });

  // ---- Saved wisdom --------------------------------------------------------
  // Private notes belong to the student. Sharing is administrator-reviewed, so
  // a student's note can never silently become another student's teaching.
  router.get("/wisdom", async (req, res) => {
    try {
      res.json({ data: await listWisdom(poolProvider(), req.user.uid) });
    } catch (error) { publicAiError(res, error); }
  });

  router.post("/wisdom", async (req, res) => {
    try {
      const input = normalizeWisdomInput(req.body);
      const saved = await saveWisdom(poolProvider(), req.user.uid, input);
      res.status(201).json({ data: saved });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/wisdom/:id", async (req, res) => {
    try {
      const removed = await deleteWisdom(poolProvider(), req.user.uid, req.params.id);
      if (!removed) return res.status(404).json({ error: "That note was not found.", code: "NOT_FOUND" });
      res.json({ data: { removed: true } });
    } catch (error) { publicAiError(res, error); }
  });

  router.post("/messages", async (req, res) => {
    const db = (() => { try { return poolProvider(); } catch (error) { return error; } })();
    if (db instanceof Error) return publicAiError(res, db);
    // A browser-supplied id names this submission so a resend (double tap or a
    // retry after a dropped connection) returns the SAME job instead of
    // reserving another daily use.
    const rawRequestId = req.body?.request_id;
    const duplicateKey = typeof rawRequestId === "string" && REQUEST_ID_RE.test(rawRequestId) ? rawRequestId : null;
    const requestId = duplicateKey && await supportsRequestIds(db) ? duplicateKey : null;
    let usageId = null;
    let lockedConversationId = null;
    let mode = null;
    let stage = "accepting";
    // Loaded for chat so the tutor can use the student's name and remembered
    // study facts. Optional: a failure here never blocks an answer.
    let learnerProfile = null;
    try {
      if (!aiConfig(env).configured) throw new AiError(503, "The AI key is not configured on the server yet.", "AI_NOT_CONFIGURED");
      if (!req.user.emailVerified) throw new AiError(403, "Verify your email address before using Fire Counsel Ai (check your inbox, then sign in again).", "EMAIL_NOT_VERIFIED");
      if (queue.full) throw new AiError(503, "Fire Counsel Ai is handling many requests right now. Please try again in a moment.", "AI_QUEUE_FULL");
      mode = req.body?.mode;
      if (!MODES.includes(mode)) throw new AiError(400, "Choose chat, case, notes or questions.", "VALIDATION_ERROR");
      const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
      if (text.length > 60_000) throw new AiError(400, "Message is too long (maximum 60,000 characters).", "VALIDATION_ERROR");
      const attachments = validateAttachments(req.body?.attachments);
      const options = cleanOptions(mode, req.body?.options);
      // Free-chat requests like "set an exam for me" use the same protected
      // Question Setter + course RAG pipeline as the dedicated Questions tool.
      // Asking for a few practice questions does not satisfy this explicit intent.
      // Every chat prompt is classified first. Only a high-confidence exam
      // creation or scheduling request opens the Examiner route; practice
      // questions, explanations and ambiguous prompts stay in chat.
      // Hold the prompt: plan it (classify + course resolution), validate the
      // plan, and only then assign the function. Only a validated exam draft
      // plan reaches the Examiner pipeline.
      const routingCourseList = mode === "chat" ? await routingCourses(studioFactory, db, env) : [];
      // The planner may have asked a clarifying question (format, count, time)
      // in the previous message. The student's short reply is the answer to it,
      // so merge that answer into the original request: the plan is made from
      // their response — their time wins, "use your suggestion" takes the
      // suggestion — instead of misreading the bare reply as a new request.
      let planText = text;
      if (mode === "chat" && !options.task && typeof req.body?.conversation_id === "string" && req.body.conversation_id) {
        try {
          const pending = await db.query(
            `SELECT m.role, m.content, m.meta FROM ai_messages m
               JOIN ai_conversations c ON c.id = m.conversation_id
              WHERE m.conversation_id = $1 AND c.firebase_uid = $2
              ORDER BY m.id DESC LIMIT 2`, [req.body.conversation_id, req.user.uid]);
          const rows = pending.rows || [];
          const lastAssistant = rows[0]?.role === "assistant" ? rows[0] : null;
          const lastUser = rows[1]?.role === "user" ? rows[1] : null;
          if (lastAssistant?.meta?.routing?.clarification && lastUser) {
            const merged = mergeClarificationAnswer(lastUser.content, text, lastAssistant.meta);
            if (merged.planText) planText = merged.planText;
          }
        } catch { /* a missing table never blocks the message itself */ }
      }
      const plan = mode === "chat" ? planRequest(planText, { attachments, courses: routingCourseList, tool: options.task || null }) : null;
      const examHallRequest = mode === "questions" || (mode === "chat" && plan?.action === ACTIONS.EXAM_DRAFT);
      if (plan?.action === ACTIONS.EXAM_DRAFT) {
        if (plan.course?.id && !options.courseId) options.courseId = plan.course.id;
        options.subject = plan.subject;
        // "Time it 1 hours" (or the Take exam chooser) sets this paper's own
        // total. The server still owns the marks and the synchronized clock.
        const requestedMinutes = Number(plan.durationMinutes);
        if (Number.isInteger(requestedMinutes) && requestedMinutes >= 3 && requestedMinutes <= 120) {
          options.durationMinutes = requestedMinutes;
        } else if (/\b(?:use|take)\s+(?:the\s+)?default\b|\bdefault\s+(?:time|duration)\b|\bdefault\s+please\b/i.test(planText)) {
          // The student accepted the offered suggestion. There is no silent
          // 120-minute default: the offered time (3 minutes – 2 hours) is used.
          const suggested = Number(plan.suggestedDurationMinutes);
          options.durationMinutes = Number.isInteger(suggested) && suggested >= 3 && suggested <= 120 ? suggested : 45;
        }
      }
      const executionMode = examHallRequest ? "questions" : mode;
      if (!text && !attachments.length && !(mode === "case" && options.caseQuery)) throw new AiError(400, "Type a message or attach a file.", "VALIDATION_ERROR");

      // ---- Duplicate submission: same request id => same job, no new use. ----
      if (requestId) {
        const existing = await db.query(
          `SELECT m.id, m.status, c.id AS conversation_id
             FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
            WHERE m.request_id = $1 AND c.firebase_uid = $2 LIMIT 1`, [requestId, req.user.uid]);
        const found = existing.rows[0];
        // "Try again" after a failure keeps the same id, so an attempt that did
        // succeed is never charged twice. A failed one frees the id and runs.
        if (found?.status === "failed") {
          await db.query("UPDATE ai_messages SET request_id = NULL WHERE id = $1 AND status = 'failed'", [found.id]);
        } else if (found) {
          const messages = await db.query(LATEST_MESSAGES, [found.conversation_id]);
          return res.status(200).json({ data: { conversation: { id: found.conversation_id, mode }, messages: messages.rows.map(messageRow), duplicate: true } });
        }
      }

      // ---- Frequently asked question: reuse a fresh, already-checked answer. ----
      const faq = isCacheableQuestion({ mode, text, options, attachments, followUp: req.body?.conversation_id != null }, env);
      if (faq && !examHallRequest) {
        // A reused answer is still AI output: the paywall and pause rules apply
        // to it exactly as to a fresh answer. Reuse does not spend a daily use.
        await assertAiEntitlement(db, req.user.uid, { env, isAdmin: req.user.admin });
        const cached = await findCachedAnswer(db, { key: faq.key });
        if (cached) {
          const conversation = await conversationForCachedAnswer({
            seed: text || options.caseQuery || MODE_TITLES[mode], mode, courseId: options.courseId,
            conversationId: typeof req.body?.conversation_id === "string" ? req.body.conversation_id : null, uid: req.user.uid
          });
          const userMessage = (await db.query(
            "INSERT INTO ai_messages (conversation_id, role, content, attachments, meta) VALUES ($1, 'user', $2, $3::jsonb, $4::jsonb) RETURNING *",
            [conversation.id, text || options.caseQuery || "", JSON.stringify(attachmentSummary(attachments)), JSON.stringify({ options })])).rows[0];
          const answer = (await db.query(
            "INSERT INTO ai_messages (conversation_id, role, status, content, sources, meta, provider, model) VALUES ($1, 'assistant', 'done', $2, $3::jsonb, $4::jsonb, $5, $6) RETURNING *",
            [conversation.id, cached.content, JSON.stringify(cached.sources || []), JSON.stringify(cached.meta || {}), cached.provider, cached.model])).rows[0];
          await db.query("UPDATE ai_conversations SET updated_at = NOW() WHERE id = $1", [conversation.id]);
          lockedConversationId = null;
          return res.status(200).json({ data: { conversation, messages: [messageRow(userMessage), messageRow(answer)], cached: true, request_id: requestId } });
        }
      }

      // ---- Direct replies: no model call and no daily use. ----
      // A clarifying question when the intent is unclear (including an upload
      // with no instruction), or a pointer to the Examiner for joining or
      // starting an existing exam.
      const directReply = plan && (text || attachments.length) ? planDirectReply(plan) : null;
      if (directReply) {
        const conversation = await conversationForCachedAnswer({
          seed: text, mode, courseId: options.courseId,
          conversationId: typeof req.body?.conversation_id === "string" ? req.body.conversation_id : null, uid: req.user.uid
        });
        const userMessage = (await db.query(
          "INSERT INTO ai_messages (conversation_id, role, content, attachments, meta) VALUES ($1, 'user', $2, $3::jsonb, $4::jsonb) RETURNING *",
          [conversation.id, text, JSON.stringify(attachmentSummary(attachments)), JSON.stringify({ options })])).rows[0];
        const reply = (await db.query(
          "INSERT INTO ai_messages (conversation_id, role, status, content, sources, meta) VALUES ($1, 'assistant', 'done', $2, '[]'::jsonb, $3::jsonb) RETURNING *",
          [conversation.id, directReply.content, JSON.stringify({ routing: directReply.routing })])).rows[0];
        await db.query("UPDATE ai_conversations SET updated_at = NOW() WHERE id = $1", [conversation.id]);
        return res.status(200).json({ data: { conversation, messages: [messageRow(userMessage), messageRow(reply)], routing: directReply.routing, request_id: requestId } });
      }

      // ---- Tutor clarification: one short question instead of guessing. ----
      // Only a genuinely vague chat message triggers this (see
      // assessClarity). It costs no daily use and no model call, and offers
      // tappable starting points so the student is never left stuck.
      learnerProfile = mode === "chat" && learnerMemoryEnabled ? await loadLearnerProfile(db, req.user.uid).catch(() => null) : null;
      const clarity = mode === "chat"
        ? assessClarity(text, { attachments, hasContext: Boolean(req.body?.conversation_id), task: options.task })
        : null;
      if (clarity) {
        const firstName = learnerProfile?.firstName || "";
        const content = `${personalOpening(firstName)}${clarity.question}\n\nPick one below or type it in your own words — I'll take it from there.`;
        // A conversation id supplied here must belong to this student. A
        // clarification never silently opens a different conversation.
        const requestedConversationId = typeof req.body?.conversation_id === "string" ? req.body.conversation_id : null;
        let conversation;
        if (requestedConversationId) {
          if (!UUID_RE.test(requestedConversationId)) throw new AiError(404, "Conversation not found.", "NOT_FOUND");
          const found = await db.query(
            "SELECT id, mode, title, course_id, created_at, updated_at FROM ai_conversations WHERE id = $1 AND firebase_uid = $2",
            [requestedConversationId, req.user.uid]);
          conversation = found.rows[0];
          if (!conversation) throw new AiError(404, "Conversation not found.", "NOT_FOUND");
          if (conversation.mode !== mode) throw new AiError(400, "This conversation belongs to a different AI tool.", "VALIDATION_ERROR");
        } else {
          conversation = await conversationForCachedAnswer({
            seed: text || "Let's get started", mode, courseId: options.courseId, conversationId: null, uid: req.user.uid
          });
        }
        const userMessage = (await db.query(
          "INSERT INTO ai_messages (conversation_id, role, content, attachments, meta) VALUES ($1, 'user', $2, $3::jsonb, $4::jsonb) RETURNING *",
          [conversation.id, text || "(start)", JSON.stringify(attachmentSummary(attachments)), JSON.stringify({ options })])).rows[0];
        const suggestions = (clarity.options || []).slice(0, 4).map((option) => ({ label: option.label, value: option.value, fill: true }));
        const reply = (await db.query(
          "INSERT INTO ai_messages (conversation_id, role, status, content, sources, meta) VALUES ($1, 'assistant', 'done', $2, '[]'::jsonb, $3::jsonb) RETURNING *",
          [conversation.id, content, JSON.stringify({
            clarification: true,
            clarification_kind: clarity.kind,
            suggestions,
            tutor: { name_used: Boolean(firstName) },
            routing: { intent: plan?.intent || "UNKNOWN", destination: "AI_CHAT", clarification: true, reason: clarity.reason }
          })])).rows[0];
        if (learnerMemoryEnabled) {
          await saveLearnerMemories(db, req.user.uid, extractMemories(text, { courses: routingCourseList })).catch(warnFailure("learner memory save"));
        }
        await db.query("UPDATE ai_conversations SET updated_at = NOW() WHERE id = $1", [conversation.id]);
        return res.status(200).json({ data: { conversation, messages: [messageRow(userMessage), messageRow(reply)], routing: { clarification: true }, request_id: requestId } });
      }

      let conversation;
      const conversationId = req.body?.conversation_id;
      if (conversationId != null) {
        if (typeof conversationId !== "string" || !UUID_RE.test(conversationId)) throw new AiError(404, "Conversation not found.", "NOT_FOUND");
        if (activeConversations.has(conversationId)) throw new AiError(409, "Fire Counsel Ai is still working on your previous message in this conversation.", "BUSY");
        activeConversations.add(conversationId);
        lockedConversationId = conversationId;
        const found = await db.query("SELECT id, mode, title, course_id, created_at, updated_at FROM ai_conversations WHERE id = $1 AND firebase_uid = $2", [conversationId, req.user.uid]);
        conversation = found.rows[0];
        if (!conversation) throw new AiError(404, "Conversation not found.", "NOT_FOUND");
        if (conversation.mode !== mode) throw new AiError(400, "This conversation belongs to a different AI tool.", "VALIDATION_ERROR");
        await liveJobs.failInterrupted(db, conversationId);
        const busy = await db.query("SELECT 1 FROM ai_messages WHERE conversation_id = $1 AND status = 'pending' LIMIT 1", [conversationId]);
        if (busy.rows.length) throw new AiError(409, "Fire Counsel Ai is still working on your previous message in this conversation.", "BUSY");
      }

      usageId = await reserveUsage(db, req.user.uid, executionMode, { env, isAdmin: req.user.admin });

      // Remember the small durable facts in this message (a preferred name, a
      // level, a topic they find hard). Fire and forget: memory must never
      // delay or fail an answer, and the student can delete it any time.
      const memoryCandidates = mode === "chat" && learnerMemoryEnabled ? extractMemories(text, { courses: routingCourseList }) : [];
      if (memoryCandidates.length) {
        saveLearnerMemories(db, req.user.uid, memoryCandidates).catch(warnFailure("learner memory save"));
        // The answer for THIS message should already use what the student just
        // told us, without waiting for another read.
        if (learnerProfile) {
          for (const item of memoryCandidates) learnerProfile.memories[item.key] = item.value;
          learnerProfile.firstName = firstNameOf(learnerProfile);
        }
      }

      if (!conversation) {
        const seed = (options.caseQuery || text || attachments[0]?.name || MODE_TITLES[mode]).replace(/\s+/g, " ").trim();
        const created = await db.query(
          "INSERT INTO ai_conversations (firebase_uid, mode, title, course_id) VALUES ($1, $2, $3, $4) RETURNING id, mode, title, course_id, created_at, updated_at",
          [req.user.uid, mode, seed.slice(0, 120) || MODE_TITLES[mode], UUID_RE.test(options.courseId || "") ? options.courseId : null]);
        conversation = created.rows[0];
        activeConversations.add(conversation.id);
        lockedConversationId = conversation.id;
      }
      const history = (await db.query(
        "SELECT role, content FROM ai_messages WHERE conversation_id = $1 AND status = 'done' ORDER BY id DESC LIMIT 12", [conversation.id]
      )).rows.reverse().map((row) => ({ role: row.role, text: row.content }));
      const question = text || options.caseQuery || "";
      // "Try again" repeats a question whose first attempt failed. The engine
      // gets it once, not twice in a row.
      while (history.at(-1)?.role === "user" && history.at(-1).text === question) history.pop();
      const userMessage = (await db.query(
        "INSERT INTO ai_messages (conversation_id, role, content, attachments, meta) VALUES ($1, 'user', $2, $3::jsonb, $4::jsonb) RETURNING *",
        [conversation.id, question, JSON.stringify(attachmentSummary(attachments)), JSON.stringify({ options })])).rows[0];
      let pending;
      const queueAhead = queue.position + (queue.running >= queue.max ? 1 : 0);
      try {
        const pendingMeta = { queued: queueAhead > 0, queue_position: queueAhead || undefined, request_id: requestId || duplicateKey || undefined, usage_id: String(usageId), ...(examHallRequest ? { exam_hall: true } : {}) };
        pending = (await db.query(
          requestId
            ? "INSERT INTO ai_messages (conversation_id, role, status, meta, request_id) VALUES ($1, 'assistant', 'pending', $2::jsonb, $3) RETURNING *"
            : "INSERT INTO ai_messages (conversation_id, role, status, meta) VALUES ($1, 'assistant', 'pending', $2::jsonb) RETURNING *",
          requestId ? [conversation.id, JSON.stringify(pendingMeta), requestId] : [conversation.id, JSON.stringify(pendingMeta)])).rows[0];
      } catch (insertError) {
        if (insertError?.code === "23505") {
          await db.query("DELETE FROM ai_messages WHERE id = $1", [userMessage.id]).catch(() => {});
          throw new AiError(409, "Fire Counsel Ai is still working on your previous message in this conversation.", "BUSY");
        }
        throw insertError;
      }
      await db.query("UPDATE ai_conversations SET updated_at = NOW() WHERE id = $1", [conversation.id]);

      liveJobs.add(pending.id);
      const jobUsage = usageId;
      const jobConversationId = lockedConversationId;
      const jobStartedAt = pending.created_at || new Date();
      const accepted = queue.push(async () => {
        const controller = new AbortController();
        let settled = false;
        let timer;
        let lastStage = "";
        // Live progress for the "Fire is coming" screen; ignored once finished.
        const onProgress = (target, detail = "") => {
          if (settled || !STAGES.has(target)) return;
          stage = target;
          const key = `${target}|${detail}`;
          if (key === lastStage) return;
          lastStage = key;
          db.query("UPDATE ai_messages SET meta = COALESCE(meta, '{}'::jsonb) || $2::jsonb, updated_at = NOW() WHERE id = $1 AND status = 'pending'",
            [pending.id, JSON.stringify({ stage: target, stage_detail: String(detail).slice(0, 160), stage_at: new Date().toISOString() })]).catch(warnFailure("progress update"));
        };
        // Word-by-word answers: the text written so far is saved periodically
        // while the job is pending, so the page can show it growing without WAL churn.
        let partialText = "";
        let partialSaved = "";
        let partialTimer = null;
        let partialAt = 0;
        const savePartial = () => {
          partialTimer = null;
          if (settled || partialText === partialSaved) return;
          partialSaved = partialText;
          partialAt = Date.now();
          db.query("UPDATE ai_messages SET content = $2, meta = COALESCE(meta, '{}'::jsonb) || $3::jsonb, updated_at = NOW() WHERE id = $1 AND status = 'pending'",
            [pending.id, partialText, JSON.stringify({ stage: "writing", streaming: Boolean(partialText) })]).catch(warnFailure("partial update"));
        };
        const onPartial = (textSoFar) => {
          if (settled) return;
          partialText = String(textSoFar || "").slice(0, 200_000);
          if (partialTimer) return;
          partialTimer = setTimeout(savePartial, Math.max(0, PARTIAL_SAVE_MS - (Date.now() - partialAt)));
        };
        // The student sees ONE friendly line; the administrator gets the real
        // reason (provider / router / database) by log and email.
        const fail = async (error, message = studentFailureMessage(error, { stage }), code = null) => {
          if (settled) return;
          settled = true;
          controller.abort();
          const failureCode = code || error?.code || "AI_FAILED";
          await db.query("UPDATE ai_messages SET status = 'failed', content = $2, meta = $3::jsonb, updated_at = NOW() WHERE id = $1 AND status = 'pending'",
            [pending.id, message, JSON.stringify({ code: failureCode, request_id: requestId || undefined })]).catch(warnFailure("failure status update"));
          await finishUsage(db, jobUsage, "failed").catch(warnFailure("usage finish"));
          await logAiIncident(db, {
            error: error || Object.assign(new Error(message), { code: failureCode }),
            code: failureCode, stage, mode, requestId, uid: req.user.uid, env,
            detail: { conversation_id: String(conversation.id), tool: mode, elapsed_ms: Date.now() - new Date(jobStartedAt).getTime() }
          });
        };
        const deadline = new Promise((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve();
          }, jobDeadline(executionMode, env));
        });
        try {
          onProgress(attachments.length ? "reading" : "library");
          const studio = studioFactory({ db, env, signal: controller.signal, researchCacheScope: req.user.uid });
          // Relevant, bounded evidence from earlier sessions. Optional: a
          // missing migration or an empty history never blocks the answer.
          const awareness = executionMode === "questions" ? null : await assembleAwareness(db, req.user.uid, {
            text,
            courseId: options.courseId || null,
            courseName: learnerProfile?.courses?.[0] || "",
            topic: plan?.subject || "",
            includeProfile: learnerMemoryEnabled
          }).catch(() => null);
          const work = Promise.resolve().then(() => studio.run(executionMode, { history, text, attachments, options, isAdmin: req.user.admin, onProgress, onPartial, signal: controller.signal, learner: learnerProfile, awareness }));
          const result = await Promise.race([work, deadline.then(() => null)]);
          if (!result) {
            work.catch(() => {});
            await fail(new AiError(504, `Job exceeded its ${Math.round(jobDeadline(executionMode, env) / 1000)} s deadline.`, "AI_DEADLINE"));
            return;
          }
          if (settled) return;
          settled = true;
          stage = "saving";
          // Check the reply before delivery: a timed paper never reaches the chat.
          const guard = plan ? guardReply(plan, result) : { content: result.content, blocked: false, reason: null };
          let content = guard.content;
          const resultMeta = {
            ...(result.meta || {}), ...(examHallRequest ? { exam_hall: true } : {}),
            ...(examHallRequest && options.durationMinutes ? { duration_minutes: options.durationMinutes } : {}),
            ...(requestId ? { request_id: requestId } : {}),
            ...(plan ? { routing: planMeta(plan), ...(guard.reason ? { guard: guard.reason } : {}) } : {})
          };
          // Up to four concrete next steps continue the lesson from the
          // student's own question, plus one step suggested by what the tutor
          // silently remembers (what they find hard, their exam date, their
          // goal). They are ordinary messages, not commands.
          if (mode === "chat" && !examHallRequest) {
            const followUps = followUpsFor({ mode, task: options.task, learner: learnerProfile });
            if (followUps.length) resultMeta.suggestions = followUps.slice(0, 5);
          }
          // An examination is saved as an Examiner draft before the chat says so,
          // so "open Examiner setup" always points at a saved draft.
          if (examHallRequest && resultMeta.exam_hall === true && !result.needsCourse) {
            try {
              const draft = await createDraftFromAiMessage(db, req.user.uid, pending.id, {
                row: { id: pending.id, role: "assistant", status: "done", content: "", meta: resultMeta, mode: "questions", course_id: resultMeta.course?.id || null }
              });
              resultMeta.exam_draft_id = String(draft.examId);
              resultMeta.destination = "EXAMINER_SETUP";
              content = EXAM_DRAFT_CARD_TEXT;
            } catch (draftError) {
              const known = Boolean(draftError?.status) && typeof draftError.message === "string";
              resultMeta.exam_draft_error = String(draftError?.code || "EXAM_CREATE_FAILED");
              content = known ? draftError.message : "The examination could not be saved as a draft. Please try again.";
              await logAiIncident(db, { error: draftError, code: resultMeta.exam_draft_error, stage: "saving", mode, requestId, uid: req.user.uid, env,
                detail: { draft: true, conversation_id: String(conversation.id) } }).catch(warnFailure("draft event"));
            }
          }
          await db.query(
            "UPDATE ai_messages SET status = 'done', content = $2, sources = $3::jsonb, meta = $4::jsonb, provider = $5, model = $6, updated_at = NOW() WHERE id = $1 AND status = 'pending'",
            [pending.id, content, JSON.stringify(guard.blocked ? [] : (result.sources || [])), JSON.stringify(resultMeta), result.provider, result.model]);
          // Any authority the tutor mentioned is queued for administrator
          // review. It is never published from the AI answer itself.
          if (mode === "chat" && !examHallRequest && !result.needsCourse && !guard?.blocked) {
            captureAuthorityMentions(db, req.user.uid, {
              text: content,
              messageId: pending.id,
              conversationId: conversation.id
            }).catch(warnFailure("activity write"));
          }
          // Continuous conversational memory: the exchange is stored as
          // unassessed evidence and summarised into its learning session. It
          // never blocks or fails the answer.
          if (mode === "chat" && !examHallRequest && !result.needsCourse) {
            recordTutorExchange(db, req.user.uid, {
              conversationId: conversation.id,
              courseId: options.courseId || null,
              courseName: resultMeta.course?.label || "",
              topic: plan?.subject || "",
              question: text,
              answer: content,
              messageId: pending.id,
              evidence: { task: options.task || null, exam_hall: false }
            }).catch(warnFailure("activity write"));
          }
          // Asking the student to choose a course is not counted as a use.
          await finishUsage(db, jobUsage, result.needsCourse ? "failed" : "completed", { provider: result.provider, model: result.model });
          // Only plain, general chat answers are reused for other students: never
          // one written around this student's name, level, notes or progress, or
          // on passages only their institution may read. What is stored is the
          // text that was delivered, after the paper check.
          const personal = Boolean(learnerBrief(learnerProfile) || awarenessBrief(awareness) || result.meta?.wisdom_used || result.meta?.members_only);
          if (faq && !personal && !guard.blocked && !examHallRequest && !result.needsCourse) {
            const { request_id: _ownRequest, ...sharedMeta } = resultMeta;
            await saveCachedAnswer(db, { key: faq.key, mode, question: faq.question, result: { ...result, content, meta: sharedMeta }, ttlMs: faq.ttlMs }, env);
          }
        } catch (error) {
          await fail(error);
        } finally {
          clearTimeout(timer);
          clearTimeout(partialTimer);
          controller.abort();
          liveJobs.remove(pending.id);
          if (jobConversationId) activeConversations.delete(jobConversationId);
        }
      }, () => {
        // The job has left the queue and is now running: clear the position hint.
        db.query("UPDATE ai_messages SET meta = COALESCE(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1 AND status = 'pending'",
          [pending.id, JSON.stringify({ queued: false, started: true })]).catch(warnFailure("queue status update"));
      });
      if (!accepted) {
        liveJobs.remove(pending.id);
        await db.query("UPDATE ai_messages SET status = 'failed', content = 'Fire Counsel Ai is full right now. Please try again in a moment.', updated_at = NOW() WHERE id = $1", [pending.id]).catch(warnFailure("queue failure update"));
        throw new AiError(503, "Fire Counsel Ai is handling many requests right now. Please try again in a moment.", "AI_QUEUE_FULL");
      }
      usageId = null;
      lockedConversationId = null;

      res.status(202).json({ data: { conversation, messages: [messageRow(userMessage), messageRow(pending)], request_id: requestId, queue_position: queueAhead } });
    } catch (error) {
      if (lockedConversationId) activeConversations.delete(lockedConversationId);
      if (usageId) await finishUsage(db, usageId, "failed").catch(warnFailure("usage finish"));
      // Administrative trail: which layer failed, with the request id that ties
      // the student's screenshot to the server log and alert email.
      if (!["VALIDATION_ERROR", "NOT_FOUND", "BUSY", "EMAIL_NOT_VERIFIED"].includes(String(error?.code || ""))) {
        await logAiIncident(db, { error, code: error?.code || "AI_ROUTE_FAILED", stage, mode, requestId, uid: req.user?.uid, env,
          detail: { rejected_before_queue: true } });
      }
      publicAiError(res, error);
    }
  });

  router.onClose = () => liveJobs.close();
  return router;
}
