// Site Pages & Shared Footer CMS API (/api/v1/site-pages).
// Matches migration 025's site_pages schema (page_key, title, subtitle,
// hero_heading, hero_body, sections jsonb, is_published).
// Provides public reading of editable Fire Counsel pages and the unified shared
// footer across EVERY page, plus Admin Studio editing of ALL pages and
// Victorious AI writing assistance — all backed by Fire Counsel's single Neon DB.
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminRequestGate } from "../middleware/adminRateLimit.js";
import { runAdminAuthorWithVictorious } from "../services/ai/victorious.js";

const cleanKey = (v) => String(v || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 64);
const cleanStr = (v, max = 2000) => String(v ?? "").trim().slice(0, max);

export const DEFAULT_SHARED_FOOTER = Object.freeze({
  summary: "A focused legal-learning space for clearer study, stronger recall and confident practice.",
  brandName: "FIRE COUNSEL Ai",
  tagline: "Ignite your legal intelligence",
  columns: [
    {
      title: "Learn",
      items: [
        { label: "Student Workspace", href: "./student-workspace" },
        { label: "Fire Counsel Ai", href: "./ai.html" },
        { label: "AI Examiner", href: "./examiner.html" },
        { label: "Legal Library", href: "./library.html" }
      ]
    },
    {
      title: "Community & Read",
      items: [
        { label: "Fire Counsel Social", href: "/student-workspace?tab=social" },
        { label: "Publications", href: "./publications" },
        { label: "About", href: "./about.html" },
        { label: "Features", href: "./features.html" }
      ]
    },
    {
      title: "Account",
      items: [
        { label: "Student Portal", href: "./auth.html" },
        { label: "Student Profile", href: "./complete-profile.html" }
      ]
    }
  ],
  disclaimer: "FIRE COUNSEL Ai is a study aid, not a law firm or a substitute for legal advice. Verify legal materials against their authoritative sources.",
  copyright: "© 2026 FIRE COUNSEL Ai · powered by Victorious Tech Institute. All rights reserved."
});

