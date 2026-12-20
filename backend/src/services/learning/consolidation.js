// Idempotent consolidation and privacy-preserving aggregate insights.
import { consolidateSession } from "./sessions.js";
import { rebuildTopicMastery } from "./mastery.js";
import { safeQuery, withTransaction } from "./shared.js";

export async function consolidateUser(db, uid) {
  if (!db || !uid) return { sessions: 0, topics: 0 };
  const sessions = await safeQuery(db,
    `SELECT id FROM learning_sessions WHERE firebase_uid = $1 ORDER BY last_activity_at DESC LIMIT 100`, [uid]);
  for (const session of sessions) {
    await consolidateSession(db, uid, session.id).catch(() => {});
  }
  const topics = await safeQuery(db,
    `SELECT DISTINCT topic, course_id FROM learning_events
      WHERE firebase_uid = $1 AND evidence_status = 'assessed' AND topic <> '' AND percentage IS NOT NULL`, [uid]);
  for (const row of topics) {
    await rebuildTopicMastery(db, uid, { topic: row.topic, courseId: row.course_id || null }).catch(() => {});
  }
  return { sessions: sessions.length, topics: topics.length };
}

/**
 * Aggregates only. The query never selects a UID, answer, question, email or
 * conversation id, and requires at least two distinct learners before a topic
 * is written. This is an administrator insight, not training data.
 */
export async function refreshSharedInsights(db, now = new Date()) {
  if (!db) return [];
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const [mastery, misconceptions, reviews] = await Promise.all([
    safeQuery(db, `SELECT topic, ROUND(AVG(score),2) AS value, COUNT(DISTINCT firebase_uid)::int AS sample_size
                     FROM topic_mastery
                    WHERE sample_count > 0 AND topic <> ''
                    GROUP BY topic HAVING COUNT(DISTINCT firebase_uid) >= 2`),
    safeQuery(db, `SELECT topic, COUNT(*)::int AS value, COUNT(DISTINCT owner_uid)::int AS sample_size
                     FROM misconceptions WHERE status <> 'resolved' AND topic <> ''
                    GROUP BY topic HAVING COUNT(DISTINCT owner_uid) >= 2`),
    safeQuery(db, `SELECT topic, COUNT(*)::int AS value, COUNT(DISTINCT firebase_uid)::int AS sample_size
                     FROM review_items WHERE due_at <= NOW() AND state <> 'suspended' AND topic <> ''
                    GROUP BY topic HAVING COUNT(DISTINCT firebase_uid) >= 2`)
  ]);
  const rows = [
    ...mastery.map(row => ({ ...row, insight_type: "mastery" })),
    ...misconceptions.map(row => ({ ...row, insight_type: "misconception" })),
    ...reviews.map(row => ({ ...row, insight_type: "review_load" }))
  ];
  const saved = [];
  for (const row of rows) {
    try {
      const result = await db.query(
        `INSERT INTO shared_learning_insights
           (topic, insight_type, value, sample_size, period_start, period_end)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (topic, insight_type, period_start, period_end) DO UPDATE SET
           value = EXCLUDED.value, sample_size = EXCLUDED.sample_size
         RETURNING *`,
        [row.topic, row.insight_type, Number(row.value) || 0, Number(row.sample_size) || 0,
          start.toISOString(), end.toISOString()]
      );
      if (result.rows[0]) saved.push(result.rows[0]);
    } catch (error) {
      if (!["42P01", "42703"].includes(String(error?.code || ""))) throw error;
    }
  }
  return saved;
}

export async function listSharedInsights(db, { limit = 50 } = {}) {
  if (!db) return [];
  return safeQuery(db,
    `SELECT topic, insight_type, value, sample_size, period_start, period_end
       FROM shared_learning_insights
      ORDER BY period_start DESC, sample_size DESC, topic
      LIMIT $1`, [Math.min(Math.max(Number(limit) || 50, 1), 200)]);
}


