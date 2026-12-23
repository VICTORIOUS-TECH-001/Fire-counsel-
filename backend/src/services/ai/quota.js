// Daily AI allowances. Defaults: 20 chats and 3 case analyses per day; admins
// can change the defaults and give any account more or less (or pause it).
// Reservation is atomic per account so parallel requests cannot exceed a limit.
import { AiError } from "./providers.js";

export const FEATURES = Object.freeze({
  chat: { column: "chat_daily", default: 20, label: "AI chat messages" },
  case: { column: "case_daily", default: 3, label: "Case analyses" },
  notes: { column: "notes_daily", default: 3, label: "Exam-ready notes" },
  questions: { column: "questions_daily", default: 5, label: "Question sets" }
});

// Unified stale-job threshold (35 min) stays comfortably above the 30 min max
// per-request deadline so a healthy long job is never marked abandoned early.
export const MAX_JOB_DEADLINE_MS = 30 * 60_000;
export const STALE_JOB_MINUTES = 35;

const DEFAULT_TIMEZONE = "Africa/Lagos";
const TIMEZONE_CACHE = new Map();

export function timezone(env = process.env) {
  const candidate = typeof env?.AI_TIMEZONE === "string" ? env.AI_TIMEZONE.trim() : "";
  if (!candidate || candidate.length > 64 || !/^[A-Za-z0-9_/+:-]+$/.test(candidate)) return DEFAULT_TIMEZONE;
  if (TIMEZONE_CACHE.has(candidate)) return TIMEZONE_CACHE.get(candidate) ? candidate : DEFAULT_TIMEZONE;
  let valid = false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: candidate });
    valid = true;
  } catch {
    valid = false;
  }
  if (TIMEZONE_CACHE.size < 200) TIMEZONE_CACHE.set(candidate, valid);
  return valid ? candidate : DEFAULT_TIMEZONE;
}

const dayStart = "(date_trunc('day', NOW() AT TIME ZONE $2) AT TIME ZONE $2)";

export async function getDefaultLimits(db) {
  const limits = Object.fromEntries(Object.entries(FEATURES).map(([key, feature]) => [key, feature.default]));
  const result = await db.query("SELECT value FROM ai_settings WHERE key = 'default_limits'");
  const saved = result.rows[0]?.value || {};
  for (const key of Object.keys(FEATURES)) {
    if (Number.isInteger(saved[key]) && saved[key] >= 0) limits[key] = saved[key];
  }
  return limits;
}

export async function getAllowance(db, uid, { env = process.env, isAdmin = false } = {}) {
  // `db` can be a checked-out pg Client when this runs inside reserveUsage's
  // transaction/advisory lock. A Client executes one query at a time; Promise.all
  // here submits concurrent queries to the same socket and triggers pg's
  // "client.query() when the client is already executing" deprecation warning.
  // Keep these reads sequential so transaction order is explicit and compatible
  // with current and future node-postgres versions.
  const defaults = await getDefaultLimits(db);
  const overrides = await db.query("SELECT * FROM ai_user_limits WHERE firebase_uid = $1", [uid]);
  const usage = await db.query(
    `SELECT feature, count(*)::int AS used FROM ai_usage
      WHERE firebase_uid = $1
        AND (status = 'completed' OR (status = 'started' AND created_at >= NOW() - ($3 * interval '1 minute')))
        AND created_at >= ${dayStart}
      GROUP BY feature`, [uid, timezone(env), STALE_JOB_MINUTES]);
  const override = overrides.rows[0] || {};
  const used = Object.fromEntries(usage.rows.map((row) => [row.feature, row.used]));
  const features = {};
  for (const [key, feature] of Object.entries(FEATURES)) {
    const custom = override[feature.column];
    const limit = isAdmin ? null : (Number.isInteger(custom) ? custom : defaults[key]);
    const count = used[key] || 0;
    features[key] = { label: feature.label, limit, used: count, remaining: limit == null ? null : Math.max(limit - count, 0), custom: Number.isInteger(custom) };
  }
  // A premium entitlement whose expiry has passed no longer counts; a premium
  // row without an expiry stays active forever (legacy behaviour). The premium
  // columns are additive, so a schema without them simply reads as undefined.
  const premiumActive = override.premium === true
    && (override.premium_until == null || new Date(override.premium_until).getTime() > Date.now());
  return { paused: !isAdmin && override.paused === true, premium: isAdmin || premiumActive, unlimited: isAdmin, timezone: timezone(env), features };
}

