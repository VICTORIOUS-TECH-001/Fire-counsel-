import express from "express";
import { getPool } from "../config/database.js";
import { getFirebaseAuth } from "../config/firebaseAdmin.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { requireAdmin } from "../middleware/requireAdmin.js";
import { createAdminProviderTestGate, createAdminRequestGate } from "../middleware/adminRateLimit.js";
import { AiError, aiConfig, describeProviders, providerHealth, testModels } from "../services/ai/providers.js";
import { describeUnifiedAi, runAdminAuthorWithVictorious } from "../services/ai/victorious.js";
import { BUILT_IN_PROMPTS, PROMPT_KINDS, clearPromptCache } from "../services/ai/prompts.js";
import { INSTRUCTION_KEYS, clearInstructionCache, ensureInstructionsTable, parseInstructionFile, validInstruction } from "../services/ai/instructions.js";
import { FEATURES, STALE_JOB_MINUTES, getDefaultLimits, timezone, validateLimit } from "../services/ai/quota.js";
import { validateAttachments } from "../services/ai/attachments.js";
import { ORIGIN_LABELS } from "../services/ai/incidents.js";
import { EXPECTED_TABLES } from "../config/schemaTables.js";
import { clearAnswerCache } from "../services/ai/answerCache.js";
import { publicAiError } from "./ai.js";
import { adminExtractionEnv, generateAdmin } from "../services/documents/adminProviders.js";
import { DocumentError, extractDocument, pagesToText } from "../services/documents/extract.js";

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const LIMIT_COLUMNS = Object.fromEntries(Object.entries(FEATURES).map(([key, feature]) => [key, feature.column]));

