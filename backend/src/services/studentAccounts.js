import { createHash, randomInt } from "node:crypto";
import { isIP } from "node:net";
import { getFirebaseAuth } from "../config/firebaseAdmin.js";
import { resolveStudentAvatar } from "./studentIdentity.js";
import {
  RegistrationError, missingRegistrationFields, validateDepartment, validateFaculty,
  validateGender, validateLearningMode, validateLearningPurpose, validateLevel,
  validateMatricNumber, validateOrigin, validatePhone, validatePreferredName,
  validateProgramme, validateResidentialState, validateSession, validateUsername
} from "./sas/students.js";

export const INSTALLATION_HEADER = "X-Fire-Counsel-Installation";
// Cloud accounts are stored in Neon and authenticated by Firebase (Google or
// email/password), never by a browser marker. The legacy policy string is still
// accepted on profile creation so older clients do not break during rollout.
export const INSTALLATION_POLICY = "cloud-account-v1";
export const SUPPORTED_INSTALLATION_POLICIES = new Set(["cloud-account-v1", "browser-installation-v1"]);

/**
 * Student profiles are enabled by default in production and local setups.
 * Only an explicit false/0/no/off value turns them off (used in isolated tests).
 */
export function isStudentProfilesEnabled(env = process.env) {
  const raw = String(env?.STUDENT_PROFILES_ENABLED ?? "").trim().replace(/^["']|["']$/g, "").toLowerCase();
  if (!raw) return true;
  return !(raw === "false" || raw === "0" || raw === "no" || raw === "off");
}

export class StudentAccountError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function requireProfileSetup(configured, enabled) {
  if (!configured()) throw new StudentAccountError(503, "Neon is not configured on this server.", "DATABASE_NOT_CONFIGURED");
  if (!enabled()) throw new StudentAccountError(503, "Student profiles are disabled on this server.", "STUDENT_PROFILES_DISABLED");
}

/**
 * Optional, metadata-only hash of the browser marker sent by older clients.
 * Never required and never compared for access control: student accounts are
 * cloud-backed in Neon and authenticated solely by their Firebase credentials.
 */
export function installationHash(req) {
  const value = req.get?.(INSTALLATION_HEADER);
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null;
  // Per-user domain separation avoids using a shared installation to link users.
  return createHash("sha256").update(`${req.user.uid}\0${value}`).digest("hex");
}

export function observedAddress(req) {
  // Express derives req.ip using the explicitly configured trusted proxy list.
  // Never read an IP from JSON, a device token, or an arbitrary custom header.
  let address = req.ip || req.socket?.remoteAddress || "";
  if (address.startsWith("::ffff:") && isIP(address.slice(7)) === 4) address = address.slice(7);
  return {
    ip: isIP(address) ? address : null,
    source: isIP(address) ? (req.ips?.length ? "trusted_proxy" : "connection_peer") : "unavailable"
  };
}

export function validateProfileName(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 120 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new StudentAccountError(400, "Enter a name from 1 to 120 characters, without control characters.", "VALIDATION_ERROR");
  }
  return value.trim();
}

export async function firebaseProfileIdentity(uid, tokenUser = null) {
  const user = await getFirebaseAuth().getUser(uid);
  const providerWithEmail = Array.isArray(user.providerData) ? user.providerData.find((p) => p?.email) : null;
  const providerWithName = Array.isArray(user.providerData) ? user.providerData.find((p) => p?.displayName) : null;
  const providerWithPhoto = Array.isArray(user.providerData) ? user.providerData.find((p) => p?.photoURL) : null;
  const email = user.email || providerWithEmail?.email || tokenUser?.email || "";
  if (!user.email && email) {
    console.warn(`[firebaseProfileIdentity] Top-level user.email is empty for uid=${uid}; recovered from providerData/token. Check Firebase Auth -> Settings -> User account linking.`);
  }
  if (user.uid !== uid || user.disabled || !email) {
    throw new StudentAccountError(403, "An active Firebase account with an email address is required.", "EMAIL_ACCOUNT_REQUIRED");
  }
  return {
    uid: user.uid,
    email,
    name: user.displayName || providerWithName?.displayName || tokenUser?.name || "",
    emailVerified: user.emailVerified === true || tokenUser?.emailVerified === true,
    photoUrl: user.photoURL || providerWithPhoto?.photoURL || tokenUser?.picture || null
  };
}

export function safeGooglePhoto(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && url.hostname.endsWith(".googleusercontent.com")) return url.href;
  } catch { /* initials are used instead */ }
  return null;
}

