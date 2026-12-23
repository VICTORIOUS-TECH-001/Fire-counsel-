// Shared deterministic helpers for the Fire Counsel Ai Learning Intelligence
// Engine. No model call belongs in this file: keys, weights, levels and
// transaction handling must stay predictable and testable.

export const SKILLS = Object.freeze(["recall", "understanding", "application", "analysis", "authority", "retention", "writing"]);
export const EVENT_TYPES = Object.freeze(["exam", "quiz", "tutor_answer", "tutor_exchange", "flashcard", "revision", "study_session", "authority_mention"]);

const EVENT_WEIGHTS = Object.freeze({
  exam: 1,
  quiz: 1,
  tutor_answer: 0.7,
  flashcard: 0.5,
  revision: 0.6,
  study_session: 0.35,
  authority_mention: 0.4,
  tutor_exchange: 0
});

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function round(value, places = 2) {
  const factor = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

export function cleanText(value, max = 2000) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** Stable display key for a topic: case, punctuation and spacing do not split a topic. */
export function topicKey(value = "") {
  return cleanText(value, 200)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

export function courseKey(courseId) {
  return courseId ? String(courseId) : "none";
}

export function scopeKey(courseId, topic) {
  return `${courseKey(courseId)}:${topicKey(topic) || "general"}`;
}

export function eventWeight(eventType) {
  return EVENT_WEIGHTS[eventType] ?? 0.5;
}

/** Evidence-adjusted mastery: one perfect answer cannot mean mastery. */
export function masteryScore(rawScore, sampleCount) {
  const raw = clamp(Number(rawScore) || 0, 0, 100);
  const samples = Math.max(0, Math.floor(Number(sampleCount) || 0));
  const factor = Math.min(1, 0.55 + 0.09 * Math.min(samples, 5));
  return round(raw * factor, 2);
}

export function masteryConfidence(sampleCount) {
  const samples = Math.max(0, Number(sampleCount) || 0);
  return round(clamp(0.25 + 0.12 * Math.sqrt(samples), 0, 0.95), 3);
}

export function masteryLevel(score) {
  const value = Number(score) || 0;
  if (value >= 95) return "demonstrated_mastery";
  if (value >= 85) return "strong";
  if (value >= 70) return "proficient";
  if (value >= 50) return "developing";
  if (value >= 30) return "beginning";
  return "not_established";
}

export const LEVEL_LABELS = Object.freeze({
  not_established: "Not established",
  beginning: "Beginning",
  developing: "Developing",
  proficient: "Proficient",
  strong: "Strong",
  demonstrated_mastery: "Demonstrated mastery"
});

/** A topic is a weakness only when the evidence is low AND has a sample behind it. */
export function isWeakMastery(row) {
  return Number(row?.sample_count || 0) > 0 && Number(row?.score || 0) < 70;
}

export function safeQuery(db, text, values = []) {
  return Promise.resolve()
    .then(() => db.query(text, values))
    .then(result => result?.rows || [])
    .catch(() => []);
}

export function schemaMissing(error) {
  return ["42P01", "42703", "42601"].includes(String(error?.code || ""));
}

/**
 * Use a real transaction when the provider supports it (pg Pool / PGlite
 * connect). Test doubles that only expose query() still run sequentially.
 */
export async function withTransaction(db, work) {
  if (!db || typeof db.query !== "function") throw new Error("A database connection is required.");
  if (typeof db.connect !== "function") return work(db);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release?.();
  }
}

export function publicMastery(row) {
  const score = Number(row.score) || 0;
  return {
    id: row.id,
    topic: row.topic,
    course_id: row.course_id,
    course_name: row.course_name || "",
    score,
    raw_score: Number(row.raw_score) || 0,
    confidence: Number(row.confidence) || 0,
    sample_count: Number(row.sample_count) || 0,
    level: row.level || masteryLevel(score),
    level_label: LEVEL_LABELS[row.level] || LEVEL_LABELS[masteryLevel(score)],
    last_evidence_at: row.last_evidence_at,
    updated_at: row.updated_at
  };
}
