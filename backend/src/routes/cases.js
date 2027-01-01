// /api/v1/public/cases — the public Case Portal API, the administrator's
// Cases management API (/api/v1/admin/cases) and the public case addresses
// (/cases/:slug serves the React portal, /case-files/:slug.pdf and its
// /cases/files alias serve the judgment).
//
// Public reading never requires a token: a visitor who arrives from Google can
// read a case immediately, while the AI tools around it still require a
// student account. Admin writes are behind the verified Firebase admin claim.
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminRequestGate } from "../middleware/adminRateLimit.js";
import {
  listPublished, listFacets, getPublishedBySlug, listRelated, recordView,
  adminList, adminGet, adminCreate, adminUpdate, adminDelete,
  saveFileMetadata, saveExtractedText, publicCase
} from "../services/cases/repository.js";
import { parseCaseFilters, CaseError, caseCanonical, publicBaseUrl } from "../services/cases/core.js";
import { renderCasePage, renderCaseNotFound, renderCaseUnavailable } from "../services/cases/portalPage.js";
import { saveCaseFile, readCaseFile, validateCaseFile } from "../services/cases/storage.js";
import { importStarterCases } from "../services/cases/starterImport.js";
import { readPdfText } from "../services/documents/extract.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_PDF_PAGES = 900;

function dbError(res, error) {
  if (error instanceof CaseError || error?.status) {
    return res.status(error.status || 400).json({ error: error.message, code: error.code || "VALIDATION_ERROR" });
  }
  if (error?.code === "42P01" || error?.code === "42703") {
    return res.status(503).json({
      error: "The Case Portal tables are not in Neon yet. Run the migration (027_case_portal.sql), then try again.",
      code: "CASES_SCHEMA_NOT_READY"
    });
  }
  if (error?.message === "DATABASE_URL is not configured.") {
    return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
  }
  console.error("Case Portal request failed:", error?.code || error?.message);
  return res.status(500).json({ error: "The Case Portal request could not be completed. Try again.", code: "CASES_FAILED" });
}

function pageError(res, error, env) {
  console.error("Case Portal page failed:", error?.code || error?.message);
  try {
    return res.status(503).type("text/html").send(renderCaseUnavailable({ env }));
  } catch {
    return res.status(503).type("text/html").send("<!doctype html><title>Case Portal is updating</title><p>The Case Portal is updating. <a href=\"/cases/\">Reload the portal</a>.</p>");
  }
}

/** Public JSON API: no token, no localStorage, no personal data. */
export function createCasesRouter({ poolProvider = getPool, configured = () => Boolean(process.env.DATABASE_URL), env = process.env } = {}) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    try {
      const filters = parseCaseFilters(req.query || {});
      const result = await listPublished({ poolProvider, configured, filters });
      res.json({
        data: {
          cases: result.cases,
          total: result.total,
          page: result.page,
          limit: result.limit,
          sample: result.sample,
          facets: result.facets,
          filters,
          base_url: publicBaseUrl(env)
        }
      });
    } catch (error) { dbError(res, error); }
  });

  router.get("/filters", async (req, res) => {
    try {
      const facets = await listFacets({ poolProvider, configured });
      res.json({ data: facets });
    } catch (error) { dbError(res, error); }
  });

  router.get("/:slug", async (req, res) => {
    if (!SLUG_RE.test(req.params.slug) || req.params.slug.length > 130) {
      return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    }
    try {
      const record = await getPublishedBySlug({ poolProvider, configured, slug: req.params.slug });
      if (!record) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
      const related = await listRelated({ poolProvider, configured, record, limit: 4 });
      void recordView({ poolProvider, configured, slug: record.slug }).catch(() => {});
      return res.json({
        data: { case: publicCase(record), related, canonical_url: caseCanonical(record.slug, env) }
      });
    } catch (error) { dbError(res, error); }
  });

  return router;
}

