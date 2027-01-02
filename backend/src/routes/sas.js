import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import { recordSasAudit, listSasAudit } from "../services/sas/audit.js";
import {
  InstitutionError, addInstitutionSource, bulkSetActive, createInstitution, getInstitution,
  institutionStats, listInstitutions, reviewInstitution, setInstitutionStatus, updateInstitution
} from "../services/sas/institutions.js";
import {
  PremiumError, PREMIUM_REASONS, extendPremium, grantPremium, premiumCounts,
  premiumHistory, premiumState, revokePremium
} from "../services/sas/premium.js";
import {
  RegistrationError, searchStudents, studentDetail, studentsCsv, validateLevel,
  validateOrigin, validatePhone, wipeStudentAccount
} from "../services/sas/students.js";
import { getFirebaseAuth } from "../config/firebaseAdmin.js";
import { deliverEmailTo } from "../services/ai/incidents.js";
import { validateProfileName } from "../services/studentAccounts.js";
import { overviewMetrics, registrationTrends } from "../services/sas/analytics.js";
import { toCsv } from "../services/sas/csv.js";
import { ACADEMIC_LEVELS, NIGERIA_STATES } from "../data/nigeriaStates.js";

// SAS permissions. The platform administrator is recognised by the verified
// Firebase claim admin: true (see roles table comment); database role rows
// grant institution-scoped access to institutional administrators.
const PERMISSIONS = Object.freeze([
  "sas.view", "sas.manage_institutions", "sas.view_students", "sas.manage_student_profiles",
  "sas.manage_premium", "sas.manage_institution_admins", "sas.view_analytics",
  "sas.view_audit_logs", "sas.manage_settings"
]);

async function resolveActor(db, user) {
  if (user.admin === true) {
    return { uid: user.uid, email: user.email || null, role: "super_admin", universityId: null, permissions: new Set(PERMISSIONS) };
  }
  const rows = await db.query(
    `SELECT ur.university_id, r.name AS role, p.permission_key
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       JOIN app_users u ON u.id = ur.user_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
      WHERE u.firebase_uid = $1`, [user.uid]);
  const institutionRow = rows.rows.find((row) => row.role === "institution_admin" && row.university_id);
  if (!institutionRow) {
    return { uid: user.uid, email: user.email || null, role: "student", universityId: null, permissions: new Set() };
  }
  return {
    uid: user.uid, email: user.email || null, role: "institution_admin",
    universityId: institutionRow.university_id,
    permissions: new Set(rows.rows.map((row) => row.permission_key).filter(Boolean))
  };
}

function requirePermission(actor, permission) {
  if (!actor.permissions.has(permission)) {
    const error = new Error("You do not have permission for this action.");
    error.status = 403;
    error.code = "PERMISSION_REQUIRED";
    throw error;
  }
}

/** An institution administrator is told "not found" about everyone else's students. */
async function studentInScope(db, actor, firebaseUid) {
  const detail = await studentDetail(db, firebaseUid);
  if (actor.universityId && !detail.memberships.some((m) => m.university_id === actor.universityId)) {
    throw Object.assign(new Error("Student not found."), { status: 404, code: "NOT_FOUND" });
  }
  return detail;
}

/** The directory filters, shared by the list and its export. */
const studentFilters = (req, actor) => ({
  q: String(req.query.q || ""), universityId: actor.universityId,
  level: String(req.query.level || ""), plan: String(req.query.plan || ""),
  completed: req.query.completed === "true" ? true : req.query.completed === "false" ? false : null,
  accountStatus: String(req.query.status || "")
});

function actorError(error, res) {
  const status = error.status || 500;
  if (status >= 500) {
    console.error("sas error:", error.message);
    return res.status(500).json({ error: "The server could not complete that request.", code: "INTERNAL" });
  }
  return res.status(status).json({ error: error.message, code: error.code || "VALIDATION_ERROR", ...(error.fields ? { fields: error.fields } : {}) });
}

