// Premium administration: grant, extend, revoke or suspend the paywall flag
// with an expiry and an append-only history. The boolean on ai_user_limits
// stays the flag the paywall reads; premium_until is when access ends. Expired
// premium is never counted as active. Payment records are never touched: an
// entitlement change is not a refund or a payment cancellation.

const DAY_MS = 24 * 60 * 60 * 1000;

export const PREMIUM_REASONS = Object.freeze([
  "new_grant", "promotion", "partner_institution", "support_resolution", "trial", "correction", "other"
]);

export class PremiumError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The student's entitlement as the paywall and the dashboard must read it. */
export function premiumState(row = null) {
  const until = row?.premium_until ? new Date(row.premium_until) : null;
  const flag = row?.premium === true;
  const active = flag && (!until || until.getTime() > Date.now());
  return {
    plan: active ? "premium" : "free",
    active,
    flag,
    expired: flag && Boolean(until) && !active,
    until: until ? until.toISOString() : null,
    source: row?.premium_source || (flag ? "legacy" : null),
    granted_by: row?.premium_granted_by || null
  };
}

function validateReason(reason) {
  const value = String(reason || "").trim();
  if (!PREMIUM_REASONS.includes(value)) {
    throw new PremiumError(400, `Reason must be one of: ${PREMIUM_REASONS.join(", ")}.`, "VALIDATION_ERROR");
  }
  return value;
}

function validateNote(note) {
  if (note == null || note === "") return null;
  const value = String(note).trim();
  if (value.length > 500) throw new PremiumError(400, "Note must be at most 500 characters.", "VALIDATION_ERROR");
  return value;
}

function untilFrom({ days, until }) {
  if (until != null && until !== "") {
    const date = new Date(until);
    if (Number.isNaN(date.getTime()) || date.getTime() <= Date.now()) {
      throw new PremiumError(400, "The expiry date must be in the future.", "VALIDATION_ERROR");
    }
    if (date.getTime() > Date.now() + 10 * 365 * DAY_MS) {
      throw new PremiumError(400, "The expiry date is more than ten years away.", "VALIDATION_ERROR");
    }
    return date;
  }
  const count = Number(days);
  if (!Number.isInteger(count) || count < 1 || count > 3650) {
    throw new PremiumError(400, "Choose a duration of 1 to 3650 days, or an expiry date.", "VALIDATION_ERROR");
  }
  return new Date(Date.now() + count * DAY_MS);
}

async function loadTarget(db, firebaseUid) {
  const uid = String(firebaseUid || "").trim();
  if (!uid || uid.length > 128) throw new PremiumError(400, "A student account is required.", "VALIDATION_ERROR");
  const limits = await db.query("SELECT * FROM ai_user_limits WHERE firebase_uid = $1", [uid]);
  const account = await db.query(
    "SELECT id, firebase_uid, email, full_name, account_status FROM app_users WHERE firebase_uid = $1", [uid]
  );
  return { uid, limits: limits.rows[0] || null, account: account.rows[0] || null };
}

async function writeLimits(db, uid, { premium, until, source, grantedBy }) {
  await db.query(
    `INSERT INTO ai_user_limits (firebase_uid, premium, premium_until, premium_source, premium_granted_by, updated_at, updated_by)
     VALUES ($1, $2, $3, $4, $5::text, NOW(), $6::text)
     ON CONFLICT (firebase_uid) DO UPDATE SET
       premium = EXCLUDED.premium, premium_until = EXCLUDED.premium_until,
       premium_source = EXCLUDED.premium_source, premium_granted_by = EXCLUDED.premium_granted_by,
       updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
    [uid, premium, until ? until.toISOString() : null, source, grantedBy, grantedBy]
  );
}

async function record(db, { uid, accountId, action, previousUntil, newUntil, days, reason, note, actor }) {
  await db.query(
    `INSERT INTO premium_admin_actions
       (firebase_uid, app_user_id, action, previous_until, new_until, duration_days, reason, note, actor_uid, actor_email)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [uid, accountId || null, action, previousUntil, newUntil, days ?? null, reason, note, actor.uid, actor.email || null]
  );
}

/** Grant premium for a duration (or until a date). The backend resolves the exact account. */
export async function grantPremium(db, { firebaseUid, days, until, reason, note, actor }) {
  const target = await loadTarget(db, firebaseUid);
  const cleanReason = validateReason(reason);
  const cleanNote = validateNote(note);
  const newUntil = untilFrom({ days, until });
  const previous = target.limits ? premiumState(target.limits) : null;
  await writeLimits(db, target.uid, {
    premium: true, until: newUntil, source: "admin_grant", grantedBy: actor.email || actor.uid
  });
  await record(db, {
    uid: target.uid, accountId: target.account?.id, action: "grant",
    previousUntil: previous?.until ? new Date(previous.until) : null,
    newUntil, days: days != null && days !== "" ? Number(days) : null,
    reason: cleanReason, note: cleanNote, actor
  });
  return { firebase_uid: target.uid, ...premiumState({ premium: true, premium_until: newUntil, premium_source: "admin_grant", premium_granted_by: actor.email || actor.uid }) };
}

/**
 * Extend an entitlement: while active, time is added from the current expiry;
 * once expired, from now. One consistent server-side rule, shown before
 * confirmation by the resulting expiry this returns.
 */