/** A content-free audit row. Never store an answer, score or free text here. */
export async function recordAudit(db, { uid, actorUid = "", action, resourceType = "", resourceId = "", metadata = {} } = {}) {
  if (!db || !uid || !action) return null;
  try {
    const result = await db.query(
      `INSERT INTO learning_audit_log (firebase_uid, actor_uid, action, resource_type, resource_id, metadata)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb) RETURNING id, action, created_at`,
      [uid, String(actorUid || ""), String(action).slice(0, 80), String(resourceType || "").slice(0, 60),
        String(resourceId || "").slice(0, 200), JSON.stringify(metadata && typeof metadata === "object" ? metadata : {})]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export async function listAudit(db, uid, { limit = 50 } = {}) {
  if (!db || !uid) return [];
  return safeQuery(db,
    `SELECT action, resource_type, resource_id, metadata, created_at
       FROM learning_audit_log WHERE firebase_uid = $1
      ORDER BY created_at DESC LIMIT $2`,
    [uid, Math.min(Math.max(Number(limit) || 50, 1), 100)]);
}

/**
 * Student-initiated erasure. Exam results, submissions and the existing AI
 * conversation transcript are owned by other services and are not touched.
 * Only the learning-intelligence evidence is removed; a minimal, content-free
 * audit row records that the erasure happened.
 */
export async function deleteLearnerData(db, uid) {
  if (!db || !uid) return { deleted: false, counts: {} };
  const counts = await withTransaction(db, async tx => {
    const remove = async (table, where = "firebase_uid = $1") => {
      const present = await tx.query("SELECT to_regclass($1::text) AS name", [table]);
      if (!present.rows[0]?.name) return 0;
      const result = await tx.query(`DELETE FROM ${table} WHERE ${where}`, [uid]);
      return Number(result.rowCount) || 0;
    };
    const result = {
      review_items: await remove("review_items"),
      misconceptions: await remove("misconceptions", "owner_uid = $1"),
      recommendations: await remove("learning_recommendations"),
      events: await remove("learning_events"),
      sessions: await remove("learning_sessions"),
      topic_mastery: await remove("topic_mastery"),
      skill_mastery: await remove("skill_mastery"),
      authority_candidates: await remove("legal_authority_candidates")
    };
    // The existing learner-memory table is small and student-visible; clear it
    // alongside the learning evidence so "delete my learning data" is honest.
    result.learner_memory = await remove("ai_learner_memory");
    return result;
  });
  await recordAudit(db, { uid, actorUid: uid, action: "learner_data_deleted", resourceType: "learning_profile",
    metadata: { tables: Object.keys(counts).length } });
  return { deleted: true, counts };
}


/**
 * Bounded retention sweep for old, inactive data. It never touches an active
 * session, an unexplained candidate, an approved authority or an aggregate
 * snapshot that is still inside the reporting window.
 */
export async function applyRetention(db, { sessionDays = 365, eventDays = 730, auditDays = 1095 } = {}) {
  if (!db) return { sessions: 0, events: 0, audit: 0 };
  const days = value => Math.min(Math.max(Number(value) || 0, 30), 3650);
  const run = async (sql, value) => {
    try {
      const result = await db.query(sql, [days(value)]);
      return Number(result.rowCount) || 0;
    } catch (error) {
      if (["42P01", "42703"].includes(String(error?.code || ""))) return 0;
      throw error;
    }
  };
  return {
    events: await run(`DELETE FROM learning_events WHERE occurred_at < NOW() - ($1 * interval '1 day')`, eventDays),
    sessions: await run(`DELETE FROM learning_sessions WHERE status = 'completed' AND last_activity_at < NOW() - ($1 * interval '1 day')`, sessionDays),
    audit: await run(`DELETE FROM learning_audit_log WHERE created_at < NOW() - ($1 * interval '1 day')`, auditDays)
  };
}
