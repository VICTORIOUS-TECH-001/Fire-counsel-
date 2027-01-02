import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { checkDatabase, databaseErrorCode, getPool } from "./config/database.js";
import { verifyFirebaseToken } from "./middleware/verifyFirebaseToken.js";
import { requireAdmin } from "./middleware/requireAdmin.js";
import { createAdminAbuseGate, createAdminRequestGate, rateLimitReply } from "./middleware/adminRateLimit.js";
import { chain, clientKey, createAccountGate, createAnonymousGate, createFailedSignInGate, createPublicReadGate } from "./middleware/requestLimits.js";
import { createAdminDatabaseRouter } from "./routes/adminDatabase.js";
import { createSasRouter } from "./routes/sas.js";
import { createCoursesRouter } from "./routes/courses.js";
import { createStudentMaterialsRouter } from "./routes/studentMaterials.js";
import { createResearchSearchRouter } from "./routes/researchSearch.js";
import { createSearchRouter } from "./routes/search.js";
import { createStudentProfileRouter } from "./routes/studentProfile.js";
import { createAdminRegistrationsRouter } from "./routes/adminRegistrations.js";
import { trustedProxyNetworks } from "./config/trustedProxy.js";
import { createWebsiteHandler, createWebsiteHeaders } from "./website.js";
import { createAiRouter } from "./routes/ai.js";
import { createExamRouter } from "./routes/exams.js";
import { createExamResultsRouter } from "./routes/examResults.js";
import { createAdminAiRouter } from "./routes/adminAi.js";
import { describeProviders } from "./services/ai/providers.js";
import { describeUnifiedAi } from "./services/ai/victorious.js";
import { createPresenceRouter } from "./routes/presence.js";
import { createFeedbackRouter } from "./routes/feedback.js";
import { createAdminStudentChatsRouter } from "./routes/adminStudentChats.js";
import { createAdminIntelligenceRouter, createIntelligenceRouter } from "./routes/intelligence.js";
import { describePastedKey, firebaseAdminStatus, getFirebaseAuth } from "./config/firebaseAdmin.js";
import { createAdminDocumentsRouter } from "./routes/adminDocuments.js";
import { createAdminWorkstationRouter } from "./routes/adminWorkstation.js";
import { createAdminSiteRouter, createPublicSiteHandlers } from "./routes/siteContent.js";
import { createStudentPhotoHandlers } from "./services/studentPhotos.js";
import { createPublicationsRouter, createAdminPublicationsRouter, createPublicationPageHandlers } from "./routes/publications.js";
import { createCasesRouter, createAdminCasesRouter, createCasePageHandlers } from "./routes/cases.js";
import { sitemapCases } from "./services/cases/repository.js";
import { createUnifiedStudentRouter } from "./routes/unifiedStudent.js";
import { createStudentWorkspaceRouter } from "./routes/studentWorkspace.js";
import { createSocialRouter } from "./routes/social.js";
import { createSitePagesRouter } from "./routes/sitePages.js";
import { createStorageRouter } from "./routes/storage.js";
import { createCoachRouter } from "./routes/coach.js";
import { describeAdminProviders } from "./services/documents/adminProviders.js";
import { isStudentProfilesEnabled } from "./services/studentAccounts.js";
import { redirectLegacyRenderHost } from "./middleware/canonicalHost.js";

// Repository root (this file is backend/src/app.js). Static pages live there.
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

// Emails allowed to give themselves the admin claim once (set ADMIN_EMAILS in
// Render). The account must have a verified email. Nobody else can.
export function adminBootstrapEmails(env) {
  return new Set(String(env.ADMIN_EMAILS || "").split(",").map((email) => email.trim().toLowerCase()).filter((email) => /^[^\s@]+@[^\s@]+$/.test(email)));
}

