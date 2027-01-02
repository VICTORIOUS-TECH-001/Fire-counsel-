// Student Workspace unified backend API for Fire Counsel.
// Mounted at /api/v1/workspace, uses Fire Counsel's single Firebase Auth,
// single Neon database, and single Victorious Tech AI key already in Render.
// Includes: AI Exam Creation & Marking, AI Flashcards, AI Legal Author Studio,
// Study Coach with Neon user memory, Reading Groups, Schedule & Notifications.
import { randomUUID } from "node:crypto";
import express from "express";
import { getPool } from "../config/database.js";
import { verifyFirebaseToken } from "../middleware/verifyFirebaseToken.js";
import {
  LEGAL_AUTHOR_STYLES,
  LEGAL_AUTHOR_TYPES,
  callUnifiedVictorious,
  describeUnifiedAi,
  generateExamWithVictorious,
  isVictoriousConfigured,
  markExamAnswerWithVictorious,
  runGroupAssistantWithVictorious,
  runLegalAuthorWithVictorious,
  runStudyTutorWithVictorious,
  transcribeAnswerImageWithVictorious
} from "../services/ai/victorious.js";
import { ALLOWED_MEMORY_KEYS, ensureUnifiedUser, upsertLearnerMemoryFact } from "../services/unifiedUsers.js";
import { ensureHallExamFromWorkspaceExam } from "../services/exams/hallBridge.js";
import { removeExamResultEvidence } from "../services/learning/events.js";

const clean = (v, max = 4000) => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);
const toCleanList = (v, max = 25) => {
  const raw = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\n,;]+/) : [];
  return raw.map((item) => clean(item, 200)).filter(Boolean).slice(0, max);
};

export const DEFAULT_WORKSPACE_CONFIG = Object.freeze({
  version: 1,
  publishedAt: null,
  copy: {
    brandName: "Fire Counsel Ai",
    brandTagline: "Ignite your legal intelligence",
    sidebarSlogan: "Study with verified law, grounded reasoning, and AI that remembers your progress.",
    searchPlaceholder: "Search cases, statutes, topics, exams...",
    navOverview: "Dashboard",
    navLibrary: "Law Library",
    navExams: "Exam Centre",
    navSchedule: "Study Schedule",
    navResults: "Results & Marking",
    navGroups: "Reading Groups",
    navShared: "Shared With Me",
    navNotifications: "Notifications",
    navSettings: "Settings & Profile",
    overviewGreetingPrefix: "Welcome back",
    overviewSubtitle: "Your unified Fire Counsel legal study workspace.",
    quickActionCreateExamTitle: "Create Exam with AI",
    quickActionCreateExamSubtitle: "Open the built-in Examination Hall powered by Victorious AI.",
    quickActionJoinGroupTitle: "Join a Reading Group",
    quickActionJoinGroupSubtitle: "Discuss cases and statutes with fellow law students.",
    quickActionBrowseLibraryTitle: "Browse Law Library",
    quickActionBrowseLibrarySubtitle: "Read cases, legislation, and your saved materials.",
    quickActionViewScheduleTitle: "View Study Schedule",
    quickActionViewScheduleSubtitle: "Stay on track with revision tasks and exam dates.",
    examCentreHeading: "Examination Hall & Practice Centre",
    examCentreSubtitle: "Create and sit examinations inside the built-in Fire Counsel Examination Hall, built and marked entirely by Victorious AI.",
    examDefaultInstructions: "Answer every question clearly using IRAC where applicable. Cite verified statutes and judicial authorities without fabricating citations.",
    learningProgressHeading: "Learning Progress & Memory",
    learningProgressSubtext: "Your mastery, misconceptions and spaced-repetition flashcards saved in Fire Counsel.",
    motivationHeading: "Consistency builds advocates.",
    motivationBody: "Review your flashcards, take a timed practice exam, and write one structured legal note today.",
    readingGroupsHeading: "Collaborative Reading Groups",
    readingGroupsSubtitle: "Build study circles, share verified materials, and revise together.",
    recentActivityHeading: "Recent Activity",
    stayUpdatedHeading: "Stay Updated",
    stayUpdatedBody: "Receive exam reminders, marking updates, and reading group notices.",
    stayUpdatedButton: "Manage Preferences",
    libraryHeading: "Legal Knowledge Base",
    librarySubtitle: "Verified Fire Counsel cases, statutes, and your private study notes.",
    scheduleHeading: "Study Schedule & Planner",
    scheduleSubtitle: "Organise your reading, flashcard reviews, and upcoming law exams.",
    resultsHeading: "Examination Results & Rubric Feedback",
    resultsSubtitle: "Review graded scripts, model answers, and topic mastery insights.",
    sharedHeading: "Shared With Me",
    sharedSubtitle: "Materials and notes fellow law students have shared with you.",
    notificationsHeading: "Notifications",
    notificationsSubtitle: "Exam alerts, marking completions, and group updates.",
    settingsHeading: "Workspace & Profile Settings",
    settingsSubtitle: "Manage your unified Fire Counsel profile, AI memory, and notifications."
  },
  workspace: {
    allowStudentUploads: true,
    allowDirectSharing: true,
    allowReadingGroupCreation: true,
    allowGroupAiAssistant: true,
    defaultExamDurationMinutes: 60,
    defaultPassMark: 50,
    maintenanceMode: false,
    maintenanceMessage: "",
    announcementEnabled: false,
    announcementBanner: ""
  }
});

function gradeLabel(pct) {
  if (pct >= 70) return "A - Distinction";
  if (pct >= 60) return "B - Very Good";
  if (pct >= 50) return "C - Good";
  if (pct >= 45) return "D - Pass";
  if (pct >= 40) return "E - Borderline";
  return "F - Needs Revision";
}

function sm2Next({ easeFactor, intervalDays, repetitions, lapses }, rating) {
  let ef = Number(easeFactor) || 2.5;
  let interval = Number(intervalDays) || 1;
  let reps = Number(repetitions) || 0;
  let lap = Number(lapses) || 0;
  let dueMs;
  if (rating === "again") {
    lap += 1; reps = 0; interval = 1; ef = Math.max(1.3, ef - 0.2); dueMs = 10 * 60_000;
  } else if (rating === "hard") {
    reps += 1; interval = Math.max(1, Math.round(interval * 1.2)); ef = Math.max(1.3, ef - 0.15); dueMs = interval * 86_400_000;
  } else if (rating === "easy") {
    reps += 1; interval = reps === 1 ? 4 : Math.max(4, Math.round(interval * ef * 1.35)); ef = Math.min(3.0, ef + 0.15); dueMs = interval * 86_400_000;
  } else {
    reps += 1; interval = reps === 1 ? 1 : reps === 2 ? 3 : Math.max(2, Math.round(interval * ef)); dueMs = interval * 86_400_000;
  }
  return { easeFactor: Math.round(ef * 100) / 100, intervalDays: interval, repetitions: reps, lapses: lap, nextReviewAt: new Date(Date.now() + dueMs) };
}

