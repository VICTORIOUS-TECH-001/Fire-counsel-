// Deterministic next-step recommendations. The rules are intentionally simple
// and explainable: due revision first, then active misconceptions, then weak
// topics with enough evidence, then a diagnostic or a stretch task.
import { isWeakMastery, safeQuery, topicKey } from "./shared.js";

function publicRecommendation(row) {
  return {
    id: row.id,
    kind: row.kind,
    topic: row.topic,
    course_id: row.course_id,
    title: row.title,
    reason: row.reason,
    priority: Number(row.priority) || 0,
    status: row.status,
    due_at: row.due_at,
    created_at: row.created_at,
    completed_at: row.completed_at
  };
}

export function recommendationPlan({ mastery = [], misconceptions = [], reviews = [], hasEvidence = false } = {}) {
  const plan = [];
  for (const review of reviews.slice(0, 3)) {
    plan.push({
      key: `review:${review.id}`,
      kind: "review",
      topic: review.topic || "Revision",
      title: `Revise ${review.topic || "your due card"}`,
      reason: review.overdue_days > 0
        ? `This retrieval card is ${review.overdue_days} day(s) overdue.`
        : "This retrieval card is due now.",
      priority: 95
    });
  }
  for (const item of misconceptions.slice(0, 2)) {
    plan.push({
      key: `misconception:${item.id}`,
      kind: "reteach",
      topic: item.topic || "Misconception",
      title: `Correct: ${item.description.slice(0, 100)}`,
      reason: `This error has been recorded ${item.occurrences || 1} time(s).`,
      priority: 90
    });
  }
  const weak = mastery.filter(isWeakMastery).slice(0, 3);
  for (const item of weak) {
    plan.push({
      key: `mastery:${topicKey(item.topic)}`,
      kind: "practice",
      topic: item.topic,
      title: `Practise ${item.topic}`,
      reason: `Mastery is ${item.score}% from ${item.sample_count} evidence event(s).`,
      priority: 80 - Math.round(Number(item.score) || 0) / 10
    });
  }
  if (!hasEvidence && !plan.length) {
    plan.push({
      key: "diagnostic:first",
      kind: "diagnostic",
      topic: "",
      title: "Take a short diagnostic",
      reason: "Fire Counsel Ai has no marked evidence yet, so a short diagnostic will establish a starting point.",
      priority: 100
    });
  }
  if (!plan.length && mastery.length) {
    const strongest = [...mastery].sort((a, b) => b.score - a.score)[0];
    if (strongest && strongest.score >= 85) {
      plan.push({
        key: `stretch:${topicKey(strongest.topic)}`,
        kind: "stretch",
        topic: strongest.topic,
        title: `Stretch: ${strongest.topic}`,
        reason: `You are strong here (${strongest.score}%). Try a harder application question.`,
        priority: 40
      });
    }
  }
  return plan.slice(0, 6);
}

export async function buildRecommendations(db, uid, { courseId = null } = {}) {
  if (!db || !uid) return [];
  const [masteryRows, misconceptionRows, reviewRows, evidenceRows] = await Promise.all([
    safeQuery(db, `SELECT * FROM topic_mastery WHERE firebase_uid = $1 ORDER BY score ASC LIMIT 20`, [uid]),
    safeQuery(db, `SELECT * FROM misconceptions WHERE owner_uid = $1 AND status <> 'resolved' ORDER BY last_seen DESC LIMIT 8`, [uid]),
    safeQuery(db, `SELECT id, topic, due_at, (NOW() - due_at) AS overdue FROM review_items
                    WHERE firebase_uid = $1 AND state <> 'suspended' AND due_at <= NOW()
                    ORDER BY due_at ASC LIMIT 8`, [uid]),
    safeQuery(db, `SELECT COUNT(*)::int AS total FROM learning_events WHERE firebase_uid = $1 AND evidence_status = 'assessed'`, [uid])
  ]);
  const mastery = masteryRows.map(row => ({
    ...row,
    score: Number(row.score) || 0,
    sample_count: Number(row.sample_count) || 0
  }));
  const misconceptions = misconceptionRows.map(row => ({
    ...row,
    occurrences: Number(row.occurrences) || 0
  }));
  const reviews = reviewRows.map(row => ({
    ...row,
    overdue_days: Math.max(0, Math.floor((Date.now() - new Date(row.due_at).getTime()) / 86400000))
  }));
  const plan = recommendationPlan({ mastery, misconceptions, reviews, hasEvidence: Number(evidenceRows[0]?.total) > 0 });
  const saved = [];
  for (const item of plan) {
    try {
      const result = await db.query(
        `INSERT INTO learning_recommendations
           (firebase_uid, recommendation_key, kind, course_id, topic, title, reason, priority)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (firebase_uid, recommendation_key) DO UPDATE SET
           kind = EXCLUDED.kind, course_id = EXCLUDED.course_id, topic = EXCLUDED.topic,
           title = EXCLUDED.title, reason = EXCLUDED.reason, priority = EXCLUDED.priority
         RETURNING *`,
        [uid, item.key, item.kind, courseId, item.topic, item.title, item.reason, Math.round(item.priority)]
      );
      if (result.rows[0]) saved.push(result.rows[0]);
    } catch (error) {
      if (!["42P01", "42703"].includes(String(error?.code || ""))) throw error;
    }
  }
  return saved.map(publicRecommendation).sort((a, b) => b.priority - a.priority);
}

export async function listRecommendations(db, uid, { status = "open", limit = 10 } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT * FROM learning_recommendations WHERE firebase_uid = $1
       AND ($2::text IS NULL OR status = $2)
      ORDER BY priority DESC, created_at DESC LIMIT $3`,
    [uid, status, Math.min(Math.max(Number(limit) || 10, 1), 50)]);
  return rows.map(publicRecommendation);
}

export async function completeRecommendation(db, uid, id, status = "done") {
  if (!db || !uid || !id || !["done", "dismissed"].includes(status)) return null;
  const result = await db.query(
    `UPDATE learning_recommendations SET status = $3,
       completed_at = CASE WHEN $3 = 'done' THEN NOW() ELSE completed_at END
     WHERE id = $1 AND firebase_uid = $2 RETURNING *`, [id, uid, status]
  ).catch(error => {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return { rows: [] };
    throw error;
  });
  return result.rows[0] ? publicRecommendation(result.rows[0]) : null;
}
