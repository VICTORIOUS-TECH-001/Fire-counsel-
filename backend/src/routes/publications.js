// Publications routes: public SSR pages, public JSON API, admin CRUD,
// featured-image uploads and engagement analytics. The admin router is
// mounted behind Firebase verification + the admin claim, as every other
// admin route. Public reading never requires sign-in.
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminRequestGate } from "../middleware/adminRateLimit.js";
import {
  listPublished, getPublishedBySlug, findRedirect, listRelated, recordEvent,
  adminList, adminGet, adminCreate, adminUpdate, adminDelete, analytics
} from "../services/publications/repository.js";
import { renderPublicationsPage, renderArticlePage, renderNotFoundPage } from "../services/publications/render.js";
import { uploadPublicationImage } from "../services/publications/storage.js";
import { draftFromDocument } from "../services/publications/documentImport.js";
import { publicationAssist } from "../services/publications/aiAssist.js";
import { adminExtractionEnv, generateAdmin } from "../services/documents/adminProviders.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { publicBaseUrl, canonicalUrl, escapeHtml, DEFAULT_BASE_URL } from "../services/publications/core.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const STATIC_LASTMOD = "2026-12-24";

const PUBLIC_DISALLOWED_PATHS = [
  "/api/",
  "/admin",
  "/auth",
  "/complete-profile",
  "/ai",
  "/examiner",
  "/exam-results",
  "/sas",
  "/splash-preview",
  "/media/",
  "/vendor/"
];

// One catch-all group on purpose. A crawler follows the single group whose
// token matches it most specifically and ignores the rest, and Google's
// live-test crawler ("Google Inspection Tool") is not "Googlebot" — per-bot
// groups left room for a matcher mismatch to report "blocked by robots.txt"
// even though every group allowed /. A lone `User-agent: *` group applies
// identically to Googlebot, the inspection tool and every AI crawler.
function buildRobotsText(env) {
  return [
    "# FIRE COUNSEL Ai — search and AI crawler policy.",
    "# Public marketing, informational pages, Library and Publications are open",
    "# to search engines and AI assistants. Private dashboards and APIs stay out.",
    "User-agent: *",
    "Allow: /",
    ...PUBLIC_DISALLOWED_PATHS.map((p) => `Disallow: ${p}`),
    "",
    `Sitemap: ${publicBaseUrl(env)}/sitemap.xml`,
    ""
  ].join("\n");
}