export function createStudentWorkspaceRouter({
  env = process.env,
  poolProvider = getPool,
  verifyToken = verifyFirebaseToken,
  configured = () => Boolean(String(env.DATABASE_URL || "").trim()),
  fetchImpl = (...args) => globalThis.fetch(...args)
} = {}) {
  const router = express.Router();

  // Public workspace config & health (safe, secret-free).
  router.get("/config", async (_req, res) => {
    try {
      if (!configured()) return res.json({ data: DEFAULT_WORKSPACE_CONFIG });
      const { rows } = await poolProvider().query("SELECT version, published_config, published_at FROM student_workspace.workspace_config WHERE id = 'global' LIMIT 1").catch(() => ({ rows: [] }));
      const stored = rows[0]?.published_config;
      if (!stored || typeof stored !== "object" || !Object.keys(stored).length) {
        return res.json({ data: DEFAULT_WORKSPACE_CONFIG });
      }
      return res.json({
        data: {
          version: rows[0].version || 1,
          publishedAt: rows[0].published_at || null,
          copy: { ...DEFAULT_WORKSPACE_CONFIG.copy, ...(stored.copy || {}) },
          workspace: { ...DEFAULT_WORKSPACE_CONFIG.workspace, ...(stored.workspace || {}) }
        }
      });
    } catch {
      return res.json({ data: DEFAULT_WORKSPACE_CONFIG });
    }
  });

  router.get("/health", async (_req, res) => {
    const dbReady = configured();
    let dbConnected = false;
    if (dbReady) {
      try { await poolProvider().query("SELECT 1"); dbConnected = true; } catch { dbConnected = false; }
    }
    return res.json({
      data: {
        databaseMode: dbConnected ? "neon_postgres" : "preview_local",
        firebaseProjectId: env.FIREBASE_PROJECT_ID || "fire-counsel",
        providers: {
          firecounsel: isVictoriousConfigured(env),
          victorious: isVictoriousConfigured(env),
          gemini: false,
          openaiCompatible: false,
          cloudflareWorkersAi: false
        },
        ai: describeUnifiedAi(env),
        emailConfigured: Boolean(env.SMTP_HOST || env.EMAIL_FROM || env.RESEND_API_KEY),
        realtimeMode: "polling",
        sampleSignIn: false
      }
    });
  });

  // All routes below require Fire Counsel's verified Google Firebase session.
  router.use(verifyToken);
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!configured()) return res.status(503).json({ error: "Neon database is not configured.", code: "DATABASE_NOT_CONFIGURED" });
    return next();
  });

  const handleError = (res, error, fallback = "Workspace request failed.") => {
    if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code });
    if (["42P01", "42703", "3F000"].includes(error?.code)) {
      return res.status(503).json({ error: "Student workspace database tables are not migrated in Neon yet. Run database migrations once.", code: "SCHEMA_NOT_READY" });
    }
    console.error("Student workspace API error:", error?.code || error?.message);
    return res.status(500).json({ error: fallback, code: "WORKSPACE_ERROR" });
  };

  async function ensureUser(req) {
    return ensureUnifiedUser(poolProvider(), {
      uid: req.user.uid,
      email: req.user.email,
      fullName: req.user.name,
      googlePhoto: req.user.picture,
      role: req.user.admin ? "admin" : "student"
    });
  }

  // ---------------- Subjects & Knowledge Sources ----------------
  router.get("/subjects", async (_req, res) => {
    try {
      const db = poolProvider();
      const [subjectsRes, coursesRes] = await Promise.all([
        db.query("SELECT id, code, name, jurisdiction, description FROM student_workspace.subjects WHERE is_active = true ORDER BY name"),
        db.query("SELECT id::text AS id, COALESCE(course_code, 'LAW') AS code, title AS name, 'Nigeria' AS jurisdiction, COALESCE(description, '') AS description FROM courses WHERE is_published = true ORDER BY title").catch(() => ({ rows: [] }))
      ]);
      const seen = new Set();
      const subjects = [];
      for (const s of [...coursesRes.rows, ...subjectsRes.rows]) {
        if (!seen.has(s.id)) { seen.add(s.id); subjects.push(s); }
      }
      return res.json({ data: { subjects } });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/exam-sources", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const q = clean(req.query.q, 120);
      const type = clean(req.query.type, 40);
      const params = [req.user.uid];
      const where = ["(visibility = 'public' OR owner_id = $1)"];
      if (type && type !== "all") { params.push(type); where.push(`source_type = $${params.length}`); }
      if (q) { params.push(`%${q}%`); where.push(`(title ILIKE $${params.length} OR COALESCE(citation,'') ILIKE $${params.length} OR content_summary ILIKE $${params.length})`); }
      const { rows } = await db.query(
        `SELECT id, subject_id, parent_id, source_type, title, citation, court, year, jurisdiction,
                content_full, content_summary, coverage_completeness, verification_status, visibility, owner_id, keywords, created_at
           FROM student_workspace.knowledge_sources
          WHERE ${where.join(" AND ")}
          ORDER BY created_at DESC LIMIT 120`,
        params
      );
      // Also surface published Fire Counsel legal_cases & statutes automatically.
      let fcSources = [];
      try {
        const [casesRes, statRes] = await Promise.all([
          db.query("SELECT id::text AS id, case_name, citation, court, year, jurisdiction, COALESCE(ratio_decidendi, material_facts, '') AS body FROM legal_cases WHERE verification_status = 'verified' ORDER BY case_name LIMIT 60"),
          db.query("SELECT id::text AS id, title, short_title, jurisdiction, year FROM statutes WHERE verification_status = 'verified' ORDER BY title LIMIT 40")
        ]);
        for (const c of casesRes.rows) {
          if (q && !`${c.case_name} ${c.citation || ""}`.toLowerCase().includes(q.toLowerCase())) continue;
          if (type && type !== "all" && type !== "case") continue;
          fcSources.push({
            id: `fc-case-${c.id}`, subjectId: "law-library", parentId: null, sourceType: "case",
            title: c.case_name, citation: c.citation, court: c.court, year: c.year, jurisdiction: c.jurisdiction || "Nigeria",
            contentFull: c.body || c.case_name, contentSummary: (c.body || c.case_name).slice(0, 320),
            coverageCompleteness: c.body ? "full" : "excerpt", verificationStatus: "verified",
            visibility: "public", ownerId: null, keywords: [], createdAt: new Date().toISOString()
          });
        }
        for (const s of statRes.rows) {
          if (q && !`${s.title} ${s.short_title || ""}`.toLowerCase().includes(q.toLowerCase())) continue;
          if (type && type !== "all" && type !== "statute_section") continue;
          fcSources.push({
            id: `fc-stat-${s.id}`, subjectId: "law-library", parentId: null, sourceType: "statute_section",
            title: s.title, citation: s.short_title || s.title, court: null, year: s.year, jurisdiction: s.jurisdiction || "Nigeria",
            contentFull: s.title, contentSummary: s.short_title || s.title,
            coverageCompleteness: "partial", verificationStatus: "verified",
            visibility: "public", ownerId: null, keywords: [], createdAt: new Date().toISOString()
          });
        }
      } catch { /* Fire Counsel library tables optional in minimal test DBs */ }

      const mapped = rows.map((r) => ({
        id: r.id, subjectId: r.subject_id, parentId: r.parent_id, sourceType: r.source_type,
        title: r.title, citation: r.citation, court: r.court, year: r.year, jurisdiction: r.jurisdiction,
        contentFull: r.content_full, contentSummary: r.content_summary, coverageCompleteness: r.coverage_completeness,
        verificationStatus: r.verification_status, visibility: r.visibility, ownerId: r.owner_id, keywords: r.keywords || [], createdAt: r.created_at
      }));
      return res.json({ data: { sources: [...mapped, ...fcSources] } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/sources", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 200);
      const content = clean(req.body?.contentFull || req.body?.content, 40_000);
      if (!title || !content) return res.status(400).json({ error: "Add a title and study note text.", code: "VALIDATION_ERROR" });
      const id = `src-${randomUUID().slice(0, 12)}`;
      const subjectId = clean(req.body?.subjectId, 80) || "law-library";
      const sourceType = clean(req.body?.sourceType, 40) || "document";
      const citation = clean(req.body?.citation, 200) || null;
      const summary = clean(req.body?.contentSummary, 400) || content.slice(0, 240);
      await db.query(
        `INSERT INTO student_workspace.knowledge_sources
           (id, subject_id, source_type, title, citation, jurisdiction, content_full, content_summary, coverage_completeness, verification_status, visibility, owner_id)
         VALUES ($1, $2, $3, $4, $5, 'Nigeria', $6, $7, 'full', 'user_uploaded', 'private', $8)`,
        [id, subjectId, sourceType, title, citation, content, summary, req.user.uid]
      );
      return res.status(201).json({ data: { id, subjectId, sourceType, title, citation, contentFull: content, contentSummary: summary, visibility: "private", ownerId: req.user.uid } });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Student Exam Creation, Taking & AI Marking ----------------
  router.get("/exams", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      await sweepStaleWorkspaceDrafts(db, req.user.uid).catch(() => 0);
      // Only examinations the student actually started (or scheduled) are
      // history. 'draft' / 'awaiting_approval' rows with no attempt are the
      // wizard's transient working state, the student never sat them, so
      // they must not appear as dummy examinations in lists or counters.
      const { rows } = await db.query(
        `SELECT e.*, s.name AS subject_name FROM student_workspace.exams e
          LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
         WHERE e.owner_id = $1
           AND NOT (e.status IN ('draft', 'awaiting_approval')
                    AND NOT EXISTS (SELECT 1 FROM student_workspace.exam_attempts a WHERE a.exam_id = e.id))
         ORDER BY e.created_at DESC LIMIT 100`,
        [req.user.uid]
      );
      const exams = await Promise.all(rows.map((r) => hydrateExam(db, r)));
      return res.json({ data: { exams } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exams", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      await sweepStaleWorkspaceDrafts(db, req.user.uid).catch(() => 0);
      const title = clean(req.body?.title, 200);
      if (!title) return res.status(400).json({ error: "Enter an examination title.", code: "VALIDATION_ERROR" });
      let subjectId = clean(req.body?.subjectId, 100) || "contract-law";
      const customCourseName = clean(req.body?.customCourseName, 160);
      const subjExists = await db.query("SELECT id FROM student_workspace.subjects WHERE id = $1", [subjectId]).catch(() => ({ rows: [] }));
      if (!subjExists.rows.length) subjectId = "contract-law";

      const wizardConfig = {
        customCourseName,
        customCourseCode: clean(req.body?.customCourseCode, 40),
        customTopics: toCleanList(req.body?.customTopics, 25),
        customAuthorities: toCleanList(req.body?.customAuthorities, 25),
        customStudyNotes: clean(req.body?.customStudyNotes, 6000),
        assessmentFocus: clean(req.body?.assessmentFocus, 400),
        questionCount: Math.min(15, Math.max(1, Number(req.body?.questionCount) || 3))
      };
      const id = `exam-${randomUUID().slice(0, 12)}`;
      await db.query(
        `INSERT INTO student_workspace.exams
           (id, owner_id, title, subject_id, academic_level, jurisdiction, description, instructions, status,
            duration_minutes, total_marks, pass_mark, difficulty, question_formats, marking_mode,
            custom_rubric_text, allow_hints, randomize_questions, free_navigation, scheduled_start, frozen_snapshot)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12,$13::jsonb,$14,$15,$16,$17,$18,$19,$20::jsonb)`,
        [
          id,
          req.user.uid,
          title,
          subjectId,
          clean(req.body?.academicLevel, 60) || "200 Level",
          clean(req.body?.jurisdiction, 60) || "Nigeria",
          clean(req.body?.description, 1000) || (wizardConfig.customStudyNotes ? wizardConfig.customStudyNotes.slice(0, 400) : ""),
          clean(req.body?.instructions, 2000) || DEFAULT_WORKSPACE_CONFIG.copy.examDefaultInstructions,
          Math.min(240, Math.max(5, Number(req.body?.durationMinutes) || 60)),
          Math.min(200, Math.max(10, Number(req.body?.totalMarks) || 100)),
          Math.min(100, Math.max(10, Number(req.body?.passMark) || 50)),
          clean(req.body?.difficulty, 40) || "intermediate",
          JSON.stringify(Array.isArray(req.body?.questionFormats) && req.body.questionFormats.length ? req.body.questionFormats : ["essay", "problem"]),
          clean(req.body?.markingMode, 40) || "database",
          clean(req.body?.customRubricText, 6000) || null,
          Boolean(req.body?.allowHints),
          Boolean(req.body?.randomizeQuestions),
          req.body?.freeNavigation !== false,
          req.body?.scheduledStart || null,
          JSON.stringify({ wizardConfig })
        ]
      );
      const selections = Array.isArray(req.body?.selections) ? req.body.selections.slice(0, 30) : [];
      for (const sel of selections) {
        await db.query(
          `INSERT INTO student_workspace.exam_source_selections (id, exam_id, source_id, source_type, label, assessment_focus, content_hash)
           VALUES ($1,$2,$3,$4,$5,$6,'selected')`,
          [`sel-${randomUUID().slice(0, 10)}`, id, clean(sel.sourceId, 120), clean(sel.sourceType, 40) || "topic", clean(sel.label, 200), clean(sel.assessmentFocus, 200) || null]
        );
      }
      const { rows } = await db.query("SELECT e.*, s.name AS subject_name FROM student_workspace.exams e LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE e.id = $1", [id]);
      return res.status(201).json({ data: await hydrateExam(db, rows[0]) });
    } catch (error) { return handleError(res, error, "Could not create exam."); }
  });

  router.get("/exams/:examId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query("SELECT e.*, s.name AS subject_name FROM student_workspace.exams e LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE e.id = $1 AND e.owner_id = $2", [req.params.examId, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: "Exam not found.", code: "NOT_FOUND" });
      return res.json({ data: await hydrateExam(db, rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exams/:examId/generate", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query("SELECT e.*, s.name AS subject_name FROM student_workspace.exams e LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE e.id = $1 AND e.owner_id = $2", [req.params.examId, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: "Exam not found.", code: "NOT_FOUND" });
      const examRow = rows[0];
      const selRes = await db.query("SELECT source_id, source_type, label, assessment_focus FROM student_workspace.exam_source_selections WHERE exam_id = $1", [examRow.id]);
      const selections = selRes.rows;
      const sourceIds = selections.map((s) => s.source_id);
      let sources = [];
      if (sourceIds.length) {
        const sRes = await db.query("SELECT id, source_type, title, citation, content_full, content_summary FROM student_workspace.knowledge_sources WHERE id = ANY($1::text[]) AND (visibility = 'public' OR owner_id = $2)", [sourceIds, req.user.uid]).catch(() => ({ rows: [] }));
        sources = sRes.rows.map((r) => ({ id: r.id, sourceType: r.source_type, title: r.title, citation: r.citation, contentFull: r.content_full, contentSummary: r.content_summary }));
      }
      const savedWizard = examRow.frozen_snapshot?.wizardConfig || {};
      const reqTopics = toCleanList(req.body?.customTopics, 25).length
        ? toCleanList(req.body?.customTopics, 25)
        : Array.isArray(savedWizard.customTopics) ? savedWizard.customTopics : [];
      const reqAuthorities = toCleanList(req.body?.customAuthorities, 25).length
        ? toCleanList(req.body?.customAuthorities, 25)
        : Array.isArray(savedWizard.customAuthorities) ? savedWizard.customAuthorities : [];
      const reqNotes = clean(req.body?.customStudyNotes, 6000) || savedWizard.customStudyNotes || "";
      const reqFocus = clean(req.body?.assessmentFocus, 400) || savedWizard.assessmentFocus || "";
      const mergedTopics = reqTopics.length ? reqTopics : selections.map((s) => s.label).filter(Boolean);
      const mergedAuthorities = [
        ...reqAuthorities,
        ...selections.filter((s) => s.source_type === "case" || s.source_type === "statute_section").map((s) => s.label).filter(Boolean)
      ];

      const generated = await generateExamWithVictorious({
        env, db, userId: req.user.uid,
        title: examRow.title,
        subjectName: clean(req.body?.customCourseName, 160) || savedWizard.customCourseName || examRow.subject_name || examRow.title,
        academicLevel: examRow.academic_level,
        jurisdiction: examRow.jurisdiction,
        difficulty: examRow.difficulty,
        questionCount: Number(req.body?.questionCount) || Number(savedWizard.questionCount) || 3,
        totalMarks: Number(examRow.total_marks) || 100,
        questionFormats: Array.isArray(examRow.question_formats) ? examRow.question_formats : ["essay", "problem"],
        topics: mergedTopics,
        authorities: [...new Set(mergedAuthorities)],
        customNotes: reqNotes,
        assessmentFocus: reqFocus,
        sources,
        markingMode: examRow.marking_mode,
        customRubricText: examRow.custom_rubric_text || "",
        fetchImpl
      });

      await db.query("DELETE FROM student_workspace.exam_questions WHERE exam_id = $1", [examRow.id]);
      for (let i = 0; i < generated.questions.length; i++) {
        const q = generated.questions[i];
        const qid = `q-${randomUUID().slice(0, 12)}`;
        await db.query(
          `INSERT INTO student_workspace.exam_questions (id, exam_id, question_order, question_type, question_text, marks, expected_outcomes, source_references)
           VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
          [qid, examRow.id, i + 1, q.questionType, q.questionText, q.marks, JSON.stringify(q.expectedOutcomes), JSON.stringify(q.sourceReferences)]
        );
        await db.query(
          `INSERT INTO student_workspace.exam_rubrics (id, exam_id, question_id, version, rubric_json, source_references, status)
           VALUES ($1,$2,$3,1,$4::jsonb,$5::jsonb,'approved')`,
          [`rub-${randomUUID().slice(0, 12)}`, examRow.id, qid, JSON.stringify({ ...q.rubric, maxMarks: q.marks }), JSON.stringify(q.sourceReferences)]
        );
      }
      const nextSnapshot = {
        ...(examRow.frozen_snapshot || {}),
        coverageWarnings: generated.coverageWarnings,
        provider: "victorious",
        generatedAt: new Date().toISOString()
      };
      await db.query("UPDATE student_workspace.exams SET status = 'awaiting_approval', frozen_snapshot = $1::jsonb, updated_at = now() WHERE id = $2", [
        JSON.stringify(nextSnapshot),
        examRow.id
      ]);
      const updated = await db.query("SELECT e.*, s.name AS subject_name FROM student_workspace.exams e LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE e.id = $1", [examRow.id]);
      return res.json({ data: await hydrateExam(db, updated.rows[0]) });
    } catch (error) { return handleError(res, error, "AI exam generation failed."); }
  });

  router.put("/exams/:examId/paper", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query("SELECT * FROM student_workspace.exams WHERE id = $1 AND owner_id = $2", [req.params.examId, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: "Exam not found.", code: "NOT_FOUND" });
      const existing = rows[0];
      const nextTitle = clean(req.body?.title, 240) || existing.title;
      const nextDuration = req.body?.durationMinutes != null ? Math.max(5, Math.min(180, Number(req.body.durationMinutes) || existing.duration_minutes)) : existing.duration_minutes;
      const nextScheduledStart = req.body?.scheduledStart ? new Date(req.body.scheduledStart).toISOString() : existing.scheduled_start;
      const questions = Array.isArray(req.body?.questions) ? req.body.questions.slice(0, 20) : null;
      let nextTotalMarks = existing.total_marks;
      if (questions) {
        await db.query("DELETE FROM student_workspace.exam_questions WHERE exam_id = $1", [req.params.examId]);
        let totalMarks = 0;
        for (let i = 0; i < questions.length; i++) {
          const q = questions[i];
          const qid = clean(q.id, 80) || `q-${randomUUID().slice(0, 12)}`;
          const m = Math.max(1, Number(q.marks) || 10);
          totalMarks += m;
          await db.query(
            `INSERT INTO student_workspace.exam_questions (id, exam_id, question_order, question_type, question_text, marks, expected_outcomes, source_references)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)`,
            [qid, req.params.examId, i + 1, clean(q.questionType, 60) || "essay", clean(q.questionText, 4000), m, JSON.stringify(q.expectedOutcomes || []), JSON.stringify(q.sourceReferences || [])]
          );
          if (q.rubric) {
            await db.query(
              `INSERT INTO student_workspace.exam_rubrics (id, exam_id, question_id, version, rubric_json, source_references, status)
               VALUES ($1,$2,$3,1,$4::jsonb,$5::jsonb,'frozen')`,
              [`rub-${randomUUID().slice(0, 12)}`, req.params.examId, qid, JSON.stringify(q.rubric), JSON.stringify(q.sourceReferences || [])]
            );
          }
        }
        nextTotalMarks = totalMarks;
      }
      const nextStatus = req.body?.publishImmediate ? "open" : (clean(req.body?.status, 40) || "open");
      await db.query(
        "UPDATE student_workspace.exams SET title = $1, duration_minutes = $2, scheduled_start = $3, status = $4, total_marks = $5, updated_at = now() WHERE id = $6",
        [nextTitle, nextDuration, nextScheduledStart, nextStatus, nextTotalMarks, req.params.examId]
      );
      const linkedHallId = existing.frozen_snapshot?.hallExamId || null;
      if (linkedHallId) {
        const hallCheck = await db.query("SELECT id, status FROM exams WHERE id = $1 AND owner_uid = $2", [linkedHallId, req.user.uid]).catch(() => ({ rows: [] }));
        if (hallCheck.rows.length && hallCheck.rows[0].status === "draft") {
          const durSec = Math.max(120, Math.round(Number(nextDuration || 60) * 60));
          await db.query(
            `UPDATE exams SET title = $1,
               format_snapshot = format_snapshot || jsonb_build_object('title', $1::text, 'duration_seconds', $2::int, 'total_marks', $3::int),
               updated_at = now()
             WHERE id = $4 AND owner_uid = $5`,
            [nextTitle, durSec, Number(nextTotalMarks || 100), linkedHallId, req.user.uid]
          ).catch(() => {});
          if (questions && questions.length) {
            await db.query("DELETE FROM exam_questions WHERE exam_id = $1", [linkedHallId]).catch(() => {});
            for (let i = 0; i < questions.length; i++) {
              const q = questions[i];
              const guide = q.rubric ? clean(`${q.rubric.modelAnswerOutline || ""}\n${(q.rubric.criteria || []).map((c) => `- ${c.criterion} (${c.maxMarks} marks)`).join("\n")}`, 6000) : "";
              await db.query(
                `INSERT INTO exam_questions (exam_id, question_number, content, marks, question_type, options, answer_key, marking_guide, source_references)
                 VALUES ($1,$2,$3,$4,'essay','[]'::jsonb,NULL,$5,$6::jsonb)`,
                [linkedHallId, i + 1, clean(q.questionText, 4000), Math.min(100, Math.max(1, Number(q.marks) || 10)), guide, JSON.stringify(q.sourceReferences || [])]
              ).catch(() => {});
            }
          }
        }
      }
      const updated = await db.query("SELECT e.*, s.name AS subject_name FROM student_workspace.exams e LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE e.id = $1", [req.params.examId]);
      return res.json({ data: await hydrateExam(db, updated.rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exams/:examId/open-hall", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { examId, created } = await ensureHallExamFromWorkspaceExam({
        db,
        env,
        uid: req.user.uid,
        workspaceExamId: req.params.examId,
        fetchImpl
      });
      return res.status(created ? 201 : 200).json({
        data: {
          examId,
          hallExamId: examId,
          hallUrl: `/examiner?exam_id=${encodeURIComponent(examId)}&from=student`,
          created,
          provider: "victorious"
        }
      });
    } catch (error) { return handleError(res, error, "Could not open this examination in the Exam Hall."); }
  });

  // Abandoned wizard drafts (never attempted) older than this are swept
  // opportunistically on list/create, owner decision, 28 Dec 2026. A paper
  // with any attempt is never swept, however old.
  const WORKSPACE_DRAFT_TTL_DAYS = 7;

  async function sweepStaleWorkspaceDrafts(db, uid) {
    try {
      const stale = await db.query(
        `SELECT e.id FROM student_workspace.exams e
          WHERE e.owner_id = $1 AND e.status IN ('draft', 'awaiting_approval')
            AND e.created_at < NOW() - ($2::int * interval '1 day')
            AND NOT EXISTS (SELECT 1 FROM student_workspace.exam_attempts a WHERE a.exam_id = e.id)`,
        [uid, WORKSPACE_DRAFT_TTL_DAYS]
      ).catch(() => ({ rows: [] }));
      if (!stale.rows.length) return 0;
      const ids = stale.rows.map((r) => r.id);
      await deleteLinkedHallExams(db, uid, ids).catch(() => 0);
      const removed = await db.query(
        "DELETE FROM student_workspace.exams WHERE id = ANY($1::text[]) AND owner_id = $2",
        [ids, uid]
      ).catch(() => ({ rowCount: 0 }));
      return removed.rowCount || 0;
    } catch { return 0; }
  }

  // Workspace submissions store a "latest score" memory fact; once the take
  // (or its exam/history) is deleted that fact is stale and must go too.
  async function clearStaleExamFocusMemory(db, uid) {
    await db.query(
      "DELETE FROM ai_learner_memory WHERE firebase_uid = $1 AND key = 'exam_focus' AND value LIKE '%(latest score %'",
      [uid]
    ).catch(() => {});
  }

  async function resolveLinkedHallExamIds(db, uid, workspaceRows) {
    const ids = new Set();
    for (const row of workspaceRows || []) {
      const v = row?.frozen_snapshot?.hallExamId;
      if (/^[0-9a-f-]{36}$/i.test(String(v || ""))) ids.add(String(v));
    }
    const wsIds = (workspaceRows || []).map((r) => r?.id).filter(Boolean);
    if (wsIds.length) {
      const found = await db.query(
        `SELECT id FROM exams WHERE owner_uid = $1 AND format_snapshot->>'workspace_exam_id' = ANY($2::text[])`,
        [uid, wsIds]
      ).catch(() => ({ rows: [] }));
      for (const row of found.rows) ids.add(String(row.id));
    }
    return [...ids];
  }

  async function cleanupSessionsEvidence(db, sessions) {
    const byStudent = new Map();
    for (const s of sessions || []) {
      if (!s?.id || !s?.student_uid) continue;
      if (!byStudent.has(s.student_uid)) byStudent.set(s.student_uid, []);
      byStudent.get(s.student_uid).push(String(s.id));
    }
    for (const [studentUid, sessionIds] of byStudent) {
      try { await removeExamResultEvidence(db, studentUid, sessionIds); }
      catch (error) { console.warn("Exam evidence cleanup failed:", error?.code || error?.name || "unknown"); }
    }
  }

  // Linked Exam Hall copies owned by this student (best-effort: the hall
  // tables may not exist on a partially migrated database). Deleting a
  // workspace examination must not leave its hall twin behind as a dummy.
  async function deleteLinkedHallExams(db, uid, workspaceExamIds) {
    if (!workspaceExamIds.length) return 0;
    try {
      const { rows } = await db.query(
        `SELECT id FROM exams WHERE owner_uid = $1 AND format_snapshot->>'workspace_exam_id' = ANY($2::text[])`,
        [uid, workspaceExamIds]
      ).catch(() => ({ rows: [] }));
      let deleted = 0;
      for (const row of rows) {
        const removed = await db.query("DELETE FROM exams WHERE id = $1 AND owner_uid = $2", [row.id, uid]).catch(() => ({ rowCount: 0 }));
        deleted += removed.rowCount || 0;
      }
      return deleted;
    } catch { return 0; }
  }

  // Clear the student's whole workspace exam history: every workspace
  // examination they own (attempts cascade) plus the linked Exam Hall
  // copies. Registered before /exams/:examId so "history" is never read
  // as an examination id.
  router.delete("/exams/history", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const mine = await db.query("SELECT id, frozen_snapshot FROM student_workspace.exams WHERE owner_id = $1", [req.user.uid]).catch(() => ({ rows: [] }));
      // Full cleanup: hall sessions (and their exam evidence) on linked
      // papers go before the papers themselves.
      const allHallIds = await resolveLinkedHallExamIds(db, req.user.uid, mine.rows || []);
      if (allHallIds.length) {
        const sessions = await db.query(
          "SELECT id, student_uid FROM exam_sessions WHERE exam_id = ANY($1::uuid[])",
          [allHallIds]
        ).catch(() => ({ rows: [] }));
        await cleanupSessionsEvidence(db, sessions.rows);
      }
      const hallIds = new Set(allHallIds);
      let deletedHallExams = 0;
      for (const hallId of hallIds) {
        const removed = await db.query("DELETE FROM exams WHERE id = $1 AND owner_uid = $2", [hallId, req.user.uid]).catch(() => ({ rowCount: 0 }));
        deletedHallExams += removed.rowCount || 0;
      }
      deletedHallExams += await deleteLinkedHallExams(db, req.user.uid, (mine.rows || []).map((r) => r.id));
      const removed = await db.query("DELETE FROM student_workspace.exams WHERE owner_id = $1", [req.user.uid]);
      await clearStaleExamFocusMemory(db, req.user.uid);
      return res.json({ data: { deleted_exams: removed.rowCount || 0, deleted_hall_exams: deletedHallExams } });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/exams/:examId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query("SELECT id, frozen_snapshot FROM student_workspace.exams WHERE id = $1 AND owner_id = $2", [req.params.examId, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: "Exam not found.", code: "NOT_FOUND" });
      const linkedHallId = rows[0].frozen_snapshot?.hallExamId;
      const allHallIds = await resolveLinkedHallExamIds(db, req.user.uid, rows);
      if (allHallIds.length) {
        const sessions = await db.query(
          "SELECT id, student_uid FROM exam_sessions WHERE exam_id = ANY($1::uuid[])",
          [allHallIds]
        ).catch(() => ({ rows: [] }));
        await cleanupSessionsEvidence(db, sessions.rows);
      }
      if (/^[0-9a-f-]{36}$/i.test(String(linkedHallId || ""))) {
        await db.query("DELETE FROM exams WHERE id = $1 AND owner_uid = $2", [linkedHallId, req.user.uid]).catch(() => {});
      }
      await deleteLinkedHallExams(db, req.user.uid, [rows[0].id]);
      await clearStaleExamFocusMemory(db, req.user.uid);
      await db.query("DELETE FROM student_workspace.exams WHERE id = $1 AND owner_id = $2", [req.params.examId, req.user.uid]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.get("/exam-attempts", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT a.*, e.title AS exam_title, s.name AS subject_name
           FROM student_workspace.exam_attempts a
           JOIN student_workspace.exams e ON e.id = a.exam_id
           LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
          WHERE a.student_id = $1 ORDER BY a.created_at DESC LIMIT 100`,
        [req.user.uid]
      );
      const attempts = await Promise.all(rows.map((r) => hydrateAttempt(db, r)));
      return res.json({ data: { attempts } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exams/:examId/attempts", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query("SELECT * FROM student_workspace.exams WHERE id = $1 AND owner_id = $2", [req.params.examId, req.user.uid]);
      if (!rows.length) return res.status(404).json({ error: "Exam not found.", code: "NOT_FOUND" });
      const exam = rows[0];
      const active = await db.query("SELECT * FROM student_workspace.exam_attempts WHERE exam_id = $1 AND student_id = $2 AND status = 'in_progress' LIMIT 1", [exam.id, req.user.uid]);
      if (active.rows.length) return res.json({ data: await hydrateAttempt(db, { ...active.rows[0], exam_title: exam.title }) });
      const attemptId = `att-${randomUUID().slice(0, 12)}`;
      const deadlineAt = new Date(Date.now() + (Number(exam.duration_minutes) || 60) * 60_000);
      await db.query(
        `INSERT INTO student_workspace.exam_attempts (id, exam_id, student_id, status, started_at, deadline_at)
         VALUES ($1,$2,$3,'in_progress',now(),$4)`,
        [attemptId, exam.id, req.user.uid, deadlineAt]
      );
      await db.query("UPDATE student_workspace.exams SET status = 'in_progress', updated_at = now() WHERE id = $1 AND status IN ('open','scheduled','awaiting_approval','draft')", [exam.id]);
      const created = await db.query("SELECT a.*, e.title AS exam_title, s.name AS subject_name FROM student_workspace.exam_attempts a JOIN student_workspace.exams e ON e.id = a.exam_id LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id WHERE a.id = $1", [attemptId]);
      return res.status(201).json({ data: await hydrateAttempt(db, created.rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/exam-attempts/:attemptId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT a.*, e.title AS exam_title, s.name AS subject_name
           FROM student_workspace.exam_attempts a JOIN student_workspace.exams e ON e.id = a.exam_id LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
          WHERE a.id = $1 AND a.student_id = $2`,
        [req.params.attemptId, req.user.uid]
      );
      if (!rows.length) return res.status(404).json({ error: "Attempt not found.", code: "NOT_FOUND" });
      const attempt = await hydrateAttempt(db, rows[0]);
      return res.json({ data: { ...attempt, serverTime: new Date().toISOString() } });
    } catch (error) { return handleError(res, error); }
  });

  // Delete one of the student's own takes (attempt) without deleting the
  // examination paper. Answers, files and grading rows cascade with it.
  router.delete("/exam-attempts/:attemptId", async (req, res) => {
    try {
      await ensureUser(req);
      const removed = await poolProvider().query(
        "DELETE FROM student_workspace.exam_attempts WHERE id = $1 AND student_id = $2 RETURNING id",
        [req.params.attemptId, req.user.uid]
      );
      if (!removed.rowCount) return res.status(404).json({ error: "Exam attempt not found.", code: "NOT_FOUND" });
      // Full cleanup: the "latest score" memory fact and any hall take
      // evidence for this attempt go with it.
      try { await clearStaleExamFocusMemory(poolProvider(), req.user.uid); }
      catch (error) { console.warn("Exam focus cleanup failed:", error?.code || error?.name || "unknown"); }
      try { await removeExamResultEvidence(poolProvider(), req.user.uid, [req.params.attemptId]); }
      catch (error) { console.warn("Exam evidence cleanup failed:", error?.code || error?.name || "unknown"); }
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.put("/exam-attempts/:attemptId/answers/:questionId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const att = await db.query("SELECT id, status FROM student_workspace.exam_attempts WHERE id = $1 AND student_id = $2", [req.params.attemptId, req.user.uid]);
      if (!att.rows.length) return res.status(404).json({ error: "Attempt not found.", code: "NOT_FOUND" });
      if (att.rows[0].status !== "in_progress") return res.status(409).json({ error: "This exam attempt is already submitted.", code: "ATTEMPT_FROZEN" });
      await db.query(
        `INSERT INTO student_workspace.exam_answers (id, attempt_id, question_id, answer_text, flagged_for_review, answer_revision, saved_at)
         VALUES ($1,$2,$3,$4,$5,1,now())
         ON CONFLICT (attempt_id, question_id) DO UPDATE SET
           answer_text = EXCLUDED.answer_text,
           flagged_for_review = EXCLUDED.flagged_for_review,
           answer_revision = student_workspace.exam_answers.answer_revision + 1,
           saved_at = now()`,
        [`ans-${randomUUID().slice(0, 10)}`, req.params.attemptId, req.params.questionId, clean(req.body?.answerText, 20_000), Boolean(req.body?.flaggedForReview)]
      );
      return res.json({ data: { saved: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exam-attempts/:attemptId/submit", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT a.*, e.title AS exam_title, e.subject_id, s.name AS subject_name
           FROM student_workspace.exam_attempts a
           JOIN student_workspace.exams e ON e.id = a.exam_id
           LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
          WHERE a.id = $1 AND a.student_id = $2`,
        [req.params.attemptId, req.user.uid]
      );
      if (!rows.length) return res.status(404).json({ error: "Attempt not found.", code: "NOT_FOUND" });
      const att = rows[0];
      await db.query("UPDATE student_workspace.exam_attempts SET status = 'grading', submitted_at = COALESCE(submitted_at, now()) WHERE id = $1", [att.id]);

      const [qRes, rubRes, ansRes, filesRes] = await Promise.all([
        db.query("SELECT * FROM student_workspace.exam_questions WHERE exam_id = $1 ORDER BY question_order", [att.exam_id]),
        db.query("SELECT * FROM student_workspace.exam_rubrics WHERE exam_id = $1", [att.exam_id]),
        db.query("SELECT * FROM student_workspace.exam_answers WHERE attempt_id = $1", [att.id]),
        db.query("SELECT question_id, filename, transcription_text FROM student_workspace.exam_answer_files WHERE attempt_id = $1", [att.id]).catch(() => ({ rows: [] }))
      ]);
      const rubByQ = new Map(rubRes.rows.map((r) => [r.question_id, r.rubric_json]));
      const ansByQ = new Map(ansRes.rows.map((a) => [a.question_id, a.answer_text || ""]));
      const filesByQ = new Map();
      for (const f of filesRes.rows) {
        if (!f.transcription_text) continue;
        const key = f.question_id || "*";
        const arr = filesByQ.get(key) || [];
        arr.push(`[Uploaded script: ${f.filename}]\n${f.transcription_text}`);
        filesByQ.set(key, arr);
      }

      let totalAwarded = 0;
      let totalMax = 0;
      try {
        for (const q of qRes.rows) {
          const maxM = Number(q.marks) || 10;
          totalMax += maxM;
          const uploadedParts = [...(filesByQ.get(q.id) || []), ...(qRes.rows.length === 1 ? (filesByQ.get("*") || []) : [])];
          const combinedAnswer = [ansByQ.get(q.id) || "", ...uploadedParts].filter((s) => String(s || "").trim()).join("\n\n");
          const grade = await markExamAnswerWithVictorious({
            env, db, userId: req.user.uid,
            examTitle: att.exam_title,
            subjectName: att.subject_name || "",
            questionText: q.question_text,
            maxMarks: maxM,
            rubric: rubByQ.get(q.id) || null,
            answerText: combinedAnswer
          });
          totalAwarded += grade.awardedMarks;
          await db.query("DELETE FROM student_workspace.exam_grading_results WHERE attempt_id = $1 AND question_id = $2", [att.id, q.id]);
          await db.query(
            `INSERT INTO student_workspace.exam_grading_results (id, attempt_id, question_id, awarded_marks, maximum_marks, feedback_json, confidence, review_required)
             VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8)`,
            [`gr-${randomUUID().slice(0, 10)}`, att.id, q.id, grade.awardedMarks, maxM, JSON.stringify(grade.feedback), grade.confidence, grade.reviewRequired]
          );
        }
      } catch (gradeErr) {
        await db.query("UPDATE student_workspace.exam_attempts SET status = 'grading_failed', grading_error = $1 WHERE id = $2", [clean(gradeErr?.message || "AI marking failed.", 500), att.id]).catch(() => {});
        throw gradeErr;
      }
      const pct = totalMax > 0 ? Math.round((totalAwarded / totalMax) * 1000) / 10 : 0;
      const passed = pct >= 50;
      const label = gradeLabel(pct);
      await db.query(
        `UPDATE student_workspace.exam_attempts SET status = 'results_ready', submitted_at = COALESCE(submitted_at, now()),
                total_awarded_marks = $1, percentage = $2, grade_label = $3, passed = $4, grading_error = NULL WHERE id = $5`,
        [totalAwarded, pct, label, passed, att.id]
      );
      await db.query("UPDATE student_workspace.exams SET status = 'results_ready', updated_at = now() WHERE id = $1", [att.exam_id]);
      if (att.subject_name) await upsertLearnerMemoryFact(db, req.user.uid, "exam_focus", `${att.subject_name} (latest score ${pct}%)`, "course");

      const finalRes = await db.query(
        `SELECT a.*, e.title AS exam_title, s.name AS subject_name
           FROM student_workspace.exam_attempts a JOIN student_workspace.exams e ON e.id = a.exam_id LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
          WHERE a.id = $1`,
        [att.id]
      );
      return res.json({ data: await hydrateAttempt(db, finalRes.rows[0]) });
    } catch (error) { return handleError(res, error, "AI marking failed."); }
  });

  // ---------------- AI Flashcards (Victorious AI router) ----------------
  // The flashcards system stores decks/cards/SM-2 reviews in Firestore via the
  // client's cloudSync service. These routes only handle the four AI functions
  // (generate, refine, grade, tts) and return AI results without Postgres writes.
  const FLASHCARD_CARD_TYPES = ["Principle", "Case Law", "Statute", "Scenario", "Cloze"];
  const normalizeFlashcardCardType = (raw) =>
    FLASHCARD_CARD_TYPES.includes(raw) ? raw : "Principle";
  const ALLOWED_FLASHCARD_ATTACHMENT_MIME = new Set([
    "text/plain", "text/markdown", "text/csv", "application/pdf",
    "image/png", "image/jpeg", "image/webp", "image/gif"
  ]);
  const ALLOWED_FLASHCARD_TTS_VOICES = new Set(["Kore", "Charon", "Puck", "Aoede"]);

  router.post("/flashcards/generate", async (req, res) => {
    try {
      await ensureUser(req);
      const mode = ["notes", "upload"].includes(clean(req.body?.mode, 20)) ? clean(req.body?.mode, 20) : "topic";
      const prompt = clean(req.body?.prompt, 24_000);
      const course = clean(req.body?.course, 120) || "General Law";
      const focusFormat = clean(req.body?.focusFormat, 80) || "Mixed";
      const difficulty = clean(req.body?.difficulty, 80) || "Intermediate";
      const jurisdiction = clean(req.body?.jurisdiction, 80) || "Nigerian Law";
      const countRaw = Number(req.body?.count);
      const count = Number.isFinite(countRaw) ? Math.min(20, Math.max(3, Math.round(countRaw))) : 8;

      const attachment = req.body?.attachment;
      const hasAttachment = Boolean(
        attachment && typeof attachment.data === "string" && attachment.data.length > 0 &&
        typeof attachment.mimeType === "string" && ALLOWED_FLASHCARD_ATTACHMENT_MIME.has(attachment.mimeType)
      );

      if (!prompt && !hasAttachment) {
        return res.status(400).json({ error: "Please enter a legal topic, paste study notes, or upload a document.", code: "VALIDATION_ERROR" });
      }

      // Extract text from text attachments so it can be passed to the text-only
      // Victorious router. Image/PDF binary content cannot be sent; the filename
      // is noted so the model can still focus the generation.
      let attachmentText = "";
      if (hasAttachment && attachment) {
        const isText = /^text\//.test(attachment.mimeType) || attachment.mimeType === "application/pdf";
        if (isText) attachmentText = String(attachment.data).slice(0, 20_000);
      }

      const clozeInstruction = focusFormat === "Cloze Deletions"
        ? "CRITICAL: Every card MUST have cardType set to 'Cloze' and its front MUST contain 1-3 Anki cloze deletions wrapped in {{c1::hidden phrase}} syntax so students fill in the exact rule, section number, or test element."
        : "You may mix standard Q&A cards with occasional 'Cloze' cards using {{c1::hidden text}} syntax where verbatim statutory tests or elements are best memorized that way.";

      const systemInstruction = [
        "You are Fire Counsel's senior legal educator creating Anki-grade spaced-repetition flashcards.",
        "Follow Anki's Minimum Information Principle: each card tests ONE crisp, unambiguous legal rule, holding, exception, statutory section, or element so reviews stay fast and sharp.",
        `Primary jurisdiction: ${jurisdiction}. When Nigerian Law is selected, cite authentic Nigerian statutes (e.g., CFRN 1999 (as amended), Evidence Act 2011, Land Use Act 1978, CAMA 2020, ACJA 2015, Criminal Code/Penal Code) and leading Nigerian & persuasive common law decisions only when confident they are accurate. Never fabricate case citations or section numbers.`,
        clozeInstruction,
        "Ensure every card has a concise, non-spoiling hint and a crisp exam takeaway.",
        `Produce exactly ${count} distinct flashcards.`
      ].join(" ");

      const userBrief = [
        `Mode: ${mode === "topic" ? "Legal Topic / Prompt" : mode === "notes" ? "Pasted Study Notes" : "Uploaded Document / Notes"}`,
        `Course / Subject: ${course}`,
        `Card Focus Format: ${focusFormat}`,
        `Difficulty Level: ${difficulty}`,
        `Jurisdiction: ${jurisdiction}`,
        `Requested Card Count: ${count}`,
        prompt ? `\nSource material / prompt:\n"""\n${prompt}\n"""` : "",
        attachmentText ? `\nAttached document text:\n"""\n${attachmentText}\n"""` : "",
        !prompt && hasAttachment && !attachmentText ? `\nAn attachment (${clean(attachment?.name, 200)}) was provided but its binary content could not be processed by the text AI. Generate cards on the stated topic using your legal knowledge.` : ""
      ].filter(Boolean).join("\n");

      const result = await callUnifiedVictorious({
        env,
        system: systemInstruction,
        userPrompt: userBrief,
        json: true,
        temperature: 0.25,
        maxTokens: 4096,
        fetchImpl
      });

      const parsed = result.data || {};
      const rawCards = Array.isArray(parsed.cards) ? parsed.cards : [];
      const normalizedCards = rawCards
        .filter((c) => c && typeof c.front === "string" && typeof c.back === "string" && c.front.trim() && c.back.trim())
        .map((c) => ({
          cardType: normalizeFlashcardCardType(c.cardType),
          front: String(c.front).trim(),
          back: String(c.back).trim(),
          authority: typeof c.authority === "string" ? c.authority.trim() : "",
          hint: typeof c.hint === "string" ? c.hint.trim() : "",
          takeaway: typeof c.takeaway === "string" ? c.takeaway.trim() : ""
        }));

      if (normalizedCards.length === 0) {
        return res.status(502).json({ error: "The model did not return a valid flashcard deck. Please try again or refine your prompt.", code: "PROVIDER_INVALID_RESPONSE" });
      }

      return res.status(201).json({
        data: {
          title: typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : (prompt.slice(0, 60) || "Untitled Legal Deck"),
          course: typeof parsed.course === "string" && parsed.course.trim() ? parsed.course.trim() : course,
          summary: typeof parsed.summary === "string" ? parsed.summary.trim() : "",
          jurisdiction,
          difficulty,
          cards: normalizedCards,
          provider: result.provider
        }
      });
    } catch (error) { return handleError(res, error, "Could not generate flashcards."); }
  });

  router.post("/flashcards/refine", async (req, res) => {
    try {
      await ensureUser(req);
      const action = clean(req.body?.action, 40);
      const card = req.body?.card;
      const course = clean(req.body?.course, 120) || "General Law";
      const jurisdiction = clean(req.body?.jurisdiction, 80) || "Nigerian Law";

      if (!action || !card || typeof card.front !== "string" || typeof card.back !== "string") {
        return res.status(400).json({ error: "A valid card and refinement action are required.", code: "VALIDATION_ERROR" });
      }

      const actionDirective = {
        simplify: "Simplify this card using Anki's Minimum Information Principle so it can be recalled in under 5 seconds while staying legally accurate.",
        expand: "Expand the back with sharper doctrinal nuance, key elements/tests, exceptions, and any relevant authority notes.",
        scenario: "Transform this card into a crisp exam problem scenario (Scenario type) testing the same legal rule, with a structured IRAC back.",
        cloze: "Convert this card into an Anki Cloze deletion card (cardType: 'Cloze') with 1-2 exact key phrases wrapped in {{c1::hidden phrase}} syntax in the front field, keeping supporting explanation on the back.",
        followup: "Create a brand-new companion follow-up flashcard testing an important exception, distinction, or next-step doctrine related to this card."
      };
      const directive = actionDirective[action];
      if (!directive) return res.status(400).json({ error: "Unsupported refinement action.", code: "VALIDATION_ERROR" });

      const result = await callUnifiedVictorious({
        env,
        system: `You are Fire Counsel's senior legal tutor specializing in ${jurisdiction} (${course}). Never fabricate case report citations.`,
        userPrompt: `Task: ${directive}\n\nExisting Card:\nType: ${clean(card.cardType, 40) || "Principle"}\nFront: ${String(card.front).slice(0, 2000)}\nBack: ${String(card.back).slice(0, 4000)}\nAuthority: ${clean(card.authority, 500)}\nHint: ${clean(card.hint, 500)}\nTakeaway: ${clean(card.takeaway, 500)}`,
        json: true,
        temperature: 0.25,
        maxTokens: 4096,
        fetchImpl
      });

      const parsed = result.data || {};
      if (!parsed.front || !parsed.back) {
        return res.status(502).json({ error: "Could not refine this flashcard. Please try again.", code: "PROVIDER_INVALID_RESPONSE" });
      }

      return res.json({
        data: {
          cardType: normalizeFlashcardCardType(parsed.cardType),
          front: String(parsed.front).trim(),
          back: String(parsed.back).trim(),
          authority: typeof parsed.authority === "string" ? parsed.authority.trim() : "",
          hint: typeof parsed.hint === "string" ? parsed.hint.trim() : "",
          takeaway: typeof parsed.takeaway === "string" ? parsed.takeaway.trim() : ""
        }
      });
    } catch (error) { return handleError(res, error, "Could not refine flashcard."); }
  });

  router.post("/flashcards/grade", async (req, res) => {
    try {
      await ensureUser(req);
      const spoken = clean(req.body?.spoken, 1500);
      const front = clean(req.body?.front, 2000);
      const back = clean(req.body?.back, 3000);
      const authority = clean(req.body?.authority, 500);
      const takeaway = clean(req.body?.takeaway, 500);

      if (!spoken || !front || !back) {
        return res.status(400).json({ error: "Spoken answer, question, and model answer are required.", code: "VALIDATION_ERROR" });
      }

      const result = await callUnifiedVictorious({
        env,
        system: "You are Fire Counsel's oral examiner grading a law student's spoken flashcard answer by legal meaning, NOT exact wording. Accept accurate paraphrases and ordinary speech-to-text typos of case names or legal terms. Mark correct=true if the student captured the core legal principle or outcome (score >= 65). List specific missing elements briefly so the student learns fast.",
        userPrompt: [
          `Question:\n${front}`,
          `Model Answer:\n${back}`,
          authority ? `Authority:\n${authority}` : "",
          takeaway ? `Key Takeaway:\n${takeaway}` : "",
          `Student's Spoken Answer:\n"${spoken}"`
        ].filter(Boolean).join("\n\n"),
        json: true,
        temperature: 0.25,
        maxTokens: 4096,
        fetchImpl
      });

      const parsed = result.data || {};
      if (typeof parsed.score !== "number") {
        return res.status(502).json({ error: "Could not grade spoken answer.", code: "PROVIDER_INVALID_RESPONSE" });
      }

      const score = Math.max(0, Math.min(100, Math.round(parsed.score)));
      const correct = typeof parsed.correct === "boolean" ? parsed.correct : score >= 65;
      const feedback = typeof parsed.feedback === "string" && parsed.feedback.trim()
        ? parsed.feedback.trim()
        : correct ? "Core legal rule captured accurately." : "Missed key elements of the rule — review the card back.";
      const missedPoints = Array.isArray(parsed.missedPoints)
        ? parsed.missedPoints.filter((x) => typeof x === "string" && x.trim()).slice(0, 3)
        : [];
      const matchedKeywords = Array.isArray(parsed.matchedKeywords)
        ? parsed.matchedKeywords.filter((x) => typeof x === "string" && x.trim()).slice(0, 4)
        : [];

      return res.json({ data: { correct, score, feedback, missedPoints, matchedKeywords } });
    } catch (error) { return handleError(res, error, "Could not grade spoken answer."); }
  });

  // Victorious is a text-only AI router and cannot synthesize audio. The client
  // detects this failure and gracefully falls back to the browser's built-in
  // speechSynthesis, so TTS still works without a new Gemini/audio endpoint.
  router.post("/flashcards/tts", async (req, res) => {
    try {
      await ensureUser(req);
      return res.status(501).json({
        error: "Speech synthesis is not available through the Victorious text AI router. The client will use the browser's built-in speech synthesis instead.",
        code: "TTS_NOT_AVAILABLE"
      });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- AI Legal Author / Writing Studio ("many authors") ----------------
  router.get("/authors/options", (_req, res) => {
    return res.json({ data: { types: LEGAL_AUTHOR_TYPES, styles: LEGAL_AUTHOR_STYLES } });
  });

  router.get("/authors/drafts", async (req, res) => {
    try {
      await ensureUser(req);
      const { rows } = await poolProvider().query(
        "SELECT * FROM student_workspace.legal_author_drafts WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 100",
        [req.user.uid]
      );
      return res.json({ data: { drafts: rows.map(mapAuthorDraft) } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/authors/generate", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const docType = clean(req.body?.docType, 40) || "case_brief";
      const authorStyle = clean(req.body?.authorStyle, 120) || "Nigerian Law Academic";
      const topic = clean(req.body?.topic, 400);
      const title = clean(req.body?.title, 240);
      const courseName = clean(req.body?.courseName, 160);
      const instructions = clean(req.body?.instructions, 2000);
      const sourceText = clean(req.body?.sourceText, 10_000);
      const existingDraft = clean(req.body?.existingDraft, 10_000);
      if (!topic && !title && !instructions && !sourceText) {
        return res.status(400).json({ error: "Provide a topic, case, question, or instructions for the AI Author Studio.", code: "VALIDATION_ERROR" });
      }
      const result = await runLegalAuthorWithVictorious({
        env, db, userId: req.user.uid,
        docType, authorStyle, title, courseName, topic, instructions, sourceText, existingDraft
      });
      const id = `draft-${randomUUID().slice(0, 12)}`;
      const { rows } = await db.query(
        `INSERT INTO student_workspace.legal_author_drafts
           (id, owner_id, doc_type, author_style, title, course_name, topic, citations, content, ai_prompt, ai_assisted)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,true) RETURNING *`,
        [id, req.user.uid, docType, authorStyle, result.title, courseName, topic, JSON.stringify(result.citations), result.content, instructions || topic]
      );
      await upsertLearnerMemoryFact(db, req.user.uid, "writing_style", `${authorStyle} (${docType.replace(/_/g, " ")})`, "message");
      return res.status(201).json({ data: { draft: mapAuthorDraft(rows[0]), summary: result.summary, provider: result.provider } });
    } catch (error) { return handleError(res, error, "AI Legal Author Studio could not generate the draft."); }
  });

  router.put("/authors/drafts/:id", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const existing = await db.query("SELECT * FROM student_workspace.legal_author_drafts WHERE id = $1 AND owner_id = $2", [req.params.id, req.user.uid]);
      if (!existing.rows.length) return res.status(404).json({ error: "Draft not found.", code: "NOT_FOUND" });
      const cur = existing.rows[0];
      const { rows } = await db.query(
        `UPDATE student_workspace.legal_author_drafts
            SET title = $1, content = $2, course_name = $3, topic = $4, citations = $5::jsonb, updated_at = now()
          WHERE id = $6 AND owner_id = $7 RETURNING *`,
        [
          req.body?.title !== undefined ? clean(req.body.title, 240) || cur.title : cur.title,
          req.body?.content !== undefined ? clean(req.body.content, 30_000) : cur.content,
          req.body?.courseName !== undefined ? clean(req.body.courseName, 160) : cur.course_name,
          req.body?.topic !== undefined ? clean(req.body.topic, 400) : cur.topic,
          JSON.stringify(Array.isArray(req.body?.citations) ? req.body.citations.slice(0, 20) : (cur.citations || [])),
          cur.id,
          req.user.uid
        ]
      );
      return res.json({ data: mapAuthorDraft(rows[0]) });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/authors/drafts/:id", async (req, res) => {
    try {
      await ensureUser(req);
      await poolProvider().query("DELETE FROM student_workspace.legal_author_drafts WHERE id = $1 AND owner_id = $2", [req.params.id, req.user.uid]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Study Coach, Memory & Study Planner ----------------
  router.get("/study", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const safe = async (sql, params, fallback = []) => {
        try { return (await db.query(sql, params)).rows; } catch { return fallback; }
      };
      const [memRows, masteryRows, miscRows, cardRows, taskRows, recRows, fcResultRows] = await Promise.all([
        safe("SELECT key, value FROM ai_learner_memory WHERE firebase_uid = $1 ORDER BY updated_at DESC", [req.user.uid]),
        safe("SELECT topic, course_name, score, sample_count, level FROM topic_mastery WHERE firebase_uid = $1 ORDER BY score ASC LIMIT 20", [req.user.uid]),
        safe("SELECT id, topic, description, correction FROM misconceptions WHERE owner_uid = $1 AND status = 'active' ORDER BY last_seen DESC LIMIT 10", [req.user.uid]),
        safe("SELECT id, front AS prompt, back AS answer, topic, next_review_at FROM student_flashcards WHERE firebase_uid = $1 ORDER BY next_review_at ASC LIMIT 100", [req.user.uid]),
        safe("SELECT id, title, due_on, done_at FROM student_workspace.study_tasks WHERE user_id = $1 ORDER BY due_on ASC NULLS LAST, created_at DESC LIMIT 100", [req.user.uid]),
        safe("SELECT id, title, reason, topic FROM learning_recommendations WHERE firebase_uid = $1 AND status = 'active' ORDER BY created_at DESC LIMIT 10", [req.user.uid]),
        safe(
          `SELECT er.session_id AS id, e.title, COALESCE(e.course_name, '') AS course, er.status,
                  er.score, er.total_marks AS "totalMarks",
                  COALESCE(er.marked_at, es.submitted_at, es.created_at) AS date
             FROM exam_results er
             JOIN exams e ON e.id = er.exam_id
             LEFT JOIN exam_sessions es ON es.id = er.session_id
            WHERE er.student_uid = $1
            ORDER BY COALESCE(er.marked_at, es.submitted_at, es.created_at) DESC NULLS LAST
            LIMIT 20`,
          [req.user.uid]
        )
      ]);
      const now = Date.now();
      const reviews = cardRows.map((r) => ({
        id: r.id, topic: r.topic || "General Law", prompt: r.prompt, answer: r.answer,
        overdueDays: Math.max(0, Math.floor((now - new Date(r.next_review_at).getTime()) / 86_400_000))
      }));
      const due = reviews.filter((r) => new Date(cardRows.find((c) => c.id === r.id)?.next_review_at || 0).getTime() <= now).length;
      const next7 = cardRows.filter((c) => { const t = new Date(c.next_review_at).getTime(); return t > now && t <= now + 7 * 86_400_000; }).length;
      return res.json({
        data: {
          memoryKeys: Object.entries(ALLOWED_MEMORY_KEYS).map(([key, label]) => ({ key, label })),
          memory: memRows.map((r) => ({ key: r.key, label: ALLOWED_MEMORY_KEYS[r.key] || r.key, value: r.value })),
          mastery: masteryRows.map((m) => ({ topic: m.topic, course: m.course_name || "", score: Number(m.score) || 0, samples: Number(m.sample_count) || 0, level: m.level || "" })),
          misconceptions: miscRows.map((m) => ({ id: m.id, topic: m.topic, description: m.description, correction: m.correction || "" })),
          reviews,
          reviewLoad: { total: reviews.length, due, next7Days: next7 },
          recommendations: recRows,
          tasks: taskRows.map((t) => ({ id: t.id, title: t.title, dueOn: t.due_on ? String(t.due_on).slice(0, 10) : null, done: Boolean(t.done_at) })),
          fireCounselResults: fcResultRows.map((r) => ({
            id: r.id,
            title: r.title || "Fire Counsel Examiner",
            course: r.course || "",
            status: r.status || "marked",
            score: r.score != null ? Number(r.score) : null,
            totalMarks: r.totalMarks != null ? Number(r.totalMarks) : null,
            date: r.date || null
          })),
          ai: describeUnifiedAi(env),
          allowance: { premium: true, paused: false, features: [{ key: "chat", label: "Victorious AI Study Coach & Fire Counsel Ai", limit: null, used: 0 }] }
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/study/tutor", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      let sourceTitle = "", sourceText = "";
      if (req.body?.sourceId) {
        const s = await db.query("SELECT title, content_full FROM student_workspace.knowledge_sources WHERE id = $1 AND (visibility = 'public' OR owner_id = $2)", [req.body.sourceId, req.user.uid]);
        if (s.rows[0]) { sourceTitle = s.rows[0].title; sourceText = s.rows[0].content_full; }
      }
      const result = await runStudyTutorWithVictorious({
        env, db, userId: req.user.uid,
        question: req.body?.question,
        sourceTitle, sourceText,
        history: Array.isArray(req.body?.history) ? req.body.history : []
      });
      return res.json({ data: result });
    } catch (error) { return handleError(res, error, "Study Coach could not answer right now."); }
  });

  router.post("/study/cards", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const front = clean(req.body?.front, 800);
      const back = clean(req.body?.back, 3000);
      if (!front || !back) return res.status(400).json({ error: "Enter both front and back of the card.", code: "VALIDATION_ERROR" });
      const { rows } = await db.query("INSERT INTO student_flashcards (firebase_uid, front, back) VALUES ($1,$2,$3) RETURNING id, front AS prompt, back AS answer, next_review_at", [req.user.uid, front, back]);
      return res.status(201).json({ data: rows[0] });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/study/reviews/:id", async (req, res) => {
    const rating = clean(req.body?.rating, 20) || "good";
    try {
      await ensureUser(req);
      const db = poolProvider();
      const existing = await db.query("SELECT * FROM student_flashcards WHERE id = $1 AND firebase_uid = $2", [req.params.id, req.user.uid]);
      if (!existing.rows.length) return res.status(404).json({ error: "Review card not found.", code: "NOT_FOUND" });
      const next = sm2Next({ easeFactor: existing.rows[0].ease_factor, intervalDays: existing.rows[0].interval_days, repetitions: existing.rows[0].repetitions, lapses: existing.rows[0].lapses }, rating);
      await db.query("UPDATE student_flashcards SET ease_factor=$1, interval_days=$2, repetitions=$3, lapses=$4, next_review_at=$5, last_reviewed_at=now(), updated_at=now() WHERE id=$6", [next.easeFactor, next.intervalDays, next.repetitions, next.lapses, next.nextReviewAt, req.params.id]);
      return res.json({ data: { ok: true } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/study/tasks", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 300);
      if (!title) return res.status(400).json({ error: "Enter a study task title.", code: "VALIDATION_ERROR" });
      const dueOn = clean(req.body?.dueOn, 20) || null;
      const id = `task-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.study_tasks (id, user_id, title, due_on) VALUES ($1,$2,$3,$4)", [id, req.user.uid, title, dueOn || null]);
      return res.status(201).json({ data: { id, title, dueOn, done: false } });
    } catch (error) { return handleError(res, error); }
  });

  router.patch("/study/tasks/:id", async (req, res) => {
    try {
      await ensureUser(req);
      const done = Boolean(req.body?.done);
      await poolProvider().query("UPDATE student_workspace.study_tasks SET done_at = $1 WHERE id = $2 AND user_id = $3", [done ? new Date() : null, req.params.id, req.user.uid]);
      return res.json({ data: { id: req.params.id, done } });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/study/tasks/:id", async (req, res) => {
    try {
      await ensureUser(req);
      await poolProvider().query("DELETE FROM student_workspace.study_tasks WHERE id = $1 AND user_id = $2", [req.params.id, req.user.uid]);
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Reading Groups ----------------
  router.get("/groups", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT g.*, s.name AS subject_name,
                (SELECT count(*)::int FROM student_workspace.reading_group_members m WHERE m.group_id = g.id) AS member_count,
                (SELECT m.role FROM student_workspace.reading_group_members m WHERE m.group_id = g.id AND m.user_id = $1) AS my_role
           FROM student_workspace.reading_groups g
           LEFT JOIN student_workspace.subjects s ON s.id = g.subject_id
          WHERE g.owner_id = $1 OR g.privacy = 'discoverable' OR EXISTS (SELECT 1 FROM student_workspace.reading_group_members m WHERE m.group_id = g.id AND m.user_id = $1)
          ORDER BY g.updated_at DESC LIMIT 100`,
        [req.user.uid]
      );
      return res.json({ data: { groups: rows.map(mapGroup) } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const name = clean(req.body?.name, 160);
      if (!name) return res.status(400).json({ error: "Enter a reading group name.", code: "VALIDATION_ERROR" });
      const id = `grp-${randomUUID().slice(0, 10)}`;
      const topics = Array.isArray(req.body?.topics) ? req.body.topics.map((t) => clean(t, 100)).filter(Boolean).slice(0, 12) : [];
      // Normalise the open/private visibility so only valid Neon-stored values are kept.
      const privacy = ["private", "discoverable"].includes(req.body?.privacy) ? req.body.privacy : "private";
      const joinPolicy = ["open", "request", "invitation_only"].includes(req.body?.joinPolicy) ? req.body.joinPolicy : "invitation_only";
      await db.query(
        `INSERT INTO student_workspace.reading_groups (id, owner_id, name, description, subject_id, topics, institution, academic_level, privacy, join_policy, rules)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11)`,
        [id, req.user.uid, name, clean(req.body?.description, 1000), clean(req.body?.subjectId, 80) || null, JSON.stringify(topics), clean(req.body?.institution, 120) || "", clean(req.body?.academicLevel, 60) || user.academicLevel || "", privacy, joinPolicy, clean(req.body?.rules, 1000) || "Be respectful and cite verified authorities."]
      );
      await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'owner')", [id, req.user.uid]);
      const { rows } = await db.query("SELECT * FROM student_workspace.reading_groups WHERE id = $1", [id]);
      return res.status(201).json({ data: mapGroup({ ...rows[0], member_count: 1, my_role: "owner" }) });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/groups/:groupId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const gRes = await db.query("SELECT * FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!gRes.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const [mems, msgs, posts, topics, events, mats] = await Promise.all([
        db.query("SELECT m.*, COALESCE(u.full_name, 'Student') AS full_name, COALESCE(u.username, 'student') AS username, COALESCE(u.academic_level, '') AS academic_level FROM student_workspace.reading_group_members m LEFT JOIN app_users u ON u.firebase_uid = m.user_id WHERE m.group_id = $1", [req.params.groupId]),
        db.query("SELECT * FROM student_workspace.reading_group_messages WHERE group_id = $1 AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 120", [req.params.groupId]),
        db.query("SELECT * FROM student_workspace.reading_group_posts WHERE group_id = $1 ORDER BY pinned DESC, created_at DESC LIMIT 40", [req.params.groupId]),
        db.query("SELECT * FROM student_workspace.reading_group_topics WHERE group_id = $1 ORDER BY created_at ASC", [req.params.groupId]),
        db.query("SELECT * FROM student_workspace.reading_group_events WHERE group_id = $1 ORDER BY starts_at ASC LIMIT 30", [req.params.groupId]),
        db.query("SELECT sm.*, ks.title, ks.source_type, ks.citation FROM student_workspace.reading_group_shared_materials sm JOIN student_workspace.knowledge_sources ks ON ks.id = sm.source_id WHERE sm.group_id = $1", [req.params.groupId])
      ]);
      const myMembership = mems.rows.find((m) => m.user_id === req.user.uid);
      const myRole = myMembership?.role || null;
      const isOwner = gRes.rows[0].owner_id === req.user.uid;
      const canManage = isOwner || myRole === "admin" || myRole === "owner";
      let invitations = [];
      let joinRequests = [];
      if (canManage) {
        const [invRes, jrRes] = await Promise.all([
          db.query("SELECT id, token, max_uses, uses_count, expires_at, invitee_email, revoked_at, created_at FROM student_workspace.reading_group_invitations WHERE group_id = $1 ORDER BY created_at DESC", [req.params.groupId]),
          db.query(`SELECT r.id, r.group_id, r.user_id, r.message, r.status, r.created_at, COALESCE(u.full_name, 'Student') AS full_name FROM student_workspace.reading_group_join_requests r LEFT JOIN app_users u ON u.firebase_uid = r.user_id WHERE r.group_id = $1 AND r.status = 'pending' ORDER BY r.created_at ASC`, [req.params.groupId])
        ]);
        invitations = invRes.rows.map((i) => ({ id: i.id, groupId: req.params.groupId, token: i.token, maxUses: i.max_uses, usesCount: i.uses_count, expiresAt: i.expires_at, inviteeEmail: i.invitee_email, revokedAt: i.revoked_at || null, createdAt: i.created_at }));
        joinRequests = jrRes.rows.map((r) => ({ id: r.id, groupId: r.group_id, userId: r.user_id, userName: r.full_name, userInstitution: "", message: r.message, status: r.status, createdAt: r.created_at }));
      }
      return res.json({
        data: {
          group: mapGroup({ ...gRes.rows[0], member_count: mems.rows.length, my_role: myMembership?.role || null }),
          members: mems.rows.map((m) => ({ groupId: m.group_id, userId: m.user_id, fullName: m.full_name, username: m.username, institution: "", academicLevel: m.academic_level, role: m.role, muted: m.muted, joinedAt: m.joined_at })),
          messages: msgs.rows.map((m) => ({ id: m.id, groupId: m.group_id, senderId: m.sender_id, senderName: m.sender_id === "ai-assistant" ? "Fire Counsel AI Assistant" : m.sender_id, body: m.body, replyToId: m.reply_to_id, isAiAssistant: m.is_ai_assistant, createdAt: m.created_at })),
          posts: posts.rows.map((p) => ({ id: p.id, groupId: p.group_id, authorId: p.author_id, authorName: p.author_id, title: p.title, body: p.body, pinned: p.pinned, sourceId: p.source_id, createdAt: p.created_at, replies: [] })),
          topics: topics.rows.map((t) => ({ id: t.id, groupId: t.group_id, title: t.title, targetDate: t.target_date, completedByUsers: t.completed_by_users || [], createdBy: t.created_by, createdAt: t.created_at })),
          events: events.rows.map((e) => ({ id: e.id, groupId: e.group_id, title: e.title, description: e.description, eventType: e.event_type, startsAt: e.starts_at, examId: e.exam_id, createdBy: e.created_by, createdAt: e.created_at })),
          sharedMaterials: mats.rows.map((m) => ({ id: m.id, groupId: m.group_id, sourceId: m.source_id, title: m.title, sourceType: m.source_type, citation: m.citation, sharedBy: m.shared_by, sharedByName: m.shared_by, description: m.description, createdAt: m.created_at })),
          myRole: myMembership?.role || null,
          invitations,
          joinRequests
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/join", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT id, join_policy FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const existing = await db.query("SELECT 1 FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      if (existing.rows.length) return res.json({ data: { joined: true, alreadyMember: true } });
      const policy = g.rows[0].join_policy;
      if (policy === "open") {
        await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING", [req.params.groupId, req.user.uid]);
        return res.json({ data: { joined: true } });
      }
      if (policy === "invitation_only") {
        return res.status(403).json({ error: "This group is invite-only. Use an invitation code to join.", code: "INVITE_ONLY" });
      }
      // "request" policy: record a join request instead of adding the member directly.
      const existingReq = await db.query("SELECT id FROM student_workspace.reading_group_join_requests WHERE group_id = $1 AND user_id = $2 AND status = 'pending' LIMIT 1", [req.params.groupId, req.user.uid]);
      if (existingReq.rows.length) return res.json({ data: { joined: false, requested: true, requestId: existingReq.rows[0].id } });
      const id = `jrq-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_join_requests (id, group_id, user_id, message, status) VALUES ($1,$2,$3,$4,'pending') ON CONFLICT DO NOTHING", [id, req.params.groupId, req.user.uid, clean(req.body?.message, 500) || ""]);
      return res.json({ data: { joined: false, requested: true, requestId: id } });
    } catch (error) { return handleError(res, error); }
  });

  // Request to join a group (used by the "request" join policy).
  router.post("/groups/:groupId/join-requests", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT id, join_policy FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const existingMember = await db.query("SELECT 1 FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      if (existingMember.rows.length) return res.json({ data: { requested: false, alreadyMember: true } });
      const policy = g.rows[0].join_policy;
      if (policy === "open") {
        await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING", [req.params.groupId, req.user.uid]);
        return res.json({ data: { requested: false, joined: true } });
      }
      if (policy === "invitation_only") {
        return res.status(403).json({ error: "This group is invite-only. Use an invitation code to join.", code: "INVITE_ONLY" });
      }
      const message = clean(req.body?.message, 500) || "";
      const existingReq = await db.query("SELECT id FROM student_workspace.reading_group_join_requests WHERE group_id = $1 AND user_id = $2 AND status = 'pending' LIMIT 1", [req.params.groupId, req.user.uid]);
      if (existingReq.rows.length) return res.json({ data: { requested: true, request: { id: existingReq.rows[0].id, groupId: req.params.groupId, userId: req.user.uid, userName: user.fullName || "Student", userInstitution: user.institution || "", message, status: "pending", createdAt: new Date().toISOString() } } });
      const id = `jrq-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_join_requests (id, group_id, user_id, message, status) VALUES ($1,$2,$3,$4,'pending') ON CONFLICT DO NOTHING", [id, req.params.groupId, req.user.uid, message]);
      return res.json({ data: { requested: true, request: { id, groupId: req.params.groupId, userId: req.user.uid, userName: user.fullName || "Student", userInstitution: user.institution || "", message, status: "pending", createdAt: new Date().toISOString() } } });
    } catch (error) { return handleError(res, error); }
  });

  // List pending join requests (group owners/admins only).
  router.get("/groups/:groupId/join-requests", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT owner_id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const mem = await db.query("SELECT role FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      const role = mem.rows[0]?.role;
      if (g.rows[0].owner_id !== req.user.uid && role !== "admin" && role !== "owner") {
        return res.status(403).json({ error: "Only group owners can view join requests.", code: "FORBIDDEN" });
      }
      const { rows } = await db.query(
        `SELECT r.id, r.group_id, r.user_id, r.message, r.status, r.created_at, COALESCE(u.full_name, 'Student') AS full_name
           FROM student_workspace.reading_group_join_requests r
           LEFT JOIN app_users u ON u.firebase_uid = r.user_id
          WHERE r.group_id = $1 AND r.status = 'pending' ORDER BY r.created_at ASC`,
        [req.params.groupId]
      );
      return res.json({ data: { requests: rows.map((r) => ({ id: r.id, groupId: r.group_id, userId: r.user_id, userName: r.full_name, userInstitution: "", message: r.message, status: r.status, createdAt: r.created_at })) } });
    } catch (error) { return handleError(res, error); }
  });

  // Approve or decline a pending join request (group owners/admins only).
  router.post("/groups/:groupId/join-requests/:requestId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT owner_id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const mem = await db.query("SELECT role FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      const role = mem.rows[0]?.role;
      if (g.rows[0].owner_id !== req.user.uid && role !== "admin" && role !== "owner") {
        return res.status(403).json({ error: "Only group owners can review join requests.", code: "FORBIDDEN" });
      }
      const decision = clean(req.body?.decision, 20);
      if (!["approved", "declined"].includes(decision)) return res.status(400).json({ error: "Decision must be 'approved' or 'declined'.", code: "VALIDATION_ERROR" });
      const reqRes = await db.query("SELECT * FROM student_workspace.reading_group_join_requests WHERE id = $1 AND group_id = $2", [req.params.requestId, req.params.groupId]);
      if (!reqRes.rows.length) return res.status(404).json({ error: "Join request not found.", code: "NOT_FOUND" });
      const jr = reqRes.rows[0];
      if (jr.status !== "pending") return res.status(409).json({ error: "This request was already reviewed.", code: "ALREADY_REVIEWED" });
      if (decision === "approved") {
        await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING", [req.params.groupId, jr.user_id]);
      }
      await db.query("UPDATE student_workspace.reading_group_join_requests SET status = $1, reviewed_by = $2 WHERE id = $3", [decision, req.user.uid, jr.id]);
      return res.json({ data: { requestId: jr.id, status: decision } });
    } catch (error) { return handleError(res, error); }
  });

  // Create an invitation code (group owners/admins only).
  router.post("/groups/:groupId/invitations", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT owner_id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const mem = await db.query("SELECT role FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      const role = mem.rows[0]?.role;
      if (g.rows[0].owner_id !== req.user.uid && role !== "admin" && role !== "owner") {
        return res.status(403).json({ error: "Only group owners can create invitation codes.", code: "FORBIDDEN" });
      }
      const maxUses = Math.min(100, Math.max(1, Number(req.body?.maxUses) || 10));
      const expiresInDays = Math.min(30, Math.max(1, Number(req.body?.expiresInDays) || 7));
      const token = randomUUID().replace(/-/g, "").slice(0, 12);
      const id = `inv-${randomUUID().slice(0, 10)}`;
      const expiresAt = new Date(Date.now() + expiresInDays * 86400_000).toISOString();
      await db.query(
        "INSERT INTO student_workspace.reading_group_invitations (id, group_id, invited_by, invitee_email, token, max_uses, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, req.params.groupId, req.user.uid, clean(req.body?.inviteeEmail, 200) || null, token, maxUses, expiresAt]
      );
      return res.status(201).json({ data: { id, groupId: req.params.groupId, token, maxUses, usesCount: 0, expiresAt } });
    } catch (error) { return handleError(res, error); }
  });

  // Revoke an invitation code (group owners/admins only).
  router.delete("/groups/:groupId/invitations/:invitationId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT owner_id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const mem = await db.query("SELECT role FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      const role = mem.rows[0]?.role;
      if (g.rows[0].owner_id !== req.user.uid && role !== "admin" && role !== "owner") {
        return res.status(403).json({ error: "Only group owners can revoke invitations.", code: "FORBIDDEN" });
      }
      await db.query("UPDATE student_workspace.reading_group_invitations SET revoked_at = now() WHERE id = $1 AND group_id = $2", [req.params.invitationId, req.params.groupId]);
      return res.json({ data: { ok: true } });
    } catch (error) { return handleError(res, error); }
  });

  // Remove a member from a group (self, owner, or admin).
  router.delete("/groups/:groupId/members/:userId", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT owner_id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const target = req.params.userId;
      const mem = await db.query("SELECT role FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      const role = mem.rows[0]?.role;
      const isSelf = target === req.user.uid;
      if (!isSelf && g.rows[0].owner_id !== req.user.uid && role !== "admin" && role !== "owner") {
        return res.status(403).json({ error: "You cannot remove this member.", code: "FORBIDDEN" });
      }
      if (target === g.rows[0].owner_id) return res.status(400).json({ error: "The group owner cannot be removed.", code: "VALIDATION_ERROR" });
      await db.query("DELETE FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, target]);
      return res.json({ data: { ok: true } });
    } catch (error) { return handleError(res, error); }
  });

  // Report a group, message, or member for moderator review.
  router.post("/groups/:groupId/reports", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT id FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const reason = clean(req.body?.reason, 500);
      if (!reason) return res.status(400).json({ error: "Describe the issue so moderators can review it.", code: "VALIDATION_ERROR" });
      const id = `rpt-${randomUUID().slice(0, 10)}`;
      await db.query(
        "INSERT INTO student_workspace.reading_group_reports (id, group_id, reporter_id, target_type, target_id, reason, status) VALUES ($1,$2,$3,$4,$5,$6,'open')",
        [id, req.params.groupId, req.user.uid, clean(req.body?.targetType, 30) || "group", clean(req.body?.targetId, 120) || req.params.groupId, reason]
      );
      return res.status(201).json({ data: { id, status: "open" } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/messages", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const body = clean(req.body?.body, 4000);
      if (!body) return res.status(400).json({ error: "Write a message.", code: "VALIDATION_ERROR" });
      const gChk = await db.query("SELECT join_policy FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!gChk.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const memChk = await db.query("SELECT 1 FROM student_workspace.reading_group_members WHERE group_id = $1 AND user_id = $2", [req.params.groupId, req.user.uid]);
      if (!memChk.rows.length) {
        if (gChk.rows[0].join_policy !== "open") return res.status(403).json({ error: "Join this group before posting messages.", code: "NOT_A_MEMBER" });
        await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING", [req.params.groupId, req.user.uid]);
      }
      const id = `gmsg-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_messages (id, group_id, sender_id, body, reply_to_id) VALUES ($1,$2,$3,$4,$5)", [id, req.params.groupId, user.fullName, body, req.body?.replyToId || null]);
      return res.status(201).json({ data: { id, body } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/attachments", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const filename = clean(req.body?.filename, 200);
      const dataUrl = String(req.body?.dataUrl || "");
      const sizeBytes = Math.max(0, Number(req.body?.sizeBytes) || Math.ceil(dataUrl.length * 0.75));
      if (!filename || !dataUrl.startsWith("data:")) return res.status(400).json({ error: "Choose a valid file to attach.", code: "VALIDATION_ERROR" });
      if (sizeBytes > 10 * 1024 * 1024) return res.status(413).json({ error: "Attachments must be 10 MB or smaller.", code: "FILE_TOO_LARGE" });
      const id = `gatt-${randomUUID().slice(0, 10)}`;
      const body = clean(req.body?.body, 2000) || `Shared attachment: ${filename}`;
      await db.query(
        `INSERT INTO student_workspace.reading_group_messages (id, group_id, sender_id, body, attachment_name, attachment_mime, attachment_size_bytes, attachment_data_url)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, req.params.groupId, user.fullName, body, filename, clean(req.body?.mimeType, 120) || "application/octet-stream", sizeBytes, dataUrl]
      );
      return res.status(201).json({ data: { id, filename, sizeBytes } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exam-attempts/:attemptId/files", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const att = await db.query("SELECT id, status FROM student_workspace.exam_attempts WHERE id = $1 AND student_id = $2", [req.params.attemptId, req.user.uid]);
      if (!att.rows.length) return res.status(404).json({ error: "Attempt not found.", code: "NOT_FOUND" });
      if (att.rows[0].status !== "in_progress") return res.status(409).json({ error: "This exam attempt is already submitted.", code: "ATTEMPT_FROZEN" });
      const filename = clean(req.body?.filename, 200);
      const dataUrl = String(req.body?.dataUrl || "");
      const sizeBytes = Math.max(0, Number(req.body?.sizeBytes) || Math.ceil(dataUrl.length * 0.75));
      if (!filename || !dataUrl.startsWith("data:")) return res.status(400).json({ error: "Choose a valid answer file.", code: "VALIDATION_ERROR" });
      if (sizeBytes > 10 * 1024 * 1024) return res.status(413).json({ error: "Answer files must be 10 MB or smaller.", code: "FILE_TOO_LARGE" });
      const id = `afile-${randomUUID().slice(0, 10)}`;
      const mimeType = clean(req.body?.mimeType, 120) || (dataUrl.startsWith("data:") ? dataUrl.slice(5, dataUrl.indexOf(";")) : "application/octet-stream");
      let transcriptionText = clean(req.body?.transcriptionText, 20_000) || "";
      let transcriptionConfidence = req.body?.transcriptionConfidence != null ? Number(req.body.transcriptionConfidence) : null;
      let lowConfidenceFlagged = Boolean(req.body?.lowConfidenceFlagged);
      let transcribedByAi = false;
      if (!transcriptionText && /^image\/(jpeg|jpg|png|webp)$/i.test(mimeType) && isVictoriousConfigured(env)) {
        try {
          const transcribed = await transcribeAnswerImageWithVictorious({
            env, imageData: dataUrl, mimeType, filename,
            questionText: clean(req.body?.questionText, 1000)
          });
          transcriptionText = transcribed.text;
          transcriptionConfidence = transcribed.confidence;
          lowConfidenceFlagged = transcriptionConfidence < 0.7;
          transcribedByAi = true;
        } catch { /* keep uploaded file even if transcription fails */ }
      }
      await db.query(
        `INSERT INTO student_workspace.exam_answer_files (id, attempt_id, question_id, filename, mime_type, size_bytes, data_url, transcription_text, transcription_confidence, low_confidence_flagged)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [id, req.params.attemptId, req.body?.questionId || null, filename, mimeType, sizeBytes, dataUrl, transcriptionText, transcriptionConfidence, lowConfidenceFlagged]
      );
      if (req.body?.questionId && transcriptionText) {
        await db.query(
          `INSERT INTO student_workspace.exam_answers (id, attempt_id, question_id, answer_text, flagged_for_review, answer_revision, saved_at)
           VALUES ($1,$2,$3,$4,false,1,now())
           ON CONFLICT (attempt_id, question_id) DO UPDATE SET answer_text = CASE WHEN COALESCE(student_workspace.exam_answers.answer_text,'') = '' THEN EXCLUDED.answer_text ELSE student_workspace.exam_answers.answer_text || E'\\n\\n' || EXCLUDED.answer_text END, saved_at = now()`,
          [`ans-${randomUUID().slice(0, 10)}`, req.params.attemptId, req.body.questionId, transcriptionText]
        );
      }
      return res.status(201).json({ data: { id, filename, sizeBytes, transcriptionText, transcriptionConfidence, transcribedByAi } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/ai-assistant", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const g = await db.query("SELECT name FROM student_workspace.reading_groups WHERE id = $1", [req.params.groupId]);
      if (!g.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      const [mats, msgs] = await Promise.all([
        db.query("SELECT ks.title, ks.citation, ks.content_summary FROM student_workspace.reading_group_shared_materials sm JOIN student_workspace.knowledge_sources ks ON ks.id = sm.source_id WHERE sm.group_id = $1", [req.params.groupId]),
        db.query("SELECT sender_id AS \"senderName\", body FROM student_workspace.reading_group_messages WHERE group_id = $1 ORDER BY created_at DESC LIMIT 8", [req.params.groupId])
      ]);
      const result = await runGroupAssistantWithVictorious({
        env, db, userId: req.user.uid,
        groupName: g.rows[0].name,
        action: clean(req.body?.action, 40) || "general",
        sharedMaterials: mats.rows.map((r) => ({ title: r.title, citation: r.citation, contentSummary: r.content_summary })),
        recentMessages: msgs.rows.reverse(),
        prompt: req.body?.prompt
      });
      const id = `gmsg-${randomUUID().slice(0, 10)}`;
      const createdAt = new Date().toISOString();
      await db.query("INSERT INTO student_workspace.reading_group_messages (id, group_id, sender_id, body, is_ai_assistant) VALUES ($1,$2,'ai-assistant',$3,true)", [id, req.params.groupId, result.reply]);
      return res.json({
        data: {
          id,
          reply: result.reply,
          action: result.action,
          provider: result.provider,
          message: {
            id,
            groupId: req.params.groupId,
            senderId: "ai-assistant",
            senderName: "Fire Counsel AI Assistant",
            body: result.reply,
            isAiAssistant: true,
            createdAt
          }
        }
      });
    } catch (error) { return handleError(res, error, "Reading Group AI Assistant failed."); }
  });

  router.post("/groups/:groupId/posts", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 200);
      const body = clean(req.body?.body, 4000);
      if (!title || !body) return res.status(400).json({ error: "Add a title and post content.", code: "VALIDATION_ERROR" });
      const id = `gpost-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_posts (id, group_id, author_id, title, body) VALUES ($1,$2,$3,$4,$5)", [id, req.params.groupId, user.fullName, title, body]);
      return res.status(201).json({ data: { id, title, body } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/topics", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 200);
      if (!title) return res.status(400).json({ error: "Enter a topic.", code: "VALIDATION_ERROR" });
      const id = `gtop-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_topics (id, group_id, title, target_date, created_by) VALUES ($1,$2,$3,$4,$5)", [id, req.params.groupId, title, req.body?.targetDate || null, req.user.uid]);
      return res.status(201).json({ data: { id, title } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exam-sources/coverage", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const selections = Array.isArray(req.body?.selections) ? req.body.selections.slice(0, 20) : [];
      const ids = selections.map((s) => clean(s.sourceId, 120)).filter(Boolean);
      let full = 0, partial = 0, missing = 0;
      let matchedSources = [];
      if (ids.length) {
        const { rows } = await db.query(
          "SELECT id, title, source_type, citation, coverage_completeness, verification_status FROM student_workspace.knowledge_sources WHERE id = ANY($1::text[]) AND (visibility = 'public' OR owner_id = $2)",
          [ids, req.user.uid]
        ).catch(() => ({ rows: [] }));
        const found = new Map(rows.map((r) => [r.id, r]));
        for (const id of ids) {
          const row = found.get(id);
          if (!row) missing += 1;
          else {
            if (row.coverage_completeness === "full") full += 1;
            else partial += 1;
            matchedSources.push({
              sourceId: row.id,
              title: row.title,
              sourceType: row.source_type,
              citation: row.citation || null,
              completeness: row.coverage_completeness || "partial",
              verificationStatus: row.verification_status || "verified"
            });
          }
        }
      }
      const totalPassages = matchedSources.length;
      const coveragePercent = selections.length ? Math.round((matchedSources.length / selections.length) * 100) : 0;
      const warnings = missing > 0 ? [`${missing} selected item(s) will be generated from verified general legal principles and your notes.`] : [];
      return res.json({
        data: {
          preview: {
            canGenerate: true,
            fullCount: full,
            partialCount: partial,
            missingCount: missing,
            warnings,
            citationsAvailable: true,
            totalSelected: selections.length,
            selectedCount: selections.length,
            matchedSources,
            coveragePercent,
            status: coveragePercent >= 75 ? "strong" : coveragePercent >= 40 ? "partial" : "custom_syllabus",
            totalPassages
          }
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/exam-attempts/:attemptId/regrade", async (req, res) => {
    req.url = `/exam-attempts/${encodeURIComponent(req.params.attemptId)}/submit`;
    req.method = "POST";
    return router.handle(req, res);
  });

  router.post("/study/recommendations/:id", async (req, res) => {
    try {
      await ensureUser(req);
      const status = clean(req.body?.status, 20) === "dismissed" ? "dismissed" : "done";
      await poolProvider().query("UPDATE learning_recommendations SET status = $1 WHERE id = $2 AND firebase_uid = $3", [status, req.params.id, req.user.uid]);
      return res.json({ data: { id: req.params.id, status } });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/students", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT firebase_uid, full_name, username, academic_level, headline, avatar_url
           FROM app_users WHERE account_status = 'active' ORDER BY full_name ASC LIMIT 200`
      );
      return res.json({
        data: {
          students: rows.map((u) => ({
            id: u.firebase_uid,
            email: "",
            username: u.username || "student",
            fullName: u.full_name || "Fire Counsel Student",
            role: "student",
            institution: "",
            academicLevel: u.academic_level || "",
            headline: u.headline || "",
            avatarUrl: u.avatar_url || null,
            emailNotifications: true,
            inAppNotifications: true,
            createdAt: new Date().toISOString()
          }))
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/notification-preferences", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const wp = user.workspaceProfile && typeof user.workspaceProfile === "object" ? user.workspaceProfile : {};
      const prefs = wp.notificationPreferences || {
        emailNotifications: true,
        inAppNotifications: true,
        examReminders: true,
        markingAlerts: true,
        groupAlerts: true,
        socialAlerts: false
      };
      return res.json({ data: { preferences: prefs } });
    } catch (error) { return handleError(res, error); }
  });

  router.put("/notification-preferences", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const wp = user.workspaceProfile && typeof user.workspaceProfile === "object" ? user.workspaceProfile : {};
      const preferences = { ...(wp.notificationPreferences || {}), ...(req.body || {}) };
      await db.query("UPDATE app_users SET workspace_profile = $1::jsonb, updated_at = now() WHERE firebase_uid = $2", [
        JSON.stringify({ ...wp, notificationPreferences: preferences }),
        req.user.uid
      ]);
      return res.json({ data: { preferences } });
    } catch (error) { return handleError(res, error); }
  });

  router.get("/shared-materials", async (req, res) => {
    try {
      const db = poolProvider();
      const safe = async (sql, params) => { try { return (await db.query(sql, params)).rows; } catch { return []; } };
      const [incoming, outgoing] = await Promise.all([
        safe("SELECT data FROM fc_social.settings WHERE key = $1 LIMIT 1", [`shared_in:${req.user.uid}`]),
        safe("SELECT data FROM fc_social.settings WHERE key = $1 LIMIT 1", [`shared_out:${req.user.uid}`])
      ]);
      return res.json({
        data: {
          incoming: Array.isArray(incoming[0]?.data?.items) ? incoming[0].data.items : [],
          outgoing: Array.isArray(outgoing[0]?.data?.items) ? outgoing[0].data.items : []
        }
      });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/shared-materials", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const recipientId = clean(req.body?.recipientId, 128);
      const sourceId = clean(req.body?.sourceId, 120);
      if (!recipientId || !sourceId) return res.status(400).json({ error: "Choose a student and a source to share.", code: "VALIDATION_ERROR" });
      const item = {
        id: `sh-${randomUUID().slice(0, 10)}`,
        sourceId,
        sourceTitle: clean(req.body?.sourceTitle, 200) || "Legal Study Material",
        sourceType: clean(req.body?.sourceType, 40) || "document",
        sharedById: req.user.uid,
        sharedByName: user.fullName,
        sharedWithId: recipientId,
        sharedWithName: clean(req.body?.recipientName, 120) || "Student",
        note: clean(req.body?.note, 600) || "",
        createdAt: new Date().toISOString()
      };
      const appendKey = async (key, entry) => {
        const cur = await db.query("SELECT data FROM fc_social.settings WHERE key = $1", [key]);
        const items = Array.isArray(cur.rows[0]?.data?.items) ? [entry, ...cur.rows[0].data.items].slice(0, 100) : [entry];
        await db.query(
          "INSERT INTO fc_social.settings (key, data, updated_at) VALUES ($1, $2::jsonb, now()) ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, updated_at = now()",
          [key, JSON.stringify({ items })]
        );
      };
      await Promise.all([appendKey(`shared_out:${req.user.uid}`, item), appendKey(`shared_in:${recipientId}`, item)]);
      return res.status(201).json({ data: { sharedMaterial: item } });
    } catch (error) { return handleError(res, error); }
  });

  router.delete("/shared-materials/:id", async (req, res) => {
    try {
      const db = poolProvider();
      for (const key of [`shared_out:${req.user.uid}`, `shared_in:${req.user.uid}`]) {
        const cur = await db.query("SELECT data FROM fc_social.settings WHERE key = $1", [key]).catch(() => ({ rows: [] }));
        if (cur.rows[0]?.data?.items) {
          const items = cur.rows[0].data.items.filter((x) => x.id !== req.params.id);
          await db.query("UPDATE fc_social.settings SET data = $1::jsonb, updated_at = now() WHERE key = $2", [JSON.stringify({ items }), key]);
        }
      }
      return res.status(204).end();
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/join-by-token", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const token = clean(req.body?.token, 120);
      if (!token) return res.status(400).json({ error: "Enter a group code.", code: "VALIDATION_ERROR" });
      // Resolve the invitation code (token lives on reading_group_invitations, not the group row).
      const inv = await db.query("SELECT * FROM student_workspace.reading_group_invitations WHERE token = $1 AND revoked_at IS NULL AND uses_count < max_uses AND expires_at > now() LIMIT 1", [token]);
      if (!inv.rows.length) return res.status(404).json({ error: "That invitation code is invalid, used up, or expired.", code: "NOT_FOUND" });
      const gRes = await db.query("SELECT * FROM student_workspace.reading_groups WHERE id = $1", [inv.rows[0].group_id]);
      if (!gRes.rows.length) return res.status(404).json({ error: "Reading group not found.", code: "NOT_FOUND" });
      await db.query("INSERT INTO student_workspace.reading_group_members (group_id, user_id, role) VALUES ($1,$2,'member') ON CONFLICT DO NOTHING", [inv.rows[0].group_id, req.user.uid]);
      await db.query("UPDATE student_workspace.reading_group_invitations SET uses_count = uses_count + 1 WHERE id = $1", [inv.rows[0].id]);
      return res.json({ data: { group: mapGroup({ ...gRes.rows[0], member_count: 0, my_role: "member" }) } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/topics/:topicId/toggle", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const cur = await db.query("SELECT completed_by_users FROM student_workspace.reading_group_topics WHERE id = $1 AND group_id = $2", [req.params.topicId, req.params.groupId]);
      if (!cur.rows.length) return res.status(404).json({ error: "Topic not found.", code: "NOT_FOUND" });
      const list = Array.isArray(cur.rows[0].completed_by_users) ? [...cur.rows[0].completed_by_users] : [];
      const idx = list.indexOf(req.user.uid);
      if (idx >= 0) list.splice(idx, 1); else list.push(req.user.uid);
      await db.query("UPDATE student_workspace.reading_group_topics SET completed_by_users = $1::jsonb WHERE id = $2", [JSON.stringify(list), req.params.topicId]);
      return res.json({ data: { completedByUsers: list } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/events", async (req, res) => {
    try {
      await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 200);
      const startsAt = req.body?.startsAt || new Date().toISOString();
      if (!title) return res.status(400).json({ error: "Enter a session title.", code: "VALIDATION_ERROR" });
      const id = `gev-${randomUUID().slice(0, 10)}`;
      await db.query(
        "INSERT INTO student_workspace.reading_group_events (id, group_id, title, description, event_type, starts_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [id, req.params.groupId, title, clean(req.body?.description, 1000), clean(req.body?.eventType, 40) || "study_session", startsAt, req.user.uid]
      );
      return res.status(201).json({ data: { event: { id, groupId: req.params.groupId, title, description: clean(req.body?.description, 1000), eventType: clean(req.body?.eventType, 40) || "study_session", startsAt, createdBy: req.user.uid } } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/materials", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const sourceId = clean(req.body?.sourceId, 120);
      if (!sourceId) return res.status(400).json({ error: "Choose a source to share.", code: "VALIDATION_ERROR" });
      const id = `gsm-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_shared_materials (id, group_id, source_id, shared_by, description) VALUES ($1,$2,$3,$4,$5)", [id, req.params.groupId, sourceId, user.fullName, clean(req.body?.description, 600)]);
      return res.status(201).json({ data: { id, sourceId } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/groups/:groupId/share-document", async (req, res) => {
    try {
      const user = await ensureUser(req);
      const db = poolProvider();
      const title = clean(req.body?.title, 200);
      const content = clean(req.body?.contentFull || req.body?.content, 30_000) || title;
      if (!title) return res.status(400).json({ error: "Enter a document title.", code: "VALIDATION_ERROR" });
      const sourceId = `src-${randomUUID().slice(0, 10)}`;
      await db.query(
        "INSERT INTO student_workspace.knowledge_sources (id, subject_id, source_type, title, content_full, content_summary, coverage_completeness, verification_status, visibility, owner_id) VALUES ($1,'law-library','document',$2,$3,$4,'full','user_uploaded','private',$5)",
        [sourceId, title, content, clean(req.body?.contentSummary, 300) || content.slice(0, 200), req.user.uid]
      );
      const id = `gsm-${randomUUID().slice(0, 10)}`;
      await db.query("INSERT INTO student_workspace.reading_group_shared_materials (id, group_id, source_id, shared_by, description) VALUES ($1,$2,$3,$4,$5)", [id, req.params.groupId, sourceId, user.fullName, clean(req.body?.description, 600)]);
      return res.status(201).json({ data: { id, sourceId, title } });
    } catch (error) { return handleError(res, error); }
  });

  // ---------------- Notifications ----------------
  router.get("/notifications", async (req, res) => {
    try {
      await ensureUser(req);
      const { rows } = await poolProvider().query("SELECT * FROM student_workspace.notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50", [req.user.uid]);
      return res.json({ data: { notifications: rows.map((n) => ({ id: n.id, userId: n.user_id, type: n.type, title: n.title, body: n.body, readAt: n.read_at, createdAt: n.created_at })) } });
    } catch (error) { return handleError(res, error); }
  });

  router.post("/notifications/read-all", async (req, res) => {
    try {
      await ensureUser(req);
      await poolProvider().query("UPDATE student_workspace.notifications SET read_at = COALESCE(read_at, now()) WHERE user_id = $1", [req.user.uid]);
      return res.json({ data: { ok: true } });
    } catch (error) { return handleError(res, error); }
  });

  return router;
}

function mapAuthorDraft(r) {
  return {
    id: r.id, ownerId: r.owner_id, docType: r.doc_type, authorStyle: r.author_style,
    title: r.title, courseName: r.course_name, topic: r.topic,
    citations: Array.isArray(r.citations) ? r.citations : [],
    content: r.content, aiAssisted: Boolean(r.ai_assisted),
    createdAt: r.created_at, updatedAt: r.updated_at
  };
}

function mapGroup(r) {
  return {
    id: r.id, ownerId: r.owner_id, name: r.name, description: r.description,
    subjectId: r.subject_id, subjectName: r.subject_name, topics: Array.isArray(r.topics) ? r.topics : [],
    institution: r.institution, academicLevel: r.academic_level,
    privacy: r.privacy, joinPolicy: r.join_policy, rules: r.rules,
    coverImage: r.cover_image, memberCount: Number(r.member_count) || 1,
    myRole: r.my_role || null, unreadCount: 0, createdAt: r.created_at
  };
}

async function hydrateExam(db, r) {
  const [qRes, rubRes, selRes, attRes] = await Promise.all([
    db.query("SELECT * FROM student_workspace.exam_questions WHERE exam_id = $1 ORDER BY question_order", [r.id]),
    db.query("SELECT * FROM student_workspace.exam_rubrics WHERE exam_id = $1", [r.id]),
    db.query("SELECT * FROM student_workspace.exam_source_selections WHERE exam_id = $1", [r.id]),
    db.query("SELECT * FROM student_workspace.exam_attempts WHERE exam_id = $1 ORDER BY created_at DESC LIMIT 1", [r.id])
  ]);
  const rubByQ = new Map(rubRes.rows.map((rb) => [rb.question_id, {
    id: rb.id, examId: rb.exam_id, questionId: rb.question_id, version: rb.version,
    maxMarks: Number(rb.rubric_json?.maxMarks) || 10,
    criteria: Array.isArray(rb.rubric_json?.criteria) ? rb.rubric_json.criteria : [],
    modelAnswerOutline: rb.rubric_json?.modelAnswerOutline || "",
    sourceReferences: rb.source_references || [],
    status: rb.status
  }]));
  const snap = r.frozen_snapshot && typeof r.frozen_snapshot === "object" ? r.frozen_snapshot : {};
  return {
    id: r.id, ownerId: r.owner_id, title: r.title, subjectId: r.subject_id, subjectName: r.subject_name || "",
    academicLevel: r.academic_level, jurisdiction: r.jurisdiction, description: r.description, instructions: r.instructions,
    status: r.status, durationMinutes: Number(r.duration_minutes), totalMarks: Number(r.total_marks), passMark: Number(r.pass_mark),
    difficulty: r.difficulty, questionFormats: Array.isArray(r.question_formats) ? r.question_formats : ["essay", "problem"],
    markingMode: r.marking_mode, customRubricText: r.custom_rubric_text, aiProviderPreference: "victorious",
    allowHints: Boolean(r.allow_hints), randomizeQuestions: Boolean(r.randomize_questions), freeNavigation: Boolean(r.free_navigation),
    scheduledStart: r.scheduled_start, availabilityEnd: r.availability_end,
    hallExamId: snap.hallExamId || null,
    selections: selRes.rows.map((s) => ({ sourceId: s.source_id, sourceType: s.source_type, label: s.label, assessmentFocus: s.assessment_focus })),
    questions: qRes.rows.map((q) => ({
      id: q.id, examId: q.exam_id, questionOrder: q.question_order, questionType: q.question_type,
      questionText: q.question_text, marks: Number(q.marks), expectedOutcomes: q.expected_outcomes || [],
      sourceReferences: q.source_references || [], rubric: rubByQ.get(q.id)
    })),
    coverageWarnings: Array.isArray(snap.coverageWarnings) ? snap.coverageWarnings : [],
    latestAttempt: attRes.rows[0] ? await hydrateAttempt(db, { ...attRes.rows[0], exam_title: r.title, subject_name: r.subject_name }) : null,
    createdAt: r.created_at, updatedAt: r.updated_at
  };
}

async function hydrateAttempt(db, r) {
  const [ansRes, fileRes, grRes] = await Promise.all([
    db.query("SELECT * FROM student_workspace.exam_answers WHERE attempt_id = $1", [r.id]),
    db.query("SELECT * FROM student_workspace.exam_answer_files WHERE attempt_id = $1", [r.id]),
    db.query("SELECT * FROM student_workspace.exam_grading_results WHERE attempt_id = $1", [r.id])
  ]);
  return {
    id: r.id, examId: r.exam_id, examTitle: r.exam_title || "", subjectName: r.subject_name || "",
    studentId: r.student_id, status: r.status, startedAt: r.started_at, deadlineAt: r.deadline_at,
    submittedAt: r.submitted_at, totalAwardedMarks: r.total_awarded_marks != null ? Number(r.total_awarded_marks) : null,
    totalMaxMarks: null, percentage: r.percentage != null ? Number(r.percentage) : null,
    gradeLabel: r.grade_label, passed: r.passed, gradingError: r.grading_error,
    answers: ansRes.rows.map((a) => ({ id: a.id, attemptId: a.attempt_id, questionId: a.question_id, answerText: a.answer_text, flaggedForReview: a.flagged_for_review, answerRevision: a.answer_revision, savedAt: a.saved_at })),
    files: fileRes.rows.map((f) => ({ id: f.id, attemptId: f.attempt_id, questionId: f.question_id, filename: f.filename, mimeType: f.mime_type, sizeBytes: f.size_bytes, dataUrl: f.data_url, transcriptionText: f.transcription_text, transcriptionConfidence: f.transcription_confidence != null ? Number(f.transcription_confidence) : null, lowConfidenceFlagged: f.low_confidence_flagged, createdAt: f.created_at })),
    gradingResults: grRes.rows.map((g) => ({ id: g.id, attemptId: g.attempt_id, questionId: g.question_id, awardedMarks: Number(g.awarded_marks), maximumMarks: Number(g.maximum_marks), confidence: Number(g.confidence), reviewRequired: Boolean(g.review_required), feedback: g.feedback_json || {} })),
    createdAt: r.created_at
  };
}
