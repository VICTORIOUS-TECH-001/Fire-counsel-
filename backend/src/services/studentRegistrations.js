// Student registrations as the administrator sees them. The registration a
// student completes at /complete-profile is stored in Neon on their own
// app_users row (plus their institution membership); this service reads those
// rows back for the Admin Studio. It never writes, never exposes an
// installation hash, and reuses the same completion rules the student-facing
// API uses, so "complete" means exactly the same thing on both sides.
import { missingRegistrationFields } from "./sas/students.js";
import { toCsv } from "./sas/csv.js";

const COLUMNS = `u.id, u.firebase_uid, u.email, u.full_name, u.username, u.phone_number,
       u.preferred_name, u.gender, u.state_of_origin, u.local_government_area, u.lga_request,
       u.institution_request, u.faculty, u.department, u.programme, u.academic_level,
       u.academic_session, u.matric_number, u.state_of_residence, u.learning_purpose,
       u.preferred_learning_mode, u.terms_consent_at, u.fire_counsel_student_id,
       u.profile_completed, u.profile_completed_at, u.account_status, u.created_at, u.updated_at`;

const FROM = `FROM app_users u
  LEFT JOIN LATERAL (
    SELECT m.university_id, m.academic_level
      FROM institution_memberships m
     WHERE m.user_id = u.id
     ORDER BY m.joined_at DESC
     LIMIT 1
  ) m ON true
  LEFT JOIN universities w ON w.id = m.university_id`;