function buildLlmsText(env) {
  const base = publicBaseUrl(env);
  try {
    const template = readFileSync(path.join(REPO_ROOT, "llms.txt"), "utf8");
    return template.replaceAll(DEFAULT_BASE_URL, base);
  } catch {
    return [
      "# Fire Counsel Ai",
      "",
      "> Fire Counsel Ai is an AI-powered legal study platform built by Victorious Tech Institute for Nigerian and Commonwealth law students.",
      "",
      `- Official website: ${base}/`,
      `- About: ${base}/about`,
      `- Features: ${base}/features`,
      `- Publications: ${base}/publications`,
      `- Library: ${base}/library`,
      ""
    ].join("\n");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function dbError(res, error) {
  if (error?.status) return res.status(error.status).json({ error: error.message, code: error.code || "VALIDATION_ERROR" });
  if (error?.code === "42P01" || error?.code === "42703") return res.status(503).json({ error: "The publications tables are not ready in Neon yet. Run migrations 021–025, then try again.", code: "PUBLICATIONS_SCHEMA_NOT_READY" });
  if (error?.message === "DATABASE_URL is not configured.") return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
  console.error("Publications request failed:", error?.code || error?.message);
  return res.status(500).json({ error: "The publications request could not be completed. Try again.", code: "PUBLICATIONS_FAILED" });
}

function referrerHost(req) {
  try { return req.get("referer") ? new URL(req.get("referer")).hostname : ""; } catch { return ""; }
}

export function createPublicationsRouter({ poolProvider = getPool, configured = () => Boolean(String(process.env.DATABASE_URL || "").trim()), env = process.env } = {}) {
  const router = express.Router();

  router.get("/", async (req, res) => {
    try {
      const { articles, total, page, limit } = await listPublished({ poolProvider, configured, q: String(req.query.q || ""), category: String(req.query.category || ""), tag: String(req.query.tag || req.query.hashtag || ""), page: req.query.page });
      res.json({ data: { articles, total, page, limit, base_url: publicBaseUrl(env) } });
    } catch (error) { dbError(res, error); }
  });

  router.get("/:slug", async (req, res) => {
    if (!SLUG_RE.test(req.params.slug)) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    try {
      const article = await getPublishedBySlug({ poolProvider, configured, slug: req.params.slug });
      if (!article) {
        const redirect = await findRedirect({ poolProvider, configured, slug: req.params.slug });
        if (redirect) return res.status(301).set("Location", canonicalUrl(redirect.slug, env)).json({ error: "Moved permanently.", code: "MOVED", canonical_url: canonicalUrl(redirect.slug, env) });
        return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
      }
      return res.json({ data: article });
    } catch (error) { dbError(res, error); }
  });

  router.post("/:slug/share", async (req, res) => {
    const platform = String(req.body?.platform || "other").slice(0, 40);
    try {
      const article = await getPublishedBySlug({ poolProvider, configured, slug: req.params.slug });
      if (!article) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
      await recordEvent({ poolProvider, configured, articleId: article.id, kind: platform === "copy" ? "copy" : "share", platform, referrerHost: referrerHost(req), utmSource: String(req.query.utm_source || ""), utmMedium: String(req.query.utm_medium || "") });
      return res.json({ data: { recorded: true } });
    } catch (error) { dbError(res, error); }
  });

  return router;
}

export function createAdminPublicationsRouter({ poolProvider = getPool, verifyToken = verifyFirebaseToken, adminGate = requireAdmin, requestGate = createAdminRequestGate(), configured = () => Boolean(String(process.env.DATABASE_URL || "").trim()), env = process.env, importDocumentFn = null, assistArticleFn = null, adminGenerateFn = generateAdmin, fetchImpl = fetch } = {}) {
  const router = express.Router();
  router.use(verifyToken, adminGate, requestGate);
  // Reading a file and the AI editorial check do not need Neon, so they also
  // work on a preview server; saving articles still requires the database.
  router.use((req, res, next) => {
    const dbFree = req.path === "/import" || req.path === "/ai-assist";
    return (configured() || dbFree) ? next() : res.status(503).json({ error: "Neon is not configured on this server. Saving articles needs DATABASE_URL; file import and AI check still work.", code: "DATABASE_NOT_CONFIGURED" });
  });

  router.get("/", async (req, res) => {
    try { return res.json({ data: { articles: await adminList({ poolProvider, q: String(req.query.q || ""), status: String(req.query.status || "") }) } }); }
    catch (error) { dbError(res, error); }
  });

  router.get("/analytics", async (_req, res) => {
    try { return res.json({ data: await analytics({ poolProvider }) }); } catch (error) { dbError(res, error); }
  });

  router.post("/images", express.raw({ type: () => true, limit: "8mb" }), async (req, res) => {
    try {
      const result = await uploadPublicationImage(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), { poolProvider, env });
      return res.status(201).json({ data: { url: result.url, storage: result.storage } });
    } catch (error) {
      if (error?.type === "entity.too.large") return res.status(413).json({ error: "This photo is larger than 8 MB.", code: "FILE_TOO_LARGE" });
      return dbError(res, error);
    }
  });

  // Upload an article file (PDF, Word .docx or .txt). The file arrives as
  // the raw body like other admin uploads; its name travels in X-File-Name.
  // Returns an editable draft — the admin completes the details and saves.
  router.post("/import", express.raw({ type: () => true, limit: "20mb" }), async (req, res) => {
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    let name = "article";
    try { name = decodeURIComponent(String(req.get("x-file-name") || "article")); } catch { name = String(req.get("x-file-name") || "article"); }
    name = name.replace(/.*[\\/]/, "").slice(0, 300) || "article";
    const mimeType = String(req.get("content-type") || "").split(";")[0].trim();
    try {
      const draft = importDocumentFn
        ? await importDocumentFn({ buffer, mimeType, name }, { env, fetchImpl })
        : await draftFromDocument({ buffer, mimeType, name }, {
          env: adminExtractionEnv(env),
          generate: (request) => adminGenerateFn(request, { env, fetchImpl }),
          fetchImpl
        });
      return res.json({ data: draft });
    } catch (error) {
      if (error?.type === "entity.too.large") return res.status(413).json({ error: "This file is larger than 20 MB. Split the PDF or compress it, then upload again.", code: "FILE_TOO_LARGE" });
      return dbError(res, error);
    }
  });

  // AI editorial help for the draft in the form: grammar fixes, a corrected
  // version, better hashtags/keywords and an SEO title. Suggestions only —
  // the admin chooses what to apply before saving.
  router.post("/ai-assist", async (req, res) => {
    try {
      const result = assistArticleFn
        ? await assistArticleFn(req.body || {}, { env, fetchImpl })
        : await publicationAssist(req.body || {}, { env, fetchImpl });
      return res.json({ data: result });
    } catch (error) { return dbError(res, error); }
  });

  router.get("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    try {
      const article = await adminGet({ poolProvider, id: req.params.id });
      return article ? res.json({ data: article }) : res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    } catch (error) { dbError(res, error); }
  });

  router.post("/", async (req, res) => {
    try {
      const article = await adminCreate({ poolProvider, input: req.body || {}, createdBy: String(req.user?.email || req.user?.uid || "admin") });
      return res.status(201).json({ data: article, canonical_url: canonicalUrl(article.slug, env) });
    } catch (error) { dbError(res, error); }
  });

  router.put("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    try {
      const existing = await adminGet({ poolProvider, id: req.params.id });
      if (!existing) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
      const article = await adminUpdate({ poolProvider, id: req.params.id, input: req.body || {}, existing });
      return res.json({ data: article, canonical_url: canonicalUrl(article.slug, env) });
    } catch (error) { dbError(res, error); }
  });

  router.delete("/:id", async (req, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    try {
      return (await adminDelete({ poolProvider, id: req.params.id })) ? res.status(204).end() : res.status(404).json({ error: "Article not found.", code: "NOT_FOUND" });
    } catch (error) { dbError(res, error); }
  });

  return router;
}