function assertActive(account) {
  if (account.account_status !== "active") throw new StudentAccountError(403, "This student account is not active. Signing in cannot reactivate it.", "STUDENT_ACCOUNT_DISABLED");
}

/** Legacy export name kept for callers; no browser binding is enforced. */
export const readStudentAccount = readBoundStudent;

export async function readBoundStudent(db, uid, _hash = null) {
  const result = await db.query(
    `SELECT account.id, account.firebase_uid, account.email, account.full_name, account.account_status,
            binding.installation_hash, binding.bound_at, binding.last_seen_at,
            host(binding.last_observed_ip) AS observed_ip, binding.ip_source
     FROM app_users account
     LEFT JOIN student_account_installations binding ON binding.user_id = account.id
     WHERE account.firebase_uid = $1`, [uid]
  );
  const account = result.rows[0];
  if (!account) throw new StudentAccountError(404, "Create your student profile first.", "PROFILE_NOT_CREATED");
  assertActive(account);
  return account;
}

/**
 * The registration columns added by migration 019. On a schema without them
 * (older test fixtures) this degrades to an empty record so profile reads keep
 * working; only the explicit registration endpoint requires the new columns.
 */
export async function readRegistrationFields(db, accountId) {
  try {
    const rows = await db.query(
      `SELECT username, normalised_username, phone_number, state_of_origin,
              local_government_area, lga_request, institution_request, academic_level,
              preferred_name, gender, faculty, department, programme, academic_session,
              matric_number, state_of_residence, learning_purpose, preferred_learning_mode,
              terms_consent_at, fire_counsel_student_id,
              profile_completed, profile_completed_at
         FROM app_users WHERE id = $1`, [accountId]);
    return rows.rows[0] || {};
  } catch (error) {
    if (["42P01", "42703"].includes(error?.code)) return {};
    throw error;
  }
}

export function profileResponse(account, identity) {
  // Explicit projection: never expose the installation hash, roles, passwords,
  // another user's profile, or any student study data.
  return {
    id: account.id,
    full_name: account.full_name,
    email: identity.email,
    email_verified: identity.emailVerified === true,
    // A photo the student uploaded in Fire Counsel always wins; the Google
    // account photo is only the fallback. This response used to return the
    // Google photo alone, so an avatar saved through /api/v1/student/photo was
    // stored and then never shown on the student profile.
    photo_url: resolveStudentAvatar({ storedAvatar: account.avatar_url, googlePhoto: identity.photoUrl }),
    installation: {
      policy: INSTALLATION_POLICY, registered: true, bound_at: account.bound_at,
      last_seen_at: account.last_seen_at, observed_ip: account.observed_ip || null,
      ip_source: account.ip_source
    },
    account_storage: "neon"
  };
}

