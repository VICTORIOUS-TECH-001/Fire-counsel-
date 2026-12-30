// Unified Student Profile, Dashboard & Neon User Memory API.
// Single source of truth in Neon for everything about a user: Fire Counsel
// profile, learning memory, exams, flashcards, author studio, library and social.
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import {
  ALLOWED_MEMORY_KEYS,
  ensureUnifiedUser,
  readUnifiedUserBundle,
  slugifyUsername,
  upsertLearnerMemoryFact
} from "../services/unifiedUsers.js";
import { isVictoriousConfigured } from "../services/ai/victorious.js";
import { applyRegistration, registrationState, validateProfileName } from "../services/studentAccounts.js";
import {
  validateDepartment, validateFaculty, validateLevel, validatePhone, validatePreferredName
} from "../services/sas/students.js";
import { AVATAR_PATH_RE, saveStudentAvatar } from "../services/studentPhotos.js";
import { NIGERIA_STATES } from "../data/nigeriaStates.js";

const clean = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

/** A 400 the unified router's handleError turns into a readable JSON error. */
const validationError = (message, code = "VALIDATION_ERROR") => Object.assign(new Error(message), { status: 400, code });

/**
 * State + LGA pair edited from the dashboard profile card. Both must come from
 * the server's own Nigeria list; one is never stored without the other.
 */
function resolveOriginInput(body) {
  if (body.stateOfOrigin === undefined && body.localGovernmentArea === undefined) return undefined;
  const state = String(body.stateOfOrigin ?? "").trim();
  const lga = String(body.localGovernmentArea ?? "").trim();
  const entry = NIGERIA_STATES.find((s) => s.state.toLowerCase() === state.toLowerCase());
  if (!entry) throw validationError("Choose your state of origin from the Nigerian states list.");
  const matchedLga = entry.lgas.find((l) => l.toLowerCase() === lga.toLowerCase());
  if (!matchedLga) throw validationError(`Choose a local government area in ${entry.state}, or complete your registration to request one.`);
  return { state_of_origin: entry.state, local_government_area: matchedLga };
}

/**
 * Dashboard photos are either a photo this server stores and serves itself
 * (/media/avatar/<id>.jpg, written by POST /api/v1/student/photo) or a secure
 * https URL. Anything else is refused.
 */
function resolveAvatarInput(body) {
  if (body.avatarUrl === undefined) return undefined;
  const value = clean(body.avatarUrl, 600);
  if (!value) return null;
  if (AVATAR_PATH_RE.test(value)) return value;
  if (!/^https:\/\/[^\s"'<>]+$/i.test(value)) throw validationError("The profile photo must be a secure https URL.");
  return value;
}

/** The academic level the student picked, from the server's own list of levels. */
function resolveLevelInput(body) {
  const raw = body.academicLevel !== undefined ? body.academicLevel : body.level;
  if (raw === undefined || raw === null) return undefined;
  const value = clean(raw, 60);
  if (!value) return undefined;
  return validateLevel(value);
}

/** An institution chosen from the directory, or a request for one not listed. */
function resolveInstitutionInput(body) {
  const input = {};
  if (body.institutionId !== undefined && body.institutionId !== null) {
    const id = clean(body.institutionId, 64);
    if (id) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        throw validationError("Choose your institution from the directory.");
      }
      input.institution_id = id;
    }
  }
  if (body.institutionRequest !== undefined) {
    const request = clean(body.institutionRequest, 200);
    if (request.length < 4) throw validationError("Type your institution's full name (at least 4 characters).");
    input.institution_request = request;
  }
  return Object.keys(input).length ? input : undefined;
}

/** Empty string clears the stored number; anything else must be a valid phone. */
function resolvePhoneInput(body) {
  if (body.phone === undefined) return undefined;
  const raw = String(body.phone ?? "").trim();
  return raw ? validatePhone(raw) : null;
}

/**
 * The dashboard and the installation-bound registration API must agree on what
 * "complete" means. In particular, profile_completed is only a flag: an admin
 * can leave a row flagged while one of the required registration fields is
 * missing. Reuse the same server-side calculation in both places.
 */
