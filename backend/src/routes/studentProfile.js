import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import {
  applyRegistration, firebaseProfileIdentity, installationHash, isStudentProfilesEnabled, observedAddress, profileResponse,
  readBoundStudent, readRegistrationFields, registrationState, requireProfileSetup, safeGooglePhoto, studentAccountError,
  StudentAccountError, validateProfileName, writeStudentProfile, SUPPORTED_INSTALLATION_POLICIES
} from "../services/studentAccounts.js";
import { ensureUnifiedUser } from "../services/unifiedUsers.js";
import { recordSasAudit } from "../services/sas/audit.js";
import { premiumState } from "../services/sas/premium.js";
import { ACADEMIC_LEVELS, NIGERIA_STATES } from "../data/nigeriaStates.js";

const REGISTRATION_KEYS = new Set([
  "username", "phone_number", "state_of_origin", "local_government_area",
  "lga_request", "institution_id", "institution_request", "level",
  "full_name", "preferred_name", "gender", "faculty", "department", "programme",
  "academic_session", "matric_number", "state_of_residence", "learning_purpose",
  "preferred_learning_mode", "terms_accepted"
]);

function profileInput(body, create) {
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(key => key !== "full_name" && !(create && key === "installation_policy"))) {
    throw new StudentAccountError(400, "Only full_name can be edited here. Email and passwords are managed by Firebase; IP and identity are server-controlled.", "VALIDATION_ERROR");
  }
  if (create && Object.hasOwn(body, "installation_policy") && !SUPPORTED_INSTALLATION_POLICIES.has(body.installation_policy)) {
    throw new StudentAccountError(400, "Unsupported account storage policy.", "INSTALLATION_POLICY_REQUIRED");
  }
  if (!create && !Object.hasOwn(body, "full_name")) throw new StudentAccountError(400, "Provide full_name to update your profile.", "VALIDATION_ERROR");
  return Object.hasOwn(body, "full_name") ? validateProfileName(body.full_name) : undefined;
}