export async function writeStudentProfile(pool, { user, identity, hash, name, address, create = false }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let inserted = false;
    if (create) {
      const seed = name || String(identity.name || identity.email.split("@")[0]).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Student";
      const result = await client.query(
        `INSERT INTO app_users (firebase_uid, email, full_name, account_status)
         VALUES ($1, $2, $3, 'active') ON CONFLICT (firebase_uid) DO NOTHING RETURNING id`,
        [user.uid, identity.email, seed]
      );
      inserted = result.rows.length > 0;
    }
    // Serializes first creation and all profile edits for this UID. No last-write wins.
    const locked = await client.query("SELECT id, account_status FROM app_users WHERE firebase_uid = $1 FOR UPDATE", [user.uid]);
    const row = locked.rows[0];
    if (!row) throw new StudentAccountError(404, "Create your student profile first.", "PROFILE_NOT_CREATED");
    assertActive(row);
    const existing = await client.query("SELECT user_id FROM student_account_installations WHERE user_id = $1", [row.id]);
    const hadMetadata = existing.rows.length > 0;
    if (!hadMetadata && !create) throw new StudentAccountError(404, "Create your student profile first.", "PROFILE_NOT_CREATED");
    // Email is obtained from Firebase Admin, never from the profile request body
    // or an old ID-token email. Existing edited names survive future logins.
    await client.query(
      `UPDATE app_users SET email = $2, full_name = COALESCE($3::text, full_name), updated_at = NOW()
       WHERE id = $1`, [row.id, identity.email, name || null]
    );
    // Last-seen connection metadata only. No browser hash is required, and a
    // different browser never blocks access to the cloud account. A savepoint
    // keeps a pre-035 database (old policy CHECK, or no metadata table) from
    // aborting the profile write itself.
    await client.query("SAVEPOINT installation_metadata");
    try {
      await client.query(
        `INSERT INTO student_account_installations (user_id, installation_hash, policy_version, last_seen_at, last_observed_ip, ip_source)
         VALUES ($1, $2, $3, NOW(), $4::inet, $5)
         ON CONFLICT (user_id) DO UPDATE SET
           installation_hash = COALESCE(EXCLUDED.installation_hash, student_account_installations.installation_hash),
           policy_version = $3,
           last_seen_at = NOW(),
           last_observed_ip = EXCLUDED.last_observed_ip,
           ip_source = EXCLUDED.ip_source`,
        [row.id, hash, INSTALLATION_POLICY, address.ip, address.source]
      );
      await client.query("RELEASE SAVEPOINT installation_metadata");
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT installation_metadata");
      if (!["42P01", "42703", "23514"].includes(error?.code)) throw error;
      try {
        await client.query(
          `INSERT INTO student_account_installations (user_id, installation_hash, last_seen_at, last_observed_ip, ip_source)
           VALUES ($1, $2, NOW(), $3::inet, $4)
           ON CONFLICT (user_id) DO UPDATE SET
             installation_hash = COALESCE(EXCLUDED.installation_hash, student_account_installations.installation_hash),
             last_seen_at = NOW(),
             last_observed_ip = EXCLUDED.last_observed_ip,
             ip_source = EXCLUDED.ip_source`,
          [row.id, hash, address.ip, address.source]
        );
      } catch (fallbackError) {
        await client.query("ROLLBACK TO SAVEPOINT installation_metadata");
        if (!["42P01", "42703", "23514"].includes(fallbackError?.code)) throw fallbackError;
      }
      await client.query("RELEASE SAVEPOINT installation_metadata");
    }
    const account = await readBoundStudent(client, user.uid);
    await client.query("COMMIT");
    return { account, created: inserted || !hadMetadata };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The registration block of a profile response: what the six required fields
 * hold and what is still missing. Computed from the account and its latest
 * institution membership; never trusts a frontend claim of completion.
 */
export function registrationState(account, memberships = []) {
  const membership = memberships[0] || null;
  const missing = missingRegistrationFields({ account, membership });
  return {
    completed: account.profile_completed === true && missing.length === 0,
    missing,
    username: account.username || null,
    phone_number: account.phone_number || null,
    state_of_origin: account.state_of_origin || null,
    local_government_area: account.local_government_area || null,
    lga_request: account.lga_request || null,
    institution_id: membership?.university_id || null,
    institution_name: membership?.institution_name || null,
    institution_request: account.institution_request || null,
    level: membership?.academic_level || account.academic_level || null,
    preferred_name: account.preferred_name || null,
    gender: account.gender || null,
    faculty: account.faculty || null,
    department: account.department || null,
    programme: account.programme || null,
    academic_session: account.academic_session || null,
    matric_number: account.matric_number || null,
    state_of_residence: account.state_of_residence || null,
    learning_purpose: account.learning_purpose || null,
    preferred_learning_mode: account.preferred_learning_mode || null,
    terms_accepted: account.terms_consent_at != null,
    fire_counsel_student_id: account.fire_counsel_student_id || null
  };
}

/**
 * Save the six registration fields for the signed-in student. One transaction:
 * profile fields plus the institution membership (the academic level lives on
 * the membership). The student can never claim another record, everything is
 * keyed by their verified Firebase UID, and a taken username is refused.
 */
const STUDENT_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** FC-<year>-<8 characters>; the partial unique index refuses a collision. */
function newStudentId() {
  let token = "";
  for (let index = 0; index < 8; index += 1) token += STUDENT_ID_ALPHABET[randomInt(STUDENT_ID_ALPHABET.length)];
  return `FC-${new Date().getUTCFullYear()}-${token}`;
}

async function issueStudentId(client, accountId) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const studentId = newStudentId();
    try {
      await client.query(
        "UPDATE app_users SET fire_counsel_student_id = $2 WHERE id = $1 AND fire_counsel_student_id IS NULL",
        [accountId, studentId]);
      return studentId;
    } catch (error) {
      if (error?.code !== "23505" || attempt === 2) throw error;
    }
  }
  throw new Error("student id issuance failed");
}