export function createSasRouter({
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  requestGate = (_req, _res, next) => next(),
  configured = () => Boolean(process.env.DATABASE_URL),
  timezone = () => process.env.AI_TIMEZONE || "Africa/Lagos",
  firebaseAuthProvider = getFirebaseAuth,
  mailEnv = () => process.env
} = {}) {
  const router = express.Router();
  router.use(express.json({ limit: "1mb" }));

  async function withDb(req, res, permission, handler, { audit = null, status = 200 } = {}) {
    if (!configured()) return res.status(503).json({ error: "Database is not configured.", code: "DATABASE_NOT_CONFIGURED" });
    const db = poolProvider();
    let actor;
    try {
      actor = await resolveActor(db, req.user);
      requirePermission(actor, permission);
      const result = await handler(db, actor);
      if (audit) {
        await recordSasAudit(db, {
          actorUid: actor.uid, actorEmail: actor.email, actorRole: actor.role,
          action: audit.action(result), entityType: audit.entityType,
          entityId: audit.entityId ? audit.entityId(result) : null,
          reason: audit.reason ? audit.reason(result) : null,
          metadata: audit.metadata ? audit.metadata(result) : {}
        });
      }
      if (res.headersSent) return undefined;
      return result === undefined ? res.status(204).end() : res.status(status).json({ data: result });
    } catch (error) {
      return actorError(error, res);
    }
  }

  // Every request is authenticated first; authorization is checked per action.
  router.use(verifyToken, requestGate);

  // ---- Overview -------------------------------------------------------------
  router.get("/overview", (req, res) => withDb(req, res, "sas.view", async (db, actor) => {
    const [metrics, institutions, premium] = await Promise.all([
      overviewMetrics(db, { timezone: timezone(), universityId: actor.universityId }),
      institutionStats(db),
      premiumCounts(db, { universityId: actor.universityId })
    ]);
    return { ...metrics, institutions, premium, scope: actor.role === "institution_admin" ? "institution" : "platform" };
  }));

  router.get("/analytics/trends", (req, res) => withDb(req, res, "sas.view_analytics", async (db, actor) =>
    registrationTrends(db, {
      timezone: timezone(), universityId: actor.universityId,
      days: req.query.days ? Number(req.query.days) : 30
    })));

  // ---- Institutions ---------------------------------------------------------
  router.get("/institutions", (req, res) => withDb(req, res, "sas.view", async (db) =>
    listInstitutions(db, {
      q: String(req.query.q || ""), state: String(req.query.state || ""),
      ownership: String(req.query.ownership || ""), verificationStatus: String(req.query.verification_status || ""),
      active: req.query.active === "true" ? true : req.query.active === "false" ? false : null,
      limit: req.query.limit, offset: req.query.offset, sort: String(req.query.sort || "name")
    })));

  router.get("/institutions/export", (req, res) => withDb(req, res, "sas.view", async (db) => {
    const { institutions } = await listInstitutions(db, { all: true });
    const header = ["name", "common_name", "abbreviation", "type", "ownership", "state", "city", "website", "law_programme_status", "verification_status", "student_count"];
    const csv = toCsv(header, institutions.map((row) => [row.name, row.common_name, row.abbreviation, row.institution_type,
      row.ownership_type, row.state, row.city, row.website, row.law_programme_status, row.verification_status, row.student_count]));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="fire-counsel-institutions.csv"');
    return res.send(csv);
  }));

  router.get("/institutions/:id", (req, res) => withDb(req, res, "sas.view", async (db) =>
    getInstitution(db, req.params.id)));

  router.post("/institutions", (req, res) => withDb(req, res, "sas.manage_institutions", async (db, actor) =>
    createInstitution(db, req.body || {}, actor), {
    status: 201,
    audit: {
      action: (created) => "institution_created",
      entityType: "institution",
      entityId: (created) => created.id,
      metadata: (created) => ({ name: created.name, verification_status: created.verification_status })
    }
  }));

  router.patch("/institutions/:id", (req, res) => withDb(req, res, "sas.manage_institutions", async (db, actor) =>
    updateInstitution(db, req.params.id, req.body || {}, actor), {
    audit: {
      action: () => "institution_edited",
      entityType: "institution",
      entityId: () => req.params.id,
      metadata: (result) => ({ changed_fields: result.changed_fields })
    }
  }));

  router.post("/institutions/:id/review", (req, res) => withDb(req, res, "sas.manage_institutions", async (db) =>
    reviewInstitution(db, req.params.id, (req.body || {}).decision), {
    audit: {
      action: (updated) => updated.verification_status === "verified" ? "institution_approved" : "institution_rejected",
      entityType: "institution",
      entityId: () => req.params.id,
      metadata: (updated) => ({ verification_status: updated.verification_status })
    }
  }));

  router.post("/institutions/:id/status", (req, res) => withDb(req, res, "sas.manage_institutions", async (db) =>
    setInstitutionStatus(db, req.params.id, (req.body || {}).active), {
    audit: {
      action: (updated) => updated.is_active ? "institution_reactivated" : "institution_marked_inactive",
      entityType: "institution",
      entityId: () => req.params.id,
      metadata: (updated) => ({ is_active: updated.is_active })
    }
  }));

  // Bulk activate/deactivate every institution (optionally scoped to one
  // verification status). Lets a curator who has reviewed the directory open or
  // close all reviewed institutions in a single action, the "Enable all
  // universities" control in the SAS portal. Never invented or silently
  // overwritten: it only flips the existing is_active flag.
  router.post("/institutions/bulk-status", (req, res) => withDb(req, res, "sas.manage_institutions", async (db, actor) => {
    const active = (req.body || {}).active === true;
    const verificationStatus = ["verified", "pending", "rejected"].includes((req.body || {}).verification_status)
      ? (req.body || {}).verification_status : null;
    const updated = await bulkSetActive(db, active, { verificationStatus });
    await recordSasAudit(db, {
      actorUid: actor.uid, actorEmail: actor.email || null, actorRole: actor.role,
      action: "institution_bulk_status", entityType: "institution", entityId: "*",
      metadata: { active, verification_status: verificationStatus, count: updated.length }
    });
    return { data: { updated: updated.length, active, institutions: updated } };
  }));

  router.post("/institutions/:id/sources", (req, res) => withDb(req, res, "sas.manage_institutions", async (db) =>
    addInstitutionSource(db, req.params.id, req.body || {}), {
    audit: {
      action: () => "institution_source_added",
      entityType: "institution",
      entityId: () => req.params.id,
      metadata: (source) => ({ claim: source.claim, source_url: source.source_url })
    }
  }));

  // ---- Students -------------------------------------------------------------
  router.get("/students", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) =>
    searchStudents(db, { ...studentFilters(req, actor), limit: req.query.limit, offset: req.query.offset })));

  router.get("/students/export", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) => {
    const { students } = await searchStudents(db, { ...studentFilters(req, actor), all: true });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="fire-counsel-students.csv"');
    return res.send(studentsCsv(students));
  }));

  router.get("/students/:uid", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) =>
    studentInScope(db, actor, req.params.uid)));

  // The choices of the edit form. /profile/geo has the same lists, but answers
  // only while student profiles are enabled.
  router.get("/geo", (req, res) => withDb(req, res, "sas.manage_student_profiles", async () =>
    ({ states: NIGERIA_STATES, levels: ACADEMIC_LEVELS })));

  router.patch("/students/:uid", (req, res) => withDb(req, res, "sas.manage_student_profiles", async (db, actor) => {
    const body = req.body || {};
    const updates = {};
    if (body.full_name != null) updates.full_name = validateProfileName(body.full_name);
    if (body.phone_number != null) updates.phone_number = validatePhone(body.phone_number);
    if (body.state_of_origin != null || body.local_government_area != null || body.lga_request != null) {
      Object.assign(updates, validateOrigin(body));
    }
    if (body.level != null) updates.academic_level = validateLevel(body.level);
    await studentInScope(db, actor, req.params.uid);
    const sets = [];
    const values = [];
    const add = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };
    for (const column of ["full_name", "phone_number", "state_of_origin", "local_government_area", "lga_request", "academic_level"]) {
      if (updates[column] !== undefined) add(column, updates[column]);
    }
    if (sets.length) {
      values.push(req.params.uid);
      await db.query(`UPDATE app_users SET ${sets.join(", ")}, updated_at = NOW() WHERE firebase_uid = $${values.length}`, values);
    }
    if (updates.academic_level) {
      // As when the student registers: the profile and the latest institution.
      await db.query(
        `UPDATE institution_memberships SET academic_level = $1
          WHERE id = (SELECT m.id FROM institution_memberships m JOIN app_users u ON u.id = m.user_id
                       WHERE u.firebase_uid = $2 ORDER BY m.joined_at DESC LIMIT 1)`,
        [updates.academic_level, req.params.uid]);
    }
    return studentDetail(db, req.params.uid);
  }, {
    audit: {
      action: () => "student_profile_edited",
      entityType: "student",
      entityId: () => req.params.uid
    }
  }));

  // Legacy connection-metadata reset. Cloud accounts are NOT bound to a
  // browser (students sign in anywhere with Google or email/password), so this
  // only clears the last-seen metadata row. Kept for older admin workflows;
  // it is idempotent and never locks a student out.
  router.post("/students/:uid/browser-reset", (req, res) => withDb(req, res, "sas.manage_student_profiles", async (db, actor) => {
    const reason = String((req.body || {}).reason || "").trim();
    if (reason.length < 5 || reason.length > 500) {
      throw Object.assign(new Error("Write in 5 to 500 characters how you confirmed who is asking."), { status: 400, code: "VALIDATION_ERROR", fields: { reason: true } });
    }
    const { student } = await studentInScope(db, actor, req.params.uid);
    try {
      await db.query("DELETE FROM student_account_installations WHERE user_id = $1", [student.id]);
    } catch (error) {
      // Databases that predate migration 001 have no metadata table to clear.
      if (error?.code !== "42P01") throw error;
    }
    return studentDetail(db, req.params.uid);
  }, {
    audit: {
      action: () => "student_browser_reset",
      entityType: "student",
      entityId: () => req.params.uid,
      reason: () => req.body.reason.trim()
    }
  }));

  // Send a Firebase password-reset email to a student who lost their password.
  // Only password accounts can use it: a Google-only student signs in with
  // Google (and can add a password from their account security page).
  router.post("/students/:uid/password-reset", (req, res) => withDb(req, res, "sas.manage_student_profiles", async (db, actor) => {
    const reason = String((req.body || {}).reason || "").trim();
    if (reason.length < 5 || reason.length > 500) {
      throw Object.assign(new Error("Write in 5 to 500 characters how you confirmed who is asking."), { status: 400, code: "VALIDATION_ERROR", fields: { reason: true } });
    }
    const { student } = await studentInScope(db, actor, req.params.uid);
    let auth;
    try {
      auth = firebaseAuthProvider();
    } catch {
      throw Object.assign(new Error("Firebase Admin is not configured on the server, so a reset email cannot be sent yet."), { status: 503, code: "FIREBASE_ADMIN_NOT_READY" });
    }
    let record;
    try {
      record = await auth.getUser(req.params.uid);
    } catch (error) {
      if (error?.code === "auth/user-not-found") {
        throw Object.assign(new Error("This student record exists, but there is no matching Firebase account. Wipe the student so they can sign up again."), { status: 409, code: "FIREBASE_ACCOUNT_MISSING" });
      }
      throw error;
    }
    const providers = (record.providerData || []).map((provider) => provider.providerId);
    if (!providers.includes("password")) {
      throw Object.assign(new Error("This student signs in with Google only, so there is no FIRE COUNSEL password to reset. Ask them to sign in with Google; they can add a password afterwards from account security."), { status: 409, code: "GOOGLE_ONLY_ACCOUNT" });
    }
    const email = student.email || record.email;
    const link = await auth.generatePasswordResetLink(email);
    let delivered = null;
    try {
      delivered = await deliverEmailTo(mailEnv(), [email], {
        subject: "Reset your FIRE COUNSEL Ai password",
        text: `Hello,\n\nUse this link to choose a new FIRE COUNSEL Ai password for ${email}:\n${link}\n\nIf an administrator sent this for you, ask them to confirm it arrived. If you did not ask for it, ignore this email.\n\nFIRE COUNSEL Ai`,
        html: `<p>Hello,</p><p>Use this link to choose a new FIRE COUNSEL Ai password for <strong>${email}</strong>:</p><p><a href="${link}">Choose a new password</a></p><p>If an administrator sent this for you, ask them to confirm it arrived. If you did not ask for it, ignore this email.</p><p>FIRE COUNSEL Ai</p>`
      });
    } catch { delivered = null; }
    return {
      firebase_uid: req.params.uid, email, delivered: Boolean(delivered),
      // Only an authenticated administrator sees this, and only when mail
      // delivery is unavailable, so they can pass the link to the student.
      ...(delivered ? {} : { reset_link: link, note: "Email delivery is not configured, so the reset link is shown here for the administrator to pass to the student." })
    };
  }, {
    audit: {
      action: () => "student_password_reset",
      entityType: "student",
      entityId: () => req.params.uid,
      reason: () => req.body.reason.trim(),
      metadata: (result) => ({ email: result.email, delivered: result.delivered })
    }
  }));

  // Wipe a student account completely (Neon rows + Firebase Auth user) so the
  // student can start a fresh sign-up. Requires typing the student's email as
  // confirmation. Administrator accounts can never be wiped from here.
  router.delete("/students/:uid", (req, res) => withDb(req, res, "sas.manage_student_profiles", async (db, actor) => {
    const reason = String((req.body || {}).reason || "").trim();
    if (reason.length < 5 || reason.length > 500) {
      throw Object.assign(new Error("Write in 5 to 500 characters why this account must be wiped."), { status: 400, code: "VALIDATION_ERROR", fields: { reason: true } });
    }
    if (actor.uid === req.params.uid) {
      throw Object.assign(new Error("You cannot wipe your own administrator account here."), { status: 400, code: "CANNOT_DELETE_SELF" });
    }
    const { student } = await studentInScope(db, actor, req.params.uid);
    const confirmEmail = String((req.body || {}).confirm_email || "").trim().toLowerCase();
    if (!student.email || confirmEmail !== String(student.email).trim().toLowerCase()) {
      throw Object.assign(new Error("Type the student's email exactly to confirm the wipe."), { status: 400, code: "VALIDATION_ERROR", fields: { confirm_email: true } });
    }
    let auth = null;
    let firebaseRecord = null;
    try {
      auth = firebaseAuthProvider();
      firebaseRecord = await auth.getUser(req.params.uid);
    } catch (error) {
      if (error?.code === "auth/user-not-found") { auth = auth || null; firebaseRecord = null; }
      else { auth = null; firebaseRecord = null; }
    }
    if (firebaseRecord?.customClaims?.admin === true) {
      throw Object.assign(new Error("This is an administrator account and cannot be wiped as a student."), { status: 409, code: "ADMIN_ACCOUNT" });
    }
    let wiped;
    const client = db.connect ? await db.connect() : null;
    try {
      if (client) await client.query("BEGIN");
      wiped = await wipeStudentAccount(client || db, req.params.uid);
      if (client) await client.query("COMMIT");
    } catch (error) {
      if (client) { try { await client.query("ROLLBACK"); } catch { /* preserve original */ } }
      throw error;
    } finally {
      client?.release?.();
    }
    let firebaseDeleted = false;
    if (auth && firebaseRecord) {
      try {
        if (typeof auth.revokeRefreshTokens === "function") await auth.revokeRefreshTokens(req.params.uid).catch(() => {});
        await auth.deleteUser(req.params.uid);
        firebaseDeleted = true;
      } catch { firebaseDeleted = false; }
    }
    return { firebase_uid: req.params.uid, email: wiped.email, firebase_deleted: firebaseDeleted, deleted_tables: Object.keys(wiped.deleted) };
  }, {
    audit: {
      action: () => "student_deleted",
      entityType: "student",
      entityId: () => req.params.uid,
      reason: () => req.body.reason.trim(),
      metadata: (result) => ({ email: result.email, firebase_deleted: result.firebase_deleted })
    }
  }));

  // A student who registers names an institution; that alone proves nothing, so
  // the membership waits here until an administrator confirms it. Only a
  // confirmed ('active') membership opens an institution's own materials.
  router.post("/students/:uid/membership", (req, res) => withDb(req, res, "sas.manage_student_profiles", async (db, actor) => {
    const universityId = String((req.body || {}).university_id || "");
    const status = String((req.body || {}).status || "");
    if (!["active", "suspended"].includes(status)) {
      throw Object.assign(new Error("Confirm or refuse this membership."), { status: 400, code: "VALIDATION_ERROR" });
    }
    const { memberships } = await studentInScope(db, actor, req.params.uid);
    if (!memberships.some((m) => m.university_id === universityId) || (actor.universityId && actor.universityId !== universityId)) {
      throw Object.assign(new Error("That student has not registered with this institution."), { status: 404, code: "NOT_FOUND" });
    }
    await db.query(
      `UPDATE institution_memberships SET membership_status = $1
        WHERE university_id = $2 AND user_id = (SELECT id FROM app_users WHERE firebase_uid = $3)`,
      [status, universityId, req.params.uid]);
    return studentDetail(db, req.params.uid);
  }, {
    audit: {
      action: () => ((req.body || {}).status === "active" ? "membership_confirmed" : "membership_refused"),
      entityType: "student",
      entityId: () => req.params.uid,
      metadata: () => ({ university_id: req.body.university_id })
    }
  }));

  // ---- Registration monitoring ---------------------------------------------
  router.get("/registrations/requests", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) => {
    const rows = await db.query(
      `SELECT firebase_uid, full_name, email, institution_request, lga_request, state_of_origin, created_at
         FROM app_users u
        WHERE (institution_request IS NOT NULL OR lga_request IS NOT NULL)
          ${actor.universityId ? "AND EXISTS (SELECT 1 FROM institution_memberships m WHERE m.user_id = u.id AND m.university_id = $1)" : ""}
        ORDER BY created_at DESC LIMIT 100`, actor.universityId ? [actor.universityId] : []);
    return rows.rows;
  }));

  router.get("/registrations/memberships", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) => {
    const rows = await db.query(
      `SELECT u.firebase_uid, u.full_name, u.email, m.university_id, w.name AS institution_name, m.academic_level, m.joined_at
         FROM institution_memberships m
         JOIN app_users u ON u.id = m.user_id
         JOIN universities w ON w.id = m.university_id
        WHERE m.membership_status = 'pending' ${actor.universityId ? "AND m.university_id = $1" : ""}
        ORDER BY m.joined_at LIMIT 100`, actor.universityId ? [actor.universityId] : []);
    return rows.rows;
  }));

  // ---- Premium --------------------------------------------------------------
  router.get("/premium/stats", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) =>
    premiumCounts(db, { universityId: actor.universityId })));

  router.get("/premium/history", (req, res) => withDb(req, res, "sas.view_students", async (db, actor) => {
    const firebaseUid = String(req.query.firebase_uid || "");
    if (actor.universityId) await studentInScope(db, actor, firebaseUid);
    return premiumHistory(db, firebaseUid, { limit: req.query.limit, offset: req.query.offset });
  }));

  router.post("/premium/grant", (req, res) => withDb(req, res, "sas.manage_premium", async (db, actor) =>
    grantPremium(db, {
      firebaseUid: (req.body || {}).firebase_uid,
      days: (req.body || {}).duration_days,
      until: (req.body || {}).until,
      reason: (req.body || {}).reason,
      note: (req.body || {}).note,
      actor
    }), {
    audit: {
      action: () => "premium_granted",
      entityType: "premium",
      entityId: (result) => result.firebase_uid,
      metadata: (result) => ({ until: result.until, plan: result.plan })
    }
  }));

  router.post("/premium/extend", (req, res) => withDb(req, res, "sas.manage_premium", async (db, actor) =>
    extendPremium(db, {
      firebaseUid: (req.body || {}).firebase_uid,
      days: (req.body || {}).duration_days,
      until: (req.body || {}).until,
      reason: (req.body || {}).reason,
      note: (req.body || {}).note,
      actor
    }), {
    audit: {
      action: () => "premium_extended",
      entityType: "premium",
      entityId: (result) => result.firebase_uid,
      metadata: (result) => ({ previous_until: result.previous_until, until: result.until })
    }
  }));

  router.post("/premium/revoke", (req, res) => withDb(req, res, "sas.manage_premium", async (db, actor) =>
    revokePremium(db, {
      firebaseUid: (req.body || {}).firebase_uid,
      action: (req.body || {}).action,
      reason: (req.body || {}).reason,
      note: (req.body || {}).note,
      actor
    }), {
    audit: {
      action: (result) => (result.action === "suspend" ? "premium_suspended" : "premium_revoked"),
      entityType: "premium",
      entityId: (result) => result.firebase_uid
    }
  }));

  // ---- Institutional administrators ----------------------------------------
  router.get("/institution-admins", (req, res) => withDb(req, res, "sas.manage_institution_admins", async (db) => {
    const rows = await db.query(
      `SELECT ur.id, u.firebase_uid, u.full_name, u.email, ur.university_id, w.name AS institution_name,
              ur.assigned_at
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
         JOIN app_users u ON u.id = ur.user_id
         LEFT JOIN universities w ON w.id = ur.university_id
        WHERE r.name = 'institution_admin'
        ORDER BY ur.assigned_at DESC LIMIT 200`);
    return rows.rows;
  }));

  router.post("/institution-admins", (req, res) => withDb(req, res, "sas.manage_institution_admins", async (db, actor) => {
    const body = req.body || {};
    const firebaseUid = String(body.firebase_uid || "").trim();
    const universityId = String(body.university_id || "").trim();
    if (!firebaseUid || !universityId) {
      throw Object.assign(new Error("Choose a student account and an institution."), { status: 400, code: "VALIDATION_ERROR" });
    }
    const institution = (await db.query("SELECT id, name FROM universities WHERE id = $1", [universityId])).rows[0];
    if (!institution) throw Object.assign(new Error("Institution not found."), { status: 404, code: "NOT_FOUND" });
    const role = (await db.query("SELECT id FROM roles WHERE name = 'institution_admin'")).rows[0];
    if (!role) throw Object.assign(new Error("The institution_admin role is not seeded on this database."), { status: 503, code: "SCHEMA_NOT_READY" });
    const account = (await db.query("SELECT id, firebase_uid, full_name, email FROM app_users WHERE firebase_uid = $1", [firebaseUid])).rows[0];
    if (!account) throw Object.assign(new Error("No Fire Counsel Ai account matches that student."), { status: 404, code: "NOT_FOUND" });
    const existing = (await db.query(
      "SELECT id FROM user_roles WHERE user_id = $1 AND role_id = $2 AND university_id = $3",
      [account.id, role.id, universityId])).rows[0];
    if (existing) throw Object.assign(new Error("That account already administers this institution."), { status: 409, code: "ALREADY_ASSIGNED" });
    const assigned = await db.query(
      `INSERT INTO user_roles (user_id, role_id, university_id, assigned_by)
       VALUES ($1, $2, $3, (SELECT id FROM app_users WHERE firebase_uid = $4))
       RETURNING id, university_id, assigned_at`,
      [account.id, role.id, universityId, actor.uid]);
    return {
      id: assigned.rows[0].id, firebase_uid: account.firebase_uid, full_name: account.full_name,
      email: account.email, university_id: universityId, institution_name: institution.name,
      assigned_at: assigned.rows[0].assigned_at
    };
  }, {
    audit: {
      action: () => "institution_admin_added",
      entityType: "institution_admin",
      entityId: (result) => result.id,
      metadata: (result) => ({ firebase_uid: result.firebase_uid, university_id: result.university_id })
    }
  }));

  router.delete("/institution-admins/:id", (req, res) => withDb(req, res, "sas.manage_institution_admins", async (db) => {
    const removed = await db.query("DELETE FROM user_roles WHERE id = $1 RETURNING id", [req.params.id]);
    if (!removed.rows[0]) throw Object.assign(new Error("Assignment not found."), { status: 404, code: "NOT_FOUND" });
    return { removed: removed.rows[0].id };
  }, {
    audit: {
      action: () => "institution_admin_removed",
      entityType: "institution_admin",
      entityId: (result) => result.removed
    }
  }));

  // ---- Audit and settings ---------------------------------------------------
  router.get("/audit", (req, res) => withDb(req, res, "sas.view_audit_logs", async (db) =>
    listSasAudit(db, {
      actorUid: req.query.actor_uid ? String(req.query.actor_uid) : null,
      action: req.query.action ? String(req.query.action) : null,
      entityType: req.query.entity_type ? String(req.query.entity_type) : null,
      from: req.query.from ? String(req.query.from) : null,
      to: req.query.to ? String(req.query.to) : null,
      limit: req.query.limit, offset: req.query.offset
    })));

  router.get("/settings", (req, res) => withDb(req, res, "sas.view", async (db) => {
    const rows = await db.query("SELECT key, value, updated_at, updated_by FROM sas_settings");
    return Object.fromEntries(rows.rows.map((row) => [row.key, { value: row.value, updated_at: row.updated_at, updated_by: row.updated_by }]));
  }));

  router.put("/settings", (req, res) => withDb(req, res, "sas.manage_settings", async (db, actor) => {
    const body = req.body || {};
    const allowed = new Set(["registration_open", "directory_disclaimer"]);
    const applied = {};
    for (const [key, raw] of Object.entries(body)) {
      if (!allowed.has(key)) continue;
      const value = String(raw ?? "").trim();
      if (key === "registration_open" && value !== "true" && value !== "false") {
        throw Object.assign(new Error("registration_open must be 'true' or 'false'."), { status: 400, code: "VALIDATION_ERROR" });
      }
      if (key === "directory_disclaimer" && value.length > 500) {
        throw Object.assign(new Error("The disclaimer must be at most 500 characters."), { status: 400, code: "VALIDATION_ERROR" });
      }
      await db.query(
        `INSERT INTO sas_settings (key, value, updated_at, updated_by) VALUES ($1, $2, NOW(), $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
        [key, value, actor.email || actor.uid]);
      applied[key] = value;
    }
    return applied;
  }, {
    audit: {
      action: () => "sas_settings_changed",
      entityType: "settings",
      entityId: () => null,
      metadata: (applied) => applied
    }
  }));

  return router;
}

export { PERMISSIONS, PREMIUM_REASONS, premiumState, InstitutionError, PremiumError, RegistrationError };
