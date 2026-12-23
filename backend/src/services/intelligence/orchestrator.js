// Intelligence layer for Fire Counsel Ai.
//
// Every prompt passes through three deterministic steps before anything is
// generated or shown:
//   1. planRequest  — classify the prompt (promptIntent) and resolve the course
//                     mention (courseResolver). Returns exactly one action.
//   2. validatePlan — check the action's invariants. An invalid plan falls back
//                     to a clarifying question; it never reaches generation.
//   3. guardReply   — check the finished reply before it is delivered. A timed
//                     examination paper never appears in chat.
// The classifier never calls a model, and the model never decides routing.

import { classifyPrompt, DESTINATIONS, INTENTS, parseDurationMinutes, extractCountAndDuration } from "./promptIntent.js";
import { resolveCourseMention } from "./courseResolver.js";

export const ACTIONS = Object.freeze({
  ANSWER_CHAT: "ANSWER_CHAT",       // legal explanation, answered in chat
  PRACTICE_CHAT: "PRACTICE_CHAT",   // practice / revision questions, in chat, not a timed hall
  EXAM_DRAFT: "EXAM_DRAFT",         // timed examination: generate, save a draft, open Examiner setup
  DIRECT_REPLY: "DIRECT_REPLY",     // fixed pointer to the Examiner (join, start, edit); no model call
  CLARIFY: "CLARIFY"                // ask exactly one question before doing anything
});

export const EXAM_DRAFT_CARD_TEXT = "Your examination draft is saved. Open Examiner setup to review the paper and instructions, then start it when you are ready.";
export const MOCK_EXAM_CARD_TEXT = "Your timed mock exam is ready. Open Examiner setup to sit it with the official clock.";
export const PAPER_BLOCKED_TEXT = "That is a timed examination paper, and Fire Counsel Ai does not print those in chat. Ask me to set the examination and I will save it as a draft in Examiner setup, where you review it before anything starts.";

const STRONG_MARKERS = [
  /\btime\s+allowed\b/i,
  /\bend of (?:the )?(?:examination|exam)(?: paper)?\b/i,
  /\btotal\s+(?:marks?|score)\s*[:=]?\s*\d/i,
  /\b(?:question|q)\s*\d+\s*[([]\s*\d+\s*marks?\s*[)\]]/i
];
const WEAK_MARKERS = [
  /\bexamination paper\b|\bexam paper\b/i,
  /\banswer guide\b|\bmarking guide\b|\bmarking scheme\b/i,
  /^\s*question\s+\d+\b/im
];
// Practice questions may legitimately carry marks, so the practice check only
// blocks the markers that belong to a timed hall.
const PRACTICE_BLOCKING = [STRONG_MARKERS[0], STRONG_MARKERS[1], STRONG_MARKERS[2]];

/** True when the text reads like a timed examination paper rather than an explanation. */
export function looksLikeTimedPaper(text = "", level = "strict") {
  const value = String(text || "");
  if (level === "practice") return PRACTICE_BLOCKING.some(pattern => pattern.test(value));
  if (STRONG_MARKERS.some(pattern => pattern.test(value))) return true;
  const markLines = value.split(/\n/).filter(line => /\(\s*\d+\s*marks?\s*\)/i.test(line)).length;
  if (markLines >= 2) return true;
  return WEAK_MARKERS.filter(pattern => pattern.test(value)).length >= 2;
}

const CLARIFY_TOPIC = "Which subject or topic should the examination cover? For example: \"set an exam in contract law, one hour\".";
const EXAM_FORMAT_DETAIL = /\b(?:mcqs?|multiple[- ]choice|objective|essays?|theory|problems?|mixed)\b/i;
const EXAM_TIME_WORDING = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*(?:minutes?|mins?|hours?|hrs?)\b/i;
const EXAM_DEFAULT_WORDING = /\b(?:use|take)\s+(?:the\s+)?default\b|\bdefault\s+(?:format|time|duration)\b|\bdefault\s+please\b/i;
const EXAM_HALL_WORDING = /\b(?:exam|examination)\s+hall\b|\bopen\s+(?:the\s+)?(?:exam|examination)\b/i;

function examRequirementsQuestion(subject, suggestion = null) {
  const hint = suggestion
    ? ` Reply here with those details, for example "10 MCQs, 30 minutes" — or say "use your suggestion" and I will use about ${suggestion} minutes.`
    : ` Reply here with those details, for example "10 MCQs, 30 minutes" — or say "use the default format".`;
  return `I can set a paper on ${subject}. What format do you need — essay/problem, MCQ, or mixed — and how many questions and how long should it be?${hint}`;
}

