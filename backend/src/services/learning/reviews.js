// A compact FSRS-style scheduler for retrieval practice. It is deliberately
// deterministic and local: every review changes stability, difficulty and the
// next due date; no AI call is required to decide when to revise.
import { clamp, cleanText, round, safeQuery, topicKey } from "./shared.js";

const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_RATINGS = Object.freeze(["again", "hard", "good", "easy"]);

export function scheduleNext({ stability = 1, difficulty = 5, reps = 0, lapses = 0, rating = "good", now = new Date() } = {}) {
  const current = Math.max(0.5, Number(stability) || 1);
  const d = clamp(Number(difficulty) || 5, 1, 10);
  const r = REVIEW_RATINGS.includes(rating) ? rating : "good";
  let nextStability = current;
  let interval = 1;
  let nextLapses = Number(lapses) || 0;
  let nextReps = (Number(reps) || 0) + 1;

  if (r === "again") {
    nextLapses += 1;
    nextStability = Math.max(0.5, current * 0.45);
    interval = 0.5;
  } else if (r === "hard") {
    nextStability = Math.max(1, current * (1.25 + (5 - d) * 0.05));
    interval = Math.max(0.5, nextStability * 0.85);
  } else if (r === "easy") {
    nextStability = Math.max(1, current * (2.5 + (5 - d) * 0.18) * 1.15);
    interval = nextStability * 1.25;
  } else {
    nextStability = Math.max(1, current * (1.9 + (5 - d) * 0.12));
    interval = nextStability;
  }
  interval = clamp(interval, 0.5, 365);
  nextStability = clamp(round(nextStability, 3), 0.5, 1000);
  const due = new Date(new Date(now).getTime() + interval * DAY);
  return {
    stability: nextStability,
    difficulty: round(d, 2),
    reps: nextReps,
    lapses: nextLapses,
    intervalDays: round(interval, 3),
    dueAt: due.toISOString(),
    state: r === "again" ? "relearning" : nextReps >= 3 ? "review" : "learning"
  };
}

export function itemKey(topic, skill = "") {
  return `card:${topicKey(topic) || "general"}:${skill || "general"}`;
}

export async function createReviewItem(db, uid, {
  topic, courseId = null, skill = "", prompt = "", answer = "", eventId = null, dueAt = null
} = {}) {
  if (!db || !uid || !cleanText(topic, 200)) return null;
  const title = cleanText(topic, 200);
  const key = itemKey(title, skill);
  const due = dueAt ? new Date(dueAt) : new Date();
  try {
    const result = await db.query(
      `INSERT INTO review_items
         (firebase_uid, item_key, course_id, topic, skill, prompt, answer, source_event_id, due_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (firebase_uid, item_key) DO UPDATE SET
         prompt = CASE WHEN EXCLUDED.prompt <> '' THEN EXCLUDED.prompt ELSE review_items.prompt END,
         answer = CASE WHEN EXCLUDED.answer <> '' THEN EXCLUDED.answer ELSE review_items.answer END,
         updated_at = NOW()
       RETURNING *`,
      [uid, key, courseId, title, skill, cleanText(prompt, 2000), cleanText(answer, 8000), eventId, due.toISOString()]
    );
    return result.rows[0] || null;
  } catch (error) {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  }
}

export async function dueReviews(db, uid, { limit = 10, now = new Date() } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT id, item_key, course_id, topic, skill, prompt, answer, state,
            stability, difficulty, reps, lapses, due_at, last_reviewed_at
       FROM review_items WHERE firebase_uid = $1 AND state <> 'suspended' AND due_at <= $2
      ORDER BY due_at ASC LIMIT $3`,
    [uid, new Date(now).toISOString(), Math.min(Math.max(Number(limit) || 10, 1), 50)]);
  return rows.map(row => ({
    id: row.id,
    topic: row.topic,
    skill: row.skill,
    prompt: row.prompt,
    answer: row.answer,
    state: row.state,
    stability: Number(row.stability),
    difficulty: Number(row.difficulty),
    reps: Number(row.reps),
    lapses: Number(row.lapses),
    due_at: row.due_at,
    overdue_days: Math.max(0, Math.floor((Date.now() - new Date(row.due_at).getTime()) / DAY))
  }));
}

export async function completeReview(db, uid, itemId, rating, { now = new Date() } = {}) {
  if (!db || !uid || !itemId || !REVIEW_RATINGS.includes(rating)) return null;
  const finish = async tx => {
    const found = await tx.query(
      `SELECT * FROM review_items WHERE id = $1 AND firebase_uid = $2 FOR UPDATE`, [itemId, uid]);
    const item = found.rows[0];
    if (!item) return null;
    const next = scheduleNext({
      stability: item.stability,
      difficulty: item.difficulty,
      reps: item.reps,
      lapses: item.lapses,
      rating,
      now
    });
    const updated = await tx.query(
      `UPDATE review_items SET stability = $3, difficulty = $4, reps = $5, lapses = $6,
         due_at = $7, state = $8, last_reviewed_at = $9, updated_at = NOW()
       WHERE id = $1 AND firebase_uid = $2 RETURNING *`,
      [item.id, uid, next.stability, next.difficulty, next.reps, next.lapses,
        next.dueAt, next.state, new Date(now).toISOString()]
    );
    await tx.query(
      `INSERT INTO review_schedule
         (item_id, firebase_uid, rating, reviewed_at, next_due_at, interval_days, stability, difficulty)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [item.id, uid, rating, new Date(now).toISOString(), next.dueAt,
        next.intervalDays, next.stability, next.difficulty]
    );
    return { item: updated.rows[0], next };
  };
  if (typeof db.connect !== "function") return finish(db);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await finish(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  } finally {
    client.release?.();
  }
}

export async function reviewHistory(db, uid, { limit = 20 } = {}) {
  if (!db || !uid) return [];
  return safeQuery(db,
    `SELECT rs.rating, rs.reviewed_at, rs.next_due_at, rs.interval_days,
            ri.topic, ri.skill
       FROM review_schedule rs JOIN review_items ri ON ri.id = rs.item_id
      WHERE rs.firebase_uid = $1 ORDER BY rs.reviewed_at DESC LIMIT $2`,
    [uid, Math.min(Math.max(Number(limit) || 20, 1), 100)]);
}

export async function reviewLoad(db, uid) {
  const rows = await safeQuery(db,
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE due_at <= NOW())::int AS due,
            COUNT(*) FILTER (WHERE due_at > NOW() AND due_at <= NOW() + interval '7 days')::int AS next_7_days
       FROM review_items WHERE firebase_uid = $1 AND state <> 'suspended'`, [uid]);
  return rows[0] || { total: 0, due: 0, next_7_days: 0 };
}
