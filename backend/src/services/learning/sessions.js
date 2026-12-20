// Learning sessions and deterministic summaries. A session links one AI
// conversation (or another learning activity) to the evidence recorded in it.
// Summaries are built from stored events only; no model call is needed.
import { cleanText, safeQuery } from "./shared.js";

export async function ensureSession(db, uid, { conversationId = null, courseId = null, courseName = "", topic = "" } = {}) {
  if (!db || !uid) return null;
  const values = [uid, conversationId, courseId, cleanText(courseName, 200), cleanText(topic, 200)];
  try {
    if (conversationId) {
      const existing = await db.query(
        `SELECT * FROM learning_sessions WHERE firebase_uid = $1 AND conversation_id = $2 LIMIT 1`,
        [uid, conversationId]
      );
      if (existing.rows[0]) return existing.rows[0];
      const created = await db.query(
        `INSERT INTO learning_sessions (firebase_uid, conversation_id, course_id, course_name, topic)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (firebase_uid, conversation_id) WHERE conversation_id IS NOT NULL DO NOTHING
         RETURNING *`,
        values
      );
      if (created.rows[0]) return created.rows[0];
      const raced = await db.query(
        `SELECT * FROM learning_sessions WHERE firebase_uid = $1 AND conversation_id = $2 LIMIT 1`,
        [uid, conversationId]
      );
      return raced.rows[0] || null;
    }
    const created = await db.query(
      `INSERT INTO learning_sessions (firebase_uid, course_id, course_name, topic)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [uid, courseId, cleanText(courseName, 200), cleanText(topic, 200)]
    );
    return created.rows[0] || null;
  } catch (error) {
    if (["42P01", "42703", "23514"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export async function touchSession(db, uid, sessionId, { topic = "", courseName = "" } = {}) {
  if (!db || !uid || !sessionId) return null;
  try {
    const result = await db.query(
      `UPDATE learning_sessions SET
         topic = CASE WHEN $3 <> '' THEN $3 ELSE topic END,
         course_name = CASE WHEN $4 <> '' THEN $4 ELSE course_name END,
         last_activity_at = NOW(),
         event_count = (SELECT COUNT(*)::int FROM learning_events WHERE session_id = $2),
         updated_at = NOW()
       WHERE id = $2 AND firebase_uid = $1
       RETURNING *`,
      [uid, sessionId, cleanText(topic, 200), cleanText(courseName, 200)]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export function summarizeEvents(events = []) {
  const topics = new Map();
  let assessed = 0;
  let total = 0;
  let scoreTotal = 0;
  for (const event of events) {
    const topic = cleanText(event.topic, 120);
    if (topic) {
      const current = topics.get(topic) || { topic, count: 0, score: 0, samples: 0 };
      current.count += 1;
      if (event.percentage !== null && event.percentage !== undefined) {
        current.score += Number(event.percentage);
        current.samples += 1;
      }
      topics.set(topic, current);
    }
    if (event.percentage !== null && event.percentage !== undefined) {
      assessed += 1;
      scoreTotal += Number(event.percentage);
      total += 1;
    }
  }
  const ranked = [...topics.values()]
    .map(item => ({ ...item, average: item.samples ? Math.round((item.score / item.samples) * 10) / 10 : null }))
    .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic));
  const parts = [];
  if (ranked.length) parts.push(`Topics: ${ranked.slice(0, 4).map(item => item.topic).join("; ")}.`);
  if (assessed) parts.push(`Assessed evidence: ${assessed} event(s), average ${Math.round((scoreTotal / total) * 10) / 10}%.`);
  else if (events.length) parts.push(`${events.length} learning event(s) recorded without a mark.`);
  return {
    summary: parts.join(" "),
    topics: ranked.slice(0, 8),
    assessed,
    average: assessed ? Math.round((scoreTotal / assessed) * 10) / 10 : null
  };
}

export async function consolidateSession(db, uid, sessionId) {
  if (!db || !uid || !sessionId) return null;
  const events = await safeQuery(db,
    `SELECT event_type, topic, percentage, occurred_at, created_at
       FROM learning_events WHERE firebase_uid = $1 AND session_id = $2
       ORDER BY occurred_at ASC, created_at ASC`, [uid, sessionId]);
  const summary = summarizeEvents(events);
  try {
    const result = await db.query(
      `UPDATE learning_sessions SET summary = $3, event_count = $4,
         last_activity_at = COALESCE((SELECT MAX(occurred_at) FROM learning_events WHERE session_id = $2), last_activity_at),
         status = CASE WHEN $4 > 0 THEN 'completed' ELSE status END,
         ended_at = CASE WHEN $4 > 0 THEN COALESCE(ended_at, NOW()) ELSE ended_at END,
         updated_at = NOW()
       WHERE id = $2 AND firebase_uid = $1
       RETURNING *`,
      [uid, sessionId, summary.summary.slice(0, 4000), events.length]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export async function latestSession(db, uid) {
  if (!db || !uid) return null;
  const rows = await safeQuery(db,
    `SELECT * FROM learning_sessions WHERE firebase_uid = $1
      ORDER BY last_activity_at DESC, created_at DESC LIMIT 1`, [uid]);
  return rows[0] || null;
}

export async function listSessions(db, uid, { limit = 10 } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT id, course_id, course_name, topic, summary, status, event_count,
            started_at, last_activity_at, ended_at
       FROM learning_sessions WHERE firebase_uid = $1
      ORDER BY last_activity_at DESC, created_at DESC LIMIT $2`,
    [uid, Math.min(Math.max(Number(limit) || 10, 1), 50)]);
  return rows;
}
