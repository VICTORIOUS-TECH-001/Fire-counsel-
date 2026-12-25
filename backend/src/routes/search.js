// /api/v1/search — the FIRE COUNSEL Ai search console.
//
//   GET /            ranked, filtered search across every source a student can read
//   GET /suggest     type-ahead titles for the search box
//   GET /filters     the filter choices that actually have content behind them
//
// Access control is the same as the rest of the student API: a verified
// Firebase token, the browser-installation gate, and SQL access rules that
// exclude unapproved, private or unpublished material. No result is generated
// by a model; this endpoint only retrieves what the library already holds.

import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { createStudentInstallationGate } from "../middleware/requireStudentInstallation.js";
import { isStudentProfilesEnabled } from "../services/studentAccounts.js";
import { SearchError, parseSearchFilters, searchAll, suggest } from "../services/search/engine.js";

function publicError(error) {
  if (error instanceof SearchError || error.status === 400) {
    return { status: 400, error: error.message, code: error.code || "VALIDATION_ERROR" };
  }
  if (error?.message === "DATABASE_URL is not configured.") {
    return { status: 503, error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" };
  }
  if (["42P01", "42703"].includes(String(error?.code || ""))) {
    return { status: 503, error: "The search tables are not installed yet. Run the database migration workflow.", code: "SEARCH_SCHEMA_NOT_READY" };
  }
  console.error("Search failed:", error?.code || error?.name || "unknown");
  return { status: 503, error: "Search is temporarily unavailable.", code: "SEARCH_UNAVAILABLE" };
}

export function createSearchRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  configured = () => Boolean(process.env.DATABASE_URL),
  enabled = () => isStudentProfilesEnabled(),
  installationGate
} = {}) {
  const router = express.Router();
  router.use(verifyToken, installationGate || createStudentInstallationGate({ poolProvider, configured, enabled }));

  router.get("/", async (req, res) => {
    if (!configured()) return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    try {
      const filters = parseSearchFilters(req.query || {});
      const data = await searchAll(poolProvider(), { uid: req.user.uid, filters });
      // Search results are personal (enrolment-gated), so they are never cached
      // by a shared proxy; the API already sets no-store globally.
      res.json({ data, pipeline: { retrieval: "postgres-fulltext", aiGeneration: false } });
    } catch (error) {
      const reply = publicError(error);
      res.status(reply.status).json({ error: reply.error, code: reply.code });
    }
  });

  router.get("/suggest", async (req, res) => {
    if (!configured()) return res.json({ data: [] });
    try {
      const q = typeof req.query.q === "string" ? req.query.q : "";
      res.json({ data: await suggest(poolProvider(), req.user.uid, { q, limit: req.query.limit }) });
    } catch {
      // Suggestions are an enhancement; never show an error for them.
      res.json({ data: [] });
    }
  });

  router.get("/filters", async (req, res) => {
    if (!configured()) return res.json({ data: { types: [], courses: [], years: [] } });
    try {
      // A tiny empty query with facets only: reuse the engine so the choices
      // always match what the student is actually allowed to read.
      const filters = parseSearchFilters({ q: "law", facets: "true", per_page: "1", type: "materials,cases,statutes,past_questions" });
      const data = await searchAll(poolProvider(), { uid: req.user.uid, filters });
      res.json({ data: data.facets || { courses: [], material_types: [], exam_years: [] } });
    } catch (error) {
      const reply = publicError(error);
      res.status(reply.status).json({ error: reply.error, code: reply.code });
    }
  });

  return router;
}
