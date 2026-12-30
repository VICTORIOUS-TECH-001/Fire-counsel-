// Private misconception tracking. A misconception is created only from
// structured evidence supplied by the tutor/marking pipeline or by the student;
// a low score alone never invents an error category.
import { createHash } from "node:crypto";
import { cleanText, safeQuery } from "./shared.js";

function codeFor(input) {
  const supplied = cleanText(input.code, 100).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  if (supplied.length >= 3) return supplied.slice(0, 120);
  const seed = `${cleanText(input.topic, 200).toLowerCase()}|${cleanText(input.description, 500).toLowerCase()}`;
  return `mc_${createHash("sha1").update(seed).digest("hex").slice(0, 24)}`;
}

function evidenceObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  try { return JSON.parse(JSON.stringify(value)); } catch { return {}; }
}

export async function recordMisconceptionInTransaction(tx, uid, input = {}) {
  if (!tx || !uid) return null;
  const description = cleanText(input.description || input.misconception, 2000);
  if (description.length < 8) return null;
  const topic = cleanText(input.topic, 200);
  const code = codeFor({ ...input, description });
  const now = new Date().toISOString();
  const evidence = evidenceObject(input.evidence);

  const existing = await tx.query(
    `SELECT * FROM misconceptions WHERE owner_uid = $1 AND code = $2 FOR UPDATE`, [uid, code]);
  let row = existing.rows[0];
  if (row) {
    const updated = await tx.query(
      `UPDATE misconceptions SET
         occurrences = occurrences + 1,
         status = 'active',
         topic = CASE WHEN $2 <> '' THEN $2 ELSE topic END,
         last_seen = $3,
         description = CASE WHEN $4 <> '' THEN $4 ELSE description END,
         correction = CASE WHEN $5 <> '' THEN $5 ELSE correction END,
         authority = CASE WHEN $6 <> '' THEN $6 ELSE authority END,
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [row.id, topic || row.topic, now, description,
        cleanText(input.correction, 2000), cleanText(input.authority, 500)]
    );
    row = updated.rows[0];
  } else {
    const inserted = await tx.query(
      `INSERT INTO misconceptions
         (owner_uid, code, topic, description, incorrect_reasoning, correction, authority,
          status, occurrences, first_seen, last_seen)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'active',1,$8,$8)
       RETURNING *`,
      [uid, code, topic, description, cleanText(input.incorrectReasoning || input.reasoning, 2000),
        cleanText(input.correction, 2000), cleanText(input.authority, 500), now]
    );
    row = inserted.rows[0];
  }
  if (!row) return null;
  await tx.query(
    `INSERT INTO learner_misconceptions
       (learner_uid, misconception_id, occurrences, status, first_seen, last_seen, evidence)
     VALUES ($1,$2,1,'active',NOW(),NOW(),$3::jsonb)
     ON CONFLICT (learner_uid, misconception_id) DO UPDATE SET
       occurrences = learner_misconceptions.occurrences + 1,
       status = 'active',
       last_seen = NOW(),
       evidence = EXCLUDED.evidence`,
    [uid, row.id, JSON.stringify(evidence)]
  );
  return row;
}

export async function recordMisconception(db, uid, input = {}) {
  if (!db || !uid) return null;
  if (typeof db.connect !== "function") return recordMisconceptionInTransaction(db, uid, input);
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const saved = await recordMisconceptionInTransaction(client, uid, input);
    await client.query("COMMIT");
    return saved;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["42P01", "42703"].includes(String(error?.code || ""))) return null;
    throw error;
  } finally {
    client.release?.();
  }
}

export async function recordMisconceptionEvidence(tx, uid, evidence = {}) {
  const items = Array.isArray(evidence?.misconceptions) ? evidence.misconceptions : [];
  const saved = [];
  for (const item of items.slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const row = await recordMisconceptionInTransaction(tx, uid, item);
    if (row) saved.push(row);
  }
  return saved;
}

/**
 * Undoes recordMisconceptionEvidence for removed evidence (exam take
 * deletion): decrements occurrence counts once per removed item and deletes
 * rows that reach zero. Best-effort by design — counters from other events
 * (tutor, flashcards) keep the row alive.
 */
export async function removeMisconceptionEvidence(tx, uid, items = []) {
  if (!tx || !uid) return 0;
  let removed = 0;
  for (const item of (Array.isArray(items) ? items : []).slice(0, 6)) {
    if (!item || typeof item !== "object") continue;
    const description = cleanText(item.description || item.misconception, 2000);
    if (description.length < 8) continue;
    const code = codeFor({ ...item, description });
    const existing = await tx.query(
      `SELECT id, occurrences FROM misconceptions WHERE owner_uid = $1 AND code = $2 LIMIT 1`, [uid, code]);
    const row = existing.rows[0];
    if (!row) continue;
    const remaining = Number(row.occurrences) - 1;
    if (remaining <= 0) {
      await tx.query("DELETE FROM learner_misconceptions WHERE learner_uid = $1 AND misconception_id = $2", [uid, row.id]);
      await tx.query("DELETE FROM misconceptions WHERE id = $1 AND owner_uid = $2", [row.id, uid]);
    } else {
      await tx.query(
        "UPDATE misconceptions SET occurrences = $3, updated_at = NOW() WHERE id = $1 AND owner_uid = $2",
        [row.id, uid, remaining]);
      const learner = await tx.query(
        "SELECT occurrences FROM learner_misconceptions WHERE learner_uid = $1 AND misconception_id = $2",
        [uid, row.id]);
      if (!learner.rows[0] || Number(learner.rows[0].occurrences) <= 1) {
        await tx.query("DELETE FROM learner_misconceptions WHERE learner_uid = $1 AND misconception_id = $2", [uid, row.id]);
      } else {
        await tx.query(
          `UPDATE learner_misconceptions
              SET occurrences = occurrences - 1, last_seen = NOW()
            WHERE learner_uid = $1 AND misconception_id = $2`,
          [uid, row.id]);
      }
    }
    removed += 1;
  }
  return removed;
}

export function publicMisconception(row) {
  return {
    id: row.id,
    code: row.code,
    topic: row.topic || "",
    description: row.description,
    incorrect_reasoning: row.incorrect_reasoning || "",
    correction: row.correction || "",
    authority: row.authority || "",
    status: row.status,
    occurrences: Number(row.occurrences) || 0,
    correction_attempts: Number(row.correction_attempts) || 0,
    first_seen: row.first_seen,
    last_seen: row.last_seen,
    recovered_at: row.recovered_at,
    evidence: row.evidence || {}
  };
}

export async function listMisconceptions(db, uid, { status = null, limit = 20 } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT m.*, lm.occurrences AS learner_occurrences, lm.status AS learner_status,
            lm.correction_attempts, lm.recovered_at, lm.evidence
       FROM misconceptions m
       JOIN learner_misconceptions lm ON lm.misconception_id = m.id AND lm.learner_uid = m.owner_uid
      WHERE m.owner_uid = $1 AND ($2::text IS NULL OR lm.status = $2)
      ORDER BY lm.last_seen DESC LIMIT $3`,
    [uid, status, Math.min(Math.max(Number(limit) || 20, 1), 100)]);
  return rows.map(publicMisconception);
}