const PREMIUM_MESSAGE = "Fire Counsel Ai is a premium feature. Ask the FIRE COUNSEL Ai administrator to enable premium on this account.";
const PAUSED_MESSAGE = "AI access is paused for this account. Contact the FIRE COUNSEL Ai administrator.";

// The single definition of the paywall and pause rules. Every path that gives a
// student AI output (a fresh answer or a reused cached one) must pass through it.
function entitlementFailure(allowance) {
  if (!allowance.premium) return new AiError(403, PREMIUM_MESSAGE, "PREMIUM_REQUIRED");
  if (allowance.paused) return new AiError(403, PAUSED_MESSAGE, "AI_PAUSED");
  return null;
}

/** Throws unless the account may receive AI output. Does not reserve a use or count one. */
export async function assertAiEntitlement(db, uid, { env = process.env, isAdmin = false } = {}) {
  if (isAdmin) return;
  const blocked = entitlementFailure(await getAllowance(db, uid, { env }));
  if (blocked) throw blocked;
}

/** Atomically checks the allowance and records a started request. */
export async function reserveUsage(pool, uid, feature, { env = process.env, isAdmin = false } = {}) {
  if (!FEATURES[feature] && feature !== "extract") throw new AiError(400, "Unknown AI feature.", "VALIDATION_ERROR");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ai:${uid}`]);
    // A crashed/restarted server can leave a request "started"; release it.
    await client.query(
      "UPDATE ai_usage SET status = 'failed', finished_at = NOW() WHERE firebase_uid = $1 AND status = 'started' AND created_at < NOW() - ($2 * interval '1 minute')",
      [uid, STALE_JOB_MINUTES]
    );
    if (!isAdmin && feature !== "extract") {
      const allowance = await getAllowance(client, uid, { env });
      // The paywall: AI features need an admin-granted premium plan. The flag
      // lives server-side in Neon, so a student cannot enable it from a browser.
      const blocked = entitlementFailure(allowance);
      if (blocked) throw blocked;
      const state = allowance.features[feature];
      if (state.limit != null && state.used >= state.limit) {
        throw new AiError(429, `You have used all ${state.limit} ${state.label.toLowerCase()} for today. Your allowance resets at midnight (${allowance.timezone}).`, "LIMIT_REACHED");
      }
    }
    const inserted = await client.query("INSERT INTO ai_usage (firebase_uid, feature) VALUES ($1, $2) RETURNING id", [uid, feature]);
    await client.query("COMMIT");
    return inserted.rows[0].id;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* keep original error */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function finishUsage(db, id, status, { provider = null, model = null } = {}) {
  if (!id) return;
  // Only an open use can change. One already returned to the student ("it was
  // not counted") stays returned, even if the old job finishes a moment later.
  await db.query("UPDATE ai_usage SET status = $2, provider = $3, model = $4, finished_at = NOW() WHERE id = $1 AND status = 'started'", [id, status, provider, model]);
}

export function validateLimit(value, label) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) {
      throw new AiError(400, `${label} must be a whole number from 0 to 100000, or empty to use the default.`, "VALIDATION_ERROR");
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 100_000) {
      throw new AiError(400, `${label} must be a whole number from 0 to 100000, or empty to use the default.`, "VALIDATION_ERROR");
    }
    return parsed;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100_000) {
    throw new AiError(400, `${label} must be a whole number from 0 to 100000, or empty to use the default.`, "VALIDATION_ERROR");
  }
  return value;
}
