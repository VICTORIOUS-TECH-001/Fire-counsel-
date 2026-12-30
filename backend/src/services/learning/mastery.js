// Deterministic topic and skill mastery. The engine keeps the unadjusted
// weighted average and applies an evidence factor separately, so a single
// correct answer is visible as progress but never as mastery.
import {
  SKILLS, clamp, eventWeight, masteryConfidence, masteryLevel, masteryScore,
  publicMastery, round, scopeKey, topicKey
} from "./shared.js";

function numeric(value, fallback = null) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function normalizeSkillScores(skills) {
  if (!skills || typeof skills !== "object" || Array.isArray(skills)) return {};
  const out = {};
  for (const skill of SKILLS) {
    const raw = skills[skill];
    const value = raw && typeof raw === "object" ? raw.score : raw;
    const number = numeric(value);
    if (number !== null) out[skill] = clamp(round(number, 2), 0, 100);
  }
  return out;
}

async function upsertTopic(tx, uid, event) {
  const topic = String(event.topic || "").trim();
  if (!topic) return null;
  const key = scopeKey(event.courseId, topic);
  const weight = eventWeight(event.eventType);
  if (!weight) return null;
  const percentage = clamp(Number(event.percentage) || 0, 0, 100);

  const existing = await tx.query(
    `SELECT * FROM topic_mastery WHERE firebase_uid = $1 AND scope_key = $2 FOR UPDATE`,
    [uid, key]
  );
  const row = existing.rows[0];
  const previousWeight = Number(row?.evidence_weight) || 0;
  const previousRaw = Number(row?.raw_score) || 0;
  const evidenceWeight = round(previousWeight + weight, 3);
  const raw = round((previousRaw * previousWeight + percentage * weight) / evidenceWeight, 2);
  const sampleCount = (Number(row?.sample_count) || 0) + 1;
  const score = masteryScore(raw, sampleCount);
  const confidence = masteryConfidence(sampleCount);
  const level = masteryLevel(score);

  const saved = await tx.query(
    `INSERT INTO topic_mastery
       (firebase_uid, scope_key, course_id, course_name, topic, topic_key,
        raw_score, score, confidence, sample_count, evidence_weight, level, last_evidence_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
     ON CONFLICT (firebase_uid, scope_key) DO UPDATE SET
       course_id = EXCLUDED.course_id,
       course_name = EXCLUDED.course_name,
       topic = EXCLUDED.topic,
       topic_key = EXCLUDED.topic_key,
       raw_score = EXCLUDED.raw_score,
       score = EXCLUDED.score,
       confidence = EXCLUDED.confidence,
       sample_count = EXCLUDED.sample_count,
       evidence_weight = EXCLUDED.evidence_weight,
       level = EXCLUDED.level,
       last_evidence_at = NOW(),
       updated_at = NOW()
     RETURNING *`,
    [uid, key, event.courseId || null, event.courseName || "", topic, topicKey(topic),
      raw, score, confidence, sampleCount, evidenceWeight, level]
  );
  return saved.rows[0] || null;
}

async function upsertSkill(tx, uid, event, skill, percentage) {
  const topic = String(event.topic || "").trim();
  const key = `${event.courseId || "none"}:${topicKey(topic) || "general"}:${skill}`;
  const existing = await tx.query(
    `SELECT * FROM skill_mastery WHERE firebase_uid = $1 AND scope_key = $2 FOR UPDATE`,
    [uid, key]
  );
  const row = existing.rows[0];
  const sampleCount = (Number(row?.sample_count) || 0) + 1;
  const previousRaw = Number(row?.raw_score) || 0;
  const raw = round((previousRaw * (sampleCount - 1) + percentage) / sampleCount, 2);
  const score = masteryScore(raw, sampleCount);
  const confidence = masteryConfidence(sampleCount);

  const saved = await tx.query(
    `INSERT INTO skill_mastery
       (firebase_uid, scope_key, course_id, topic, skill, raw_score, score, confidence, sample_count, last_evidence_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
     ON CONFLICT (firebase_uid, scope_key) DO UPDATE SET
       course_id = EXCLUDED.course_id,
       topic = EXCLUDED.topic,
       skill = EXCLUDED.skill,
       raw_score = EXCLUDED.raw_score,
       score = EXCLUDED.score,
       confidence = EXCLUDED.confidence,
       sample_count = EXCLUDED.sample_count,
       last_evidence_at = NOW(),
       updated_at = NOW()
     RETURNING *`,
    [uid, key, event.courseId || null, topic, skill, raw, score, confidence, sampleCount]
  );
  return saved.rows[0] || null;
}