/** Administrator API: Cases management portal. */
export function createAdminCasesRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  adminGate = requireAdmin,
  requestGate = createAdminRequestGate(),
  configured = () => Boolean(process.env.DATABASE_URL),
  env = process.env
} = {}) {
  const router = express.Router();
  router.use(verifyToken, adminGate, requestGate);
  router.use((req, res, next) => (configured()
    ? next()
    : res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" })));

  router.get("/", async (req, res) => {
    try {
      const cases = await adminList({
        poolProvider,
        q: String(req.query.q || "").slice(0, 120),
        status: String(req.query.status || "")
      });
      return res.json({ data: { cases } });
    } catch (error) { dbError(res, error); }
  });

  router.post("/", async (req, res) => {
    try {
      const record = await adminCreate({ poolProvider, input: req.body || {}, actor: String(req.user?.email || req.user?.uid || "admin") });
      return res.status(201).json({ data: record, canonical_url: record.portal_status === "published" ? caseCanonical(record.slug, env) : null });
    } catch (error) { dbError(res, error); }
  });

  // Load the bundled landmark set into this panel as drafts. The administrator
  // reviews each case, adds or replaces its judgment PDF, then publishes it —
  // publishing is what writes the public record and moves the file to R2/Neon.
  // Idempotent: a case already in the database is skipped, never duplicated.
  router.post("/import-starter", async (req, res) => {
    try {
      const report = await importStarterCases({ poolProvider });
      return res.status(201).json({ data: report });
    } catch (error) { dbError(res, error); }
  });

  router.get("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    try {
      const record = await adminGet({ poolProvider, id: req.params.id });
      return record
        ? res.json({ data: record, canonical_url: caseCanonical(record.slug, env) })
        : res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    } catch (error) { dbError(res, error); }
  });

  router.put("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    try {
      const existing = await adminGet({ poolProvider, id: req.params.id });
      if (!existing) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
      const record = await adminUpdate({ poolProvider, id: req.params.id, input: req.body || {}, existing });
      return res.json({ data: record, canonical_url: caseCanonical(record.slug, env) });
    } catch (error) { dbError(res, error); }
  });

  router.delete("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    try {
      return (await adminDelete({ poolProvider, id: req.params.id }))
        ? res.status(204).end()
        : res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    } catch (error) { dbError(res, error); }
  });

  // ---- judgment PDF ------------------------------------------------------
  // The file arrives as raw binary (no base64), so a 20 MB judgment is not
  // inflated by a third on the way in. Text is extracted once, here: it powers
  // the server-rendered page, Google indexing and the AI's case search.
  router.post("/:id/pdf", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    try {
      const existing = await adminGet({ poolProvider, id: req.params.id });
      if (!existing) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      validateCaseFile(buffer);
      let pages = [];
      let text = "";
      let warning = null;
      try {
        pages = await readPdfText(buffer, { maxPages: MAX_PDF_PAGES });
        text = pages.map((page) => page.text).filter(Boolean).join("\n\n").slice(0, 2_000_000);
        if (!text.trim()) warning = "The PDF has no readable text (it may be a scan). The file is attached, but Google and the AI cannot read it until you paste the judgment text.";
      } catch (error) {
        warning = error?.status && error.status < 500
          ? `${error.message} The file was attached without extracted text.`
          : "The file was attached, but its text could not be extracted.";
      }
      const fileName = String(req.body?.fileName || "").trim()
        || String(req.get("x-file-name") || "").trim()
        || existing.pdf_file_name
        || `${existing.slug || "judgment"}.pdf`;
      const stored = await saveCaseFile(buffer, {
        poolProvider, caseId: existing.id, fileName, pageCount: pages.length || null,
        createdBy: String(req.user?.email || req.user?.uid || "cases-admin"), env
      });
      const record = await saveFileMetadata({ poolProvider, id: existing.id, file: stored });
      await saveExtractedText({ poolProvider, id: existing.id, fullText: text, pages: pages.length || null });
      return res.status(201).json({
        data: record,
        file: { storage: stored.storage, name: stored.file_name, size_bytes: stored.size_bytes, pages: stored.page_count },
        extracted_characters: text.length,
        ...(warning ? { warning } : {}),
        canonical_url: caseCanonical(record.slug, env)
      });
    } catch (error) {
      if (error?.type === "entity.too.large") {
        return res.status(413).json({ error: "This PDF is larger than 20 MB.", code: "FILE_TOO_LARGE" });
      }
      return dbError(res, error);
    }
  });

  router.delete("/:id/pdf", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Case not found.", code: "NOT_FOUND" });
    try {
      const db = poolProvider();
      await db.query("DELETE FROM case_portal_files WHERE case_id = $1", [req.params.id]);
      await db.query(
        `UPDATE legal_cases SET pdf_file_name = NULL, pdf_mime_type = NULL, pdf_size_bytes = NULL,
                pdf_pages = NULL, pdf_storage = NULL, pdf_url = NULL, updated_at = NOW() WHERE id = $1`,
        [req.params.id]);
      return res.status(204).end();
    } catch (error) { dbError(res, error); }
  });

  return router;
}

// ---- server-rendered public pages ----------------------------------------
export function createCasePageHandlers({ poolProvider = getPool, configured = () => Boolean(process.env.DATABASE_URL), env = process.env } = {}) {
  return {
    // /cases/<slug> is the React portal itself, headed for that case. There is
    // no second, older case page any more.
    async detail(req, res) {
      const slug = String(req.params.slug || "");
      if (!SLUG_RE.test(slug) || slug.length > 130) {
        return res.status(404).type("text/html").send(renderCaseNotFound({ env }));
      }
      try {
        const record = await getPublishedBySlug({ poolProvider, configured, slug });
        if (!record) return res.status(404).type("text/html").send(renderCaseNotFound({ env }));
        void recordView({ poolProvider, configured, slug }).catch(() => {});
        res.set("Cache-Control", "public, max-age=300, stale-while-revalidate=900");
        res.type("text/html").send(renderCasePage({ record, env }));
      } catch (error) {
        return pageError(res, error, env);
      }
    },

    async file(req, res) {
      const name = String(req.params.file || "");
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/.test(name)) return res.status(404).json({ error: "File not found.", code: "NOT_FOUND" });
      const slug = name.slice(0, -4);
      try {
        const record = await getPublishedBySlug({ poolProvider, configured, slug });
        if (!record) return res.status(404).json({ error: "File not found.", code: "NOT_FOUND" });
        const file = await readCaseFile({ poolProvider, configured, record });
        if (!file) return res.status(404).json({ error: "No PDF is attached to this case yet.", code: "FILE_NOT_FOUND" });
        // The slug is permanent but its bytes can be replaced. Revalidate online
        // so students receive a revised judgment; the worker retains the last
        // good cached copy if that revalidation fails offline.
        res.set("Cache-Control", "no-cache");
        if (file.redirect) return res.redirect(302, file.redirect);
        res.set({
          "Content-Type": "application/pdf",
          "Content-Length": String(file.buffer.length),
          "Content-Disposition": `inline; filename="${name}"`,
          "X-Robots-Tag": "index, follow"
        });
        return res.end(req.method === "HEAD" ? undefined : file.buffer);
      } catch (error) {
        console.error("Case file failed:", error?.code || error?.message);
        return res.status(503).json({ error: "That file is temporarily unavailable.", code: "FILE_UNAVAILABLE" });
      }
    }
  };
}