export function createAdminAiRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  requestGate = createAdminRequestGate(),
  providerTestGate = createAdminProviderTestGate(),
  authProvider = getFirebaseAuth,
  env = process.env,
  fetchImpl = (...args) => globalThis.fetch(...args),
  configured = () => Boolean(String(env.DATABASE_URL || "").trim())
} = {}) {
  const router = express.Router();
  router.use(verifyToken, requireAdmin, requestGate);
  const onlineSeconds = Math.min(Math.max(Number(env.PRESENCE_ONLINE_SECONDS) || 150, 30), 3600);

  router.get("/status", async (req, res) => {
    const providers = describeProviders(env);
    const unifiedAi = describeUnifiedAi(env);
    const data = { providers, unified_ai: unifiedAi, skipped_models: providerHealth(), database: configured() ? "configured" : "not_configured", schema_ready: false, missing_tables: [], prompts: [], limits: null, today: {}, timezone: timezone(env), render_service: env.RENDER_SERVICE_NAME ? String(env.RENDER_SERVICE_NAME).slice(0, 100) : null };
    if (!configured()) return res.json({ data });
    try {
      const db = poolProvider();
      // Which reviewed tables are really installed. The migration record alone
      // is not proof; the panel names what a complete installation still lacks.
      const installed = await db.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = ANY($1::text[])`, [EXPECTED_TABLES]
      );
      const present = new Set(installed.rows.map((row) => row.table_name));
      data.missing_tables = EXPECTED_TABLES.filter((name) => !present.has(name));
      const [prompts, limits, today] = await Promise.all([
        db.query("SELECT kind, char_length(content) AS length, updated_at, updated_by FROM ai_prompts"),
        getDefaultLimits(db),
        db.query(`SELECT feature,
                         count(*) FILTER (WHERE status = 'completed' OR (status = 'started' AND created_at >= NOW() - ($2 * interval '1 minute')))::int AS used,
                         count(*) FILTER (WHERE status = 'failed' OR (status = 'started' AND created_at < NOW() - ($2 * interval '1 minute')))::int AS failed
                    FROM ai_usage WHERE created_at >= (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1) GROUP BY feature`, [timezone(env), STALE_JOB_MINUTES])
      ]);
      // ai_incidents arrives with 009_ai_reliability; report zero until then.
      const incidents = await db.query("SELECT origin, count(*)::int AS total FROM ai_incidents WHERE created_at >= NOW() - interval '24 hours' GROUP BY origin")
        .catch((error) => { if (error?.code === "42P01") return { rows: [] }; throw error; });
      const saved = new Map(prompts.rows.map((row) => [row.kind, row]));
      data.schema_ready = true;
      data.prompts = Object.entries(PROMPT_KINDS).map(([kind, label]) => ({ kind, label, custom: saved.has(kind), length: saved.get(kind)?.length || BUILT_IN_PROMPTS[kind].length, updated_at: saved.get(kind)?.updated_at || null }));
      data.limits = limits;
      data.today = Object.fromEntries(today.rows.map((row) => [row.feature, { used: row.used, failed: row.failed }]));
      data.incidents_24h = Object.fromEntries(incidents.rows.map((row) => [row.origin, row.total]));
      data.incident_origins = ORIGIN_LABELS;
      res.json({ data });
    } catch (error) {
      if (error?.code === "42P01") return res.json({ data });
      publicAiError(res, error);
    }
  });

  // Bounded parallel diagnostics. Search probes run only when explicitly selected.
  router.post("/test", providerTestGate, async (req, res) => {
    try {
      const config = aiConfig(env);
      const diagnosticWriterConfigured = ["victorious", "gemini", "groq", "deepseek", "openrouter"].some(name => config[name].configured);
      if (!diagnosticWriterConfigured && !(req.body?.search === true && config.search.configured)) throw new AiError(503, "No requested AI/search provider is configured. Set Victorious Tech AI for students, or configure a provider in Admin Studio; web retrieval requires Tavily, Brave Search or SerpAPI.", "AI_NOT_CONFIGURED");
      const models = await testModels({ env, fetchImpl, search: req.body?.search === true });
      // Admin diagnostics may explicitly probe legacy/other providers, but
      // student generation is separately hard-pinned to Victorious in generate().
      const first = ["victorious", "gemini", "groq", "deepseek", "openrouter"].map((name) => models.find((item) => item.provider === name && item.ok && !/search/.test(item.role))).find(Boolean);
      const searchRows = models.filter((item) => /search/.test(item.role));
      const searchResult = config.search.order.map((name) => searchRows.find((item) => item.provider === name && item.ok)).find(Boolean) || searchRows[0];
      res.json({ data: {
        ok: Boolean(first),
        provider: first?.provider || null,
        model: first?.model || null,
        reply: first?.reply || "",
        // This endpoint is a connectivity diagnostic, not a student request.
        // Student chat and Examiner writing are pinned to Victorious only.
        fallback: false,
        student_writer: "victorious",
        search: searchResult ? (searchResult.ok ? { ok: true, provider: searchResult.provider, model: searchResult.model, sources: searchResult.sources } : { ok: false, provider: searchResult.provider, error: searchResult.error }) : null,
        models
      } });
    } catch (error) { publicAiError(res, error); }
  });

  // Which layer failed: AI/search provider, this router, or the Neon database.
  // The list is administrator-only and shows the request id a student can quote.
  router.get("/incidents", async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    if (!configured()) return res.json({ data: { incidents: [], counts: {}, schema_ready: false, database_configured: false, origins: ORIGIN_LABELS } });
    try {
      const db = poolProvider();
      const [rows, counts] = await Promise.all([
        db.query("SELECT id, request_id, mode, stage, origin, code, provider, http_status, message, detail, notified, created_at FROM ai_incidents ORDER BY id DESC LIMIT $1", [limit]),
        db.query(`SELECT origin, count(*)::int AS total FROM ai_incidents WHERE created_at >= NOW() - interval '24 hours' GROUP BY origin`)
      ]);
      res.json({ data: {
        incidents: rows.rows.map((row) => ({ ...row, origin_label: ORIGIN_LABELS[row.origin] || row.origin })),
        counts: Object.fromEntries(counts.rows.map((row) => [row.origin, row.total])),
        schema_ready: true,
        database_configured: true,
        origins: ORIGIN_LABELS
      } });
    } catch (error) {
      if (error?.code === "42P01") return res.json({ data: { incidents: [], counts: {}, schema_ready: false, origins: ORIGIN_LABELS } });
      publicAiError(res, error);
    }
  });

  // Administrators can remove a single incident after reviewing it. No bulk
  // delete route is exposed so the log cannot be cleared accidentally.
  router.delete("/incidents/:id", async (req, res) => {
    const id = String(req.params.id || "");
    if (!/^\d{1,18}$/.test(id)) return res.status(400).json({ error: "Invalid incident ID.", code: "VALIDATION_ERROR" });
    if (!configured()) return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    try {
      const result = await poolProvider().query("DELETE FROM ai_incidents WHERE id = $1 RETURNING id", [id]);
      if (!result.rows?.length) return res.status(404).json({ error: "Incident not found.", code: "NOT_FOUND" });
      res.json({ data: { deleted: 1, id: String(result.rows[0].id) } });
    } catch (error) { publicAiError(res, error); }
  });

  // Frequently asked questions: how many answers are cached and how often they
  // were reused. Deleting the cache forces the next student's question to be
  // answered fresh (useful after changing the prompts or instructions).
  router.get("/cache", async (req, res) => {
    if (!configured()) return res.json({ data: { enabled: false, total: 0 } });
    try {
      const result = await poolProvider().query(
        `SELECT count(*)::int AS total, COALESCE(sum(hits), 0)::int AS hits,
                count(*) FILTER (WHERE expires_at > NOW())::int AS live
           FROM ai_answer_cache`);
      res.json({ data: { enabled: true, ...result.rows[0] } });
    } catch (error) {
      if (error?.code === "42P01") return res.json({ data: { enabled: false, total: 0, schema_ready: false } });
      publicAiError(res, error);
    }
  });

  router.delete("/cache", async (req, res) => {
    if (!configured()) return res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
    try {
      const removed = await clearAnswerCache(poolProvider());
      res.json({ data: { removed } });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/prompts/:kind", async (req, res) => {
    if (!PROMPT_KINDS[req.params.kind]) return res.status(404).json({ error: "Unknown prompt.", code: "NOT_FOUND" });
    try {
      const result = await poolProvider().query("SELECT content, updated_at FROM ai_prompts WHERE kind = $1", [req.params.kind]);
      res.json({ data: { kind: req.params.kind, custom: Boolean(result.rows[0]), content: result.rows[0]?.content || BUILT_IN_PROMPTS[req.params.kind], updated_at: result.rows[0]?.updated_at || null } });
    } catch (error) { publicAiError(res, error); }
  });

  router.put("/prompts/:kind", async (req, res) => {
    if (!PROMPT_KINDS[req.params.kind]) return res.status(404).json({ error: "Unknown prompt.", code: "NOT_FOUND" });
    const content = typeof req.body?.content === "string" ? req.body.content.replace(/\r\n/g, "\n").trim() : "";
    if (content.length < 20 || content.length > 200_000) return res.status(400).json({ error: "The prompt must be between 20 and 200,000 characters.", code: "VALIDATION_ERROR" });
    try {
      await poolProvider().query(
        `INSERT INTO ai_prompts (kind, content, updated_by) VALUES ($1, $2, $3)
         ON CONFLICT (kind) DO UPDATE SET content = EXCLUDED.content, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [req.params.kind, content, req.user.email || req.user.uid]);
      clearPromptCache();
      res.json({ data: { kind: req.params.kind, custom: true, length: content.length } });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/prompts/:kind", async (req, res) => {
    if (!PROMPT_KINDS[req.params.kind]) return res.status(404).json({ error: "Unknown prompt.", code: "NOT_FOUND" });
    try {
      await poolProvider().query("DELETE FROM ai_prompts WHERE kind = $1", [req.params.kind]);
      clearPromptCache();
      res.status(204).end();
    } catch (error) { publicAiError(res, error); }
  });

  // ------------------------------------------------ background instructions
  // Private texts in Neon (ai_instructions). The table is created on the first
  // save, so no migration has to be run by hand.
  const noDatabase = (res) => res.status(503).json({ error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" });
  const actor = (req) => String(req.user.email || req.user.uid).slice(0, 200);
  async function saveInstruction(db, key, content, who) {
    await db.query(
      `INSERT INTO ai_instructions (key, content, updated_by) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET content = EXCLUDED.content, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [key, content, who]);
  }
  const ignoreMissingTable = (error) => { if (error?.code !== "42P01") throw error; return { rows: [] }; };

  router.get("/instructions", async (req, res) => {
    if (!configured()) return noDatabase(res);
    try {
      const { rows } = await poolProvider().query("SELECT key, char_length(content) AS length, updated_at, updated_by FROM ai_instructions").catch(ignoreMissingTable);
      const saved = new Map(rows.map((row) => [row.key, row]));
      res.json({ data: Object.entries(INSTRUCTION_KEYS).map(([key, info]) => ({
        key, label: info.label, group: info.group, saved: saved.has(key),
        length: Number(saved.get(key)?.length || 0), updated_at: saved.get(key)?.updated_at || null, updated_by: saved.get(key)?.updated_by || null
      })) });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/instructions/:key", async (req, res) => {
    const info = INSTRUCTION_KEYS[req.params.key];
    if (!info) return res.status(404).json({ error: "Unknown instruction.", code: "NOT_FOUND" });
    if (!configured()) return noDatabase(res);
    try {
      const { rows } = await poolProvider().query("SELECT content, updated_at FROM ai_instructions WHERE key = $1", [req.params.key]).catch(ignoreMissingTable);
      res.json({ data: { key: req.params.key, label: info.label, group: info.group, saved: Boolean(rows[0]), content: rows[0]?.content || "", updated_at: rows[0]?.updated_at || null } });
    } catch (error) { publicAiError(res, error); }
  });

  router.put("/instructions/:key", async (req, res) => {
    const known = Boolean(INSTRUCTION_KEYS[req.params.key]);
    const content = typeof req.body?.content === "string" ? req.body.content.replace(/\r\n?/g, "\n").trim() : "";
    const problem = validInstruction(req.params.key, content);
    if (problem) return res.status(known ? 400 : 404).json({ error: problem, code: known ? "VALIDATION_ERROR" : "NOT_FOUND" });
    if (!configured()) return noDatabase(res);
    try {
      const db = poolProvider();
      try {
        await saveInstruction(db, req.params.key, content, actor(req));
      } catch (saveError) {
        if (saveError?.code !== "42P01") throw saveError;
        await ensureInstructionsTable(db);
        await saveInstruction(db, req.params.key, content, actor(req));
      }
      clearInstructionCache();
      res.json({ data: { key: req.params.key, saved: true, length: content.length } });
    } catch (error) { publicAiError(res, error); }
  });

  router.delete("/instructions/:key", async (req, res) => {
    if (!INSTRUCTION_KEYS[req.params.key]) return res.status(404).json({ error: "Unknown instruction.", code: "NOT_FOUND" });
    if (!configured()) return noDatabase(res);
    try {
      await poolProvider().query("DELETE FROM ai_instructions WHERE key = $1", [req.params.key]).catch(ignoreMissingTable);
      clearInstructionCache();
      res.status(204).end();
    } catch (error) { publicAiError(res, error); }
  });

  // Reads every instruction out of the owner's "Master Prompts and Guides"
  // .txt file and saves them all at once inside a single transaction.
  router.post("/instructions/import", async (req, res) => {
    const text = typeof req.body?.text === "string" ? req.body.text : "";
    if (!text.trim() || text.length > 600_000) return res.status(400).json({ error: "Choose the .txt file with your instructions (up to 600 KB).", code: "VALIDATION_ERROR" });
    const found = parseInstructionFile(text);
    const keys = Object.keys(found);
    if (!keys.length) return res.status(400).json({ error: "No instructions were found in that file. Use the Fire Counsel Ai Master Prompts .txt file (it contains blocks such as SYSTEM_INSTRUCTIONS = r''' ... ''').", code: "NOTHING_FOUND" });
    if (!configured()) return noDatabase(res);
    const pool = poolProvider();
    const who = actor(req);
    const runImport = async () => {
      if (typeof pool.connect !== "function") {
        for (const key of keys) await saveInstruction(pool, key, found[key], who);
        return;
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        for (const key of keys) await saveInstruction(client, key, found[key], who);
        await client.query("COMMIT");
      } catch (txError) {
        try { await client.query("ROLLBACK"); } catch { /* keep original error */ }
        throw txError;
      } finally {
        client.release();
      }
    };
    try {
      try {
        await runImport();
      } catch (importError) {
        if (importError?.code !== "42P01") throw importError;
        await ensureInstructionsTable(pool);
        await runImport();
      }
      clearInstructionCache();
      res.json({ data: {
        saved: keys.map((key) => ({ key, label: INSTRUCTION_KEYS[key].label, length: found[key].length })),
        missing: Object.keys(INSTRUCTION_KEYS).filter((key) => !found[key]).map((key) => ({ key, label: INSTRUCTION_KEYS[key].label }))
      } });
    } catch (error) { publicAiError(res, error); }
  });

  router.put("/limits", async (req, res) => {
    try {
      const value = {};
      for (const [key, feature] of Object.entries(FEATURES)) {
        const limit = validateLimit(req.body?.[key], feature.label);
        value[key] = limit == null ? feature.default : limit;
      }
      await poolProvider().query(
        `INSERT INTO ai_settings (key, value, updated_by) VALUES ('default_limits', $1::jsonb, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify(value), req.user.email || req.user.uid]);
      res.json({ data: value });
    } catch (error) { publicAiError(res, error); }
  });

  router.get("/users", async (req, res) => {
    let auth;
    try { auth = authProvider(); } catch { return res.status(503).json({ error: "Firebase Admin is not configured, so the account list is unavailable.", code: "FIREBASE_NOT_CONFIGURED" }); }
    try {
      const firebaseUsers = [];
      let pageToken;
      for (let page = 0; page < 5; page += 1) {
        const result = await auth.listUsers(1000, pageToken);
        firebaseUsers.push(...result.users);
        pageToken = result.pageToken;
        if (!pageToken) break;
      }
      const db = poolProvider();
      const tz = timezone(env);
      const toEpoch = (value) => {
        if (!value) return 0;
        const ms = value instanceof Date ? value.getTime() : Date.parse(String(value));
        return Number.isFinite(ms) ? ms : 0;
      };
      const [presence, usage, limits, defaults] = await Promise.all([
        db.query("SELECT firebase_uid, last_seen_at, last_page, EXTRACT(EPOCH FROM (NOW() - last_seen_at))::int AS seconds_ago FROM user_presence"),
        db.query(`SELECT firebase_uid, feature, count(*)::int AS used FROM ai_usage
                   WHERE (status = 'completed' OR (status = 'started' AND created_at >= NOW() - ($2 * interval '1 minute')))
                     AND created_at >= (date_trunc('day', NOW() AT TIME ZONE $1) AT TIME ZONE $1)
                   GROUP BY firebase_uid, feature`, [tz, STALE_JOB_MINUTES]),
        db.query("SELECT * FROM ai_user_limits"),
        getDefaultLimits(db)
      ]);
      const presenceMap = new Map(presence.rows.map((row) => [row.firebase_uid, row]));
      const limitMap = new Map(limits.rows.map((row) => [row.firebase_uid, row]));
      const usageMap = new Map();
      for (const row of usage.rows) {
        if (!usageMap.has(row.firebase_uid)) usageMap.set(row.firebase_uid, {});
        usageMap.get(row.firebase_uid)[row.feature] = row.used;
      }
      const query = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 100) : "";
      const allUsers = firebaseUsers.map((user) => {
        const seen = presenceMap.get(user.uid);
        const override = limitMap.get(user.uid) || {};
        return {
          uid: user.uid,
          email: user.email || null,
          name: user.displayName || null,
          disabled: user.disabled === true,
          email_verified: user.emailVerified === true,
          admin: user.customClaims?.admin === true,
          providers: (user.providerData || []).map((p) => p.providerId).filter(Boolean),
          created_at: user.metadata?.creationTime || null,
          last_sign_in: user.metadata?.lastSignInTime || null,
          last_seen_at: seen?.last_seen_at || null,
          last_page: seen?.last_page || null,
          online: Boolean(seen && seen.seconds_ago <= onlineSeconds),
          usage_today: usageMap.get(user.uid) || {},
          limits: Object.fromEntries(Object.entries(LIMIT_COLUMNS).map(([key, column]) => [key, Number.isInteger(override[column]) ? override[column] : null])),
          paused: override.paused === true,
          premium: override.premium === true,
          note: override.note || null
        };
      }).filter((user) => !query || [user.email, user.name, user.uid].some((value) => value && value.toLowerCase().includes(query)))
        .sort((a, b) => (Number(b.online) - Number(a.online))
          || (toEpoch(b.last_seen_at || b.last_sign_in) - toEpoch(a.last_seen_at || a.last_sign_in))
          || String(a.email || "").localeCompare(String(b.email || "")));
      const hasLimit = req.query.limit !== undefined && req.query.limit !== "";
      const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);
      const limit = hasLimit ? Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 1000) : allUsers.length;
      const users = hasLimit || offset > 0 ? allUsers.slice(offset, offset + limit) : allUsers;
      res.json({ data: { users, total: allUsers.length, online: allUsers.filter((u) => u.online).length, defaults, online_window_seconds: onlineSeconds, truncated: Boolean(pageToken) || (offset + users.length < allUsers.length), ...(hasLimit || offset > 0 ? { offset, limit } : {}) } });
    } catch (error) { publicAiError(res, error); }
  });

  router.put("/users/:uid/limits", async (req, res) => {
    if (!UID_RE.test(req.params.uid)) return res.status(404).json({ error: "Account not found.", code: "NOT_FOUND" });
    try {
      try { await authProvider().getUser(req.params.uid); } catch (error) {
        if (error?.code === "auth/user-not-found") return res.status(404).json({ error: "Account not found.", code: "NOT_FOUND" });
        throw error;
      }
      const values = {};
      for (const [key, feature] of Object.entries(FEATURES)) values[feature.column] = validateLimit(req.body?.[key], feature.label);
      const paused = req.body?.paused === true;
      const premium = req.body?.premium === true;
      const note = typeof req.body?.note === "string" && req.body.note.trim() ? req.body.note.trim().slice(0, 280) : null;
      await poolProvider().query(
        `INSERT INTO ai_user_limits (firebase_uid, chat_daily, case_daily, notes_daily, questions_daily, paused, premium, note, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (firebase_uid) DO UPDATE SET chat_daily = EXCLUDED.chat_daily, case_daily = EXCLUDED.case_daily, notes_daily = EXCLUDED.notes_daily,
           questions_daily = EXCLUDED.questions_daily, paused = EXCLUDED.paused, premium = EXCLUDED.premium, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [req.params.uid, values.chat_daily, values.case_daily, values.notes_daily, values.questions_daily, paused, premium, note, req.user.email || req.user.uid]);
      res.json({ data: { uid: req.params.uid, limits: { chat: values.chat_daily, case: values.case_daily, notes: values.notes_daily, questions: values.questions_daily }, paused, premium, note } });
    } catch (error) { publicAiError(res, error); }
  });

  // Turn an uploaded PDF/photo/Word file into text for the admin to review.
  // Digital PDFs are read locally (pdf.js, no AI); scans and photos use AI OCR.
  router.post("/extract", async (req, res) => {
    try {
      const [file] = validateAttachments(req.body?.attachment ? [req.body.attachment] : []);
      if (!file) throw new AiError(400, "Choose a PDF, photo or text file.", "VALIDATION_ERROR");
      const result = await extractDocument({ buffer: Buffer.from(file.data, "base64"), mimeType: file.mimeType, name: file.name }, { env: adminExtractionEnv(env), generate: (request) => generateAdmin(request, { env, fetchImpl }), fetchImpl });
      res.json({ data: { text: pagesToText(result.pages), method: result.method, pages: result.pageCount, characters: result.characters, warnings: result.warnings, truncated: false } });
    } catch (error) {
      if (error instanceof DocumentError) return res.status(error.status).json({ error: error.message, code: error.code });
      publicAiError(res, error);
    }
  });

  router.get("/exam-formats", async (req, res) => {
    try {
      const db = poolProvider();
      const r = await db.query("SELECT id, title, course_id, format_snapshot, created_at, updated_at FROM exam_formats ORDER BY title");
      res.status(200).json({ data: r.rows, count: r.rows.length });
    } catch (e) { console.error("Exam format admin error:", e); res.status(500).json({ error: "Failed to load exam formats.", code: "SERVER_ERROR" }); }
  });
  router.get("/exam-formats/:id", async (req, res) => {
    try {
      const db = poolProvider();
      const r = await db.query("SELECT * FROM exam_formats WHERE id = $1", [req.params.id]);
      if (!r.rows[0]) return res.status(404).json({ error: "Format not found.", code: "NOT_FOUND" });
      res.status(200).json({ data: r.rows[0] });
    } catch (e) { res.status(500).json({ error: e.message, code: "SERVER_ERROR" }); }
  });

  // Unified Admin Studio AI Authoring using Render's single Victorious AI key
  // (drafts/improves site pages, footer copy, publication articles, library notes & social announcements).
  router.post("/author", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const result = await runAdminAuthorWithVictorious({
        env,
        task: body.task,
        mode: body.mode,
        title: body.title,
        target: body.target,
        instructions: body.instructions,
        prompt: body.prompt,
        text: body.text || "",
        context: body.context || "",
        fetchImpl
      });
      return res.json({ data: result });
    } catch (error) {
      publicAiError(res, error);
    }
  });

  return router;
}

