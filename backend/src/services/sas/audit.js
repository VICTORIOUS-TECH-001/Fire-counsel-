// SAS audit trail: append-only records of important administrative events.
// Rows are never updated or deleted. No passwords, tokens or secret keys are
// ever written here — only identifiers, action names and safe metadata.

/**
 * Record one administrative event. Never throws into the caller's flow: an
 * audit write failure is reported to the server log, not to the student.
 */
export async function recordSasAudit(db, {
  actorUid, actorEmail = null, actorRole = "super_admin", action,
  entityType, entityId = null, reason = null, metadata = {}
} = {}) {
  try {
    await db.query(
      `INSERT INTO sas_audit_logs (actor_uid, actor_email, actor_role, action, entity_type, entity_id, reason, metadata)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
      [actorUid, actorEmail, actorRole, action, entityType, entityId, reason, JSON.stringify(safeMetadata(metadata))]
    );
  } catch (error) {
    console.error("sas audit write failed:", error.message);
  }
}

function safeMetadata(metadata) {
  const banned = /password|token|secret|authorization|cookie|api[_-]?key/i;
  const out = {};
  for (const [key, value] of Object.entries(metadata || {})) {
    if (banned.test(key)) continue;
    if (value == null) continue;
    out[key] = typeof value === "object" ? String(JSON.stringify(value)).slice(0, 500) : String(value).slice(0, 500);
  }
  return out;
}

/** List audit events newest-first with simple filters and pagination. */
export async function listSasAudit(db, { actorUid, action, entityType, entityId, from, to, limit = 25, offset = 0 } = {}) {
  const where = [];
  const values = [];
  const add = (clause, value) => { values.push(value); where.push(clause.replace("$?", `$${values.length}`)); };
  if (actorUid) add("actor_uid = $?", actorUid);
  if (action) add("action = $?", action);
  if (entityType) add("entity_type = $?", entityType);
  if (entityId) add("entity_id = $?", entityId);
  if (from) add("created_at >= $?", from);
  if (to) add("created_at <= $?", to);
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const capped = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const rows = await db.query(
    `SELECT id, actor_uid, actor_email, actor_role, action, entity_type, entity_id, reason, metadata, created_at
       FROM sas_audit_logs ${whereSql}
      ORDER BY created_at DESC, id DESC LIMIT ${capped} OFFSET ${safeOffset}`, values
  );
  const total = await db.query(`SELECT COUNT(*) AS n FROM sas_audit_logs ${whereSql}`, values);
  return { events: rows.rows, total: Number(total.rows[0].n), limit: capped, offset: safeOffset };
}
