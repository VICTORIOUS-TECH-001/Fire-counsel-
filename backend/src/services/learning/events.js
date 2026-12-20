// The learning-event pipeline. Everything the student does that produces
// evidence is stored once under an idempotent key, then the deterministic
// mastery and misconception services consume it. Exam and tutor hooks call this
// module; the browser never supplies a score directly.
import { randomUUID } from "node:crypto";
import { applyEvidence } from "./mastery.js";
import { recordMisconceptionEvidence } from "./misconceptions.js";
import { createReviewItem } from "./reviews.js";
import { ensureSession, touchSession, consolidateSession } from "./sessions.js";
import {
  EVENT_TYPES, clamp, cleanText, round, safeQuery,
  withTransaction
} from "./shared.js";

function jsonObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  try { return JSON.parse(JSON.stringify(value)); } catch { return {}; }
}

function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function normalizeEventInput(input = {}) {
  const eventType = EVENT_TYPES.includes(input.eventType) ? input.eventType : null;
  if (!eventType) throw Object.assign(new Error("Choose a valid learning event type."), { status: 400, code: "EVENT_TYPE_INVALID" });
  const topic = cleanText(input.topic, 200);
  const score = finiteOrNull(input.score);
  const maxScore = finiteOrNull(input.maxScore);
  const suppliedPercentage = finiteOrNull(input.percentage);
  let percentage = suppliedPercentage;
  if (percentage === null && score !== null && maxScore !== null && maxScore > 0) {
    percentage = round((score / maxScore) * 100, 2);
  }
  if (percentage !== null) percentage = clamp(percentage, 0, 100);
  const status = input.evidenceStatus === "rejected" ? "rejected"
    : percentage === null || input.evidenceStatus === "unassessed" ? "unassessed" : "assessed";
  const key = cleanText(input.eventKey, 240)
    || `${eventType}:${cleanText(input.sourceType, 40) || "internal"}:${cleanText(input.sourceId, 200) || randomUUID()}`;
  const occurred = input.occurredAt ? new Date(input.occurredAt) : new Date();
  return {
    eventKey: key,
    eventType,
    sourceType: cleanText(input.sourceType, 40),
    sourceId: cleanText(input.sourceId, 200),
    sessionId: input.sessionId || null,
    courseId: input.courseId || null,
    courseName: cleanText(input.courseName, 200),
    topic,
    subtopic: cleanText(input.subtopic, 200),
    question: cleanText(input.question, 8000),
    answer: cleanText(input.answer, 30000),
    score: score === null ? null : round(score, 2),
    maxScore: maxScore === null ? null : round(maxScore, 2),
    percentage,
    skills: jsonObject(input.skills),
    evidence: jsonObject(input.evidence),
    evidenceStatus: status,
    occurredAt: Number.isNaN(occurred.getTime()) ? new Date() : occurred
  };
}

export async function recordEvent(db, uid, input = {}) {
  if (!db || !uid) return { event: null, duplicate: false, mastery: null };
  const event = normalizeEventInput(input);
  const result = await withTransaction(db, async tx => {
    // Never attach evidence to another learner's session, even if an internal
    // caller supplies a session id. Ownership is checked by the token UID.
    let sessionId = event.sessionId;
    if (sessionId) {
      const owned = await tx.query(
        "SELECT id FROM learning_sessions WHERE id = $1 AND firebase_uid = $2 LIMIT 1", [sessionId, uid]);
      if (!owned.rows[0]) sessionId = null;
    }
    const inserted = await tx.query(
      `INSERT INTO learning_events
         (firebase_uid, session_id, event_key, event_type, source_type, source_id,
          course_id, course_name, topic, subtopic, question, answer, score, max_score,
          percentage, skills, evidence, evidence_status, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,$19)
       ON CONFLICT (event_key) DO NOTHING
       RETURNING *`,
      [uid, sessionId, event.eventKey, event.eventType, event.sourceType, event.sourceId,
        event.courseId, event.courseName, event.topic, event.subtopic, event.question, event.answer,
        event.score, event.maxScore, event.percentage, JSON.stringify(event.skills),
        JSON.stringify(event.evidence), event.evidenceStatus, event.occurredAt.toISOString()]
    );
    if (!inserted.rows[0]) {
      const existing = await tx.query(`SELECT * FROM learning_events WHERE event_key = $1 LIMIT 1`, [event.eventKey]);
      return { event: existing.rows[0] || null, duplicate: true, mastery: null };
    }
    const row = inserted.rows[0];
    const mastery = event.evidenceStatus === "assessed"
      ? await applyEvidence(tx, uid, { ...event, sessionId: row.session_id })
      : { topic: null, skills: [] };
    const misconceptions = await recordMisconceptionEvidence(tx, uid, event.evidence);
    if (row.session_id) await touchSession(tx, uid, row.session_id, { topic: event.topic, courseName: event.courseName });
    return { event: row, duplicate: false, mastery, misconceptions };
  });
  if (event.sessionId) await consolidateSession(db, uid, event.sessionId).catch(() => {});
  return result;
}

