// Bridges Student Workspace examinations (student_workspace.exams) and the
// built-in Fire Counsel Examination Hall (public.exams / examiner.html).
// All exam question & rubric generation is performed exclusively by Victorious AI.
import { resolveExamFormat, mockExamFormat } from "../examFormat.js";
import { generateExamWithVictorious } from "../ai/victorious.js";

const clean = (value, max = 2000) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);

function rubricToMarkingGuide(rubric) {
  if (!rubric || typeof rubric !== "object") return "";
  const lines = [];
  if (rubric.modelAnswerOutline) lines.push(`Model Answer Outline:\n${clean(rubric.modelAnswerOutline, 3000)}`);
  const criteria = Array.isArray(rubric.criteria) ? rubric.criteria : [];
  if (criteria.length) {
    lines.push("Marking Rubric Criteria:");
    for (const c of criteria) {
      const pts = Array.isArray(c.expectedPoints) && c.expectedPoints.length ? ` — ${c.expectedPoints.map((p) => clean(p, 240)).join("; ")}` : "";
      lines.push(`- ${clean(c.criterion || "Legal Analysis", 200)} (${Number(c.maxMarks) || 0} marks)${pts}`);
    }
  }
  return lines.join("\n").slice(0, 6000);
}

export async function resolveStudentInstitution(db, uid, fallback = "Fire Counsel Ai examination") {
  try {
    const res = await db.query(
      `SELECT u.name AS university_name, sp.institution AS profile_institution
         FROM app_users au
         LEFT JOIN student_profiles sp ON sp.user_id = au.id
         LEFT JOIN universities u ON u.id = sp.university_id
        WHERE au.firebase_uid = $1 LIMIT 1`,
      [uid]
    );
    const row = res.rows[0];
    const found = clean(row?.university_name || row?.profile_institution || "", 180);
    if (found) return found;
  } catch { /* optional profile tables may not exist in isolated tests */ }
  try {
    const wsRes = await db.query("SELECT institution FROM student_workspace.profiles WHERE owner_id = $1 LIMIT 1", [uid]);
    const found = clean(wsRes.rows[0]?.institution || "", 180);
    if (found) return found;
  } catch { /* optional */ }
  return clean(fallback, 180) || "Fire Counsel Ai examination";
}