function registrationSummary(profile) {
  const p = profile || {};
  const membership = p.university_id ? [{
    university_id: p.university_id,
    academic_level: p.membership_level,
    institution_name: p.institution_name
  }] : [];
  const state = registrationState(p, membership);
  return {
    ...state,
    // Keep the original camelCase fields for existing dashboard consumers.
    fireCounselStudentId: state.fire_counsel_student_id,
    institutionName: state.institution_name,
    academicLevel: state.level,
    stateOfOrigin: state.state_of_origin,
    localGovernmentArea: state.local_government_area,
    learningPurpose: state.learning_purpose,
    preferredLearningMode: state.preferred_learning_mode,
    termsAccepted: state.terms_accepted
  };
}

/** Add the normalized user object expected by the React workspace. */
function withUnifiedUser(bundle, current, role) {
  const p = bundle.profile || {};
  const firebaseUid = p.firebase_uid || current.firebaseUid || bundle.uid;
  const fullName = p.preferred_name || p.full_name || current.fullName || "Student";
  const user = {
    id: firebaseUid,
    firebaseUid,
    appUserId: p.id || current.appUserId || null,
    email: p.email || current.email || "",
    username: p.username || current.username || slugifyUsername(fullName),
    fullName,
    academicLevel: p.membership_level || p.academic_level || current.academicLevel || "",
    // A student whose institution is "not listed" still sees the name they asked for.
    institution: p.institution_name || p.institution_request || "",
    faculty: p.faculty || "",
    department: p.department || "",
    bio: p.bio || current.bio || "",
    headline: p.headline || current.headline || "",
    avatarUrl: p.avatar_url || current.avatarUrl || null,
    role,
    phone: p.phone_number || current.phone || null,
    stateOfOrigin: p.state_of_origin || null,
    localGovernmentArea: p.local_government_area || null,
    studentId: p.fire_counsel_student_id || null
  };
  return { ...bundle, user, role: user.role };
}