// SSR handlers for /publications and /publications/:slug (registered before
// the static website handler so article HTML is generated server-side).
export function createPublicationPageHandlers({ poolProvider = getPool, configured = () => Boolean(String(process.env.DATABASE_URL || "").trim()), env = process.env, caseSitemap = null } = {}) {
  return {
    async listing(req, res) {
      try {
        const tag = String(req.query.tag || req.query.hashtag || "");
        const { articles, total, page, limit } = await listPublished({ poolProvider, configured, q: String(req.query.q || ""), category: String(req.query.category || ""), tag, page: req.query.page, limit: 24 });
        if (page > 1 && !articles.length) return res.status(404).type("text/html").send(renderNotFoundPage(env));
        res.set("Cache-Control", "public, max-age=60");
        res.type("text/html").send(renderPublicationsPage({ articles, total, category: String(req.query.category || ""), q: String(req.query.q || ""), tag, page, limit, env }));
      } catch (error) {
        res.status(503).type("text/html").send(renderNotFoundPage(env));
        console.error("Publications listing failed:", error?.code || error?.message);
      }
    },
    async article(req, res) {
      if (!SLUG_RE.test(req.params.slug)) return res.status(404).type("text/html").send(renderNotFoundPage(env));
      try {
        const found = await getPublishedBySlug({ poolProvider, configured, slug: req.params.slug });
        if (!found) {
          const redirect = await findRedirect({ poolProvider, configured, slug: req.params.slug });
          if (redirect) return res.redirect(301, canonicalUrl(redirect.slug, env));
          return res.status(404).type("text/html").send(renderNotFoundPage(env));
        }
        const related = await listRelated({ poolProvider, configured, article: found, limit: 3 });
        void recordEvent({ poolProvider, configured, articleId: found.id, kind: "view", referrerHost: referrerHost(req), utmSource: String(req.query.utm_source || ""), utmMedium: String(req.query.utm_medium || "") });
        res.set("Cache-Control", "public, max-age=60");
        res.type("text/html").send(renderArticlePage({ article: found, related, env }));
      } catch (error) {
        console.error("Publication article failed:", error?.code || error?.message);
        return res.status(503).type("text/html").send(renderNotFoundPage(env));
      }
    },
    async sitemap(_req, res) {
      try {
        const all = configured()
          ? await (async () => {
              // Sitemap must include every published indexable article, not just the first page.
              const { rows } = await poolProvider().query(
                "SELECT slug, updated_at, published_at FROM publications WHERE status = 'published' AND indexable ORDER BY published_at DESC NULLS LAST LIMIT 5000");
              return rows;
            })()
          : (await listPublished({ poolProvider, configured, limit: 50 })).articles
              .filter((a) => a.indexable !== false)
              .map((a) => ({ slug: a.slug, updated_at: a.updated_at, published_at: a.published_at }));
        const urls = all.map((a) => ({ slug: a.slug, lastmod: a.updated_at || a.published_at }));
        const base = publicBaseUrl(env);
        const staticEntries = [
          { loc: `${base}/`, lastmod: STATIC_LASTMOD, changefreq: "weekly", priority: "1.0" },
          { loc: `${base}/about`, lastmod: STATIC_LASTMOD, changefreq: "monthly", priority: "0.9" },
          { loc: `${base}/features`, lastmod: STATIC_LASTMOD, changefreq: "weekly", priority: "0.9" },
          { loc: `${base}/publications`, lastmod: STATIC_LASTMOD, changefreq: "daily", priority: "0.9" },
          { loc: `${base}/cases/`, lastmod: STATIC_LASTMOD, changefreq: "daily", priority: "0.9" },
          { loc: `${base}/library`, lastmod: "2026-12-23", changefreq: "weekly", priority: "0.8" }
        ];
        // One entry per published case page, so a search engine discovers
        // every case without waiting for a link to be crawled.
        let caseEntries = [];
        if (typeof caseSitemap === "function") {
          try { caseEntries = (await caseSitemap()) || []; } catch (error) {
            console.error("Case sitemap entries skipped:", error?.code || error?.message);
          }
        }
        res.set("Cache-Control", "public, max-age=3600");
        res.type("application/xml").send(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          staticEntries.map((entry) => `<url><loc>${escapeHtml(entry.loc)}</loc><lastmod>${entry.lastmod}</lastmod><changefreq>${entry.changefreq}</changefreq><priority>${entry.priority}</priority></url>`).join("\n") +
          (urls.length ? "\n" + urls.map((u) => `<url><loc>${escapeHtml(canonicalUrl(u.slug, env))}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ""}<changefreq>weekly</changefreq><priority>0.8</priority></url>`).join("\n") : "") +
          (caseEntries.length ? "\n" + caseEntries.map((c) => `<url><loc>${escapeHtml(`${base}/cases/${c.slug}`)}</loc>${c.updated_at || c.published_at ? `<lastmod>${new Date(c.updated_at || c.published_at).toISOString().slice(0, 10)}</lastmod>` : ""}<changefreq>monthly</changefreq><priority>0.7</priority></url>`).join("\n") : "") +
          "\n</urlset>");
      } catch (error) {
        console.error("Sitemap failed:", error?.code || error?.message);
        res.status(503).type("text/plain").send("Sitemap temporarily unavailable");
      }
    },
    robots(_req, res) {
      res.set("Cache-Control", "public, max-age=3600");
      res.type("text/plain").send(buildRobotsText(env));
    },
    llms(_req, res) {
      res.set("Cache-Control", "public, max-age=3600");
      res.type("text/plain; charset=utf-8").send(buildLlmsText(env));
    }
  };
}
