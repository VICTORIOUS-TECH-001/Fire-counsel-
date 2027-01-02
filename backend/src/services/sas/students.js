// Student directory and registration. The directory search is server-side with
// pagination; registration writes only the fields the student is allowed to
// provide, validated against the controlled lists, and never lets anyone claim
// another student's record. Existing accounts are never created twice: the
// Firebase identity (firebase_uid) is the trusted key.

import {
  ACADEMIC_LEVELS, RESERVED_USERNAMES, isValidLga, isValidLevel, isValidState
} from "../../data/nigeriaStates.js";
import { toCsv } from "./csv.js";

export class RegistrationError extends Error {
  constructor(status, message, code, fields = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,30}$/;

/**
 * Matches the migration-019 CHECK expression exactly:
 * upper(regexp_replace(username, '[^a-zA-Z0-9]+', ' ', 'g')), so "John.Doe",
 * "john_doe" and "JOHN-DOe" share one normalised key. Usernames are limited to
 * [a-zA-Z0-9._-]{3,30}, so this key can never gain leading or trailing spaces.
 */
export function normaliseUsername(username) {
  return String(username || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ");
}

export function validateUsername(username, { taken } = {}) {
  const clean = String(username ?? "").trim();
  if (!USERNAME_RE.test(clean)) {
    throw new RegistrationError(400, "Username must be 3-30 characters: letters, numbers, dot, dash or underscore.", "VALIDATION_ERROR", { username: true });
  }
  const normalised = normaliseUsername(clean);
  const folded = normalised.toLowerCase();
  const reservedForms = new Set([folded, folded.replace(/ /g, ""), folded.replace(/ /g, "_"), folded.replace(/ /g, "-")]);
  if ([...reservedForms].some((form) => RESERVED_USERNAMES.has(form))) {
    throw new RegistrationError(400, "That username is reserved. Choose another.", "USERNAME_RESERVED", { username: true });
  }
  if (typeof taken === "function" && taken(normalised)) {
    throw new RegistrationError(409, "That username is already taken.", "USERNAME_TAKEN", { username: true });
  }
  return { username: clean, normalised_username: normalised };
}

/** Nigerian numbers are normalised to +234…; international numbers keep their country code. */
export function validatePhone(phone) {
  const stripped = String(phone ?? "").replace(/[\s().-]/g, "");
  if (!stripped) throw new RegistrationError(400, "Phone number is required.", "VALIDATION_ERROR", { phone_number: true });
  let e164 = stripped;
  if (/^0\d{10}$/.test(stripped)) e164 = `+234${stripped.slice(1)}`;
  else if (/^234\d{10}$/.test(stripped)) e164 = `+${stripped}`;
  else if (!/^\+\d+$/.test(stripped)) e164 = `+${stripped.replace(/\D/g, "")}`;
  if (!/^\+[1-9]\d{6,14}$/.test(e164)) {
    throw new RegistrationError(400, "Enter a valid phone number, for example 0803 123 4567 or +234 803 123 4567.", "VALIDATION_ERROR", { phone_number: true });
  }
  return e164;
}

export function validateOrigin({ state_of_origin, local_government_area, lga_request }) {
  const state = String(state_of_origin ?? "").trim();
  if (!isValidState(state)) {
    throw new RegistrationError(400, "Choose your state of origin from the list.", "VALIDATION_ERROR", { state_of_origin: true });
  }
  const lga = String(local_government_area ?? "").trim();
  const request = String(lga_request ?? "").trim();
  if (lga && isValidLga(state, lga)) return { state_of_origin: state, local_government_area: lga, lga_request: null };
  if (request || lga === "Other / Not listed") {
    if (request.length > 200) throw new RegistrationError(400, "The LGA request must be at most 200 characters.", "VALIDATION_ERROR", { lga_request: true });
    return { state_of_origin: state, local_government_area: null, lga_request: request || null };
  }
  throw new RegistrationError(400, `Choose a local government area in ${state}, or "Other / Not listed".`, "VALIDATION_ERROR", { local_government_area: true });
}

export function validateLevel(level) {
  const clean = String(level ?? "").trim();
  if (!isValidLevel(clean)) {
    throw new RegistrationError(400, `Level must be one of: ${ACADEMIC_LEVELS.join(", ")}.`, "VALIDATION_ERROR", { level: true });
  }
  return clean;
}

/** One full validation pass of the six registration fields. */
export function validateRegistration(body = {}) {
  const origin = validateOrigin(body);
  return {
    level: validateLevel(body.level),
    ...origin,
    ...(body.institution_id ? { institution_id: String(body.institution_id).trim() } : {}),
    ...(body.institution_request ? { institution_request: String(body.institution_request).trim().slice(0, 200) } : {}),
    phone_number: validatePhone(body.phone_number)
  };
}

export const REGISTRATION_FIELDS = Object.freeze([
  "full_name", "phone_number", "state_of_origin", "local_government_area", "institution",
  "faculty", "department", "programme", "level", "academic_session",
  "learning_purpose", "preferred_learning_mode", "terms_consent"
]);

/** Which required fields an account is still missing. Server-computed; a frontend claim never counts. */
export function missingRegistrationFields({ account = null, membership = null } = {}) {
  const missing = [];
  if (!account) return [...REGISTRATION_FIELDS];
  if (!account.full_name) missing.push("full_name");
  if (!account.phone_number) missing.push("phone_number");
  if (!account.state_of_origin) missing.push("state_of_origin");
  if (!account.local_government_area && !account.lga_request) missing.push("local_government_area");
  if (!membership?.university_id && !account.institution_request) missing.push("institution");
  if (!account.faculty) missing.push("faculty");
  if (!account.department) missing.push("department");
  if (!account.programme) missing.push("programme");
  if (!membership?.academic_level && !account.academic_level) missing.push("level");
  if (!account.academic_session) missing.push("academic_session");
  if (!account.learning_purpose) missing.push("learning_purpose");
  if (!account.preferred_learning_mode) missing.push("preferred_learning_mode");
  if (!account.terms_consent_at) missing.push("terms_consent");
  return missing;
}

// A student whose institution is not listed has a level on the profile only.
const LEVEL = "COALESCE(m.academic_level, u.academic_level)";

const STUDENT_COLUMNS = `u.id, u.firebase_uid, u.email, u.full_name, u.username, u.normalised_username,
  u.phone_number, u.profile_photo_url, u.state_of_origin, u.local_government_area, u.lga_request,
  u.institution_request, u.account_status, u.profile_completed, u.profile_completed_at,
  u.created_at, u.updated_at, u.last_login_at`;

/** One page of the directory, or every match when `all` is set (the export). */
export async function searchStudents(db, {
  q = "", universityId = null, level = "", plan = "", completed = null,
  accountStatus = "", limit = 25, offset = 0, all = false
} = {}) {
  const where = [];
  const values = [];
  const add = (clause, value) => { values.push(value); where.push(clause.replace("$?", `$${values.length}`)); };
  if (q) {
    values.push(`%${q}%`);
    const like = `$${values.length}`;
    values.push(String(q));
    const exact = `$${values.length}`;
    where.push(`(u.full_name ILIKE ${like} OR u.email ILIKE ${like} OR u.username ILIKE ${like} OR u.firebase_uid = ${exact})`);
  }
  if (universityId) add("m.university_id = $?", universityId);
  if (level) add(`${LEVEL} = $?`, level);
  if (accountStatus) add("u.account_status = $?", accountStatus);
  if (completed === true || completed === false) add("u.profile_completed = $?", completed);
  if (plan === "premium") where.push("l.premium = true AND (l.premium_until IS NULL OR l.premium_until > NOW())");
  if (plan === "free") where.push("(l.premium IS DISTINCT FROM true OR (l.premium_until IS NOT NULL AND l.premium_until <= NOW()))");
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const capped = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const rows = await db.query(
    `SELECT ${STUDENT_COLUMNS},
            m.university_id, ${LEVEL} AS academic_level, m.membership_status,
            w.name AS institution_name, w.abbreviation AS institution_abbreviation,
            l.premium, l.premium_until, l.premium_source
       FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
       LEFT JOIN universities w ON w.id = m.university_id
       LEFT JOIN ai_user_limits l ON l.firebase_uid = u.firebase_uid
       ${whereSql}
      ORDER BY u.created_at DESC, u.id DESC ${all ? "" : `LIMIT ${capped} OFFSET ${safeOffset}`}`, values
  );
  const total = await db.query(
    `SELECT COUNT(DISTINCT u.id) AS n FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
       LEFT JOIN ai_user_limits l ON l.firebase_uid = u.firebase_uid
       ${whereSql}`, values
  );
  return { students: rows.rows, total: Number(total.rows[0].n), limit: capped, offset: safeOffset };
}

/** The browser a profile is tied to, or null. */
async function registeredBrowser(db, userId) {
  try {
    const rows = await db.query("SELECT bound_at, last_seen_at FROM student_account_installations WHERE user_id = $1", [userId]);
    return rows.rows[0] || null;
  } catch (error) {
    // Migration 001 is applied by hand, so this table can be missing.
    if (error?.code === "42P01") return null;
    throw error;
  }
}

export async function studentDetail(db, firebaseUid) {
  const rows = await db.query(
    `SELECT ${STUDENT_COLUMNS}, m.university_id, m.faculty_id, m.department_id, m.student_number,
            ${LEVEL} AS academic_level, m.membership_status, m.joined_at,
            w.name AS institution_name, w.abbreviation AS institution_abbreviation,
            l.premium, l.premium_until, l.premium_source, l.premium_granted_by
       FROM app_users u
       LEFT JOIN institution_memberships m ON m.user_id = u.id
       LEFT JOIN universities w ON w.id = m.university_id
       LEFT JOIN ai_user_limits l ON l.firebase_uid = u.firebase_uid
      WHERE u.firebase_uid = $1
      ORDER BY m.joined_at DESC LIMIT 5`, [firebaseUid]);
  const student = rows.rows[0];
  if (!student) throw new RegistrationError(404, "Student not found.", "NOT_FOUND");
  return { student, browser: await registeredBrowser(db, student.id), memberships: rows.rows.map((row) => ({
    university_id: row.university_id, institution_name: row.institution_name,
    institution_abbreviation: row.institution_abbreviation, faculty_id: row.faculty_id,
    department_id: row.department_id, student_number: row.student_number,
    academic_level: row.academic_level, membership_status: row.membership_status, joined_at: row.joined_at
  })) };
}

const quoteIdent = (name) => `"${String(name).replaceAll('"', '""')}"`;

/**
 * Wipe one student account from Neon so they can start a fresh sign-up.
 * Rows owned by the student's firebase_uid are deleted across every schema,
 * foreign keys into app_users are settled per their delete rule, and finally
 * the app_users row itself (which cascades memberships, roles and the legacy
 * connection-metadata row). SAS audit rows are kept: they record that an
 * administrator performed the wipe, never the student's content.
 * Runs on the caller's client/transaction when one is supplied.
 */
export async function wipeStudentAccount(db, firebaseUid) {
  const account = (await db.query(
    "SELECT id, email FROM app_users WHERE firebase_uid = $1", [firebaseUid]
  )).rows[0];
  if (!account) throw new RegistrationError(404, "Student not found.", "NOT_FOUND");
  const deleted = {};

  const owned = await db.query(
    `SELECT table_schema, table_name, column_name FROM information_schema.columns
      WHERE column_name = 'firebase_uid'
        AND table_schema NOT IN ('pg_catalog', 'information_schema')
        AND NOT (table_schema = 'public' AND table_name = 'app_users')`
  );
  for (const { table_schema: schema, table_name: table, column_name: column } of owned.rows) {
    try {
      const result = await db.query(
        `DELETE FROM ${quoteIdent(schema)}.${quoteIdent(table)} WHERE ${quoteIdent(column)} = $1`, [firebaseUid]
      );
      if (result.rowCount) deleted[`${schema}.${table}`] = result.rowCount;
    } catch (error) {
      if (!["42P01", "42703"].includes(error?.code)) throw error;
    }
  }

  const fks = await db.query(
    `SELECT tc.table_schema, tc.table_name, kcu.column_name, rc.delete_rule
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       JOIN information_schema.referential_constraints rc
         ON rc.constraint_name = tc.constraint_name AND rc.constraint_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY'
        AND ccu.table_schema = 'public' AND ccu.table_name = 'app_users' AND ccu.column_name = 'id'`
  );
  for (const fk of fks.rows) {
    // ON DELETE CASCADE rows disappear with the app_users row below.
    if (fk.delete_rule === "CASCADE") continue;
    const target = `${quoteIdent(fk.table_schema)}.${quoteIdent(fk.table_name)}`;
    try {
      if (fk.delete_rule === "SET NULL") {
        await db.query(`UPDATE ${target} SET ${quoteIdent(fk.column_name)} = NULL WHERE ${quoteIdent(fk.column_name)} = $1`, [account.id]);
      } else {
        const result = await db.query(`DELETE FROM ${target} WHERE ${quoteIdent(fk.column_name)} = $1`, [account.id]);
        if (result.rowCount) deleted[target] = (deleted[target] || 0) + result.rowCount;
      }
    } catch (error) {
      if (!["42P01", "42703"].includes(error?.code)) throw error;
    }
  }

  await db.query("DELETE FROM app_users WHERE id = $1", [account.id]);
  return { id: account.id, email: account.email, deleted };
}

/** CSV export of the permitted directory fields (never private identifiers beyond name/email). */
export function studentsCsv(rows) {
  const header = ["full_name", "username", "email", "institution", "level", "plan", "profile_completed", "account_status", "created_at"];
  return toCsv(header, rows.map((row) => {
    const active = row.premium === true && (!row.premium_until || new Date(row.premium_until) > new Date());
    return [row.full_name, row.username, row.email, row.institution_name || "", row.academic_level || "",
      active ? "premium" : "free", row.profile_completed ? "yes" : "no", row.account_status, row.created_at];
  }));
}

// ---- Profile-completion fields (the /complete-profile form) ----------------
// Free-text values are length-limited; enums are compared exactly. Empty input
// clears an optional field. These run for every partial save and for submit.

function hasControlChars(text) {
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

function cleanText(value, { max, label, field }) {
  const clean = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!clean) return null;
  if (clean.length > max || hasControlChars(clean)) {
    throw new RegistrationError(400, `${label} must be ${max} characters or fewer.`, "VALIDATION_ERROR", { [field]: true });
  }
  return clean;
}

export function validatePreferredName(value) {
  return cleanText(value, { max: 120, label: "Your preferred name", field: "preferred_name" });
}

export function validateGender(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  if (!["Male", "Female", "Other"].includes(clean)) {
    throw new RegistrationError(400, "Choose Male, Female or Other for gender.", "VALIDATION_ERROR", { gender: true });
  }
  return clean;
}

export function validateFaculty(value) {
  return cleanText(value, { max: 120, label: "Faculty", field: "faculty" });
}

export function validateDepartment(value) {
  return cleanText(value, { max: 160, label: "Department", field: "department" });
}

export function validateProgramme(value) {
  return cleanText(value, { max: 160, label: "Programme", field: "programme" });
}

/** Academic session in the Nigerian YYYY/YYYY form where the second year follows the first. */
export function validateSession(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  const match = /^(\d{4})\/(\d{4})$/.exec(clean);
  if (!match || Number(match[2]) !== Number(match[1]) + 1) {
    throw new RegistrationError(400, "Academic session must look like 2026/2027.", "VALIDATION_ERROR", { academic_session: true });
  }
  return clean;
}

export function validateMatricNumber(value) {
  return cleanText(value, { max: 100, label: "Matriculation number", field: "matric_number" });
}

export function validateResidentialState(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  if (!isValidState(clean)) {
    throw new RegistrationError(400, "Choose your state of residence from the list.", "VALIDATION_ERROR", { state_of_residence: true });
  }
  return clean;
}

export const LEARNING_PURPOSES = Object.freeze([
  "academic_study", "exam_preparation", "legal_research", "all"
]);

export const LEARNING_MODES = Object.freeze([
  "reading", "ai_tutoring", "audio", "practice_exams", "all"
]);

export function validateLearningPurpose(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  if (!LEARNING_PURPOSES.includes(clean)) {
    throw new RegistrationError(400, "Choose a primary purpose for using Fire Counsel.", "VALIDATION_ERROR", { learning_purpose: true });
  }
  return clean;
}

export function validateLearningMode(value) {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  if (!LEARNING_MODES.includes(clean)) {
    throw new RegistrationError(400, "Choose a preferred learning mode.", "VALIDATION_ERROR", { preferred_learning_mode: true });
  }
  return clean;
}