export async function updateMisconceptionStatus(db, uid, id, status, { correctionAttempt = false } = {}) {
  if (!db || !uid || !id || !["active", "improving", "resolved"].includes(status)) return null;
  const result = await db.query(
    `UPDATE misconceptions SET status = $3,
       correction_attempts = correction_attempts + CASE WHEN $4::boolean THEN 1 ELSE 0 END,
       recovered_at = CASE WHEN $3 = 'resolved' THEN NOW() ELSE NULL END,
       updated_at = NOW()
     WHERE id = $1 AND owner_uid = $2 RETURNING *`,
    [id, uid, status, Boolean(correctionAttempt)]
  ).catch(error => {
    if (["42P01", "42703"].includes(String(error?.code || ""))) return { rows: [] };
    throw error;
  });
  if (!result.rows[0]) return null;
  await db.query(
    `UPDATE learner_misconceptions SET status = $3,
       correction_attempts = correction_attempts + CASE WHEN $4::boolean THEN 1 ELSE 0 END,
       recovered_at = CASE WHEN $3 = 'resolved' THEN NOW() ELSE NULL END
     WHERE learner_uid = $1 AND misconception_id = $2`,
    [uid, id, status, Boolean(correctionAttempt)]
  ).catch(() => {});
  return result.rows[0];
}