export async function applyRegistration(pool, { uid, input }) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query(
      "SELECT id, account_status, firebase_uid FROM app_users WHERE firebase_uid = $1 FOR UPDATE", [uid]);
    const row = locked.rows[0];
    if (!row) throw new StudentAccountError(404, "Create your student profile first.", "PROFILE_NOT_CREATED");
    assertActive(row);

    const values = [];
    const sets = [];
    const add = (column, value) => { values.push(value); sets.push(`${column} = $${values.length}`); };

    if (input.username !== undefined && input.username !== null) {
      const { username, normalised_username } = validateUsername(input.username);
      const taken = await client.query(
        "SELECT id FROM app_users WHERE normalised_username = $1 AND id <> $2", [normalised_username, row.id]);
      if (taken.rows[0]) throw new RegistrationError(409, "That username is already taken.", "USERNAME_TAKEN", { username: true });
      add("username", username);
      add("normalised_username", normalised_username);
    }
    if (input.phone_number !== undefined && input.phone_number !== null) add("phone_number", validatePhone(input.phone_number));
    if (Object.hasOwn(input, "full_name")) add("full_name", validateProfileName(input.full_name));
    if (Object.hasOwn(input, "preferred_name")) add("preferred_name", validatePreferredName(input.preferred_name));
    if (Object.hasOwn(input, "gender")) add("gender", validateGender(input.gender));
    if (Object.hasOwn(input, "faculty")) add("faculty", validateFaculty(input.faculty));
    if (Object.hasOwn(input, "department")) add("department", validateDepartment(input.department));
    if (Object.hasOwn(input, "programme")) add("programme", validateProgramme(input.programme));
    if (Object.hasOwn(input, "academic_session")) add("academic_session", validateSession(input.academic_session));
    if (Object.hasOwn(input, "matric_number")) add("matric_number", validateMatricNumber(input.matric_number));
    if (Object.hasOwn(input, "state_of_residence")) add("state_of_residence", validateResidentialState(input.state_of_residence));
    if (Object.hasOwn(input, "learning_purpose")) add("learning_purpose", validateLearningPurpose(input.learning_purpose));
    if (Object.hasOwn(input, "preferred_learning_mode")) add("preferred_learning_mode", validateLearningMode(input.preferred_learning_mode));
    if (Object.hasOwn(input, "terms_accepted")) {
      if (input.terms_accepted !== true) {
        throw new RegistrationError(400, "Accept the terms of service and privacy policy to complete registration.", "VALIDATION_ERROR", { terms_accepted: true });
      }
      values.push(new Date());
      sets.push(`terms_consent_at = $${values.length}`);
    }
    if (input.state_of_origin !== undefined || input.local_government_area !== undefined || input.lga_request !== undefined) {
      const origin = validateOrigin(input);
      add("state_of_origin", origin.state_of_origin);
      add("local_government_area", origin.local_government_area);
      add("lga_request", origin.lga_request);
    }
    if (input.institution_request !== undefined) {
      const request = String(input.institution_request ?? "").trim().slice(0, 200);
      add("institution_request", request || null);
    }

    if (input.level !== undefined && input.level !== null) {
      // The requested level is kept on the profile too, so a student whose
      // institution is still "not listed" has not lost it.
      add("academic_level", validateLevel(input.level));
    }
    if (input.institution_id) {
      const universityId = String(input.institution_id).trim();
      const university = await client.query("SELECT id, is_active FROM universities WHERE id = $1", [universityId]);
      if (!university.rows[0]) throw new RegistrationError(400, "Choose an institution from the directory.", "VALIDATION_ERROR", { institution: true });
      if (!university.rows[0].is_active) throw new RegistrationError(400, "That institution is not currently listed. Use 'Institution not listed?' instead.", "VALIDATION_ERROR", { institution: true });
      const level = validateLevel(input.level);
      // Naming an institution is not proof of belonging to it: the membership
      // opens that institution's materials only once an administrator confirms it.
      await client.query(
        `INSERT INTO institution_memberships (user_id, university_id, academic_level, membership_status)
         VALUES ($1, $2, $3, 'pending')
         ON CONFLICT (user_id, university_id) DO UPDATE SET academic_level = EXCLUDED.academic_level`,
        [row.id, universityId, level]);
    } else if (input.level !== undefined && input.level !== null) {
      // A level without an institution still records on the latest membership.
      const level = validateLevel(input.level);
      await client.query(
        `UPDATE institution_memberships SET academic_level = $1
          WHERE user_id = $2 AND id = (SELECT id FROM institution_memberships WHERE user_id = $2 ORDER BY joined_at DESC LIMIT 1)`,
        [level, row.id]);
    }

    if (sets.length) {
      values.push(row.id);
      await client.query(
        `UPDATE app_users SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${values.length}`, values);
    }

    const membershipRows = await client.query(
      `SELECT m.university_id, m.academic_level, w.name AS institution_name
         FROM institution_memberships m JOIN universities w ON w.id = m.university_id
        WHERE m.user_id = $1 ORDER BY m.joined_at DESC`, [row.id]);
    const fresh = (await client.query(
      `SELECT id, firebase_uid, email, full_name, account_status, username, normalised_username, phone_number,
              state_of_origin, local_government_area, lga_request, institution_request, academic_level,
              preferred_name, gender, faculty, department, programme, academic_session, matric_number,
              state_of_residence, learning_purpose, preferred_learning_mode, terms_consent_at,
              fire_counsel_student_id, profile_completed, profile_completed_at
         FROM app_users WHERE id = $1`, [row.id])).rows[0];
    const missing = missingRegistrationFields({ account: fresh, membership: membershipRows.rows[0] || null });
    if (missing.length === 0) {
      // Issued exactly once, inside the same transaction as completion. A
      // duplicate submission re-runs this transaction and keeps the same ID.
      if (!fresh.fire_counsel_student_id) {
        fresh.fire_counsel_student_id = await issueStudentId(client, row.id);
      }
      await client.query(
        "UPDATE app_users SET profile_completed = true, profile_completed_at = COALESCE(profile_completed_at, NOW()) WHERE id = $1", [row.id]);
      fresh.profile_completed = true;
      fresh.profile_completed_at = fresh.profile_completed_at || new Date().toISOString();
    }

    // Sync confirmed profile facts into the same Neon database's unified AI
    // learner memory and Fire Counsel Social profile row when those tables exist.
    await syncRegisteredProfileToUnifiedNeon(client, fresh, membershipRows.rows[0] || null);

    await client.query("COMMIT");
    return { account: fresh, memberships: membershipRows.rows };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    if (error?.code === "23505" && error?.constraint === "app_users_normalised_username_key") {
      throw new RegistrationError(409, "That username is already taken.", "USERNAME_TAKEN", { username: true });
    }
    throw error;
  } finally {
    client.release();
  }
}