export function createStudentProfileRouter({
  poolProvider = getPool, verifyToken = verifyFirebaseToken,
  identityProvider = firebaseProfileIdentity,
  configured = () => Boolean(process.env.DATABASE_URL),
  enabled = () => isStudentProfilesEnabled()
} = {}) {
  async function verifiedIdentity(uid, tokenUser = null) {
    const identity = await identityProvider(uid, tokenUser);
    if (identity?.uid !== uid || typeof identity.email !== "string" || !identity.email || identity.email.length > 254) {
      throw new StudentAccountError(403, "A matching, email-backed Firebase account is required.", "EMAIL_ACCOUNT_REQUIRED");
    }
    return identity;
  }
  // avatar_url was added later than the base app_users schema; older/fixture
  // schemas simply fall back to the Google photo instead of failing the read.
  // readBoundStudent deliberately does not select it (shared by legacy routes).
  async function attachStoredAvatar(db, uid, account) {
    if (!account) return account;
    try {
      const avatar = await db.query("SELECT avatar_url FROM app_users WHERE firebase_uid = $1", [uid]);
      if (avatar.rows[0]) account.avatar_url = avatar.rows[0].avatar_url;
    } catch (error) {
      if (!["42P01", "42703"].includes(error?.code)) throw error;
    }
    return account;
  }
  const router = express.Router();
  router.use(verifyToken);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    try { requireProfileSetup(configured, enabled); next(); }
    catch (error) { studentAccountError(res, error); }
  });

  router.get("/", async (req, res) => {
    try {
      const db = poolProvider();
      const account = await readBoundStudent(db, req.user.uid, installationHash(req));
      const identity = await verifiedIdentity(req.user.uid, req.user);
      await attachStoredAvatar(db, req.user.uid, account);
      // The registration block is additive; on a schema without the
      // institution tables it degrades to "everything is missing".
      let memberships = [];
      try {
        const rows = await db.query(
          `SELECT m.university_id, m.academic_level, w.name AS institution_name
             FROM institution_memberships m JOIN universities w ON w.id = m.university_id
            WHERE m.user_id = $1 ORDER BY m.joined_at DESC`, [account.id]);
        memberships = rows.rows;
      } catch (error) {
        if (!["42P01", "42703"].includes(error?.code)) throw error;
      }
      const registrationFields = await readRegistrationFields(db, account.id);
      let planRow = null;
      try {
        const limits = await db.query("SELECT premium, premium_until, premium_source FROM ai_user_limits WHERE firebase_uid = $1", [req.user.uid]);
        planRow = limits.rows[0] || null;
      } catch (error) {
        if (!["42P01", "42703"].includes(error?.code)) throw error;
      }
      const plan = premiumState(planRow);
      res.json({ data: {
        ...profileResponse(account, identity),
        plan: { name: plan.plan, active: plan.active, until: plan.until, source: plan.source },
        registration: registrationState({ ...account, ...registrationFields }, memberships)
      } });
    } catch (error) { studentAccountError(res, error); }
  });

  // Controlled lists for the registration form: 36 states + FCT with LGAs and
  // the academic levels the system accepts.
  router.get("/geo", (_req, res) => {
    res.json({ data: { states: NIGERIA_STATES, levels: ACADEMIC_LEVELS } });
  });

  // The searchable institution directory for students, active listings only,
  // with no private administration fields. The search runs server-side.
  router.get("/institutions", async (req, res) => {
    try {
      requireProfileSetup(configured, enabled);
      const q = String(req.query.q || "").trim().slice(0, 80);
      const db = poolProvider();
      const values = [];
      let where = "WHERE w.is_active = true";
      if (q) {
        values.push(`%${q}%`);
        where += ` AND (w.name ILIKE $1 OR w.common_name ILIKE $1 OR w.abbreviation ILIKE $1)`;
      }
      const rows = await db.query(
        `SELECT w.id, w.name, w.common_name, w.abbreviation, w.state, w.city
           FROM universities w ${where} ORDER BY w.name LIMIT 25`, values);
      res.json({ data: rows.rows });
    } catch (error) { studentAccountError(res, error); }
  });

  // The registration fields (original six plus the profile-completion block),
  // written in one transaction. Strict key check;
  // existing accounts are updated, never duplicated, and only for the verified
  // Firebase UID of the signed-in student.
  router.post("/registration", async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      if (Object.keys(body).some((key) => !REGISTRATION_KEYS.has(key))) {
        throw new StudentAccountError(400, "The registration form accepts only supported profile registration fields.", "VALIDATION_ERROR");
      }
      const hash = installationHash(req);
      const db = poolProvider();
      let registrationOpen = true;
      try {
        const setting = await db.query("SELECT value FROM sas_settings WHERE key = 'registration_open'");
        registrationOpen = setting.rows[0]?.value !== "false";
      } catch (error) {
        if (!["42P01", "42703"].includes(error?.code)) throw error;
      }
      if (!registrationOpen) {
        throw new StudentAccountError(403, "Student registration is currently paused. Contact the FIRE COUNSEL Ai administrator.", "REGISTRATION_CLOSED");
      }
      const account = await readBoundStudent(db, req.user.uid, hash);
      const result = await applyRegistration(db, { uid: req.user.uid, input: body });
      await recordSasAudit(db, {
        actorUid: req.user.uid, actorEmail: account.email || null, actorRole: "student",
        action: "student_self_registered", entityType: "student", entityId: req.user.uid,
        metadata: { fields: Object.keys(body), completed: result.account.profile_completed === true }
      });
      res.json({ data: registrationState(result.account, result.memberships) });
    } catch (error) { studentAccountError(res, error); }
  });

  for (const method of ["post", "patch"]) {
    router[method]("/", async (req, res) => {
      try {
        const name = profileInput(req.body, method === "post");
        const hash = installationHash(req);
        const identity = await verifiedIdentity(req.user.uid, req.user);
        const result = await writeStudentProfile(poolProvider(), {
          user: req.user, identity, hash, name, address: observedAddress(req), create: method === "post"
        });
        await pushUnifiedIdentity(req, identity, name);
        // writeStudentProfile's account comes from readBoundStudent, which does
        // not select avatar_url, fetch the stored photo (after the unified
        // sync above may have adopted the Google photo) so an uploaded avatar
        // is not replaced by the Google fallback in this very response.
        await attachStoredAvatar(poolProvider(), req.user.uid, result.account);
        res.status(result.created ? 201 : 200).json({ data: profileResponse(result.account, identity) });
      } catch (error) { studentAccountError(res, error); }
    });
  }

  /**
   * Keep the unified store the other surfaces read in step with this profile:
   * an edited name becomes the student's own identity (overriding Google) and is
   * pushed to Fire Counsel Social; the Google photo is adopted only while the
   * student has no photo of their own, so their face appears in socials too.
   */
  async function pushUnifiedIdentity(req, identity, name) {
    const db = poolProvider();
    try {
      const googlePhoto = safeGooglePhoto(identity.photoUrl);
      await ensureUnifiedUser(db, {
        uid: req.user.uid,
        email: identity.email,
        fullName: name || identity.name || "",
        googlePhoto,
        role: req.user.admin ? "admin" : "student",
        nameChosenByUser: Boolean(name)
      });
      // Persist the Google photo as the stored avatar only while the student
      // has none of their own. Runs after ensureUnifiedUser so a first-time
      // registration (row created by the sync above) is covered too.
      if (googlePhoto) {
        await db.query(
          "UPDATE app_users SET avatar_url = COALESCE(NULLIF(avatar_url, ''), $2) WHERE firebase_uid = $1",
          [req.user.uid, googlePhoto]
        );
      }
    } catch (error) {
      if (!["42P01", "42703", "3F000"].includes(error?.code)) {
        console.error("Unified identity sync after profile edit failed:", error?.code || error?.message);
      }
    }
  }

  return router;
}
