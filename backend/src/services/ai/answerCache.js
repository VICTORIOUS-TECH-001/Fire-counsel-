// Frequently asked questions: a short, text-only chat question is answered
// once and the finished answer reused while it is still fresh.
//
// Safety rules, checked in isCacheableQuestion():
//   • chat mode only, no task/attachments, no course picked by hand;
//   • the first message of a chat only: a follow-up ("explain that again")
//     means something different in every conversation;
//   • answers written around one student's name, notes or progress are never
//     stored (checked by the AI route before saving);
//   • the question is short (a real FAQ, not a pasted case/notes dump);
//   • answers that came from web research are only reused for a short while and
//     are still labelled with the original retrieval time and sources;
//   • exam papers, mock exams and failures are NEVER cached.
import { createHash } from "node:crypto";

export const FAQ_CACHE_MAX_QUESTION = 240;
export const FAQ_CACHE_TTL_MINUTES = 60;

/** Lower-cases and collapses whitespace so "What is  acceptance?" == "what is acceptance". */
export function normalizeQuestion(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .replace(/\s+([?.!,;:])/g, "$1")
    .trim()
    .toLowerCase();
}

export function cacheTtlMs(env = process.env) {
  const minutes = Number(env.AI_FAQ_CACHE_MINUTES);
  const fallback = FAQ_CACHE_TTL_MINUTES;
  const value = Number.isFinite(minutes) ? Math.min(Math.max(minutes, 0), 24 * 60) : fallback;
  return value * 60_000;
}

/**
 * Decides whether a request may be answered from (or written to) the FAQ cache.
 * Returns { key, question, ttlMs } or null.
 */
export function isCacheableQuestion({ mode, text, options = {}, attachments = [], followUp = false }, env = process.env) {
  if (env.AI_FAQ_CACHE === "off") return null;
  const ttlMs = cacheTtlMs(env);
  if (ttlMs <= 0) return null;
  if (mode !== "chat" || followUp) return null;
  if (attachments.length) return null;
  if (options.task) return null;
  if (options.courseId && options.courseId !== "auto") return null;
  if (options.webSearch === true) return null; // keep web answers fresh
  const question = String(text || "").replace(/\s+/g, " ").trim();
  if (question.length < 8 || question.length > FAQ_CACHE_MAX_QUESTION) return null;
  if (/\n/.test(String(text || "").trim())) return null;
  const normalized = normalizeQuestion(question);
  const webOff = options.webSearch === false ? "off" : "default";
  // "v2": rows saved before personal answers were excluded are never reused.
  const key = createHash("sha256").update(JSON.stringify([normalized, "chat", webOff, "v2"])).digest("hex");
  return { key, question: question.slice(0, 500), ttlMs };
}

/** Looks up a fresh cached answer. Never throws: a cache problem must not block an answer. */
export async function findCachedAnswer(db, { key, now = Date.now() } = {}) {
  if (!db?.query || !key) return null;
  try {
    const result = await db.query(
      `SELECT content, sources, meta, provider, model, created_at, last_used_at
         FROM ai_answer_cache WHERE cache_key = $1 AND expires_at > NOW() LIMIT 1`, [key]);
    const row = result.rows?.[0];
    if (!row || !String(row.content || "").trim()) return null;
    await db.query("UPDATE ai_answer_cache SET hits = hits + 1, last_used_at = NOW() WHERE cache_key = $1", [key]).catch(() => {});
    return {
      content: row.content,
      sources: Array.isArray(row.sources) ? row.sources : [],
      provider: row.provider,
      model: row.model,
      meta: { ...(row.meta || {}), cached_answer: true, answer_cached_at: row.created_at || row.last_used_at || new Date(now).toISOString() }
    };
  } catch (error) {
    if (error?.code !== "42P01") console.warn("[AI cache] lookup failed:", error?.code || error?.name);
    return null;
  }
}

/** Stores a finished answer for reuse. Best-effort; never throws. */
export async function saveCachedAnswer(db, { key, mode = "chat", question, result, ttlMs }, env = process.env) {
  if (!db?.query || !key || !result) return false;
  if (env.AI_FAQ_CACHE_URL_ANSWERS === "off" && result.meta?.web_search) return false;
  // Only plain, general answers are reused. Exam papers and structured quizzes
  // are personalised and must always be generated.
  if (result.needsCourse) return false;
  if (result.meta?.exam_hall || result.meta?.quiz) return false;
  const content = String(result.content || "");
  if (!content.trim() || content.length > 20_000) return false;
  try {
    await db.query(
      `INSERT INTO ai_answer_cache (cache_key, mode, question, content, sources, meta, provider, model, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, NOW() + ($9 * interval '1 millisecond'))
       ON CONFLICT (cache_key) DO UPDATE SET content = EXCLUDED.content, sources = EXCLUDED.sources, meta = EXCLUDED.meta,
         provider = EXCLUDED.provider, model = EXCLUDED.model, expires_at = EXCLUDED.expires_at, last_used_at = NOW()`,
      [key, mode, String(question || "").slice(0, 500), content, JSON.stringify(result.sources || []),
        JSON.stringify(result.meta && typeof result.meta === "object" ? result.meta : {}),
        result.provider || null, result.model || null, Math.max(1000, Number(ttlMs) || 0)]);
    return true;
  } catch (error) {
    if (error?.code !== "42P01") console.warn("[AI cache] save failed:", error?.code || error?.name);
    return false;
  }
}

export async function clearAnswerCache(db) {
  if (!db?.query) return 0;
  try {
    const result = await db.query("DELETE FROM ai_answer_cache");
    return result.rowCount || 0;
  } catch (error) {
    if (error?.code !== "42P01") throw error;
    return 0;
  }
}
