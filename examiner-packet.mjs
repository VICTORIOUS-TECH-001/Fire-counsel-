// FIRE COUNSEL Examiner packet — the same-device handoff between Fire Counsel
// AI (ai.html) and the Examiner portal (examiner.html). When the AI sets a
// timed exam it serialises the whole paper here (course, title, questions,
// marks, time and instructions); the Examiner reads it on open, guides the
// student with voice, runs the countdown, and sends the script for marking.
// The packet is validated on both ends so a stale or corrupt value never
// opens a broken exam.

export const EXAMINER_PACKET_KEY = "fire-counsel-examiner-packet-v1";
export const EXAMINER_URL = "./examiner.html";

function defaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function clampInt(value, min, max, fallback) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) ? Math.min(Math.max(number, min), max) : fallback;
}

function cleanText(value, max, fallback = "") {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  return text ? text.slice(0, max) : fallback;
}

function normalizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  const questions = [];
  for (const item of raw.slice(0, 30)) {
    if (!item || typeof item !== "object") continue;
    const question = typeof item.question === "string" ? item.question.trim().slice(0, 4000) : "";
    if (!question) continue;
    const marks = clampInt(item.marks, 1, 100, 10);
    const options = Array.isArray(item.options)
      ? item.options.map(option => String(option ?? "").trim().slice(0, 400)).filter(Boolean).slice(0, 6)
      : [];
    const answer = Number.isInteger(item.answer) && item.answer >= 0 && item.answer < options.length ? item.answer : null;
    const normalized = { type: options.length >= 2 ? "mcq" : "essay", question, marks };
    if (normalized.type === "mcq") {
      normalized.options = options;
      if (answer !== null) normalized.answer = answer;
    }
    const explanation = typeof item.explanation === "string" ? item.explanation.trim().slice(0, 1500) : "";
    const guide = typeof item.guide === "string" ? item.guide.trim().slice(0, 2000) : "";
    if (explanation) normalized.explanation = explanation;
    if (guide) normalized.guide = guide;
    questions.push(normalized);
  }
  return questions;
}

/** Returns a complete, safe packet, or null when nothing exam-shaped is present. */
export function normalizeExaminerPacket(raw) {
  if (!raw || typeof raw !== "object") return null;
  const questions = normalizeQuestions(raw.questions);
  if (!questions.length) return null;
  const summedMarks = questions.reduce((sum, question) => sum + question.marks, 0);
  const instructions = typeof raw.instructions === "string" && raw.instructions.trim()
    ? raw.instructions.trim().slice(0, 600)
    : "Answer all questions.";
  return {
    id: cleanText(raw.id, 80) || `exam-${Date.now().toString(36)}`,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    course: cleanText(raw.course, 120),
    title: cleanText(raw.title, 160) || "Examination",
    minutes: clampInt(raw.minutes, 2, 180, 60),
    totalMarks: clampInt(raw.totalMarks, 1, 10000, summedMarks),
    instructions,
    questions
  };
}

/** Validates and stores the packet. Returns the saved packet, or null. */
export function saveExaminerPacket(raw, storage = defaultStorage()) {
  const packet = normalizeExaminerPacket(raw);
  if (!packet || !storage) return null;
  try {
    storage.setItem(EXAMINER_PACKET_KEY, JSON.stringify(packet));
    return packet;
  } catch {
    return null;
  }
}

/** Reads the stored packet; returns null when absent or invalid. */
export function readExaminerPacket(storage = defaultStorage()) {
  if (!storage) return null;
  try {
    return normalizeExaminerPacket(JSON.parse(storage.getItem(EXAMINER_PACKET_KEY) || "null"));
  } catch {
    return null;
  }
}

/** Removes the packet once the section is closed (or replaced). */
export function clearExaminerPacket(storage = defaultStorage()) {
  if (!storage) return;
  try {
    storage.removeItem(EXAMINER_PACKET_KEY);
  } catch {
    /* ignore */
  }
}
