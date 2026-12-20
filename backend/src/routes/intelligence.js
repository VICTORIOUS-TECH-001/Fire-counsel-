// Student-facing Learning Intelligence API. Every record is scoped by the
// Firebase UID resolved by verifyFirebaseToken; no request body can choose a
// student identity, score or mastery value.
import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import {
  AuthorityError, awarenessFor, buildRecommendations, completeRecommendation,
  extractAuthorityMentions,
  completeReview, consolidateUser, deleteLearnerData, dueReviews, learningOverview, listAuthorities,
  listCandidates, listEvents, listMastery, listMisconceptions, listOwnCandidates, listRecommendations,
  listSessions, reviewTimeline, reviewCandidate, submitAuthorityCandidate
} from "../services/learning/engine.js";
import { applyRetention, listAudit, refreshSharedInsights, listSharedInsights } from "../services/learning/consolidation.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(res, error, fallback = "Learning intelligence request failed.") {
  const status = Number(error?.status) || 503;
  if (status >= 500) console.error("Learning intelligence request failed:", error?.code || error?.name || "unknown");
  return res.status(status).json({
    error: status >= 500 ? fallback : error.message,
    code: error?.code || (status >= 500 ? "INTELLIGENCE_UNAVAILABLE" : "VALIDATION_ERROR")
  });
}

function uidOf(req) {
  return req.user?.uid || null;
}

function configuredGate(configured) {
  return (req, res, next) => configured() ? next() : res.status(503).json({
    error: "Learning intelligence needs the database to be configured.",
    code: "INTELLIGENCE_NOT_CONFIGURED"
  });
}