export const DEFAULT_SITE_PAGES = Object.freeze([
  { pageKey: "home", title: "Home", subtitle: "FIRE COUNSEL Ai — Ignite your legal intelligence", heroHeading: "Fire Counsel Ai", heroBody: "Master the law with Victorious Tech AI, your student workspace, legal library, and Fire Counsel Social.", sections: { eyebrow: "FIRE COUNSEL Ai" }, isPublished: true },
  { pageKey: "about", title: "About", subtitle: "About FIRE COUNSEL Ai", heroHeading: "Built for law students, powered by Victorious AI.", heroBody: "Fire Counsel Ai brings AI legal study, examinations, library, student workspace and Fire Counsel Social together in one platform.", sections: { mission: "Empower every law student to study with clarity, integrity, and confidence." }, isPublished: true },
  { pageKey: "features", title: "Features", subtitle: "Features of FIRE COUNSEL Ai", heroHeading: "Everything you need to master law in one place.", heroBody: "Explore Fire Counsel Ai chat, AI Examiner, Legal Library, Student Workspace, Flashcards, Legal Author Studio, and Fire Counsel Social.", sections: { highlights: ["Victorious AI Tutor", "AI Examiner & Marking Centre", "Student Workspace & Dashboard", "AI Flashcards & Legal Author Studio", "Fire Counsel Social & Study Circles", "Legal Library & Publications"] }, isPublished: true },
  { pageKey: "ai", title: "Fire Counsel Ai", subtitle: "AI Legal Study Companion", heroHeading: "Fire Counsel Ai — Legal Study Studio", heroBody: "Grounded legal study assistant powered by Victorious Tech AI with personal Neon memory.", sections: { cta: "Start studying" }, isPublished: true },
  { pageKey: "examiner", title: "AI Examiner", subtitle: "Timed Law Theory Examinations", heroHeading: "Fire Counsel Ai Examiner", heroBody: "Practise timed legal theory examinations and receive detailed rubric-based marking and feedback.", sections: { cta: "Open Examiner" }, isPublished: true },
  { pageKey: "exam_results", title: "Exam Results", subtitle: "Examination Results & Marking Dashboard", heroHeading: "Review Your Examination Results", heroBody: "Inspect detailed rubric feedback, strengths, and improvement areas.", sections: {}, isPublished: true },
  { pageKey: "library", title: "Legal Library", subtitle: "Fire Counsel Legal Library", heroHeading: "Your private & shared legal reading room.", heroBody: "Read cases, statutes, lecture notes and PDFs with built-in AI study tools and audio reading.", sections: { cta: "Open Library" }, isPublished: true },
  { pageKey: "publications", title: "Publications", subtitle: "Fire Counsel Legal Publications", heroHeading: "Legal Articles & Commentary", heroBody: "Read verified legal scholarship, case commentaries, and statutory guides.", sections: {}, isPublished: true },
  { pageKey: "student_workspace", title: "Student Workspace", subtitle: "Fire Counsel Student Dashboard", heroHeading: "Your Fire Counsel Student Workspace", heroBody: "Create grounded practice exams, generate AI flashcards, draft legal notes in Author Studio, join reading groups, and connect on Fire Counsel Social.", sections: { cta: "Open Student Workspace" }, isPublished: true },
  { pageKey: "social", title: "Fire Counsel Social", subtitle: "Fire Counsel Social — Law Students Community", heroHeading: "Fire Counsel Social", heroBody: "Connect with real law students across Nigerian universities. Share legal insights, join Study Circles, read announcements, and write with Victorious AI.", sections: { cta: "Join Fire Counsel Social" }, isPublished: true },
  { pageKey: "auth", title: "Sign In", subtitle: "Sign in to FIRE COUNSEL Ai", heroHeading: "Welcome to FIRE COUNSEL Ai", heroBody: "Sign in once with Google to access your Student Dashboard, Fire Counsel Ai, Legal Library, and Fire Counsel Social.", sections: { cta: "Continue with Google" }, isPublished: true },
  { pageKey: "complete_profile", title: "Student Profile", subtitle: "Complete your FIRE COUNSEL Ai student profile", heroHeading: "Complete your student profile", heroBody: "Your student profile lives in one unified Fire Counsel account across learning, exams, flashcards, and Fire Counsel Social.", sections: { cta: "Save profile" }, isPublished: true },
  { pageKey: "footer_shared", title: "Shared Site Footer (All Pages)", subtitle: "One shared footer across every Fire Counsel page", heroHeading: "FIRE COUNSEL Ai", heroBody: "Ignite your legal intelligence", sections: DEFAULT_SHARED_FOOTER, isPublished: true }
]);

function mapRow(r) {
  return {
    pageKey: r.page_key,
    title: r.title,
    subtitle: r.subtitle || "",
    heroHeading: r.hero_heading || "",
    heroBody: r.hero_body || "",
    content: {
      subtitle: r.subtitle || "",
      heroHeading: r.hero_heading || "",
      heroBody: r.hero_body || "",
      ...(r.sections && typeof r.sections === "object" ? r.sections : {})
    },
    sections: r.sections && typeof r.sections === "object" ? r.sections : {},
    isPublished: r.is_published !== false,
    published: r.is_published !== false,
    updatedAt: r.updated_at
  };
}