/**
 * Applies one assessed event. Caller owns the transaction so the event insert
 * and the mastery update commit together.
 */
export async function applyEvidence(tx, uid, event) {
  if (!uid || !event || event.evidenceStatus === "unassessed" || event.percentage === null || event.percentage === undefined) {
    return { topic: null, skills: [] };
  }
  const topic = await upsertTopic(tx, uid, event);
  const skills = normalizeSkillScores(event.skills);
  const savedSkills = [];
  for (const [skill, percentage] of Object.entries(skills)) {
    const saved = await upsertSkill(tx, uid, event, skill, percentage);
    if (saved) savedSkills.push(saved);
  }
  return { topic, skills: savedSkills };
}

export async function listMastery(db, uid, { courseId = null, limit = 40 } = {}) {
  if (!db || !uid) return [];
  const max = Math.min(Math.max(Number(limit) || 40, 1), 100);
  try {
    const result = courseId
      ? await db.query(`SELECT * FROM topic_mastery WHERE firebase_uid = $1 AND course_id = $2
                         ORDER BY score ASC, last_evidence_at DESC NULLS LAST LIMIT $3`, [uid, courseId, max])
      : await db.query(`SELECT * FROM topic_mastery WHERE firebase_uid = $1
                         ORDER BY score ASC, last_evidence_at DESC NULLS LAST LIMIT $2`, [uid, max]);
    return result.rows.map(publicMastery);
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return [];
    throw error;
  }
}

