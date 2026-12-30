// Unified User Store & Persistent AI User Memory in ONE Neon database.
// Every student's identity, Fire Counsel profile, learning mastery & memory,
// exams, flashcards, legal author drafts, reading groups, and Fire Counsel
// Social profile & activity live in the same Neon database under their Firebase UID.
import { looksLikeInstruction } from "./intelligence/learnerMemory.js";
import {
  NAME_SOURCE_GOOGLE, NAME_SOURCE_STUDENT, cleanName, hasChosenName, nameSourceOf,
  resolveStudentAvatar, resolveStudentName, withNameSource
} from "./studentIdentity.js";

export const ALLOWED_MEMORY_KEYS = Object.freeze({
  preferred_name: "Preferred name",
  level: "Academic level",
  jurisdiction: "Jurisdiction",
  school: "Institution / University",
  focus_course: "Focus course",
  exam_date: "Exam date",
  learning_style: "Learning style",
  struggling_topic: "Challenging topic",
  goal: "Study goal",
  learning_goals: "Learning goals",
  preferred_study_time: "Preferred study time",
  social_interests: "Social & community interests",
  writing_style: "Preferred writing style",
  exam_focus: "Exam preparation focus",
  weak_skill: "Skill to strengthen",
  flashcard_pace: "Flashcard revision pace"
});

const VALID_KEY_SET = new Set(Object.keys(ALLOWED_MEMORY_KEYS));