export async function recordTutorExchange(db, uid, {
  conversationId = null, courseId = null, courseName = "", topic = "",
  question = "", answer = "", messageId = null, evidence = {}
} = {}) {
  if (!db || !uid) return null;
  const session = await ensureSession(db, uid, { conversationId, courseId, courseName, topic });
  const key = messageId ? `tutor:${messageId}` : null;
  if (!key) return null;
  const result = await recordEvent(db, uid, {
    eventKey: key,
    eventType: "tutor_exchange",
    sourceType: "ai_message",
    sourceId: String(messageId),
    sessionId: session?.id || null,
    courseId,
    courseName,
    topic,
    question,
    answer,
    evidenceStatus: "unassessed",
    evidence: { ...evidence, conversation_id: conversationId || null }
  });
  return result;
}

function resultPayload(row) {
  const raw = row?.result_data;
  if (!raw) return {};
  if (typeof raw === "object") return raw;
  try { return JSON.parse(raw); } catch { return {}; }
}

/**
 * Idempotently imports a marked examination. One exam-level evidence event
 * carries the saved total; individual answers are stored as unassessed
 * evidence so a future semantic evaluator can add question-level skills
 * without changing the existing marking behaviour.
 */
export async function recordExamResultEvidence(db, uid, row, answers = []) {
  if (!db || !uid || !row) return { events: [], duplicate: false };
  const status = String(row.status || "");
  if (!["marked", "needs_review"].includes(status)) return { events: [], duplicate: false };
  const resultId = String(row.result_id || row.id || row.session_id || "");
  if (!resultId) return { events: [], duplicate: false };
  const payload = resultPayload(row);
  const total = finiteOrNull(row.total_marks);
  const score = finiteOrNull(row.score);
  const topic = cleanText(row.topic || row.exam_title || row.course_name || "Examination", 200);
  const overall = await recordEvent(db, uid, {
    eventKey: `exam:${resultId}:overall`,
    eventType: "exam",
    sourceType: "exam_result",
    sourceId: resultId,
    courseId: row.course_id || null,
    courseName: row.course_name || "",
    topic,
    question: cleanText(row.exam_title || "Examination", 500),
    answer: "",
    score,
    maxScore: total,
    evidenceStatus: score === null ? "unassessed" : "assessed",
    skills: jsonObject(payload.skills),
    evidence: {
      exam_id: row.exam_id || null,
      attempt_id: row.session_id || null,
      result_id: resultId,
      status,
      needs_review: status === "needs_review",
      misconceptions: Array.isArray(payload.misconceptions) ? payload.misconceptions.slice(0, 6) : []
    }
  });

  const saved = [overall.event].filter(Boolean);
  for (const answer of Array.isArray(answers) ? answers.slice(0, 30) : []) {
    const questionId = String(answer.question_id || answer.id || "");
    if (!questionId) continue;
    const item = await recordEvent(db, uid, {
      eventKey: `exam:${resultId}:question:${questionId}`,
      eventType: "exam",
      sourceType: "exam_question",
      sourceId: `${resultId}:${questionId}`,
      courseId: row.course_id || null,
      courseName: row.course_name || "",
      topic: topic,
      subtopic: answer.question_number ? `Question ${answer.question_number}` : "",
      question: cleanText(answer.question_content, 8000),
      answer: cleanText(answer.answer_text, 30000),
      evidenceStatus: "unassessed",
      evidence: { exam_id: row.exam_id || null, result_id: resultId }
    });
    if (item.event) saved.push(item.event);
  }

  const percentage = overall.event?.percentage;
  if (percentage !== null && percentage !== undefined && Number(percentage) < 70) {
    await createReviewItem(db, uid, {
      topic,
      courseId: row.course_id || null,
      prompt: `Recall the key rules and authorities for ${topic}.`,
      answer: "",
      eventId: overall.event?.id || null,
      dueAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    }).catch(() => {});
  }
  return { events: saved, duplicate: overall.duplicate };
}

export async function listEvents(db, uid, { limit = 30 } = {}) {
  if (!db || !uid) return [];
  const rows = await safeQuery(db,
    `SELECT id, event_type, source_type, source_id, course_id, course_name, topic,
            subtopic, score, max_score, percentage, evidence_status, occurred_at
       FROM learning_events WHERE firebase_uid = $1
      ORDER BY occurred_at DESC, created_at DESC LIMIT $2`,
    [uid, Math.min(Math.max(Number(limit) || 30, 1), 100)]);
  return rows;
}

export async function countEvents(db, uid, { days = 30 } = {}) {
  const rows = await safeQuery(db,
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE evidence_status = 'assessed')::int AS assessed
       FROM learning_events WHERE firebase_uid = $1 AND occurred_at >= NOW() - ($2 * interval '1 day')`,
    [uid, Math.max(1, Number(days) || 30)]);
  return rows[0] || { total: 0, assessed: 0 };
}