// Which proxies may set the visitor address (X-Forwarded-For). An explicit
// TRUSTED_PROXY_CIDRS list always wins. On Render (RENDER=true is set
// automatically) the platform proxy connects from a private address, so trust
// private/loopback hops only: Express then uses the first public address that
// Render's proxy appended, which visitors cannot forge. Render puts Cloudflare
// in front, so that address is a shared Cloudflare edge; the request limits read
// the visitor's own address through clientAddress() in requestLimits.js.
export function proxyTrust(env = process.env) {
  if (String(env.TRUSTED_PROXY_CIDRS || "").trim()) return trustedProxyNetworks(env.TRUSTED_PROXY_CIDRS);
  if (String(env.RENDER || "").trim().toLowerCase() === "true") return ["loopback", "linklocal", "uniquelocal"];
  return false;
}

export function createApp({ env = process.env, databaseCheck = checkDatabase, verifyToken = verifyFirebaseToken } = {}) {
  const app = express();
  app.disable("x-powered-by");
  // This must precede every route, including health checks, API handlers and
  // the allowlisted static website handler. Render's legacy hostname is only
  // an alias for the owned production domain.
  app.use(redirectLegacyRenderHost);
  const allowedOrigins = (env.CORS_ORIGINS || "http://localhost:8080")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  // Render sets RENDER_EXTERNAL_URL to the service's public https URL. When the
  // same service also hosts the website, its own pages must be allowed to call it.
  if (env.RENDER_EXTERNAL_URL) {
    try {
      const ownOrigin = new URL(env.RENDER_EXTERNAL_URL).origin;
      if (!allowedOrigins.includes(ownOrigin)) allowedOrigins.push(ownOrigin);
    } catch {
      // Ignore a malformed value; explicit CORS_ORIGINS still applies.
    }
  }
  // Accept "true" however it was typed into a dashboard (quotes, spaces, TRUE).
  const serveWebsite = /^\s*["']?\s*(true|1|yes)\s*["']?\s*$/i.test(String(env.SERVE_WEBSITE ?? ""));

  const websiteHeaders = createWebsiteHeaders(env);

  app.set("trust proxy", proxyTrust(env));
  const databaseConfigured = () => Boolean(String(env.DATABASE_URL || "").trim());
  const publicMediaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 600,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: clientKey(env),
    validate: { xForwardedForHeader: false },
    handler: rateLimitReply("MEDIA_RATE_LIMIT", "Too many media requests. Wait briefly and try again.")
  });
  // Published homepage content and slideshow photos live in Neon. Both run
  // behind Helmet security headers and a rate limit. When nothing is published
  // (or Neon is asleep/unset) the bundled data file is served.
  const site = createPublicSiteHandlers({ configured: databaseConfigured });
  // Student profile photos live in Neon and are served from this origin, so a
  // phone on a weak connection never has to reach a third-party upload host to
  // show or change a face.
  const studentPhotos = createStudentPhotoHandlers({ configured: databaseConfigured });
  app.get("/media/avatar/:file", websiteHeaders, publicMediaLimiter, studentPhotos.avatar);
  app.get("/media/:file", websiteHeaders, publicMediaLimiter, site.media);
  if (serveWebsite) app.get("/data/site-content.json", websiteHeaders, publicMediaLimiter, site.content);
  // Publications: one static, installable React portal — the same shell for
  // the home page, the author list and every article deep link — with this
  // server writing the article's <head> per article. The sitemap, robots.txt
  // and llms.txt stay generated server-side from Neon (metadata only, the
  // article bodies live in R2).
  const publications = createPublicationPageHandlers({
    configured: databaseConfigured, env,
    // Published cases join the same sitemap, so Google finds every case page.
    caseSitemap: () => sitemapCases({ poolProvider: getPool, configured: databaseConfigured })
  });
  app.get("/sitemap.xml", websiteHeaders, publicMediaLimiter, publications.sitemap);
  app.get("/robots.txt", websiteHeaders, publicMediaLimiter, publications.robots);
  app.get("/llms.txt", websiteHeaders, publicMediaLimiter, publications.llms);
  const servePublicPortal = (_req, res) => {
    res.sendFile("publications/index.html", { root: REPO_ROOT }, (error) => {
      if (error && !res.headersSent) res.status(404).send("Publications portal not found.");
    });
  };
  // Keep the entry address distinct from the canonical one: /publications and
  // /publications.html redirect to /publications/ (query-preserving), just like
  // the Case Portal does for /cases. Express would otherwise treat `/publications`
  // as matching `/publications/` too, which would redirect the canonical URL to
  // itself.
  const canonicalPublicationsPortal = (req, res) => {
    const queryAt = req.originalUrl.indexOf("?");
    const query = queryAt >= 0 ? req.originalUrl.slice(queryAt) : "";
    res.redirect(301, `/publications/${query}`);
  };
  app.get(/^\/publications$/, websiteHeaders, publicMediaLimiter, canonicalPublicationsPortal);
  app.get(/^\/publications\.html$/, websiteHeaders, publicMediaLimiter, canonicalPublicationsPortal);
  app.get(/^\/publications\/?$/, websiteHeaders, publicMediaLimiter, servePublicPortal);
  // The retired Saved Library view keeps an honest home.
  app.get("/publications/library", websiteHeaders, publicMediaLimiter, (_req, res) => res.redirect(301, "/publications/"));
  app.get("/publications/:slug", websiteHeaders, publicMediaLimiter, publications.detail);
  // The Case Portal is one static, installable React app. A shared or indexed
  // address (/cases/<slug>) is answered with that same portal, its <head>
  // written for the case it names, so Google, Scholar and social previews read
  // the case from the first response and the reader lands in the real portal.
  // There is no second, older case page any more.
  // Both PDF addresses remain public; /cases/files is inside the portal worker
  // scope so students can cache a judgment while using the original URL too.
  const casePages = createCasePageHandlers({ configured: databaseConfigured, env });
  app.get("/case-files/:file", websiteHeaders, publicMediaLimiter, casePages.file);
  app.get("/cases/files/:file", websiteHeaders, publicMediaLimiter, casePages.file);
  const serveCasePortal = (req, res, next) => {
    res.sendFile("cases/index.html", { root: REPO_ROOT }, (error) => {
      if (error && !res.headersSent) next(error);
    });
  };
  const canonicalCasePortal = (req, res) => {
    const queryAt = req.originalUrl.indexOf("?");
    const query = queryAt >= 0 ? req.originalUrl.slice(queryAt) : "";
    res.redirect(301, `/cases/${query}`);
  };
  // Express otherwise treats `/cases` as matching `/cases/` too, which would
  // redirect the canonical URL to itself. Keep the entry and alias distinct.
  app.get(/^\/cases$/, websiteHeaders, publicMediaLimiter, canonicalCasePortal);
  app.get(/^\/cases\.html$/, websiteHeaders, publicMediaLimiter, canonicalCasePortal);
  app.get(/^\/cases\/$/, websiteHeaders, publicMediaLimiter, serveCasePortal);
  app.get("/cases/:slug", websiteHeaders, publicMediaLimiter, casePages.detail);
  // Optional: serve the allowlisted public website from the same origin so its
  // same-origin /api/ calls reach this server (e.g. one Render web service).
  if (serveWebsite) app.use(createWebsiteHandler({ root: env.WEBSITE_ROOT || undefined, websiteHeaders }));
  // Examination Marking Centre page (premium results dashboard). A page load
  // carries no sign-in token, so it is served before the API request limits: a
  // whole class opens its results from one address when an exam closes.
  // Resolved from this file's location, never from process.cwd(): Render and
  // other hosts start the API from different directories.
  app.get("/exam-results/:attemptId", websiteHeaders, (_req, res) => res.sendFile("exam-results.html", { root: REPO_ROOT }, (error) => {
    if (!error || res.headersSent) return;
    const notFound = error.statusCode === 404 || error.status === 404;
    res.status(notFound ? 404 : 500).json({ error: notFound ? "Exam results page not found." : "An unexpected server error occurred." });
  }));
  app.get("/exam-results", (_req, res) => res.redirect("/exam-results/dashboard"));
  app.use(helmet());
  // Authenticated responses and readiness must never enter shared/browser caches.
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.use(cors({
    origin(origin, callback) {
      // Requests without an Origin header include health checks and server-to-server calls.
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error("Origin is not allowed by CORS."));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Fire-Counsel-Installation"]
  }));
  // Render's process-liveness probe must run BEFORE body parsing and all
  // traffic limiters. Otherwise repeated probes consume the 100/15-minute API
  // allowance, return 429, and cause a healthy instance to be restarted. Keep
  // this cheap GET/HEAD route independent of Firebase, Neon and AI providers.
  app.get("/healthz", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.status(200).json({ service: "FIRE COUNSEL Ai API", status: "ok" });
  });

  // Request limits run BEFORE any body is read, so a refused request costs
  // nothing to parse. Signed-in students are counted per verified account
  // (below and inside the AI, exam, feedback and presence routers), never per
  // address: a school or mobile network puts many of them behind one address.
  // Admin polling has a shared verified-UID allowance across routers, separate
  // from admin writes. Keep a pre-auth address guard for denied/unknown
  // requests; no caller-supplied UID counts.
  app.use(createAdminAbuseGate({ keyGenerator: clientKey(env) }));
  const publicReadPaths = (req) => (req.method === "GET" || req.method === "HEAD") && (
    /^\/api\/v1\/courses\/?$/.test(req.path)
    || /^\/api\/v1\/publications(\/[^/]+)?\/?$/.test(req.path)
    // The Case Portal is readable without an account, exactly like the pages
    // it renders: a visitor from Google reads a case before signing in.
    || /^\/api\/v1\/public\/cases(\/[a-z0-9-]+|\/filters)?\/?$/.test(req.path)
    || /^\/api\/v1\/site-pages(\/[^/]+)?\/?$/.test(req.path)
    || /^\/api\/v1\/social\/(public(?:\/posts\/[^/]+)?|ai\/status)\/?$/.test(req.path)
    // Study Coach / Tutor community: guests may browse public content read-only.
    || /^\/api\/v1\/coach\/(bootstrap|questions(?:\/[^/]+\/answers)?|tutors|materials(?:\/[^/]+)?|presence|checkout\/config)\/?$/.test(req.path)
    || /^\/api\/v1\/workspace\/(config|health)\/?$/.test(req.path)
  );
  app.use(createAnonymousGate({ env, skip: publicReadPaths }));
  app.use(createFailedSignInGate({ env }));
  const adminRequestGate = createAdminRequestGate();
  const verifyAccount = chain(verifyToken, createAccountGate());

  // Photos and PDFs arrive as base64 JSON and need a larger body than other
  // routes. That larger parser runs only after the account is verified and
  // inside its own request allowance (see `parseBody` and `requestGate` below).
  // Skip express.json on raw binary upload endpoints so express.raw owns them.
  const largeJson = express.json({ limit: "26mb" });
  const adminLargeJsonGate = chain(adminRequestGate, largeJson);
  const LARGE_JSON_PATHS = [
    /^\/api\/v1\/ai\/messages\/?$/i,
    /^\/api\/v1\/exams\/[^/]+\/uploads\/?$/i,
    /^\/api\/v1\/workspace\/exam-attempts\/[^/]+\/files\/?$/i,
    /^\/api\/v1\/workspace\/groups\/[^/]+\/attachments\/?$/i,
    /^\/api\/v1\/admin\/ai\/extract(?:\/|$)/i,
    /^\/api\/v1\/admin\/workstation\/jobs(?:\/|$)/i
  ];
  const parsedLater = (req) => LARGE_JSON_PATHS.some((pattern) => pattern.test(req.path))
    // Raw binary uploads keep express.raw in charge of their body.
    || (req.method === "POST" && (/^\/api\/v1\/admin\/cases\/[0-9a-f-]{36}\/pdf\/?$/i.test(req.path)
      || req.path === "/api/v1/admin/documents" || req.path === "/api/v1/admin/site/images"
      || req.path === "/api/v1/admin/publications/images" || req.path === "/api/v1/admin/publications/import"));
  app.use(["/api/v1/admin/ai/prompts", "/api/v1/admin/ai/instructions"], express.json({ limit: "1mb" }));
  const defaultJson = express.json({ limit: "2mb" });
  app.use((req, res, next) => (parsedLater(req) ? next() : defaultJson(req, res, next)));

  async function runDatabaseProbe() {
    let database = "not_configured";
    let databaseError;
    if (databaseConfigured()) {
      try {
        database = await databaseCheck() ? "connected" : "unavailable";
      } catch (error) {
        database = "unavailable";
        databaseError = databaseErrorCode(error);
        console.error(`Database health check failed (${databaseError}):`, error.message);
      }
    }
    return { database, databaseError, healthy: database === "connected" };
  }

  // Public readiness: only whether the API is up and whether the database
  // answers. Rate-limited like every API route; no configuration detail.
  app.get("/api/health", async (_req, res) => {
    const { database, healthy } = await runDatabaseProbe();
    return res.status(healthy ? 200 : 503).json({
      ok: healthy,
      status: healthy ? "ok" : "degraded",
      database
    });
  });

  // Presence-only configuration detail (allowlisted setting states, never
  // values, fragments, or credential-bearing URLs). Served only to
  // administrators through /api/v1/admin/health.
  function providerReadiness(database) {
    const firebase = firebaseAdminStatus(env);
    const studentAi = describeProviders(env);
    const adminAi = describeAdminProviders(env);
    const present = value => String(value ?? "").trim() ? "present" : value === undefined ? "missing" : "empty";
    const selectedKeyState = configured => configured ? "configured" : "missing_or_invalid";
    const legacyState = value => String(value ?? "").trim() ? "present_ignored_by_student" : value === undefined ? "missing" : "empty";
    const environment = {
      DATABASE_URL: { state: databaseConfigured() ? database : "missing" },
      FIREBASE_SERVICE_ACCOUNT_JSON: { state: firebase.ok ? "valid" : firebase.code },
      AI_API_KEY: { state: present(env.AI_API_KEY), effective: selectedKeyState(studentAi.victorious.configured) },
      VICTORIOUS_API_KEY: { state: present(env.VICTORIOUS_API_KEY), effective: selectedKeyState(studentAi.victorious.configured) },
      AI_BASE_URL: { state: studentAi.victorious.warning ? "invalid" : "valid", using_default: !String(env.AI_BASE_URL || "").trim(), value: studentAi.victorious.base_url },
      AI_DEFAULT_MODEL: { state: String(env.AI_DEFAULT_MODEL || env.AI_MODELS || "").trim() ? "configured" : "default", configured: Boolean(String(env.AI_DEFAULT_MODEL || env.AI_MODELS || "").trim()) },
      GEMINI_API_KEY: { state: legacyState(env.GEMINI_API_KEY), student_use: "ignored" },
      GROQ_API_KEY: { state: legacyState(env.GROQ_API_KEY), student_use: "ignored" },
      DEEPSEEK_API_KEY: { state: legacyState(env.DEEPSEEK_API_KEY), student_use: "ignored" },
      OPENROUTER_API_KEY: { state: legacyState(env.OPENROUTER_API_KEY), student_use: "ignored" },
      TAVILY_API_KEY: { state: present(env.TAVILY_API_KEY), configured: studentAi.tavily.configured },
      BRAVE_SEARCH_API_KEY: { state: present(env.BRAVE_SEARCH_API_KEY), configured: studentAi.brave.configured },
      SERPAPI_API_KEY: { state: present(env.SERPAPI_API_KEY), configured: studentAi.serpapi.configured },
      ADMIN_GEMINI_API_KEY: { state: adminAi.gemini.setting_state, configured: adminAi.gemini.configured },
      ADMIN_GROQ_API_KEY: { state: adminAi.groq.setting_state, configured: adminAi.groq.configured },
      ADMIN_CLOUDFLARE_API_TOKEN: { state: adminAi.cloudflare.token_state, configured: adminAi.cloudflare.configured },
      ADMIN_CLOUDFLARE_ACCOUNT_ID: { state: adminAi.cloudflare.account_state, configured: adminAi.cloudflare.configured },
      OCR_SPACE_API_KEY: { state: present(env.OCR_SPACE_API_KEY) },
      ADMIN_EMAILS: { state: present(env.ADMIN_EMAILS) },
      STUDENT_PROFILES_ENABLED: { state: studentProfilesEnabled() ? "enabled" : "disabled" },
      SERVE_WEBSITE: { state: serveWebsite ? "enabled" : "disabled" }
    };
    return {
      environment,
      firebase_admin: { configured: firebase.ok, ...(firebase.ok ? {} : { reason: firebase.code }) },
      student_ai: {
        configured: studentAi.configured,
        provider: "victorious",
        base_url: studentAi.victorious.base_url,
        model_count: studentAi.victorious.models.length,
        writer_order: studentAi.writer_order,
        warning: studentAi.victorious.warning
      },
      unified_ai: describeUnifiedAi(env),
      admin_ai: {
        configured: adminAi.configured,
        gemini: { configured: adminAi.gemini.configured, setting_state: adminAi.gemini.setting_state, model_count: adminAi.gemini.models.length },
        groq: { configured: adminAi.groq.configured, setting_state: adminAi.groq.setting_state, model_count: adminAi.groq.models.length },
        cloudflare: { configured: adminAi.cloudflare.configured, token_state: adminAi.cloudflare.token_state, account_state: adminAi.cloudflare.account_state, model_configured: Boolean(adminAi.cloudflare.model) }
      }
    };
  }

  // Administrator-only readiness & secret-free runtime diagnostics.
  app.get("/api/v1/admin/health", verifyToken, requireAdmin, adminRequestGate, async (_req, res) => {
    const { database, databaseError, healthy } = await runDatabaseProbe();
    const firebaseAdmin = firebaseAdminStatus(env);
    const firebaseKeyPasted = Boolean(String(env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim());
    const aiKeys = describeProviders(env);
    const aiKeyNotes = [["groq", aiKeys.groq], ["deepseek", aiKeys.deepseek], ["tavily", aiKeys.tavily], ["brave", aiKeys.brave], ["serpapi", aiKeys.serpapi]]
      .filter(([, info]) => info.key_name && (info.warning || !/^(GROQ_API_KEY|DEEPSEEK_API_KEY|TAVILY_API_KEY|BRAVE_SEARCH_API_KEY|SERPAPI_API_KEY)$/.test(info.key_name)))
      .map(([provider, info]) => ({ provider, setting_name: info.key_name, ...(info.warning ? { problem: info.warning } : {}) }));
    return res.status(healthy ? 200 : 503).json({
      service: "FIRE COUNSEL Ai API",
      ok: healthy,
      status: healthy ? "ok" : "degraded",
      database,
      ...(databaseError ? { database_error: databaseError } : {}),
      ...(firebaseKeyPasted && !firebaseAdmin.ok ? {
        firebase_admin_error: firebaseAdmin.code,
        firebase_admin_check: describePastedKey(env.FIREBASE_SERVICE_ACCOUNT_JSON)
      } : {}),
      ...providerReadiness(database),
      setup: {
        website: serveWebsite,
        firebase_admin_key: firebaseAdmin.ok,
        gemini_key: Boolean(String(env.GEMINI_API_KEY || "").trim()),
        openrouter_key: Boolean(String(env.OPENROUTER_API_KEY || "").trim()),
        groq_key: aiKeys.groq.configured,
        deepseek_key: aiKeys.deepseek.configured,
        serpapi_key: aiKeys.serpapi.configured,
        tavily_key: aiKeys.tavily.configured,
        brave_search_key: aiKeys.brave.configured,
        ai_writer_key: aiKeys.configured,
        web_search_key: aiKeys.search.configured,
        admin_emails: Boolean(String(env.ADMIN_EMAILS || "").trim())
      },
      config_diagnostics_version: 2,
      student_profiles: { enabled: studentProfilesEnabled(), installation_table: "student_account_installations" },
      web_search: { check: "presence_only", configured: aiKeys.search.configured, provider_order: aiKeys.search.order },
      ai_key_check: {
        kind: "presence_only",
        groq: aiKeys.groq.runtime_setting,
        tavily: aiKeys.tavily.runtime_setting,
        brave: aiKeys.brave.runtime_setting,
        deepseek: aiKeys.deepseek.runtime_setting,
        serpapi: aiKeys.serpapi.runtime_setting
      },
      ...(aiKeyNotes.length ? { ai_key_notes: aiKeyNotes } : {}),
      ...(/^[a-f0-9]{40}$/i.test(String(env.RENDER_GIT_COMMIT || "")) ? { render_commit: env.RENDER_GIT_COMMIT } : {}),
      ...(env.RENDER_SERVICE_NAME ? { render_service: String(env.RENDER_SERVICE_NAME).slice(0, 100) } : {}),
      timestamp: new Date().toISOString()
    });
  });

  // Student and administrator sign-in use Firebase Auth on the client. Every API
  // request must present its Firebase ID token; role data is derived server-side.
  app.get("/api/v1/me", verifyAccount, (req, res) => {
    res.json({
      user: {
        uid: req.user.uid,
        email: req.user.email,
        emailVerified: req.user.emailVerified,
        role: req.user.admin ? "admin" : "student"
      }
    });
  });

  // This route intentionally has no client-controlled role parameter. Only a
  // Firebase Admin-verified custom claim can pass requireAdmin.
  const bootstrap = adminBootstrapEmails(env);
  const claimable = (user) => Boolean(user && !user.admin && user.emailVerified && user.email && bootstrap.has(user.email.toLowerCase()));
  app.get("/api/v1/admin/me", verifyToken, (req, res, next) => {
    if (claimable(req.user)) return res.status(403).json({ error: "Administrator permission required.", code: "ADMIN_CLAIM_AVAILABLE" });
    return next();
  }, requireAdmin, adminRequestGate, (req, res) => {
    res.json({ user: { uid: req.user.uid, email: req.user.email, role: "admin" } });
  });

  // Bootstrap is the deliberate exception to requireAdmin: eligibility is
  // derived from the verified Google email plus this service's allowlist, before
  // granting this UID any request allowance. No role/email in the body is used.
  app.post("/api/v1/admin/claim", verifyToken, (req, res, next) => {
    if (req.user.admin || claimable(req.user)) return next();
    return res.status(403).json({ error: "This account is not on the server's ADMIN_EMAILS list, or its email is not verified.", code: "ADMIN_CLAIM_DENIED" });
  }, adminRequestGate, async (req, res) => {
    if (req.user.admin) return res.json({ data: { admin: true } });
    try {
      const auth = getFirebaseAuth();
      const record = await auth.getUser(req.user.uid);
      await auth.setCustomUserClaims(req.user.uid, { ...(record.customClaims || {}), admin: true });
      console.log(`Admin claim granted to ${req.user.email} via ADMIN_EMAILS.`);
      return res.json({ data: { admin: true, refresh_token: true } });
    } catch (error) {
      console.error("Admin claim failed:", error?.code || error?.message);
      return res.status(503).json({ error: "Could not update the Firebase account. Check the Firebase Admin key in Render.", code: "ADMIN_CLAIM_FAILED" });
    }
  });

  const adminDocumentsRouter = createAdminDocumentsRouter({ env, verifyToken, requestGate: adminRequestGate, configured: databaseConfigured });
  app.use("/api/v1/courses", createPublicReadGate({ env }), createCoursesRouter({ configured: databaseConfigured }));
  app.use("/api/v1/presence", createPresenceRouter({ verifyToken, configured: databaseConfigured }));
  const aiRouter = createAiRouter({ env, verifyToken, configured: databaseConfigured, parseBody: largeJson });
  const examRouter = createExamRouter({ env, verifyToken, configured: databaseConfigured, parseBody: largeJson });
  app.locals.releaseJobs = () => Promise.allSettled([aiRouter.onClose(), examRouter.onClose()]);
  app.use("/api/v1/ai", aiRouter);
  app.use("/api/v1/exams", examRouter);
  app.use("/api/v1/exam-results", createExamResultsRouter({ env, verifyToken: verifyAccount, configured: databaseConfigured }));
  app.use("/api/v1/feedback", createFeedbackRouter({ verifyToken, configured: databaseConfigured }));
  app.use("/api/v1/admin/student-chats", createAdminStudentChatsRouter({ verifyToken, configured: databaseConfigured }));
  app.use("/api/v1/intelligence", createIntelligenceRouter({ verifyToken, configured: databaseConfigured }));
  app.use("/api/v1/admin/ai", createAdminAiRouter({ env, verifyToken, requestGate: adminLargeJsonGate, configured: databaseConfigured }));
  app.use("/api/v1/admin/intelligence", createAdminIntelligenceRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured }));
  app.use("/api/v1/admin/workstation", createAdminWorkstationRouter({ env, verifyToken, requestGate: adminLargeJsonGate, configured: databaseConfigured }));
  app.use("/api/v1/admin/documents", adminDocumentsRouter);
  app.use("/api/v1/admin/site", createAdminSiteRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured, onPublish: site.invalidate, env }));
  app.use("/api/v1/publications", createPublicReadGate({ env }), createPublicationsRouter({ configured: databaseConfigured, env }));
  app.use("/api/v1/admin/publications", createAdminPublicationsRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured, env }));
  // Case Portal: public reading/search (no token) and the administrator's
  // Cases management portal (Firebase-verified admin claim).
  app.use("/api/v1/public/cases", createPublicReadGate({ env }), createCasesRouter({ configured: databaseConfigured, env }));
  app.use("/api/v1/admin/cases", createAdminCasesRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured, env }));

  app.locals.onServerReady = () => {
    if (databaseConfigured()) adminDocumentsRouter.requeuePending?.();
  };

  const studentProfilesEnabled = () => isStudentProfilesEnabled(env);
  const studentSetup = {
    verifyToken: verifyAccount,
    configured: databaseConfigured,
    enabled: studentProfilesEnabled
  };
  // Strictly allowlisted CRUD for administrator-managed Neon content.
  app.use("/api/v1/admin/database", createAdminDatabaseRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured }));
  // Every registration a student completes is stored in Neon; this is where the
  // administrator reads them back.
  app.use("/api/v1/admin/registrations", createAdminRegistrationsRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured }));
  app.use("/api/v1/sas", createSasRouter({ verifyToken, requestGate: adminRequestGate, configured: databaseConfigured }));
  app.use("/api/v1/profile", createStudentProfileRouter(studentSetup));
  app.use("/api/v1/student", createUnifiedStudentRouter({ env, verifyToken, configured: databaseConfigured }));
  app.use("/api/v1/workspace", createStudentWorkspaceRouter({ env, verifyToken, configured: databaseConfigured }));
  app.use("/api/v1/storage", verifyToken, createStorageRouter({ env, poolProvider: getPool, configured: databaseConfigured }));
  app.use("/api/v1/coach", createCoachRouter({ env, poolProvider: getPool, configured: databaseConfigured }));
  app.use("/api/v1/social", createSocialRouter({ env, verifyToken, adminGate: requireAdmin, requestGate: adminRequestGate, configured: databaseConfigured }));
  app.use("/api/v1/site-pages", createPublicReadGate({ env }), createSitePagesRouter({ env, verifyToken, adminGate: requireAdmin, requestGate: adminRequestGate, configured: databaseConfigured }));
  app.use("/api/v1/materials", createStudentMaterialsRouter(studentSetup));
  app.use("/api/v1/research", createResearchSearchRouter(studentSetup));
  // Fast, filterable retrieval across the library, cases, statutes, past
  // questions and saved study notes (no model call, no generation).
  app.use("/api/v1/search", createSearchRouter(studentSetup));

  app.use((req, res) => {
    res.status(404).json({ error: "Route not found." });
  });

  app.use((error, _req, res, _next) => {
    if (error.message === "Origin is not allowed by CORS.") {
      return res.status(403).json({ error: "This origin is not allowed." });
    }
    if (error.type === "entity.parse.failed") {
      return res.status(400).json({ error: "Request body must be valid JSON.", code: "INVALID_JSON" });
    }
    if (error.type === "entity.too.large") {
      return res.status(413).json({ error: "Request body is too large (2 MiB for ordinary data, about 18 MB of files for AI chat, 8 MB for Working Station, 25 MB per Classic document upload).", code: "BODY_TOO_LARGE" });
    }
    console.error("Unhandled API error:", error);
    return res.status(500).json({ error: "An unexpected server error occurred." });
  });

  return app;
}