async function syncRegisteredProfileToUnifiedNeon(client, account, membership) {
  const uid = account?.firebase_uid;
  if (!uid) return;
  const displayName = (account.preferred_name || account.full_name || "").trim();
  // The registration form is the student typing their own name: from now on the
  // Fire Counsel profile, not the Google account, is their identity everywhere.
  await client.query("SAVEPOINT sp_fc_name_source");
  try {
    await client.query(
      `UPDATE app_users
          SET workspace_profile = jsonb_set(COALESCE(NULLIF(workspace_profile, 'null'::jsonb), '{}'::jsonb), '{nameSource}', '"student"'::jsonb)
        WHERE id = $1`,
      [account.id]
    );
    await client.query("RELEASE SAVEPOINT sp_fc_name_source");
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT sp_fc_name_source").catch(() => {});
    if (!["42P01", "42703"].includes(error?.code)) throw error;
  }
  const institutionName = (membership?.institution_name || account.institution_request || "").trim();
  const academicLevel = (membership?.academic_level || account.academic_level || "").trim();
  const memoryEntries = [
    ["preferred_name", account.preferred_name || account.full_name],
    ["level", academicLevel],
    ["school", institutionName],
    ["goal", account.learning_purpose ? account.learning_purpose.replace(/_/g, " ") : ""],
    ["learning_style", account.preferred_learning_mode ? account.preferred_learning_mode.replace(/_/g, " ") : ""]
  ].filter(([, val]) => typeof val === "string" && val.trim().length > 0);

  if (memoryEntries.length) {
    await client.query("SAVEPOINT sp_fc_learner_memory");
    try {
      for (const [key, value] of memoryEntries) {
        await client.query(
          `INSERT INTO ai_learner_memory (firebase_uid, key, value, source, confidence, times_seen, updated_at)
           VALUES ($1, $2, $3, 'profile', 1.0, 1, NOW())
           ON CONFLICT (firebase_uid, key) DO UPDATE SET
             value = EXCLUDED.value, source = 'profile', confidence = 1.0, updated_at = NOW()`,
          [uid, key, value.trim().slice(0, 400)]
        );
      }
      await client.query("RELEASE SAVEPOINT sp_fc_learner_memory");
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT sp_fc_learner_memory").catch(() => {});
      if (!["42P01", "42703", "23514"].includes(error?.code)) throw error;
    }
  }

  if (displayName) {
    await client.query("SAVEPOINT sp_fc_social_profile");
    try {
      const safeUsername = String(account.username || displayName)
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 28) || `student_${uid.slice(0, 6)}`;
      await client.query(
        `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, institution, academic_level, role)
         VALUES ($1, $2, $3, $4, $5, 'student')
         ON CONFLICT (firebase_uid) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           institution = CASE WHEN EXCLUDED.institution <> '' THEN EXCLUDED.institution ELSE fc_social.profiles.institution END,
           academic_level = CASE WHEN EXCLUDED.academic_level <> '' THEN EXCLUDED.academic_level ELSE fc_social.profiles.academic_level END,
           updated_at = NOW()`,
        [uid, safeUsername, displayName.slice(0, 120), institutionName.slice(0, 160), academicLevel.slice(0, 60)]
      );
      await client.query("RELEASE SAVEPOINT sp_fc_social_profile");
    } catch (error) {
      await client.query("ROLLBACK TO SAVEPOINT sp_fc_social_profile").catch(() => {});
      if (!["42P01", "42703", "3F000", "23505"].includes(error?.code)) throw error;
    }
  }
}

export function studentAccountError(res, error) {
  if (error instanceof RegistrationError) return res.status(error.status).json({ error: error.message, code: error.code, ...(error.fields ? { fields: error.fields } : {}) });
  if (error instanceof StudentAccountError) return res.status(error.status).json({ error: error.message, code: error.code });
  if (error?.code === "23505") return res.status(409).json({ error: "This Firebase identity conflicts with an existing profile. No accounts were linked or transferred.", code: "PROFILE_IDENTITY_CONFLICT" });
  if (["42P01", "42703"].includes(error?.code)) return res.status(503).json({ error: "The reviewed student-profile schema migration is not ready on this server.", code: "PROFILE_SCHEMA_NOT_READY" });
  console.error("Student profile service unavailable:", error?.code || error?.name || "unknown");
  return res.status(503).json({ error: "Student profiles are temporarily unavailable. Please try again shortly.", code: "PROFILE_UNAVAILABLE" });
}