/**
 * Suggest an exam duration the way a human tutor would: driven by the number
 * of questions and their format, clamped to the allowed 3 minutes – 2 hours.
 * Essay questions get roughly 20 minutes each, MCQs about 2, and a mixed or
 * unspecified paper about 8 per question (45 minutes when no count is given).
 */
export function suggestExamMinutes(questionCount = null, format = "") {
  const text = String(format || "");
  const perQuestion = /mcq|multiple[- ]choice|objective/i.test(text)
    ? 2
    : /essay|theory|problem|long[- ]answer/i.test(text)
      ? 20
      : 8;
  if (!Number.isInteger(questionCount) || questionCount < 1) return 45;
  return Math.min(120, Math.max(3, questionCount * perQuestion));
}

function examDurationQuestion(subject, suggestion, questionCount = null, opts = {}) {
  const named = subject ? `exam on ${subject}` : "exam";
  const about = questionCount ? ` for the ${questionCount} question${questionCount === 1 ? "" : "s"} you want` : "";
  const bad = Number.isInteger(opts.invalid) ? `${opts.invalid} minutes is outside the allowed range. ` : "";
  return `${bad}How long should this ${named} take? I suggest about ${suggestion} minutes${about} — reply with any time from 3 minutes to 2 hours (for example "45 minutes"), or say "use your suggestion".`;
}