export function createIntelligenceRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  configured = () => Boolean(process.env.DATABASE_URL)
} = {}) {
  const router = express.Router();
  router.use(express.json({ limit: "64kb" }));
  router.use(verifyToken, configuredGate(configured));
  router.use(rateLimit({
    windowMs: 15 * 60_000,
    limit: 240,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: req => `learning:${req.user?.uid || "anonymous"}`,
    validate: false
  }));

  router.get("/context", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const data = await awarenessFor(poolProvider(), uid, {
        text: typeof req.query.text === "string" ? req.query.text.slice(0, 2000) : "",
        courseId: UUID_RE.test(String(req.query.course_id || "")) ? req.query.course_id : null,
        courseName: typeof req.query.course === "string" ? req.query.course.slice(0, 200) : "",
        topic: typeof req.query.topic === "string" ? req.query.topic.slice(0, 200) : ""
      });
      return res.json({ data });
    } catch (error) { return fail(res, error, "Learning context could not be assembled."); }
  });

  router.get("/overview", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const courseId = UUID_RE.test(String(req.query.course_id || "")) ? req.query.course_id : null;
      return res.json({ data: await learningOverview(poolProvider(), uid, { courseId }) });
    } catch (error) { return fail(res, error, "Learning overview could not be loaded."); }
  });

  router.get("/mastery", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const courseId = UUID_RE.test(String(req.query.course_id || "")) ? req.query.course_id : null;
      return res.json({ data: { mastery: await listMastery(poolProvider(), uid, { courseId, limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Mastery could not be loaded."); }
  });

  router.get("/events", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      return res.json({ data: { events: await listEvents(poolProvider(), uid, { limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Learning events could not be loaded."); }
  });

  router.get("/misconceptions", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      return res.json({ data: { misconceptions: await listMisconceptions(poolProvider(), uid, {
        status: ["active", "improving", "resolved"].includes(req.query.status) ? req.query.status : null,
        limit: req.query.limit
      }) } });
    } catch (error) { return fail(res, error, "Misconceptions could not be loaded."); }
  });

  router.get("/reviews", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const db = poolProvider();
      return res.json({ data: { due: await dueReviews(db, uid), history: await reviewTimeline(db, uid) } });
    } catch (error) { return fail(res, error, "Revision schedule could not be loaded."); }
  });

  router.post("/reviews/:itemId/complete", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      if (!UUID_RE.test(String(req.params.itemId))) return res.status(400).json({ error: "Invalid review card.", code: "VALIDATION_ERROR" });
      const rating = req.body?.rating;
      if (!["again", "hard", "good", "easy"].includes(rating)) {
        return res.status(400).json({ error: "Choose again, hard, good or easy.", code: "REVIEW_RATING_INVALID" });
      }
      const result = await completeReview(poolProvider(), uid, req.params.itemId, rating);
      if (!result) return res.status(404).json({ error: "Review card not found.", code: "REVIEW_NOT_FOUND" });
      return res.json({ data: result });
    } catch (error) { return fail(res, error, "Review could not be saved."); }
  });

  router.get("/recommendations", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const db = poolProvider();
      const generated = req.query.build === "1" ? await buildRecommendations(db, uid) : [];
      return res.json({ data: {
        recommendations: await listRecommendations(db, uid, {
          status: ["open", "done", "dismissed"].includes(req.query.status) ? req.query.status : "open"
        }),
        generated
      } });
    } catch (error) { return fail(res, error, "Recommendations could not be loaded."); }
  });

  router.post("/recommendations/:id/complete", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      if (!UUID_RE.test(String(req.params.id))) return res.status(400).json({ error: "Invalid recommendation.", code: "VALIDATION_ERROR" });
      const status = req.body?.status === "dismissed" ? "dismissed" : "done";
      const result = await completeRecommendation(poolProvider(), uid, req.params.id, status);
      if (!result) return res.status(404).json({ error: "Recommendation not found.", code: "RECOMMENDATION_NOT_FOUND" });
      return res.json({ data: result });
    } catch (error) { return fail(res, error, "Recommendation could not be updated."); }
  });

  router.get("/sessions", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      return res.json({ data: { sessions: await listSessions(poolProvider(), uid, { limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Learning sessions could not be loaded."); }
  });

  // Student self-service erasure. The token owns the row set; a separate
  // "forget" endpoint under /ai/memory remains available for AI memory only.
  router.delete("/data", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      if (String(req.body?.confirm || "") !== "DELETE") {
        return res.status(400).json({ error: "Send {\"confirm\":\"DELETE\"} to erase your learning evidence.", code: "DELETE_CONFIRMATION_REQUIRED" });
      }
      return res.json({ data: await deleteLearnerData(poolProvider(), uid) });
    } catch (error) { return fail(res, error, "Learning data could not be erased."); }
  });

  router.post("/consolidate", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      return res.json({ data: await consolidateUser(poolProvider(), uid) });
    } catch (error) { return fail(res, error, "Learning consolidation failed."); }
  });

  // Shared, verified knowledge is readable by every signed-in student. A
  // submission only creates a candidate; it never writes to this list.
  router.get("/authorities", async (req, res) => {
    try {
      return res.json({ data: { authorities: await listAuthorities(poolProvider(), {
        query: typeof req.query.q === "string" ? req.query.q : "",
        limit: req.query.limit
      }) } });
    } catch (error) { return fail(res, error, "Authorities could not be loaded."); }
  });

  // Detection only. Extraction never writes to the shared repository; the
  // student can then submit a specific case for administrator review.
  // The student can inspect their own submissions without seeing anyone
  // else's queue or contributor identity.
  router.get("/authorities/candidates", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      return res.json({ data: { candidates: await listOwnCandidates(poolProvider(), uid, { limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Authority submissions could not be loaded."); }
  });

  router.post("/authorities/extract", async (req, res) => {
    try {
      if (!uidOf(req)) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      const text = typeof req.body?.text === "string" ? req.body.text.slice(0, 30000) : "";
      if (text.trim().length < 3) return res.status(400).json({ error: "Paste some text to scan.", code: "AUTHORITY_TEXT_REQUIRED" });
      return res.json({ data: {
        mentions: extractAuthorityMentions(text),
        notice: "Mentions are suggestions for review. Only an administrator-approved authority with a confirmed source becomes shared knowledge."
      } });
    } catch (error) { return fail(res, error, "Authority extraction failed."); }
  });

  router.post("/authorities/candidates", async (req, res) => {
    try {
      const uid = uidOf(req);
      if (!uid) return res.status(401).json({ error: "Not authenticated.", code: "UNAUTHORIZED" });
      // A student submission is always labelled as such. Only the server-side
      // AI capture may set source_type 'ai' or attach answer provenance.
      const input = req.body || {};
      const result = await submitAuthorityCandidate(poolProvider(), uid, {
        case_name: input.case_name,
        citation: input.citation,
        principle: input.principle,
        source_type: "student"
      });
      return res.status(result.duplicate ? 200 : 202).json({ data: result });
    } catch (error) {
      if (error instanceof AuthorityError) return fail(res, error);
      return fail(res, error, "Authority submission could not be queued.");
    }
  });

  return router;
}

export function createAdminIntelligenceRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  requestGate = (_req, _res, next) => next(),
  configured = () => Boolean(process.env.DATABASE_URL)
} = {}) {
  const router = express.Router();
  router.use(express.json({ limit: "128kb" }));
  router.use(verifyToken, requireAdmin, requestGate, configuredGate(configured));

  router.get("/candidates", async (req, res) => {
    try {
      return res.json({ data: { candidates: await listCandidates(poolProvider(), {
        status: req.query.status, limit: req.query.limit,
        sourceType: req.query.source || null
      }) } });
    } catch (error) { return fail(res, error, "Authority queue could not be loaded."); }
  });

  router.put("/candidates/:id", async (req, res) => {
    try {
      const result = await reviewCandidate(poolProvider(), req.user.uid, req.params.id, req.body || {});
      return res.json({ data: result });
    } catch (error) {
      if (error instanceof AuthorityError) return fail(res, error);
      return fail(res, error, "Authority decision could not be saved.");
    }
  });

  router.get("/authorities", async (req, res) => {
    try {
      return res.json({ data: { authorities: await listAuthorities(poolProvider(), {
        query: typeof req.query.q === "string" ? req.query.q : "",
        limit: req.query.limit
      }) } });
    } catch (error) { return fail(res, error, "Authorities could not be loaded."); }
  });

  router.get("/insights", async (req, res) => {
    try {
      return res.json({ data: { insights: await listSharedInsights(poolProvider(), { limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Shared insights could not be loaded."); }
  });

  router.get("/audit", async (req, res) => {
    try {
      const uid = String(req.query.uid || "");
      if (!uid) return res.status(400).json({ error: "Choose a learner UID.", code: "AUDIT_UID_REQUIRED" });
      return res.json({ data: { audit: await listAudit(poolProvider(), uid, { limit: req.query.limit }) } });
    } catch (error) { return fail(res, error, "Audit log could not be loaded."); }
  });

  router.post("/retention", async (req, res) => {
    try {
      const data = await applyRetention(poolProvider(), {
        sessionDays: req.body?.session_days,
        eventDays: req.body?.event_days,
        auditDays: req.body?.audit_days
      });
      return res.json({ data });
    } catch (error) { return fail(res, error, "Retention sweep failed."); }
  });

  router.post("/insights/refresh", async (req, res) => {
    try {
      return res.json({ data: { insights: await refreshSharedInsights(poolProvider()) } });
    } catch (error) { return fail(res, error, "Shared insights could not be refreshed."); }
  });

  return router;
}