export function createSitePagesRouter({
  env = process.env,
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  adminGate = requireAdmin,
  requestGate = createAdminRequestGate(),
  fetchImpl = (...args) => globalThis.fetch(...args),
  configured = () => Boolean(String(env.DATABASE_URL || "").trim())
} = {}) {
  const router = express.Router();

  const handleError = (res, error, fallback = "Site page request failed.") => {
    if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code });
    if (["42P01", "42703"].includes(error?.code)) {
      return res.json({ data: { pages: DEFAULT_SITE_PAGES, footer: DEFAULT_SHARED_FOOTER } });
    }
    console.error("Site pages API error:", error?.code || error?.message);
    return res.status(500).json({ error: fallback, code: "SITE_PAGES_ERROR" });
  };

  // Public read: all published site pages + unified shared footer.
  router.get(["/", ""], async (_req, res) => {
    res.set("Cache-Control", "public, max-age=30");
    if (!configured()) {
      return res.json({ data: { pages: DEFAULT_SITE_PAGES, footer: DEFAULT_SHARED_FOOTER } });
    }
    try {
      const { rows } = await poolProvider().query(
        "SELECT page_key, title, subtitle, hero_heading, hero_body, sections, is_published, updated_at FROM site_pages WHERE is_published = true ORDER BY page_key ASC"
      );
      const byKey = new Map(rows.map((r) => [r.page_key, mapRow(r)]));
      const pages = DEFAULT_SITE_PAGES.map((def) => {
        const existing = byKey.get(def.pageKey);
        if (existing) return existing;
        return { ...def, content: { subtitle: def.subtitle, heroHeading: def.heroHeading, heroBody: def.heroBody, ...def.sections }, published: def.isPublished };
      });
      for (const [key, val] of byKey) if (!DEFAULT_SITE_PAGES.some((d) => d.pageKey === key)) pages.push(val);
      const footerPage = byKey.get("footer_shared");
      const footer = footerPage
        ? { ...DEFAULT_SHARED_FOOTER, title: footerPage.title, brandName: footerPage.heroHeading || DEFAULT_SHARED_FOOTER.brandName, tagline: footerPage.heroBody || DEFAULT_SHARED_FOOTER.tagline, subtitle: footerPage.subtitle, ...footerPage.sections }
        : DEFAULT_SHARED_FOOTER;
      return res.json({ data: { pages, footer } });
    } catch {
      return res.json({ data: { pages: DEFAULT_SITE_PAGES, footer: DEFAULT_SHARED_FOOTER } });
    }
  });

  // Admin routes (registered before /:pageKey).
  router.get("/admin/all", verifyToken, adminGate, requestGate, async (_req, res) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.json({ data: { pages: DEFAULT_SITE_PAGES } });
    try {
      const { rows } = await poolProvider().query(
        "SELECT page_key, title, subtitle, hero_heading, hero_body, sections, is_published, updated_at FROM site_pages ORDER BY page_key ASC"
      );
      const byKey = new Map(rows.map((r) => [r.page_key, mapRow(r)]));
      const pages = DEFAULT_SITE_PAGES.map((def) => {
        const existing = byKey.get(def.pageKey);
        if (existing) return existing;
        return { ...def, content: { subtitle: def.subtitle, heroHeading: def.heroHeading, heroBody: def.heroBody, ...def.sections }, published: def.isPublished };
      });
      for (const [key, val] of byKey) if (!DEFAULT_SITE_PAGES.some((d) => d.pageKey === key)) pages.push(val);
      return res.json({ data: { pages } });
    } catch (error) { return handleError(res, error); }
  });

  router.put("/admin/:pageKey", verifyToken, adminGate, requestGate, async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.status(503).json({ error: "Neon database is not configured.", code: "DATABASE_NOT_CONFIGURED" });
    try {
      const db = poolProvider();
      const pageKey = cleanKey(req.params.pageKey);
      if (!pageKey) return res.status(400).json({ error: "Invalid page key.", code: "VALIDATION_ERROR" });
      const existing = await db.query(
        "SELECT page_key, title, subtitle, hero_heading, hero_body, sections, is_published FROM site_pages WHERE page_key = $1",
        [pageKey]
      );
      const def = DEFAULT_SITE_PAGES.find((p) => p.pageKey === pageKey);
      const cur = existing.rows[0] ? mapRow(existing.rows[0]) : (def || { title: pageKey, subtitle: "", heroHeading: "", heroBody: "", sections: {}, isPublished: true });

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const contentObj = body.content && typeof body.content === "object" && !Array.isArray(body.content) ? body.content : {};
      const rawSections = body.sections && typeof body.sections === "object" && !Array.isArray(body.sections)
        ? body.sections
        : (Object.keys(contentObj).length ? contentObj : cur.sections || {});
      // Keep heroHeading/subtitle/heroBody in their dedicated columns and the rest in sections jsonb.
      const { subtitle: cSub, heroHeading: cHead, heroBody: cBody, ...restSections } = rawSections;
      const sections = body.sections && typeof body.sections === "object" && !Object.keys(contentObj).length ? rawSections : restSections;

      const title = body.title !== undefined ? cleanStr(body.title, 160) || cur.title : cur.title;
      const subtitle = body.subtitle !== undefined ? cleanStr(body.subtitle, 300) : (cSub !== undefined ? cleanStr(cSub, 300) : cur.subtitle);
      const heroHeading = body.heroHeading !== undefined ? cleanStr(body.heroHeading, 300) : (cHead !== undefined ? cleanStr(cHead, 300) : cur.heroHeading);
      const heroBody = body.heroBody !== undefined ? cleanStr(body.heroBody, 2000) : (cBody !== undefined ? cleanStr(cBody, 2000) : cur.heroBody);
      const isPublished = body.isPublished !== undefined ? Boolean(body.isPublished) : (body.published !== undefined ? Boolean(body.published) : true);

      const { rows } = await db.query(
        `INSERT INTO site_pages (page_key, title, subtitle, hero_heading, hero_body, sections, is_published, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,now())
         ON CONFLICT (page_key) DO UPDATE SET
           title = EXCLUDED.title,
           subtitle = EXCLUDED.subtitle,
           hero_heading = EXCLUDED.hero_heading,
           hero_body = EXCLUDED.hero_body,
           sections = EXCLUDED.sections,
           is_published = EXCLUDED.is_published,
           updated_by = EXCLUDED.updated_by,
           updated_at = now()
         RETURNING page_key, title, subtitle, hero_heading, hero_body, sections, is_published, updated_at`,
        [pageKey, title, subtitle, heroHeading, heroBody, JSON.stringify(sections || {}), isPublished, req.user.uid]
      );
      return res.json({ data: mapRow(rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  // Admin Victorious AI Authoring Assistant (writes copy for ANY site page, footer, social announcement, student workspace, or library item!).
  router.post("/admin/ai-assist", verifyToken, adminGate, requestGate, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try {
      const result = await runAdminAuthorWithVictorious({
        env,
        mode: req.body?.mode || "site_page",
        target: req.body?.target || "home",
        prompt: req.body?.prompt || req.body?.instructions || "",
        text: req.body?.text || "",
        context: req.body?.context || "",
        fetchImpl
      });
      return res.json({ data: result });
    } catch (error) { return handleError(res, error, "Admin AI authoring assist failed."); }
  });

  router.get("/:pageKey", async (req, res) => {
    res.set("Cache-Control", "public, max-age=30");
    const pageKey = cleanKey(req.params.pageKey);
    if (!pageKey) return res.status(400).json({ error: "Invalid page key.", code: "VALIDATION_ERROR" });
    const def = DEFAULT_SITE_PAGES.find((p) => p.pageKey === pageKey);
    if (!configured()) {
      if (!def) return res.status(404).json({ error: "Page not found.", code: "NOT_FOUND" });
      return res.json({ data: def });
    }
    try {
      const { rows } = await poolProvider().query(
        "SELECT page_key, title, subtitle, hero_heading, hero_body, sections, is_published, updated_at FROM site_pages WHERE page_key = $1 AND is_published = true LIMIT 1",
        [pageKey]
      );
      if (!rows.length) {
        if (!def) return res.status(404).json({ error: "Page not found.", code: "NOT_FOUND" });
        return res.json({ data: def });
      }
      return res.json({ data: mapRow(rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  return router;
}