export async function extendPremium(db, { firebaseUid, days, until, reason, note, actor }) {
  const target = await loadTarget(db, firebaseUid);
  const previous = target.limits ? premiumState(target.limits) : null;
  if (!previous?.flag) throw new PremiumError(409, "This account has no premium entitlement to extend.", "PREMIUM_REQUIRED");
  const cleanReason = validateReason(reason);
  const cleanNote = validateNote(note);
  let newUntil;
  if (until != null && until !== "") {
    newUntil = untilFrom({ until });
  } else {
    const count = Number(days);
    if (!Number.isInteger(count) || count < 1 || count > 3650) {
      throw new PremiumError(400, "Choose a duration of 1 to 3650 days, or an expiry date.", "VALIDATION_ERROR");
    }
    const base = previous.active && previous.until ? new Date(previous.until) : new Date();
    newUntil = new Date(base.getTime() + count * DAY_MS);
  }
  await writeLimits(db, target.uid, {
    premium: true, until: newUntil,
    source: target.limits.premium_source || "admin_grant",
    grantedBy: actor.email || actor.uid
  });
  await record(db, {
    uid: target.uid, accountId: target.account?.id, action: "extend",
    previousUntil: previous.until ? new Date(previous.until) : null,
    newUntil, days: days != null && days !== "" ? Number(days) : null,
    reason: cleanReason, note: cleanNote, actor
  });
  return { firebase_uid: target.uid, previous_until: previous.until, ...premiumState({ premium: true, premium_until: newUntil, premium_source: target.limits.premium_source || "admin_grant" }) };
}

/** Revoke or suspend an admin-granted entitlement, keeping all history. */
export async function revokePremium(db, { firebaseUid, action = "revoke", reason, note, actor }) {
  const kind = String(action || "").trim();
  if (kind !== "revoke" && kind !== "suspend") {
    throw new PremiumError(400, "Action must be 'revoke' or 'suspend'.", "VALIDATION_ERROR");
  }
  const target = await loadTarget(db, firebaseUid);
  const previous = target.limits ? premiumState(target.limits) : null;
  if (!previous?.flag) throw new PremiumError(409, "This account has no premium entitlement to revoke.", "PREMIUM_REQUIRED");
  if (previous.source === "payment") {
    // An entitlement change is not a refund or a payment cancellation.
    throw new PremiumError(409, "This entitlement came from a payment. Handle the payment record separately; the access flag cannot be represented as a refund here.", "PAYMENT_ENTITLEMENT");
  }
  const cleanReason = validateReason(reason);
  const cleanNote = validateNote(note);
  await writeLimits(db, target.uid, {
    premium: false, until: previous.until ? new Date(previous.until) : null,
    source: previous.source || "admin_grant", grantedBy: target.limits?.premium_granted_by || null
  });
  await record(db, {
    uid: target.uid, accountId: target.account?.id, action: kind,
    previousUntil: previous.until ? new Date(previous.until) : null,
    newUntil: previous.until ? new Date(previous.until) : null,
    days: null, reason: cleanReason, note: cleanNote, actor
  });
  return { firebase_uid: target.uid, action: kind, plan: "free" };
}

/** Append-only premium history for one student. */
export async function premiumHistory(db, firebaseUid, { limit = 25, offset = 0 } = {}) {
  const capped = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const rows = await db.query(
    `SELECT id, action, previous_until, new_until, duration_days, reason, note, actor_uid, actor_email, created_at
       FROM premium_admin_actions WHERE firebase_uid = $1
      ORDER BY created_at DESC, id DESC LIMIT ${capped} OFFSET ${safeOffset}`, [firebaseUid]
  );
  return rows.rows;
}

/** Every count has a definition; expired premium is never counted as active. */
export async function premiumCounts(db, { universityId = null } = {}) {
  const result = await db.query(`
    SELECT
      COUNT(*) AS total_students,
      COUNT(*) FILTER (WHERE l.premium = true AND (l.premium_until IS NULL OR l.premium_until > NOW())) AS active_premium,
      COUNT(*) FILTER (WHERE l.premium = true AND l.premium_until IS NOT NULL AND l.premium_until <= NOW()) AS expired_premium,
      COUNT(*) FILTER (WHERE l.premium = true AND (l.premium_until IS NULL OR l.premium_until > NOW()) AND l.premium_source = 'admin_grant') AS admin_granted,
      COUNT(*) FILTER (WHERE l.premium = true AND (l.premium_until IS NULL OR l.premium_until > NOW()) AND l.premium_source = 'payment') AS paid
    FROM app_users u LEFT JOIN ai_user_limits l ON l.firebase_uid = u.firebase_uid
    ${universityId ? "WHERE EXISTS (SELECT 1 FROM institution_memberships m WHERE m.user_id = u.id AND m.university_id = $1)" : ""}`,
    universityId ? [universityId] : []);
  const row = result.rows[0];
  const total = Number(row.total_students);
  const active = Number(row.active_premium);
  return {
    total_students: total,
    free_students: total - active,
    active_premium: active,
    expired_premium: Number(row.expired_premium),
    admin_granted: Number(row.admin_granted),
    paid: Number(row.paid)
  };
}