const ACCEPTS_SUGGESTION = /\b(?:yes|yeah|yep|ok|okay|sure|fine|alright|sounds good|that(?:'s| is) (?:fine|good|great)|that works|works for me|go ahead|accept(?:ed)?|as you (?:said|suggested)|your suggestion|use (?:it|that|your|the)(?: time| suggestion| default)?)\b/i;

/**
 * The planner asked a question (format, count or duration) and the student
 * answered it with a short reply. Merge that answer into the original request
 * so the plan is made FROM their response: the time and count they state win,
 * "use your suggestion" takes the suggested time, and a time outside
 * 3 minutes – 2 hours is left out so the question is asked again with its range.
 */
export function mergeClarificationAnswer(originalText, replyText, meta = {}) {
  const routing = meta?.routing || {};
  const reply = String(replyText || "").trim().slice(0, 400);
  const original = String(originalText || "").trim().slice(0, 1200);
  const examClarify = ["CREATE_EXAM", "SCHEDULE_EXAM", "EDIT_EXAM"].includes(routing.intent);
  if (!examClarify || !original || !reply) return { planText: reply };
  const freshRequest = /^\s*(?:please\s+)?(?:set|create|make|generate|explain|give|mark|analyse|analyze|summarise|summarize|translate|convert|draft|build|prepare|quiz|test|revise|define|discuss|compare|list|outline|teach|what|who|when|where|why|how)\b/i.test(reply);
  const duration = parseDurationMinutes(reply);
  const { questionCount } = extractCountAndDuration(reply);
  const format = (reply.match(/\b(?:mcqs?|multiple[- ]choice|objective|essays?|theory|problems?|mixed)\b/i) || [])[0] || null;
  const suggested = Number(routing.suggested_duration_minutes);
  const accepts = ACCEPTS_SUGGESTION.test(reply);
  if (freshRequest && duration == null && questionCount == null && !format && !accepts) {
    // The student moved on to a request of their own: plan that, not the old one.
    return { planText: reply };
  }
  let chosen = null;
  if (duration != null) {
    chosen = duration >= 3 && duration <= 120 ? duration : null;
  } else if (Number.isFinite(suggested) && suggested >= 3 && suggested <= 120 && accepts) {
    chosen = suggested;
  }
  let planText = original;
  if (questionCount != null && questionCount > 0) planText += ` with ${questionCount} question${questionCount === 1 ? "" : "s"}`;
  if (format) planText += ` using ${format.toLowerCase()}`;
  if (chosen != null) planText += ` for ${chosen} minutes`;
  return { planText: planText.slice(0, 1400), durationMinutes: chosen, questionCount };
}

function courseChoiceQuestion(candidates) {
  const labels = candidates.map(course => [course.course_code, course.title].filter(Boolean).join(" — ")).filter(Boolean);
  return `More than one course matches. Which one should the examination use?${labels.length ? `\n\n${labels.map(label => `- ${label}`).join("\n")}` : ""}\n\nReply with the course, then send the request again.`;
}

/**
 * Plan one prompt. Returns the classifier decision plus the chosen action and
 * the resolved course, subject and timing. Never throws on ordinary input.
 * `tool` is the study tool the student picked (Flashcards, Mark my answer, …).
 * That choice is explicit, so the wording never re-routes the request: "make
 * flashcards for my tort exam" stays flashcards, and a photo sent to a tool
 * needs no instruction.
 */
export function planRequest(text = "", { attachments = [], courses = [], tool = null } = {}) {
  const routing = classifyPrompt(text, { attachments });
  if (tool) {
    return validatePlan({
      ...routing, action: ACTIONS.ANSWER_CHAT, destination: "AI_CHAT", tool,
      confidenceBand: "high", explicitExamRequest: false, requiresClarification: false, clarificationQuestion: null,
      course: null, subject: null, courseStatus: "none", durationMinutes: null, directReply: null
    });
  }
  const base = {
    ...routing,
    action: ACTIONS.CLARIFY,
    course: null,
    subject: null,
    courseStatus: "none",
    durationMinutes: routing.requestedDurationMinutes ?? null,
    directReply: null
  };
  const clarify = question => ({ ...base, action: ACTIONS.CLARIFY, requiresClarification: true, clarificationQuestion: question });
  const intent = routing.intent;

  if (routing.requiresClarification) {
    return validatePlan(clarify(routing.clarificationQuestion || CLARIFY_TOPIC));
  }

  if (intent === INTENTS.CREATE_EXAM || intent === INTENTS.SCHEDULE_EXAM) {
    if (routing.confidenceBand !== "high") return validatePlan(clarify(routing.clarificationQuestion || CLARIFY_TOPIC));
    const mention = resolveCourseMention(text, courses);
    if (!mention.subject) return validatePlan(clarify(CLARIFY_TOPIC));
    if (mention.status === "ambiguous") {
      return validatePlan(clarify(courseChoiceQuestion(mention.candidates)));
    }
    // A short request with a named but unmatched subject has no institution
    // format behind it. Ask once for the format, count and time instead of
    // spending a model call on a paper that cannot be validated reliably.
    const hasFormat = EXAM_FORMAT_DETAIL.test(text);
    const hasTiming = routing.requestedDurationMinutes != null || routing.requestedQuestionCount != null
      || EXAM_TIME_WORDING.test(text);
    const wantsDefault = EXAM_DEFAULT_WORDING.test(text);
    const wantsHall = EXAM_HALL_WORDING.test(text);
    const subjectWords = String(mention.subject || "").split(/\s+/).filter(Boolean).length;
    const suggestedMinutes = suggestExamMinutes(routing.requestedQuestionCount, text);
    const clarifyExam = (question) =>
      validatePlan({ ...clarify(question), suggestedDurationMinutes: suggestedMinutes });
    if (mention.status === "subject" && !attachments.length && String(text || "").trim().length <= 120
      && subjectWords === 1 && !hasFormat && !hasTiming && !wantsDefault && !wantsHall) {
      return clarifyExam(examRequirementsQuestion(mention.subject, suggestedMinutes));
    }
    const outOfRange = routing.requestedDurationMinutes != null
      && (routing.requestedDurationMinutes < 3 || routing.requestedDurationMinutes > 120);
    if (outOfRange) {
      return clarifyExam(examDurationQuestion(mention.subject, suggestedMinutes, routing.requestedQuestionCount, { invalid: routing.requestedDurationMinutes }));
    }
    // Like a human: when no time is stated, ask how long the exam should take
    // first and suggest one (3 minutes – 2 hours). "Use the default" is the
    // student accepting that suggestion, never a silent 120-minute paper.
    if (!wantsDefault && !wantsHall && routing.requestedDurationMinutes == null) {
      return clarifyExam(examDurationQuestion(mention.subject, suggestedMinutes, routing.requestedQuestionCount));
    }
    return validatePlan({
      ...base,
      action: ACTIONS.EXAM_DRAFT,
      destination: DESTINATIONS.CREATE_EXAM,
      course: mention.course || null,
      subject: mention.subject,
      courseStatus: mention.status,
      requestedTopic: mention.topic || mention.subject,
      durationMinutes: routing.requestedDurationMinutes ?? (wantsDefault ? suggestedMinutes : null),
      suggestedDurationMinutes: suggestedMinutes,
      requiresClarification: false,
      clarificationQuestion: null
    });
  }

  if (intent === INTENTS.START_EXAM || intent === INTENTS.JOIN_EXAM) {
    return validatePlan({ ...base, action: ACTIONS.DIRECT_REPLY, destination: DESTINATIONS[intent], directReply: "A scheduled examination opens from its invitation link or from the Examiner. Open the [Examiner](examiner.html) to join the waiting room. The timer starts only when the examination is started." });
  }
  if (intent === INTENTS.EDIT_EXAM) {
    return validatePlan({ ...base, action: ACTIONS.DIRECT_REPLY, destination: DESTINATIONS.EDIT_EXAM, directReply: "Edit an examination draft in the [Examiner setup](examiner.html) screen. Changes to the paper are made there, before the examination starts." });
  }
  if (intent === INTENTS.PRACTICE_QUESTION || intent === INTENTS.GENERATE_QUIZ) {
    return validatePlan({ ...base, action: ACTIONS.PRACTICE_CHAT, destination: DESTINATIONS.PRACTICE_QUESTION });
  }
  if (intent === INTENTS.EXAM_EXPLANATION || intent === INTENTS.ORDINARY_LEGAL_QUESTION) {
    return validatePlan({ ...base, action: ACTIONS.ANSWER_CHAT, destination: DESTINATIONS[intent] });
  }
  return validatePlan(clarify(routing.clarificationQuestion || CLARIFY_TOPIC));
}

/**
 * Invariants between an action and where it may be delivered. A plan that
 * breaks one of them becomes a clarifying question, so an exam is never drafted
 * from an unclear or incomplete request.
 */
export function validatePlan(plan) {
  const problems = [];
  if (plan.action === ACTIONS.EXAM_DRAFT) {
    if (plan.destination !== "EXAMINER_SETUP") problems.push("exam draft must go to Examiner setup");
    if (!plan.subject) problems.push("exam draft needs a subject");
    if (plan.requiresClarification) problems.push("exam draft cannot wait for clarification");
  }
  if (plan.action === ACTIONS.ANSWER_CHAT || plan.action === ACTIONS.PRACTICE_CHAT) {
    if (plan.destination !== "AI_CHAT") problems.push("chat answers must stay in chat");
  }
  if (problems.length) {
    return { ...plan, action: ACTIONS.CLARIFY, requiresClarification: true, clarificationQuestion: CLARIFY_TOPIC, validation: problems };
  }
  return { ...plan, validation: [] };
}

/**
 * Check a finished reply before it is delivered. Returns the content to show,
 * with a blocked flag when a paper was withheld.
 */
export function guardReply(plan, reply = {}) {
  const content = String(reply.content || "");
  // The mock exam tool returns a paper with its answer key. The chat shows a
  // card that opens it in the Examiner, never the paper itself.
  if (plan.tool === "mock") return { content: MOCK_EXAM_CARD_TEXT, blocked: false, reason: "mock_exam_card" };
  // A marking report or summary may quote "Question 1 (20 marks)" from the
  // student's own script. That is not a paper being printed in chat.
  if (plan.tool) return { content, blocked: false, reason: null };
  if (plan.action === ACTIONS.EXAM_DRAFT) {
    // The paper is stored with the draft. The chat only ever shows the card text.
    return { content: EXAM_DRAFT_CARD_TEXT, blocked: content !== EXAM_DRAFT_CARD_TEXT && looksLikeTimedPaper(content), reason: "exam_draft_card" };
  }
  if (plan.action === ACTIONS.ANSWER_CHAT && looksLikeTimedPaper(content, "strict")) {
    return { content: PAPER_BLOCKED_TEXT, blocked: true, reason: "paper_in_chat" };
  }
  if (plan.action === ACTIONS.PRACTICE_CHAT && looksLikeTimedPaper(content, "practice")) {
    return { content: PAPER_BLOCKED_TEXT, blocked: true, reason: "timed_paper_in_practice" };
  }
  return { content, blocked: false, reason: null };
}

/** The fixed reply for a direct-reply plan (no model call, no daily use). */
export function directReplyFor(plan) {
  if (!plan) return null;
  if (plan.action === ACTIONS.CLARIFY) {
    const suggested = Number(plan.suggestedDurationMinutes);
    return {
      content: plan.clarificationQuestion || CLARIFY_TOPIC,
      routing: planMeta(plan, {
        clarification: true,
        ...(Number.isInteger(suggested) && suggested > 0 ? { suggested_duration_minutes: suggested } : {}),
      }),
    };
  }
  if (plan.action === ACTIONS.DIRECT_REPLY) {
    return { content: plan.directReply, routing: planMeta(plan, { clarification: false }) };
  }
  return null;
}

export function planMeta(plan, extra = {}) {
  return {
    intent: plan.intent,
    action: plan.action,
    destination: plan.destination,
    confidence: plan.confidenceBand,
    course_status: plan.courseStatus || "none",
    ...(plan.tool ? { tool: plan.tool } : {}),
    ...extra
  };
}
