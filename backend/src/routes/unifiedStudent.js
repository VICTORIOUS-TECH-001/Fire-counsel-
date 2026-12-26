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
import { registrationState } from "../services/studentAccounts.js";
import { validatePhone } from "../services/sas/students.js";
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

/** Dashboard photo uploads are Firebase Storage https URLs only. */
function resolveAvatarInput(body) {
  if (body.avatarUrl === undefined) return undefined;
  const value = clean(body.avatarUrl, 600);
  if (!value) return null;
  if (!/^https:\/\/[^\s"'<>]+$/i.test(value)) throw validationError("The profile photo must be a secure https URL.");
  return value;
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
    institution: p.institution_name || "",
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
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role });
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

  router.patch("/profile", async (req, res) => {
    try {
      const db = poolProvider();
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role: req.user.admin ? "admin" : "student" });

      const fullName = body.fullName !== undefined ? clean(body.fullName, 160) || current.fullName : current.fullName;
      const preferredName = body.preferredName !== undefined ? clean(body.preferredName, 120) || null : undefined;
      const username = body.username !== undefined ? slugifyUsername(body.username, "student") : undefined;
      const headline = body.headline !== undefined ? clean(body.headline, 200) : undefined;
      const bio = body.bio !== undefined ? clean(body.bio, 2000) : undefined;
      const academicLevel = body.academicLevel !== undefined ? clean(body.academicLevel, 60) : undefined;
      const interests = Array.isArray(body.interests) ? body.interests.map((i) => clean(i, 60)).filter(Boolean).slice(0, 12) : undefined;

      // Registration-block fields editable straight from the dashboard card.
      // Validated here; stored with the rest of the profile below.
      const phone = resolvePhoneInput(body);
      const origin = resolveOriginInput(body);
      const avatarUrl = resolveAvatarInput(body);
      const faculty = body.faculty !== undefined ? clean(body.faculty, 120) : undefined;
      const department = body.department !== undefined ? clean(body.department, 160) : undefined;

      const appUserRes = await db.query("SELECT id, preferred_name, username, headline, bio, academic_level, interests FROM app_users WHERE firebase_uid = $1 LIMIT 1", [req.user.uid]);
      const row = appUserRes.rows[0] || {};
      const nextPreferred = preferredName !== undefined ? preferredName : row.preferred_name || null;
      const nextUsername = username !== undefined ? username : row.username || slugifyUsername(fullName);
      const nextHeadline = headline !== undefined ? headline : row.headline || "";
      const nextBio = bio !== undefined ? bio : row.bio || "";
      const nextLevel = academicLevel !== undefined ? academicLevel : row.academic_level || "";
      const nextInterests = interests !== undefined ? interests : (Array.isArray(row.interests) ? row.interests : []);

      const nameWasChosen = body.fullName !== undefined || body.preferredName !== undefined;
      await db.query(
        `UPDATE app_users
            SET full_name = $1, preferred_name = $2, username = $3, headline = $4, bio = $5,
                academic_level = $6, interests = $7::jsonb, updated_at = now()
          WHERE firebase_uid = $8`,
        [fullName, nextPreferred, nextUsername, nextHeadline, nextBio, nextLevel, JSON.stringify(nextInterests), req.user.uid]
      );

      // Phone, origin, photo and faculty live on the same app_users row. The
      // guarded codes keep older schemas from failing the whole save.
      const extraSets = [];
      const extraValues = [];
      const pushExtra = (column, value) => {
        extraValues.push(value);
        extraSets.push(`${column} = $${extraValues.length}`);
      };
      if (phone !== undefined) pushExtra("phone_number", phone);
      if (origin !== undefined) {
        pushExtra("state_of_origin", origin.state_of_origin);
        pushExtra("local_government_area", origin.local_government_area);
      }
      if (avatarUrl !== undefined) pushExtra("avatar_url", avatarUrl);
      if (faculty !== undefined) pushExtra("faculty", faculty);
      if (department !== undefined) pushExtra("department", department);
      if (extraSets.length) {
        try {
          await db.query(
            `UPDATE app_users SET ${extraSets.join(", ")}, updated_at = now() WHERE firebase_uid = $${extraValues.length + 1}`,
            [...extraValues, req.user.uid]
          );
        } catch (err) {
          if (!["42P01", "42703", "3F000"].includes(err?.code)) throw err;
        }
      }

      // Keep Fire Counsel Social profile synced in the same Neon database.
      try {
        await db.query(
          `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, headline, bio, academic_level, role, interests)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
           ON CONFLICT (firebase_uid) DO UPDATE SET
             username = EXCLUDED.username,
             display_name = EXCLUDED.display_name,
             headline = EXCLUDED.headline,
             bio = EXCLUDED.bio,
             academic_level = CASE WHEN EXCLUDED.academic_level <> '' THEN EXCLUDED.academic_level ELSE fc_social.profiles.academic_level END,
             interests = EXCLUDED.interests,
             updated_at = now()`,
          [req.user.uid, nextUsername, nextPreferred || fullName, nextHeadline, nextBio, nextLevel, req.user.admin ? "admin" : "student", JSON.stringify(nextInterests)]
        );
      } catch (err) {
        if (!["42P01", "3F000"].includes(err?.code)) throw err;
      }

      // A name the student typed is now their profile everywhere: it overrides the
      // Google account and is pushed into the unified social identity (photo,
      // institution and level included) instead of only the social row above. A
      // photo-only save re-syncs too, so the social profile never keeps a stale face.
      if (nameWasChosen || avatarUrl !== undefined) {
        await ensureUnifiedUser(db, {
          uid: req.user.uid,
          email: req.user.email || current.email,
          fullName: nextPreferred || fullName,
          role: req.user.admin ? "admin" : "student",
          nameChosenByUser: nameWasChosen
        });
      }

      if (nextPreferred) await upsertLearnerMemoryFact(db, req.user.uid, "preferred_name", nextPreferred, "profile");
      if (nextLevel) await upsertLearnerMemoryFact(db, req.user.uid, "level", nextLevel, "profile");
      if (nextInterests.length) await upsertLearnerMemoryFact(db, req.user.uid, "social_interests", nextInterests.join(", "), "profile");

      const bundle = await readUnifiedUserBundle(db, req.user.uid);
      return res.json({ data: {
        ...withUnifiedUser(bundle, current, req.user.admin ? "admin" : "student"),
        registration: registrationSummary(bundle.profile)
      } });
    } catch (error) { return handleError(res, error, "Could not save your profile."); }
  });

  router.get("/dashboard", async (req, res) => {
    try {
      const db = poolProvider();
      const role = req.user.admin ? "admin" : "student";
      const current = await ensureUnifiedUser(db, { uid: req.user.uid, email: req.user.email, fullName: req.user.name, role });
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
        safeList("SELECT id, title, status, total_marks, duration_minutes, created_at FROM student_workspace.exams WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT a.id, a.exam_id, e.title AS exam_title, a.status, a.total_awarded_marks, a.percentage, a.grade_label, a.created_at FROM student_workspace.exam_attempts a JOIN student_workspace.exams e ON e.id = a.exam_id WHERE a.student_id = $1 ORDER BY a.created_at DESC LIMIT 5", [req.user.uid]),
        safeList("SELECT e.id, e.title, e.course_name, e.status, e.created_at, s.id AS session_id, s.status AS session_status, r.score, r.total_marks AS result_total_marks, r.status AS result_status FROM exams e LEFT JOIN exam_sessions s ON s.exam_id = e.id AND s.student_uid = $1 LEFT JOIN exam_results r ON r.session_id = s.id WHERE (e.owner_uid = $1 OR s.student_uid = $1) AND e.expires_at > NOW() ORDER BY e.created_at DESC LIMIT 5", [req.user.uid]),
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
        safeCount("SELECT count(*)::int AS c FROM exams WHERE owner_uid = $1 AND expires_at > NOW()", [req.user.uid])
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