export function createUnifiedStudentRouter({
  env = process.env,
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  configured = () => Boolean(String(env.DATABASE_URL || "").trim())
} = {}) {
  const router = express.Router();

  router.use(verifyToken);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.status(503).json({ error: "Neon database is not configured.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });

  const handleError = (res, error, fallback = "The student request could not be completed.") => {
    if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code });
    if (["42P01", "42703", "3F000"].includes(error?.code)) {
      return res.status(503).json({ error: "Unified database tables are not migrated in Neon yet. Run database migrations once.", code: "SCHEMA_NOT_READY" });
    }
    console.error("Unified student API error:", error?.code || error?.message);
    return res.status(500).json({ error: fallback, code: "STUDENT_API_ERROR" });
  };

  router.get("/profile", async (req, res) => {
    try {
      const db = poolProvider();
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, googlePhoto: req.user.picture, role });
      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      return res.json({
        data: {
          ...withUnifiedUser(bundle, current, role),
          registration: registrationSummary(bundle.profile),
          ai: { provider: "victorious", configured: isVictoriousConfigured(env) }
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  /**
   * Every field the dashboard's Student Profile card can change, saved in one
   * request. Registration fields (institution, level, state + LGA) go through
   * the same validated code Complete Profile uses, so the card can never store
   * a value the form itself would refuse.
   */
  router.patch("/profile", async (req, res) => {
    try {
      const db = poolProvider();
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, googlePhoto: req.user.picture, role });

      const { rows } = await db.query(
        `SELECT id, full_name, preferred_name, username, headline, bio, academic_level, interests, faculty, department
           FROM app_users WHERE firebase_uid = $1 LIMIT 1`, [req.user.uid]);
      const row = rows[0] || {};

      // ---- validated inputs: an invalid value is a readable 400, never a silent no-op
      const level = resolveLevelInput(body);
      const origin = resolveOriginInput(body);
      const avatarUrl = resolveAvatarInput(body);
      const phone = resolvePhoneInput(body);
      const institution = resolveInstitutionInput(body);

      const submittedName = body.fullName !== undefined ? validateProfileName(body.fullName) : undefined;
      // A cleared field is stored as NULL, never as an empty string: the profile
      // columns accept 1..N characters (or nothing), and "" violated that check
      // so a save with an empty Faculty box failed outright.
      const submittedPreferred = body.preferredName !== undefined ? validatePreferredName(body.preferredName) : undefined;
      const headline = body.headline !== undefined ? clean(body.headline, 200) : undefined;
      const bio = body.bio !== undefined ? clean(body.bio, 2000) : undefined;
      const faculty = body.faculty !== undefined ? validateFaculty(body.faculty) : undefined;
      const department = body.department !== undefined ? validateDepartment(body.department) : undefined;
      const username = body.username !== undefined ? slugifyUsername(body.username, "student") : undefined;
      const interests = Array.isArray(body.interests) ? body.interests.map((i) => clean(i, 60)).filter(Boolean).slice(0, 12) : undefined;

      // ---- institution, level and state + LGA (shared registration code)
      const registrationPatch = { ...(institution || {}) };
      // A level only needs the registration writer when it actually changes (or
      // when it travels with a new institution, which requires one).
      const levelChanged = Boolean(level) && level !== clean(row.academic_level, 20);
      if (level && (levelChanged || institution)) registrationPatch.level = level;
      if (origin) {
        registrationPatch.state_of_origin = origin.state_of_origin;
        registrationPatch.local_government_area = origin.local_government_area;
      }
      if (Object.keys(registrationPatch).length) await applyRegistration(db, { uid: req.user.uid, input: registrationPatch });

      // ---- the name the student typed is THE name everywhere
      const shownName = clean(row.preferred_name, 120) || clean(row.full_name, 160);
      const renaming = submittedName !== undefined && submittedName !== shownName;
      const nextFullName = submittedName !== undefined ? submittedName : clean(row.full_name, 160);
      let nextPreferred = row.preferred_name || null;
      // A rename drops a stale preferred name so the saved name is the one that
      // shows on the dashboard, in social and in every AI surface.
      if (renaming) nextPreferred = null;
      if (submittedPreferred !== undefined) nextPreferred = submittedPreferred;
      const displayName = nextPreferred || nextFullName;

      const coreValues = [];
      const coreSets = [];
      const extraValues = [];
      const extraSets = [];
      const addCore = (column, value) => { coreValues.push(value); coreSets.push(`${column} = $${coreValues.length}`); };
      const addExtra = (column, value) => { extraValues.push(value); extraSets.push(`${column} = $${coreValues.length + extraValues.length}`); };

      if (submittedName !== undefined || submittedPreferred !== undefined) {
        addCore("full_name", nextFullName);
        addCore("preferred_name", nextPreferred);
      }
      if (username !== undefined) addCore("username", username);
      if (headline !== undefined) addCore("headline", headline);
      if (bio !== undefined) addCore("bio", bio);
      if (level) addCore("academic_level", level);
      if (interests !== undefined) { coreValues.push(JSON.stringify(interests)); coreSets.push(`interests = $${coreValues.length}::jsonb`); }
      // Columns that older deployments may not have yet stay in their own guard.
      if (phone !== undefined) addExtra("phone_number", phone);
      if (avatarUrl !== undefined) addExtra("avatar_url", avatarUrl);
      if (faculty !== undefined) addExtra("faculty", faculty);
      if (department !== undefined) addExtra("department", department);

      if (coreSets.length || extraSets.length) {
        const values = [...coreValues, ...extraValues];
        const sets = [...coreSets, ...extraSets];
        values.push(req.user.uid);
        try {
          await db.query(`UPDATE app_users SET ${sets.join(", ")}, updated_at = now() WHERE firebase_uid = $${values.length}`, values);
        } catch (err) {
          if (!["42P01", "42703"].includes(err?.code) || !coreSets.length) throw err;
          // A schema without the optional columns still saves the profile itself.
          const fallback = [...coreValues, req.user.uid];
          await db.query(`UPDATE app_users SET ${coreSets.join(", ")}, updated_at = now() WHERE firebase_uid = $${fallback.length}`, fallback);
        }
      }

      // ---- keep the one Fire Counsel identity (and Fire Counsel Social) in step
      const nameChanged = submittedName !== undefined || submittedPreferred !== undefined;
      const identityTouched = nameChanged || avatarUrl !== undefined || headline !== undefined
        || bio !== undefined || interests !== undefined || faculty !== undefined || department !== undefined;
      if (identityTouched) {
        await ensureUnifiedUser(db, {
          uid: req.user.uid,
          email: req.user.email || current.email,
          fullName: nameChanged ? displayName : (req.user.name || current.fullName),
          googlePhoto: req.user.picture,
          role,
          nameChosenByUser: nameChanged
        });
      }
      if (faculty !== undefined) {
        try {
          await db.query("UPDATE fc_social.profiles SET faculty = $1, updated_at = now() WHERE firebase_uid = $2", [faculty || "", req.user.uid]);
        } catch (err) {
          if (!["42P01", "42703", "3F000"].includes(err?.code)) throw err;
        }
      }

      if (nextPreferred) await upsertLearnerMemoryFact(db, req.user.uid, "preferred_name", nextPreferred, "profile");
      if (level) await upsertLearnerMemoryFact(db, req.user.uid, "level", level, "profile");
      if (interests?.length) await upsertLearnerMemoryFact(db, req.user.uid, "social_interests", interests.join(", "), "profile");

      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      return res.json({ data: {
        ...withUnifiedUser(bundle, current, role),
        registration: registrationSummary(bundle.profile)
      } });
    } catch (error) { return handleError(res, error, "Could not save your profile."); }
  });

  /**
   * Explicitly re-sync the verified Firebase identity (email, name, Google photo)
   * into Neon. Used after the student verifies a new email address or refreshes
   * their Google account, so the dashboard, social profile and AI memory all
   * immediately reflect the same account.
   */
  router.post("/refresh-account", async (req, res) => {
    try {
      const db = poolProvider();
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, {
        uid: req.user.uid, email: req.user.email, fullName: req.user.name,
        googlePhoto: req.user.picture, role
      });
      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      return res.json({ data: withUnifiedUser(bundle, current, role) });
    } catch (error) { return handleError(res, error, "Could not refresh your account details."); }
  });

  /**
   * The student's photo, sent as the JPEG bytes the browser already cropped, and
   * stored in Neon with the rest of the profile. Served back from
   * /media/avatar/<id>.jpg on this same origin.
   */
  router.post("/photo", express.raw({ type: () => true, limit: "3mb" }), async (req, res) => {
    try {
      const db = poolProvider();
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buffer.length) return res.status(400).json({ error: "Choose a photo to upload.", code: "VALIDATION_ERROR" });
      const saved = await saveStudentAvatar(db, { uid: req.user.uid, buffer });
      await db.query("UPDATE app_users SET avatar_url = $1, updated_at = now() WHERE firebase_uid = $2", [saved.url, req.user.uid]);
      // Keep the social row's photo in step in the same request. Relying on the
      // identity sync alone left Fire Counsel Social showing initials after an
      // upload whenever that sync was skipped or ran before this commit.
      try {
        await db.query(
          "UPDATE fc_social.profiles SET avatar_url = $1, updated_at = now() WHERE firebase_uid = $2",
          [saved.url, req.user.uid]
        );
      } catch (err) {
        if (!["42P01", "3F000"].includes(err?.code)) throw err;
      }
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, googlePhoto: req.user.picture, role });
      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      return res.status(201).json({ data: { url: saved.url, ...withUnifiedUser(bundle, current, role) } });
    } catch (error) { return handleError(res, error, "Could not save your photo."); }
  });

  router.get("/dashboard", async (req, res) => {
    try {
      const db = poolProvider();
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, googlePhoto: req.user.picture, role });
      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      const safeList = async (sql, params) => {
        try { return (await db.query(sql, params)).rows; } catch { return []; }
      };

      const safeCount = async (sql, params = []) => {
        try { return Number((await db.query(sql, params)).rows[0]?.c) || 0; } catch { return 0; }
      };

      const [
        recentExams, recentAttempts, recentHallExams, recentHallResults, dueCards, recentDrafts, upcomingTasks, recentAnnouncements, circles,
        flashcardsDue, flashcardsTotal, flashcardDecks, authorDrafts, studyTasksOpen, socialPosts, socialGroups, aiMemoryCount, examHallCount
      ] = await Promise.all([
        // Dashboard history counts only examinations actually started (or
        // scheduled with friends) — never wizard drafts or unstarted papers.
        safeList("SELECT e.id, e.title, e.status, e.total_marks, e.duration_minutes, e.created_at FROM student_workspace.exams e WHERE e.owner_id = $1 AND NOT (e.status IN ('draft', 'awaiting_approval') AND NOT EXISTS (SELECT 1 FROM student_workspace.exam_attempts a WHERE a.exam_id = e.id)) ORDER BY e.created_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT a.id, a.exam_id, e.title AS exam_title, a.status, a.total_awarded_marks, a.percentage, a.grade_label, a.created_at FROM student_workspace.exam_attempts a JOIN student_workspace.exams e ON e.id = a.exam_id WHERE a.student_id = $1 ORDER BY a.created_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT e.id, e.title, e.course_name, e.status, e.created_at, s.id AS session_id, s.status AS session_status, r.score, r.total_marks AS result_total_marks, r.status AS result_status FROM exams e LEFT JOIN exam_sessions s ON s.exam_id = e.id AND s.student_uid = $1 LEFT JOIN exam_results r ON r.session_id = s.id WHERE (e.owner_uid = $1 OR s.student_uid = $1) AND e.expires_at > NOW() AND (s.started_at IS NOT NULL OR e.synchronized = true OR EXISTS (SELECT 1 FROM exam_invitations i WHERE i.exam_id = e.id AND i.status = 'accepted')) ORDER BY e.created_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT r.session_id AS attempt_id, r.exam_id, e.title AS exam_title, e.course_name, r.score, r.total_marks, r.status, r.provider, r.marked_at FROM exam_results r JOIN exam_sessions s ON s.id = r.session_id JOIN exams e ON e.id = r.exam_id WHERE r.student_uid = $1 AND r.expires_at > NOW() ORDER BY COALESCE(s.submitted_at, r.marked_at) DESC NULLS LAST LIMIT 5", [req.user.uid]),
        safeList("SELECT id, front, back, topic, course_name, next_review_at FROM student_flashcards WHERE firebase_uid = $1 AND next_review_at <= now() ORDER BY next_review_at ASC LIMIT 6", [req.user.uid]),
        safeList("SELECT id, doc_type, title, course_name, topic, updated_at FROM student_workspace.legal_author_drafts WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT id, title, due_on FROM student_workspace.study_tasks WHERE user_id = $1 AND done_at IS NULL ORDER BY due_on ASC NULLS LAST LIMIT 6", [req.user.uid]),
        safeList("SELECT id, data, updated_at FROM fc_social.posts WHERE data->>'isAnnouncement' = 'true' AND data->>'status' <> 'deleted' ORDER BY updated_at DESC LIMIT 3", []),
        safeList("SELECT id, data FROM fc_social.\"groups\" ORDER BY updated_at DESC LIMIT 4", []),
        safeCount("SELECT count(*)::int AS c FROM student_flashcards WHERE firebase_uid = $1 AND next_review_at <= now()", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM student_flashcards WHERE firebase_uid = $1", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM student_flashcard_decks WHERE firebase_uid = $1", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM student_workspace.legal_author_drafts WHERE owner_id = $1", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM student_workspace.study_tasks WHERE user_id = $1 AND done_at IS NULL", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM fc_social.posts WHERE author_id = $1 AND COALESCE(status, 'published') <> 'deleted'", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM fc_social.\"groups\"", []),
        safeCount("SELECT count(*)::int AS c FROM ai_learner_memory WHERE firebase_uid = $1", [req.user.uid]),
        safeCount("SELECT count(*)::int AS c FROM exams e WHERE e.owner_uid = $1 AND e.expires_at > NOW() AND (e.synchronized = true OR EXISTS (SELECT 1 FROM exam_sessions s WHERE s.exam_id = e.id AND s.started_at IS NOT NULL) OR EXISTS (SELECT 1 FROM exam_invitations i WHERE i.exam_id = e.id AND i.status = 'accepted'))", [req.user.uid])
      ]);

      const announcements = recentAnnouncements.map((r) => r.data).filter(Boolean);
      return res.json({
        data: {
          ...withUnifiedUser(bundle, current, role),
          registration: registrationSummary(bundle.profile),
          flashcardsDue,
          flashcardsTotal,
          flashcardDecks,
          authorDrafts,
          studyTasksOpen,
          socialPosts,
          socialGroups,
          aiMemoryCount,
          examHallCount,
          aiProvider: "victorious",
          recentExams,
          recentAttempts,
          recentHallExams,
          examHallExams: recentHallExams,
          recentHallResults,
          dueCards,
          recentDrafts,
          upcomingTasks,
          announcements,
          featuredCircles: circles.map((r) => r.data),
          ai: { provider: "victorious", configured: isVictoriousConfigured(env) }
        }
      });
    } catch (error) { return handleError(res, error, "Could not load your student dashboard."); }
  });

  router.get("/memory", async (req, res) => {
    try {
      const db = poolProvider();
      const { rows } = await db.query("SELECT key, value, source, updated_at FROM ai_learner_memory WHERE firebase_uid = $1 ORDER BY updated_at DESC", [req.user.uid]);
      return res.json({
        data: {
          keys: Object.entries(ALLOWED_MEMORY_KEYS).map(([key, label]) => ({ key, label })),
          items: rows.map((r) => ({ key: r.key, label: ALLOWED_MEMORY_KEYS[r.key] || r.key, value: r.value, source: r.source, updatedAt: r.updated_at }))
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/memory", async (req, res) => {
    try {
      const db = poolProvider();
      const key = clean(req.body?.key, 40).toLowerCase();
      const value = clean(req.body?.value, 400);
      if (!Object.hasOwn(ALLOWED_MEMORY_KEYS, key) || !value) {
        return res.status(400).json({ error: "Choose a valid memory category and enter a value.", code: "VALIDATION_ERROR" });
      }
      await upsertLearnerMemoryFact(db, req.user.uid, key, value, "profile");
      return res.status(201).json({ data: { key, label: ALLOWED_MEMORY_KEYS[key], value } });
    } catch (error) { return handleError(res, error); }
  });

  router.put("/memory/:key", async (req, res) => {
    try {
      const db = poolProvider();
      const key = clean(req.params.key, 40).toLowerCase();
      const value = clean(req.body?.value, 400);
      if (!Object.hasOwn(ALLOWED_MEMORY_KEYS, key) || !value) {
        return res.status(400).json({ error: "Choose a valid memory category and enter a value.", code: "VALIDATION_ERROR" });
      }
      await upsertLearnerMemoryFact(db, req.user.uid, key, value, "profile");
      return res.json({ data: { key, label: ALLOWED_MEMORY_KEYS[key], value } });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/memory/:key", async (req, res) => {
    try {
      const db = poolProvider();
      const key = clean(req.params.key, 40).toLowerCase();
      await db.query("DELETE FROM ai_learner_memory WHERE firebase_uid = $1 AND key = $2", [req.user.uid, key]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.get("/subjects", async (_req, res) => {
    try {
      const db = poolProvider();
      const [subjectsRes, coursesRes] = await Promise.all([
        db.query("SELECT id, code, name, jurisdiction, description FROM student_workspace.subjects WHERE is_active = true ORDER BY name"),
        db.query("SELECT id::text AS id, COALESCE(course_code, 'LAW') AS code, title AS name, 'Nigeria' AS jurisdiction, COALESCE(description, '') AS description FROM courses WHERE is_published = true ORDER BY title").catch(() => ({ rows: [] }))
      ]);
      const seen = new Set();
      const combined = [];
      for (const item of [...coursesRes.rows, ...subjectsRes.rows]) {
        if (!seen.has(item.id)) { seen.add(item.id); combined.push(item); }
      }
      return res.json({ data: { subjects: combined } });
    } catch (error) { return handleError(res, error); }
  });

  return router;
}