/** The same completion rule the student's own profile response uses. */
function present(row) {
  const membership = row.university_id ? { university_id: row.university_id, academic_level: row.membership_level } : null;
  const account = { ...row, academic_level: row.academic_level };
  const missing = missingRegistrationFields({ account, membership });
  return {
    id: row.id,
    firebase_uid: row.firebase_uid,
    full_name: row.full_name,
    preferred_name: row.preferred_name,
    email: row.email,
    username: row.username,
    phone_number: row.phone_number,
    gender: row.gender,
    institution_id: row.university_id || null,
    institution_name: row.institution_name || null,
    institution_request: row.institution_request,
    faculty: row.faculty,
    department: row.department,
    programme: row.programme,
    level: row.membership_level || row.academic_level || null,
    academic_session: row.academic_session,
    matric_number: row.matric_number,
    state_of_origin: row.state_of_origin,
    local_government_area: row.local_government_area,
    lga_request: row.lga_request,
    state_of_residence: row.state_of_residence,
    learning_purpose: row.learning_purpose,
    preferred_learning_mode: row.preferred_learning_mode,
    terms_accepted: row.terms_consent_at != null,
    fire_counsel_student_id: row.fire_counsel_student_id,
    account_status: row.account_status,
    completed: row.profile_completed === true && missing.length === 0,
    completed_at: row.profile_completed_at,
    missing,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function filters({ q = "", status = "all" } = {}) {
  const where = [];
  const values = [];
  if (q) {
    values.push(`%${q}%`);
    const like = `$${values.length}`;
    where.push(`(u.full_name ILIKE ${like} OR u.email ILIKE ${like} OR u.username ILIKE ${like}
      OR u.fire_counsel_student_id ILIKE ${like} OR u.phone_number ILIKE ${like})`);
  }
  // "complete" is decided by the same columns the student's form fills in.
  const complete = `(u.profile_completed = true AND u.phone_number IS NOT NULL AND u.state_of_origin IS NOT NULL
    AND (u.local_government_area IS NOT NULL OR u.lga_request IS NOT NULL)
    AND (m.university_id IS NOT NULL OR u.institution_request IS NOT NULL)
    AND u.faculty IS NOT NULL AND u.department IS NOT NULL AND u.programme IS NOT NULL
    AND COALESCE(m.academic_level, u.academic_level) IS NOT NULL AND u.academic_session IS NOT NULL
    AND u.learning_purpose IS NOT NULL AND u.preferred_learning_mode IS NOT NULL AND u.terms_consent_at IS NOT NULL)`;
  if (status === "complete") where.push(complete);
  if (status === "incomplete") where.push(`NOT ${complete}`);
  return { clause: where.length ? `WHERE ${where.join(" AND ")}` : "", values };
}

export const REGISTRATION_FILTERS = ["all", "complete", "incomplete"];

/** One page of student registrations, newest change first, plus the totals. */
export async function listRegistrations(db, { q = "", status = "all", limit = 25, offset = 0 } = {}) {
  const { clause, values } = filters({ q, status });
  const size = Math.min(Math.max(Number.parseInt(limit, 10) || 25, 1), 200);
  const start = Math.max(Number.parseInt(offset, 10) || 0, 0);
  const rows = await db.query(
    `SELECT ${COLUMNS}, m.university_id, m.academic_level AS membership_level, w.name AS institution_name
     ${FROM} ${clause}
     ORDER BY COALESCE(u.profile_completed_at, u.updated_at, u.created_at) DESC, u.full_name
     LIMIT ${size} OFFSET ${start}`, values);
  const counted = await db.query(`SELECT COUNT(*)::int AS total ${FROM} ${clause}`, values);
  const summary = await registrationSummary(db);
  return { students: rows.rows.map(present), total: counted.rows[0]?.total || 0, limit: size, offset: start, summary };
}

/** Totals for the administrator's overview cards. */
export async function registrationSummary(db) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE u.fire_counsel_student_id IS NOT NULL)::int AS with_student_id,
            COUNT(*) FILTER (WHERE u.profile_completed = true)::int AS marked_complete,
            COUNT(*) FILTER (WHERE u.profile_completed = true AND u.phone_number IS NOT NULL AND u.state_of_origin IS NOT NULL
              AND (u.local_government_area IS NOT NULL OR u.lga_request IS NOT NULL)
              AND (m.university_id IS NOT NULL OR u.institution_request IS NOT NULL)
              AND u.faculty IS NOT NULL AND u.department IS NOT NULL AND u.programme IS NOT NULL
              AND COALESCE(m.academic_level, u.academic_level) IS NOT NULL AND u.academic_session IS NOT NULL
              AND u.learning_purpose IS NOT NULL AND u.preferred_learning_mode IS NOT NULL AND u.terms_consent_at IS NOT NULL)::int AS completed,
            COUNT(*) FILTER (WHERE u.created_at > NOW() - INTERVAL '7 days')::int AS joined_last_7_days,
            COUNT(*) FILTER (WHERE u.profile_completed_at > NOW() - INTERVAL '7 days')::int AS completed_last_7_days
     ${FROM}`);
  const row = rows[0] || {};
  const total = row.total || 0;
  const completed = row.completed || 0;
  return {
    total,
    completed,
    incomplete: Math.max(0, total - completed),
    with_student_id: row.with_student_id || 0,
    joined_last_7_days: row.joined_last_7_days || 0,
    completed_last_7_days: row.completed_last_7_days || 0
  };
}

const CSV_HEADER = ["Student ID", "Full name", "Preferred name", "Email", "Username", "Phone number", "Gender",
  "Institution", "Requested institution", "Faculty", "Department", "Programme", "Level", "Academic session",
  "Matriculation number", "State of origin", "Local government area", "Requested LGA", "State of residence",
  "Purpose", "Learning mode", "Terms accepted", "Registration complete", "Missing fields", "Completed at", "Account created"];

/** Every matching registration as one CSV file, with formula-safe cells. */
export async function registrationsCsv(db, options = {}) {
  const students = [];
  // Page through the whole matching set; the directory is a student body, not
  // an unbounded table, and each page is capped by listRegistrations itself.
  for (let offset = 0; offset < 5000; offset += 200) {
    const page = await listRegistrations(db, { ...options, limit: 200, offset });
    students.push(...page.students);
    if (page.students.length < 200 || students.length >= page.total) break;
  }
  const rows = students.map(student => [
    student.fire_counsel_student_id, student.full_name, student.preferred_name, student.email, student.username,
    student.phone_number, student.gender, student.institution_name, student.institution_request, student.faculty,
    student.department, student.programme, student.level, student.academic_session, student.matric_number,
    student.state_of_origin, student.local_government_area, student.lga_request, student.state_of_residence,
    student.learning_purpose, student.preferred_learning_mode, student.terms_accepted ? "yes" : "no",
    student.completed ? "yes" : "no", student.missing.join(" "), student.completed_at, student.created_at
  ]);
  return toCsv(CSV_HEADER, rows);
}