export async function createHallExamRecord(db, {
  ownerUid,
  courseId = null,
  courseName,
  institution,
  title,
  examinationType = "Theory",
  baseFormat,
  formatSnapshot,
  instructions,
  synchronized = false,
  questions = [],
  studentUids = []
}) {
  const client = await db.connect();
  let examId;
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO exams (owner_uid, source_ai_message_id, course_id, course_name, institution, title,
                          examination_type, format_key, format_snapshot, instructions, synchronized)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10)
       RETURNING id`,
      [
        ownerUid,
        courseId || null,
        clean(courseName, 200) || "General law examination",
        clean(institution, 200) || "Fire Counsel Ai examination",
        clean(title, 200) || "Law Examination",
        ["Theory", "Objective", "Mixed"].includes(examinationType) ? examinationType : "Theory",
        baseFormat.format_key,
        JSON.stringify(formatSnapshot),
        clean(instructions, 4000),
        Boolean(synchronized)
      ]
    );
    examId = inserted.rows[0].id;
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const qType = q.question_type === "mcq" && Array.isArray(q.options) && q.options.length >= 2 ? "mcq" : "essay";
      await client.query(
        `INSERT INTO exam_questions (exam_id, question_number, content, marks, question_type, options, answer_key, marking_guide, source_references)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9::jsonb)`,
        [
          examId,
          i + 1,
          clean(q.content, 12_000),
          Math.min(100, Math.max(1, Math.round(Number(q.marks) || 10))),
          qType,
          JSON.stringify(Array.isArray(q.options) ? q.options : []),
          q.answer_key ? JSON.stringify(q.answer_key) : null,
          clean(q.marking_guide, 6000),
          JSON.stringify(Array.isArray(q.source_references) ? q.source_references.slice(0, 30) : [])
        ]
      );
    }
    const sessionUids = [...new Set([ownerUid, ...(Array.isArray(studentUids) ? studentUids : [])].filter(Boolean))];
    for (const studentUid of sessionUids) {
      await client.query(
        "INSERT INTO exam_sessions (exam_id, student_uid) VALUES ($1, $2) ON CONFLICT (exam_id, student_uid) DO NOTHING",
        [examId, studentUid]
      );
    }
    await client.query("COMMIT");
    return examId;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Ensures a Student Workspace exam has a corresponding built-in Exam Hall exam
 * (in public.exams) so examiner.html?exam_id=<hallExamId> can open it directly.
 * If the workspace exam has no generated questions yet, Victorious AI generates
 * them automatically before creating the Exam Hall paper.
 */
export async function ensureHallExamFromWorkspaceExam({
  db,
  env = process.env,
  uid,
  workspaceExamId,
  fetchImpl = (...args) => globalThis.fetch(...args)
}) {
  const cleanId = clean(workspaceExamId, 120);
  if (!cleanId) throw Object.assign(new Error("A valid workspace examination ID is required."), { status: 400, code: "VALIDATION_ERROR" });

  let examRes;
  try {
    examRes = await db.query(
      `SELECT e.*, s.name AS subject_name
         FROM student_workspace.exams e
         LEFT JOIN student_workspace.subjects s ON s.id = e.subject_id
        WHERE e.id = $1 AND e.owner_id = $2 LIMIT 1`,
      [cleanId, uid]
    );
  } catch (error) {
    if (["42P01", "42703", "3F000"].includes(error?.code)) {
      throw Object.assign(new Error("Student workspace tables are not migrated in Neon yet."), { status: 503, code: "SCHEMA_NOT_READY" });
    }
    throw error;
  }
  const wsExam = examRes.rows[0];
  if (!wsExam) throw Object.assign(new Error("Examination not found."), { status: 404, code: "NOT_FOUND" });

  // Check if a built-in Exam Hall exam already exists for this workspace exam.
  const existingHall = await db.query(
    `SELECT id FROM exams
      WHERE owner_uid = $1 AND expires_at > NOW()
        AND format_snapshot->>'workspace_exam_id' = $2
      ORDER BY created_at DESC LIMIT 1`,
    [uid, wsExam.id]
  ).catch(() => ({ rows: [] }));

  if (existingHall.rows[0]?.id) {
    const hallExamId = existingHall.rows[0].id;
    await db.query(
      "INSERT INTO exam_sessions (exam_id, student_uid) VALUES ($1, $2) ON CONFLICT (exam_id, student_uid) DO NOTHING",
      [hallExamId, uid]
    );
    return { examId: hallExamId, created: false };
  }

  // Load questions and rubrics from Student Workspace. If missing, generate with Victorious AI now!
  const [qRes, rubRes, selRes] = await Promise.all([
    db.query("SELECT * FROM student_workspace.exam_questions WHERE exam_id = $1 ORDER BY question_order", [wsExam.id]),
    db.query("SELECT question_id, rubric_json FROM student_workspace.exam_rubrics WHERE exam_id = $1", [wsExam.id]),
    db.query("SELECT source_id, source_type, label FROM student_workspace.exam_source_selections WHERE exam_id = $1", [wsExam.id]).catch(() => ({ rows: [] }))
  ]);

  let questions = qRes.rows.map((q) => ({
    id: q.id,
    question_order: q.question_order,
    question_type: q.question_type,
    question_text: q.question_text,
    marks: Number(q.marks) || 10,
    source_references: Array.isArray(q.source_references) ? q.source_references : []
  }));
  const rubByQ = new Map(rubRes.rows.map((r) => [r.question_id, r.rubric_json]));
  const savedWizard = (wsExam.frozen_snapshot && typeof wsExam.frozen_snapshot === "object" && wsExam.frozen_snapshot.wizardConfig) || {};
  const courseName = clean(savedWizard.customCourseName || wsExam.subject_name || wsExam.title, 180) || "General law examination";
  const durationMinutes = Math.min(180, Math.max(2, Number(wsExam.duration_minutes) || 60));
  const totalMarks = Math.min(200, Math.max(10, Number(wsExam.total_marks) || 100));

  if (!questions.length) {
    const mergedTopics = Array.isArray(savedWizard.customTopics) && savedWizard.customTopics.length
      ? savedWizard.customTopics
      : selRes.rows.map((s) => s.label).filter(Boolean);
    const generated = await generateExamWithVictorious({
      env,
      db,
      userId: uid,
      title: wsExam.title,
      subjectName: courseName,
      academicLevel: wsExam.academic_level || "200 Level",
      jurisdiction: wsExam.jurisdiction || "Nigeria",
      difficulty: wsExam.difficulty || "intermediate",
      questionCount: Number(savedWizard.questionCount) || 5,
      totalMarks,
      questionFormats: Array.isArray(wsExam.question_formats) && wsExam.question_formats.length ? wsExam.question_formats : ["essay", "problem"],
      topics: mergedTopics,
      authorities: Array.isArray(savedWizard.customAuthorities) ? savedWizard.customAuthorities : [],
      customNotes: savedWizard.customStudyNotes || wsExam.description || "",
      assessmentFocus: savedWizard.assessmentFocus || "",
      sources: [],
      markingMode: wsExam.marking_mode || "database",
      customRubricText: wsExam.custom_rubric_text || "",
      fetchImpl
    });

    await db.query("DELETE FROM student_workspace.exam_questions WHERE exam_id = $1", [wsExam.id]);
    questions = [];
    for (let i = 0; i < generated.questions.length; i++) {
      const gq = generated.questions[i];
      const qid = `q-${Date.now().toString(36)}-${i + 1}`;
      await db.query(
        `INSERT INTO student_workspace.exam_questions (id, exam_id, question_order, question_type, question_text, marks, expected_outcomes, source_references)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)`,
        [qid, wsExam.id, i + 1, gq.questionType, gq.questionText, gq.marks, JSON.stringify(gq.expectedOutcomes || []), JSON.stringify(gq.sourceReferences || [])]
      );
      await db.query(
        `INSERT INTO student_workspace.exam_rubrics (id, exam_id, question_id, version, rubric_json, source_references, status)
         VALUES ($1, $2, $3, 1, $4::jsonb, $5::jsonb, 'approved')`,
        [`rub-${Date.now().toString(36)}-${i + 1}`, wsExam.id, qid, JSON.stringify({ ...gq.rubric, maxMarks: gq.marks }), JSON.stringify(gq.sourceReferences || [])]
      );
      rubByQ.set(qid, { ...gq.rubric, maxMarks: gq.marks });
      questions.push({
        id: qid,
        question_order: i + 1,
        question_type: gq.questionType,
        question_text: gq.questionText,
        marks: gq.marks,
        options: gq.options || [],
        answerIndex: gq.answerIndex ?? null,
        explanation: gq.explanation || "",
        source_references: gq.sourceReferences || []
      });
    }
  }

  const institution = await resolveStudentInstitution(db, uid, "Fire Counsel Ai examination");
  const baseFormat = await resolveExamFormat(db, institution);
  const hallQuestions = questions.map((q, idx) => {
    const isMcq = String(q.question_type || "").toLowerCase() === "mcq" && Array.isArray(q.options) && q.options.length >= 2;
    const rubric = rubByQ.get(q.id) || null;
    return {
      content: clean(q.question_text, 12_000) || `Question ${idx + 1}`,
      marks: Math.min(100, Math.max(1, Math.round(Number(q.marks) || 10))),
      question_type: isMcq ? "mcq" : "essay",
      options: isMcq ? q.options : [],
      answer_key: isMcq && Number.isInteger(q.answerIndex) ? { answer: q.answerIndex, explanation: clean(q.explanation, 1500) } : null,
      marking_guide: rubricToMarkingGuide(rubric),
      source_references: Array.isArray(q.source_references) ? q.source_references : []
    };
  });

  const actualTotalMarks = hallQuestions.reduce((sum, q) => sum + q.marks, 0) || totalMarks;
  const formatSnapshot = {
    ...mockExamFormat(baseFormat, {
      questions: hallQuestions.map((q) => ({ marks: q.marks })),
      minutes: durationMinutes
    }),
    total_marks: actualTotalMarks,
    workspace_exam_id: wsExam.id,
    created_by_provider: "victorious",
    instructions: clean(wsExam.instructions, 4000) || `Answer all ${hallQuestions.length} question${hallQuestions.length === 1 ? "" : "s"}. Total marks: ${actualTotalMarks}. Time allowed: ${durationMinutes} minutes.`
  };

  const allMcq = hallQuestions.every((q) => q.question_type === "mcq");
  const hasMcq = hallQuestions.some((q) => q.question_type === "mcq");
  const examinationType = allMcq ? "Objective" : hasMcq ? "Mixed" : "Theory";

  const examId = await createHallExamRecord(db, {
    ownerUid: uid,
    courseName,
    institution,
    title: wsExam.title,
    examinationType,
    baseFormat,
    formatSnapshot,
    instructions: formatSnapshot.instructions,
    synchronized: false,
    questions: hallQuestions,
    studentUids: [uid]
  });

  // Save hallExamId back into student_workspace.exams.frozen_snapshot so the dashboard can open it directly.
  const prevSnap = (wsExam.frozen_snapshot && typeof wsExam.frozen_snapshot === "object") ? wsExam.frozen_snapshot : {};
  await db.query(
    "UPDATE student_workspace.exams SET status = 'open', total_marks = $2, frozen_snapshot = $3::jsonb, updated_at = now() WHERE id = $1",
    [wsExam.id, actualTotalMarks, JSON.stringify({ ...prevSnap, hallExamId: examId, provider: "victorious" })]
  ).catch(() => {});

  return { examId, created: true };
}