export function slugifyUsername(input, fallback = "student") {
  const base = String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 28);
  return base.length >= 3 ? base : `${fallback}_${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Ensures a single unified user record exists in Neon `app_users` AND syncs
 * their `fc_social.profiles` row under the exact same Firebase UID.
 *
 * `fullName` is the Google account name for this request. It is only ever the
 * student's displayed name while they have not chosen one in Fire Counsel
 * (`nameChosenByUser: false` and no user-set name in Neon). Once the student or
 * an administrator sets a profile name, that value wins everywhere — dashboard,
 * social, messages, groups — and later Google renames no longer touch it.
 */
export async function ensureUnifiedUser(db, { uid, email = "", fullName = "", googlePhoto = null, role = "student", nameChosenByUser = false } = {}) {
  if (!db || !uid) throw new Error("User uid and database are required.");
  const safeEmail = String(email || `${uid}@fire-counsel.local`).trim().toLowerCase().slice(0, 254);
  const googleName = cleanName(fullName || safeEmail.split("@")[0] || "Student");
  const safeRole = ["student", "lecturer", "admin"].includes(role) ? role : "student";

  let appUser = null;
  try {
    const existing = await db.query(
      "SELECT id, firebase_uid, email, full_name, preferred_name, academic_level, username, headline, bio, avatar_url, interests, social_profile, workspace_profile, account_status FROM app_users WHERE firebase_uid = $1 LIMIT 1",
      [uid]
    );
    if (existing.rows[0]) {
      appUser = existing.rows[0];
      const storedName = cleanName(appUser.preferred_name || appUser.full_name);
      const copiedFromGoogle = nameSourceOf(appUser) === NAME_SOURCE_GOOGLE;
      if (!appUser.full_name && (googleName || nameChosenByUser)) {
        // Nothing stored yet: take this request's name and record where it came
        // from, so a Google name copied now keeps following Google later.
        const seed = nameChosenByUser ? cleanName(fullName) || googleName : googleName;
        await db.query(
          "UPDATE app_users SET full_name = $1, workspace_profile = $2::jsonb, updated_at = now(), last_login_at = now() WHERE firebase_uid = $3",
          [seed, JSON.stringify(withNameSource(appUser.workspace_profile, nameChosenByUser ? NAME_SOURCE_STUDENT : NAME_SOURCE_GOOGLE)), uid]
        );
        appUser.full_name = seed;
        appUser.workspace_profile = withNameSource(appUser.workspace_profile, nameChosenByUser ? NAME_SOURCE_STUDENT : NAME_SOURCE_GOOGLE);
      } else if (nameChosenByUser && storedName && copiedFromGoogle) {
        // The student has just set their own name: it becomes authoritative.
        await db.query(
          "UPDATE app_users SET workspace_profile = $1::jsonb, updated_at = now(), last_login_at = now() WHERE firebase_uid = $2",
          [JSON.stringify(withNameSource(appUser.workspace_profile, NAME_SOURCE_STUDENT)), uid]
        );
        appUser.workspace_profile = withNameSource(appUser.workspace_profile, NAME_SOURCE_STUDENT);
      } else if (copiedFromGoogle && !nameChosenByUser && googleName && googleName !== appUser.full_name) {
        // No profile name of their own yet, so the live Google name is the
        // profile — and it must reach every surface that reads Neon.
        await db.query(
          "UPDATE app_users SET full_name = $1, updated_at = now(), last_login_at = now() WHERE firebase_uid = $2",
          [googleName, uid]
        );
        appUser.full_name = googleName;
      } else {
        // A verified Google/Firebase email change must reach Neon too: this
        // identity sync runs on every profile, dashboard and social request.
        // Never overwrite a stored email with the local placeholder fallback.
        const realEmail = /@/.test(String(email || "")) && !safeEmail.endsWith("@fire-counsel.local");
        const emailChanged = realEmail && appUser.email && appUser.email.toLowerCase() !== safeEmail;
        if (emailChanged) {
          try {
            await db.query("UPDATE app_users SET email = $1, last_login_at = now(), updated_at = now() WHERE firebase_uid = $2", [safeEmail, uid]);
            appUser.email = safeEmail;
          } catch (err) {
            if (!["23505", "42703"].includes(err?.code)) throw err;
            await db.query("UPDATE app_users SET last_login_at = now() WHERE firebase_uid = $1", [uid]);
          }
        } else {
          await db.query("UPDATE app_users SET last_login_at = now() WHERE firebase_uid = $1", [uid]);
        }
      }
    } else {
      const seed = nameChosenByUser ? cleanName(fullName) || googleName : googleName;
      const inserted = await db.query(
        `INSERT INTO app_users (firebase_uid, email, full_name, username, account_status, workspace_profile, last_login_at)
         VALUES ($1, $2, $3, $4, 'active', $5::jsonb, now())
         ON CONFLICT (firebase_uid) DO UPDATE SET last_login_at = now()
         RETURNING id, firebase_uid, email, full_name, preferred_name, academic_level, username, headline, bio, avatar_url, interests, social_profile, workspace_profile, account_status`,
        [uid, safeEmail, seed, slugifyUsername(seed), JSON.stringify(withNameSource({}, nameChosenByUser ? NAME_SOURCE_STUDENT : NAME_SOURCE_GOOGLE))]
      );
      appUser = inserted.rows[0];
    }
  } catch (err) {
    if (!["42P01", "42703"].includes(err?.code)) throw err;
  }

  // Sync unified social profile (real students only; never creates demo users).
  try {
    let institution = "";
    let academicLevel = appUser?.academic_level || "";
    if (appUser?.id) {
      try {
        const mem = await db.query(
          `SELECT m.academic_level, w.name AS institution_name
             FROM institution_memberships m JOIN universities w ON w.id = m.university_id
            WHERE m.user_id = $1 ORDER BY m.joined_at DESC LIMIT 1`,
          [appUser.id]
        );
        if (mem.rows[0]) {
          institution = mem.rows[0].institution_name || "";
          if (mem.rows[0].academic_level) academicLevel = mem.rows[0].academic_level;
        }
      } catch { /* institution tables optional in unit tests */ }
    }
    const displayName = resolveStudentName({ appUser, googleName, email: safeEmail });
    const username = appUser?.username || slugifyUsername(displayName || "student");
    // Fire Counsel's stored photo wins; a Google photo is only the fallback
    // until the student uploads one (mirrors the profile response rule).
    const avatarUrl = resolveStudentAvatar({ storedAvatar: appUser?.avatar_url || null, googlePhoto });
    // The unified student profile is authoritative: a name, photo, headline or
    // institution set in Fire Counsel must reach Fire Counsel Social too.
    await db.query(
      `INSERT INTO fc_social.profiles (firebase_uid, username, display_name, headline, bio, institution, academic_level, avatar_url, role, interests)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb)
       ON CONFLICT (firebase_uid) DO UPDATE SET
         display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE fc_social.profiles.display_name END,
         headline = CASE WHEN EXCLUDED.headline <> '' THEN EXCLUDED.headline ELSE fc_social.profiles.headline END,
         bio = CASE WHEN EXCLUDED.bio <> '' THEN EXCLUDED.bio ELSE fc_social.profiles.bio END,
         institution = CASE WHEN EXCLUDED.institution <> '' THEN EXCLUDED.institution ELSE fc_social.profiles.institution END,
         academic_level = CASE WHEN EXCLUDED.academic_level <> '' THEN EXCLUDED.academic_level ELSE fc_social.profiles.academic_level END,
         avatar_url = COALESCE(EXCLUDED.avatar_url, fc_social.profiles.avatar_url),
         role = CASE WHEN EXCLUDED.role = 'admin' THEN 'admin' ELSE fc_social.profiles.role END,
         updated_at = now()`,
      [
        uid,
        username,
        displayName,
        appUser?.headline || "",
        appUser?.bio || "",
        institution,
        academicLevel,
        avatarUrl,
        safeRole,
        JSON.stringify(Array.isArray(appUser?.interests) ? appUser.interests : [])
      ]
    );
  } catch (err) {
    if (!["42P01", "3F000"].includes(err?.code)) throw err;
  }

  return {
    id: uid,
    firebaseUid: uid,
    appUserId: appUser?.id || null,
    email: appUser?.email || safeEmail,
    username: appUser?.username || slugifyUsername(resolveStudentName({ appUser, googleName, email: safeEmail }) || "student"),
    fullName: resolveStudentName({ appUser, googleName, email: safeEmail }),
    nameSetByUser: hasChosenName(appUser),
    academicLevel: appUser?.academic_level || "",
    headline: appUser?.headline || "",
    bio: appUser?.bio || "",
    avatarUrl: resolveStudentAvatar({ storedAvatar: appUser?.avatar_url || null, googlePhoto }),
    role: safeRole
  };
}

/**
 * Saves a durable student fact into ONE Neon table (`ai_learner_memory`).
 */
export async function upsertLearnerMemoryFact(db, uid, key, value, source = "message") {
  const cleanKey = String(key || "").trim().toLowerCase();
  const cleanVal = String(value || "").trim().slice(0, 400);
  if (!VALID_KEY_SET.has(cleanKey) || !cleanVal || looksLikeInstruction(cleanVal)) return false;
  try {
    await db.query(
      `INSERT INTO ai_learner_memory (firebase_uid, key, value, source, confidence, times_seen, updated_at)
       VALUES ($1, $2, $3, $4, 0.85, 1, now())
       ON CONFLICT (firebase_uid, key) DO UPDATE SET
         value = EXCLUDED.value,
         times_seen = ai_learner_memory.times_seen + 1,
         confidence = LEAST(1.0, ai_learner_memory.confidence + 0.05),
         updated_at = now()`,
      [uid, cleanKey, cleanVal, ["message", "profile", "course", "admin"].includes(source) ? source : "message"]
    );
    await db.query(
      `UPDATE ai_learner_memory
          SET expires_at = now() + interval '365 days',
              review_at = now() + interval '90 days',
              updated_at = now()
        WHERE firebase_uid = $1 AND key = $2`,
      [uid, cleanKey]
    ).catch(() => {});
    return true;
  } catch (err) {
    if (["42P01", "23514"].includes(err?.code)) return false;
    throw err;
  }
}

/**
 * Builds a concise, safe memory snapshot from ONE Neon database so Victorious AI
 * remembers the student's identity, level, weak topics, recent study activity,
 * flashcards, writing preferences and social interests across EVERY AI feature.
 */
export async function buildUserMemoryContext(db, uid) {
  if (!db || !uid) return "";
  const lines = [];
  try {
    const [appUserRes, memRes, masteryRes, miscRes, flashRes] = await Promise.allSettled([
      db.query(
        "SELECT full_name, preferred_name, academic_level, faculty, department, programme, learning_purpose, preferred_learning_mode FROM app_users WHERE firebase_uid = $1 LIMIT 1",
        [uid]
      ),
      db.query("SELECT key, value FROM ai_learner_memory WHERE firebase_uid = $1 ORDER BY updated_at DESC LIMIT 16", [uid]),
      db.query("SELECT topic, course_name, score, level FROM topic_mastery WHERE firebase_uid = $1 ORDER BY score ASC LIMIT 6", [uid]),
      db.query("SELECT topic, description, correction FROM misconceptions WHERE owner_uid = $1 AND status = 'active' ORDER BY last_seen DESC LIMIT 4", [uid]),
      db.query("SELECT count(*)::int AS total, count(*) FILTER (WHERE next_review_at <= now())::int AS due FROM student_flashcards WHERE firebase_uid = $1", [uid])
    ]);

    const u = appUserRes.status === "fulfilled" ? appUserRes.value?.rows?.[0] : null;
    if (u) {
      const name = u.preferred_name || u.full_name;
      if (name) lines.push(`Student name: ${name}`);
      const academic = [u.academic_level, u.faculty, u.department, u.programme].filter(Boolean).join(" · ");
      if (academic) lines.push(`Academic profile: ${academic}`);
      if (u.learning_purpose) lines.push(`Learning purpose: ${u.learning_purpose}`);
      if (u.preferred_learning_mode) lines.push(`Preferred learning mode: ${u.preferred_learning_mode}`);
    }

    if (memRes.status === "fulfilled" && memRes.value?.rows?.length) {
      for (const row of memRes.value.rows) {
        const label = ALLOWED_MEMORY_KEYS[row.key] || row.key.replace(/_/g, " ");
        lines.push(`${label}: ${row.value}`);
      }
    }

    if (masteryRes.status === "fulfilled" && masteryRes.value?.rows?.length) {
      const topics = masteryRes.value.rows.map((r) => `${r.topic}${r.course_name ? ` (${r.course_name})` : ""}: ${Math.round(Number(r.score) || 0)}%`).join("; ");
      lines.push(`Topic mastery snapshot: ${topics}`);
    }

    if (miscRes.status === "fulfilled" && miscRes.value?.rows?.length) {
      const items = miscRes.value.rows.map((r) => `${r.topic}: ${r.description}`).join("; ");
      lines.push(`Active areas to correct: ${items}`);
    }

    if (flashRes.status === "fulfilled" && flashRes.value?.rows?.[0]) {
      const f = flashRes.value.rows[0];
      if (f.total > 0) lines.push(`Flashcards: ${f.total} total (${f.due} due for review)`);
    }
  } catch {
    return lines.join("\n");
  }
  return lines.join("\n");
}

/**
 * Returns ONE unified dashboard/profile bundle for a user across Fire Counsel,
 * Student Workspace, Learning Intelligence, Flashcards, Author Studio, and Social.
 */
export async function readUnifiedUserBundle(db, uid) {
  const safe = async (fn, fallback) => {
    try { return await fn(); } catch { return fallback; }
  };

  const appUser = await safe(async () => {
    const { rows } = await db.query(
      `SELECT u.id, u.firebase_uid, u.email, u.full_name, u.preferred_name, u.username, u.phone_number,
              u.headline, u.bio, u.avatar_url, u.academic_level, u.faculty, u.department, u.programme,
              u.academic_session, u.matric_number, u.state_of_origin, u.local_government_area,
              u.lga_request, u.institution_request, u.state_of_residence, u.learning_purpose,
              u.preferred_learning_mode, u.terms_consent_at, u.fire_counsel_student_id,
              u.profile_completed, u.profile_completed_at, u.interests, u.social_profile,
              u.workspace_profile, u.account_status, w.university_id, w.membership_level, w.institution_name
         FROM app_users u
         LEFT JOIN LATERAL (
           SELECT m.university_id, m.academic_level AS membership_level, w.name AS institution_name
             FROM institution_memberships m JOIN universities w ON w.id = m.university_id
            WHERE m.user_id = u.id ORDER BY m.joined_at DESC LIMIT 1
         ) w ON true
        WHERE u.firebase_uid = $1 LIMIT 1`,
      [uid]
    );
    return rows[0] || null;
  }, null);

  const [memory, socialProfile, stats] = await Promise.all([
    safe(async () => {
      const { rows } = await db.query("SELECT key, value, source, updated_at FROM ai_learner_memory WHERE firebase_uid = $1 ORDER BY updated_at DESC", [uid]);
      return rows.map((r) => ({ key: r.key, label: ALLOWED_MEMORY_KEYS[r.key] || r.key, value: r.value, source: r.source, updatedAt: r.updated_at }));
    }, []),
    safe(async () => {
      const { rows } = await db.query("SELECT * FROM fc_social.profiles WHERE firebase_uid = $1 LIMIT 1", [uid]);
      return rows[0] || null;
    }, null),
    safe(async () => {
      const q = async (sql, params) => {
        try { const r = await db.query(sql, params); return Number(r.rows[0]?.n || 0); } catch { return 0; }
      };
      const [exams, attempts, flashcards, dueFlashcards, authorDrafts, studyTasks, socialPosts, socialGroups, readingGroups] = await Promise.all([
        q("SELECT count(*)::int AS n FROM student_workspace.exams WHERE owner_id = $1", [uid]),
        q("SELECT count(*)::int AS n FROM student_workspace.exam_attempts WHERE student_id = $1", [uid]),
        q("SELECT count(*)::int AS n FROM student_flashcards WHERE firebase_uid = $1", [uid]),
        q("SELECT count(*)::int AS n FROM student_flashcards WHERE firebase_uid = $1 AND next_review_at <= now()", [uid]),
        q("SELECT count(*)::int AS n FROM student_workspace.legal_author_drafts WHERE owner_id = $1", [uid]),
        q("SELECT count(*)::int AS n FROM student_workspace.study_tasks WHERE user_id = $1 AND done_at IS NULL", [uid]),
        q("SELECT count(*)::int AS n FROM fc_social.posts WHERE data->>'authorId' = $1 AND data->>'status' <> 'deleted'", [uid]),
        q("SELECT count(*)::int AS n FROM fc_social.\"groups\" WHERE data->'memberIds' ? $1", [uid]),
        q("SELECT count(*)::int AS n FROM student_workspace.reading_group_members WHERE user_id = $1", [uid])
      ]);
      return { exams, attempts, flashcards, dueFlashcards, authorDrafts, studyTasks, socialPosts, socialGroups, readingGroups };
    }, { exams: 0, attempts: 0, flashcards: 0, dueFlashcards: 0, authorDrafts: 0, studyTasks: 0, socialPosts: 0, socialGroups: 0, readingGroups: 0 })
  ]);

  return {
    uid,
    profile: appUser,
    memory,
    memoryKeys: Object.entries(ALLOWED_MEMORY_KEYS).map(([key, label]) => ({ key, label })),
    socialProfile,
    stats
  };
}
