// Saves an AI-generated examination paper as an owned Examiner draft.
//
// Called by the chat job as soon as the paper is generated and checked (so the
// student sees "draft saved" with the draft id), and by the explicit
// POST /api/v1/exams/from-ai-message route. Idempotent per AI message: a second
// call returns the same exam.

import { formatWithRequestedDuration, mockExamFormat, resolveExamFormat } from "../examFormat.js";
import { parseExamMarkdown } from "../../../../examiner-packet.mjs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeMeta = value => value && typeof value === "object" && !Array.isArray(value) ? value : {};

function draftError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/** Turn a stored AI paper into the normalised question rows an exam needs. */
export async function formatPaperForMessage(db, row) {
  const meta = safeMeta(row.meta);
  if (meta.needs_course) throw draftError(409, "COURSE_REQUIRED", "Choose the course first, then set the paper again.");
  const courseId = row.course_id && UUID_RE.test(String(row.course_id)) ? row.course_id : null;
  let courseName = meta.course?.label || "General law examination";
  let institution = "";
  if (courseId) {
    const course = await db.query(`SELECT c.id, c.course_code, c.title, COALESCE(u.name, u.short_name) AS institution
                                     FROM courses c LEFT JOIN universities u ON u.id = c.university_id WHERE c.id = $1 LIMIT 1`, [courseId]);
    const value = course.rows[0];
    if (value) {
      courseName = [value.course_code, value.title].filter(Boolean).join(" — ") || courseName;
      institution = value.institution || "";
    }
  }
  const baseFormat = await resolveExamFormat(db, institution);
  const raw = meta.quiz?.questions?.length ? meta.quiz : parseExamMarkdown(row.content);
  // The Timed mock exam tool lets the student choose the number of questions,
  // so its paper is not held to the institution's fixed count.
  const mock = meta.task === "mock" && Array.isArray(meta.quiz?.questions) && meta.quiz.questions.length >= 1 && meta.quiz.questions.length <= 30;
  const mockMarks = item => Math.min(Math.max(Math.round(Number(item?.marks)) || 1, 1), 100);
  const format = mock
    ? mockExamFormat(baseFormat, { questions: raw.questions.map(item => ({ marks: mockMarks(item) })), minutes: raw.minutes })
    : formatWithRequestedDuration(baseFormat, meta.duration_minutes);
  if (!raw?.questions?.length || raw.questions.length !== format.question_count) {
    throw draftError(422, "EXAM_PAPER_INVALID", `The generated paper must contain exactly ${format.question_count} numbered questions with a stated duration or total marks. Ask Fire Counsel AI to generate it again.`);
  }
  const questions = raw.questions.map((item, index) => {
    const question = String(item.question || item.content || "").trim().slice(0, 12_000);
    if (!question) throw draftError(422, "EXAM_PAPER_INVALID", `Question ${index + 1} is empty. Generate the paper again.`);
    const options = Array.isArray(item.options) ? item.options.map(option => String(option).slice(0, 400)).filter(Boolean).slice(0, 6) : [];
    const questionNumber = index + 1;
    const required = format.required_question_number === questionNumber;
    return {
      question_number: questionNumber,
      content: question,
      marks: mock ? mockMarks(item) : required ? format.required_question_marks : format.other_question_marks,
      question_type: options.length >= 2 ? "mcq" : "essay",
      options,
      answer_key: Number.isInteger(item.answer) ? { answer: item.answer, explanation: String(item.explanation || "").slice(0, 1500) } : null,
      marking_guide: String(item.guide || "").slice(0, 6000),
      source_references: Array.isArray(meta.source_references) ? meta.source_references.slice(0, 30) : []
    };
  });
  const title = String(raw.title || `${courseName} examination`).trim().slice(0, 200) || `${courseName} examination`;
  return {
    courseId, courseName, institution: institution || format.institution_name, format, title,
    instructions: format.instructions || String(raw.instructions || "Answer the required number of questions.").slice(0, 2000), questions
  };
}

/**
 * Create (or find) the owned draft for an AI paper message.
 * `row` may be passed directly when the message is not yet marked done (the
 * chat job saves the draft before it publishes the reply). Otherwise the stored
 * completed message is loaded and checked.
 * Returns { examId, created }.
 */
export async function createDraftFromAiMessage(db, uid, messageId, { row: suppliedRow = null } = {}) {
  let row = suppliedRow;
  if (!row) {
    const source = await db.query(`SELECT m.id, m.role, m.status, m.content, m.meta, c.mode, c.course_id
                                     FROM ai_messages m JOIN ai_conversations c ON c.id = m.conversation_id
                                    WHERE m.id = $1 AND c.firebase_uid = $2 LIMIT 1`, [String(messageId), uid]);
    row = source.rows[0];
    const messageMeta = safeMeta(row?.meta);
    if (!row || row.role !== "assistant" || row.status !== "done" || !(row.mode === "questions" || (row.mode === "chat" && (messageMeta.task === "mock" || messageMeta.exam_hall === true)))) {
      throw draftError(404, "AI_PAPER_NOT_FOUND", "A completed exam paper from your account was not found.");
    }
  }
  const existing = await db.query("SELECT id FROM exams WHERE source_ai_message_id = $1 AND owner_uid = $2", [String(row.id), uid]);
  if (existing.rows[0]) return { examId: existing.rows[0].id, created: false };

  const prepared = await formatPaperForMessage(db, row);
  const client = await db.connect();
  let examId;
  try {
    await client.query("BEGIN");
    const inserted = await client.query(`INSERT INTO exams (owner_uid, source_ai_message_id, course_id, course_name, institution, title,
                                                examination_type, format_key, format_snapshot, instructions, synchronized)
                                         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,true)
                                         ON CONFLICT (source_ai_message_id) DO NOTHING RETURNING id`, [
      uid, String(row.id), prepared.courseId, prepared.courseName, prepared.institution, prepared.title,
      prepared.questions.some(q => q.question_type === "mcq") ? "Mixed" : "Theory", prepared.format.format_key,
      JSON.stringify(prepared.format), prepared.instructions
    ]);
    if (inserted.rows[0]) {
      examId = inserted.rows[0].id;
      for (const question of prepared.questions) {
        await client.query(`INSERT INTO exam_questions (exam_id, question_number, content, marks, question_type, options, answer_key, marking_guide, source_references)
                            VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9::jsonb)`, [
          examId, question.question_number, question.content, question.marks, question.question_type,
          JSON.stringify(question.options), question.answer_key ? JSON.stringify(question.answer_key) : null,
          question.marking_guide, JSON.stringify(question.source_references)
        ]);
      }
      await client.query("INSERT INTO exam_sessions (exam_id, student_uid) VALUES ($1,$2) ON CONFLICT (exam_id, student_uid) DO NOTHING", [examId, uid]);
      await client.query("INSERT INTO exam_events (exam_id, session_id, student_uid, event_type, details) SELECT $1,id,$2,'instructions_acknowledged','{}'::jsonb FROM exam_sessions WHERE exam_id=$1 AND student_uid=$2", [examId, uid]);
    }
    await client.query("COMMIT");
    if (!examId) {
      const retry = await db.query("SELECT id FROM exams WHERE source_ai_message_id = $1 AND owner_uid = $2", [String(row.id), uid]);
      examId = retry.rows[0]?.id;
    }
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { /* keep the original error */ }
    throw error;
  } finally { client.release(); }
  if (!examId) throw draftError(503, "EXAM_CREATE_FAILED", "The exam could not be saved. Please try again.");
  return { examId, created: true };
}