export async function getMastery(db, uid, { topic, courseId = null } = {}) {
  if (!db || !uid || !topic) return null;
  try {
    const result = await db.query(
      `SELECT * FROM topic_mastery WHERE firebase_uid = $1 AND scope_key = $2 LIMIT 1`,
      [uid, scopeKey(courseId, topic)]
    );
    return result.rows[0] ? publicMastery(result.rows[0]) : null;
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export async function listSkillMastery(db, uid, { limit = 30 } = {}) {
  if (!db || !uid) return [];
  try {
    const result = await db.query(
      `SELECT * FROM skill_mastery WHERE firebase_uid = $1 ORDER BY score ASC, last_evidence_at DESC NULLS LAST LIMIT $2`,
      [uid, Math.min(Math.max(Number(limit) || 30, 1), 100)]
    );
    return result.rows.map(row => ({
      id: row.id,
      topic: row.topic,
      skill: row.skill,
      score: Number(row.score) || 0,
      raw_score: Number(row.raw_score) || 0,
      confidence: Number(row.confidence) || 0,
      sample_count: Number(row.sample_count) || 0,
      level: masteryLevel(Number(row.score) || 0),
      last_evidence_at: row.last_evidence_at
    }));
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return [];
    throw error;
  }
}

/** Recomputes a topic from its event history. Used by consolidation/tests. */
export async function rebuildTopicMastery(db, uid, { topic, courseId = null } = {}) {
  if (!db || !uid || !topic) return null;
  const key = scopeKey(courseId, topic);
  const events = await db.query(
    `SELECT event_type, percentage, course_id, course_name, topic, skills
       FROM learning_events
      WHERE firebase_uid = $1 AND lower(topic) = lower($2) AND evidence_status = 'assessed'
        AND percentage IS NOT NULL AND course_id IS NOT DISTINCT FROM $3
      ORDER BY occurred_at ASC, created_at ASC`,
    [uid, topic, courseId]
  );
  if (!events.rows.length) return null;
  let weight = 0;
  let total = 0;
  for (const event of events.rows) {
    const w = eventWeight(event.event_type);
    if (!w) continue;
    weight += w;
    total += Number(event.percentage) * w;
  }
  if (!weight) return null;
  const raw = round(total / weight, 2);
  const sampleCount = events.rows.length;
  const score = masteryScore(raw, sampleCount);
  const confidence = masteryConfidence(sampleCount);
  const level = masteryLevel(score);
  const latest = events.rows.at(-1);
  const saved = await db.query(
    `INSERT INTO topic_mastery
       (firebase_uid, scope_key, course_id, course_name, topic, topic_key,
        raw_score, score, confidence, sample_count, evidence_weight, level, last_evidence_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
     ON CONFLICT (firebase_uid, scope_key) DO UPDATE SET
       course_id = EXCLUDED.course_id, course_name = EXCLUDED.course_name,
       raw_score = EXCLUDED.raw_score, score = EXCLUDED.score,
       confidence = EXCLUDED.confidence, sample_count = EXCLUDED.sample_count,
       evidence_weight = EXCLUDED.evidence_weight, level = EXCLUDED.level,
       last_evidence_at = NOW(), updated_at = NOW()
     RETURNING *`,
    [uid, key, latest.course_id || null, latest.course_name || "", topic, topicKey(topic),
      raw, score, confidence, sampleCount, round(weight, 3), level]
  );
  return saved.rows[0] || null;
}

/**
 * Rebuilds one skill row from the learner's remaining assessed events for a
 * topic, mirroring upsertSkill's simple-mean math. Returns null when no
 * assessed event for that topic carries the skill any more — the caller
 * then deletes the stale skill_mastery row. Used when exam evidence is
 * removed (take/history deletion) so scores never keep a deleted exam's
 * influence.
 */
export async function rebuildSkillMastery(db, uid, { topic, courseId = null, skill } = {}) {
  if (!db || !uid || !topic || !SKILLS.includes(skill)) return null;
  const events = await db.query(
    `SELECT skills, course_id, topic FROM learning_events
      WHERE firebase_uid = $1 AND lower(topic) = lower($2) AND evidence_status = 'assessed'
        AND percentage IS NOT NULL AND course_id IS NOT DISTINCT FROM $3
        AND skills ? $4
      ORDER BY occurred_at ASC, created_at ASC`,
    [uid, topic, courseId, skill]
  );
  const values = [];
  for (const event of events.rows) {
    const scores = normalizeSkillScores(event.skills);
    if (typeof scores[skill] === "number") values.push(scores[skill]);
  }
  if (!values.length) return null;
  const raw = round(values.reduce((sum, v) => sum + v, 0) / values.length, 2);
  const sampleCount = values.length;
  const score = masteryScore(raw, sampleCount);
  const confidence = masteryConfidence(sampleCount);
  const key = `${courseId || "none"}:${topicKey(topic) || "general"}:${skill}`;
  const saved = await db.query(
    `INSERT INTO skill_mastery
       (firebase_uid, scope_key, course_id, topic, skill, raw_score, score, confidence, sample_count, last_evidence_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
     ON CONFLICT (firebase_uid, scope_key) DO UPDATE SET
       course_id = EXCLUDED.course_id, topic = EXCLUDED.topic, skill = EXCLUDED.skill,
       raw_score = EXCLUDED.raw_score, score = EXCLUDED.score, confidence = EXCLUDED.confidence,
       sample_count = EXCLUDED.sample_count, last_evidence_at = NOW(), updated_at = NOW()
     RETURNING *`,
    [uid, key, courseId, topic, skill, raw, score, confidence, sampleCount]
  );
  return saved.rows[0] || null;
}
