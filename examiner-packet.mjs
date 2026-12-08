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

// ---------------------------------------------------------------------------
// Markdown exam papers.
// In free-form chat ("set me an exam…") Fire Counsel AI writes the paper
// straight into the reply. The chat must never show the paper itself — only
// an "exam ready" card — so the markdown is parsed back into a paper here
// and handed to the Examiner exactly like a structured mock paper.

const WORD_NUMBERS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20
};

function stripMarkdown(line) {
  return String(line ?? "")
    .replace(/^#{1,6}\s*/, "")
    .replace(/^>\s?/, "")
    .replace(/\*\*?|__|~~|`/g, "")
    .replace(/^\s*[-*+•]\s+/, "")
    .trim();
}

/** "TWO HOURS (120 MINUTES)" / "7 minutes" / "1 hr 30 min" → minutes. */
function minutesFrom(fragment) {
  const text = stripMarkdown(fragment);
  let minutes = 0;
  let seen = false;
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?)\b/gi)) {
    minutes += Number(match[1]) * (/^h/i.test(match[2]) ? 60 : 1);
    seen = true;
  }
  if (seen) return Math.round(minutes);
  for (const match of text.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(hours?|minutes?)\b/gi)) {
    minutes += (WORD_NUMBERS[match[1].toLowerCase()] || 0) * (/^h/i.test(match[2]) ? 60 : 1);
    seen = true;
  }
  return seen ? Math.round(minutes) : null;
}

/** Cheap gate: does this text look like a paper (used while it streams)? */
export function looksLikeExamPaper(text) {
  return /time\s*allowed|\btotal\s*(?:marks?|score)\b/i.test(String(text || ""));
}

const COURSE_CODE = /\b[A-Z][A-Z&.]{1,12}\s*[-–—]?\s*\d{3}[A-Z]?\b/;

function splitInlineOptions(line) {
  const hits = line.match(/\b[A-F][.)]\s+/g);
  if (!hits || hits.length < 2) return [line];
  return line.split(/(?=\b[A-F][.)]\s+)/).map(part => part.trim()).filter(Boolean);
}

/**
 * Parses a free-chat markdown paper into the same shape as a structured
 * mock quiz. Returns null when the text is not a real paper, so ordinary
 * answers keep rendering as markdown.
 */
export function parseExamMarkdown(rawText) {
  const text = String(rawText || "");
  if (!text.trim()) return null;

  const lines = text.split(/\r?\n/);
  const stripped = lines.map(stripMarkdown);

  // Time allowed (or Duration) and total marks — a paper must state at least
  // one of them, which is also what keeps ordinary answers from matching.
  const timeLine = stripped.find(line => /time\s*allowed|\bduration\b/i.test(line));
  const minutes = timeLine
    ? minutesFrom(timeLine.replace(/^.*?(?:time\s*allowed|duration)\s*[:\-–]*/i, ""))
    : null;
  const marksLine = stripped.find(line => /\btotal\b/i.test(line) && /\bmarks?\b|\bscore\b/i.test(line));
  const marksMatch = marksLine ? marksLine.match(/total[^0-9]{0,12}(\d{1,4})/i) : null;
  const totalMarks = marksMatch ? Number(marksMatch[1]) : null;
  if (minutes === null && totalMarks === null) return null;

  // Instructions paragraph: "INSTRUCTION: …" up to the next break.
  let instructions = "";
  const instIndex = stripped.findIndex(line => /^instructions?\s*[:]/i.test(line));
  if (instIndex >= 0) {
    const parts = [stripped[instIndex].replace(/^instructions?\s*[:]\s*/i, "")];
    for (let i = instIndex + 1; i < lines.length; i++) {
      const line = stripped[i];
      if (!line || /^#{1,6}\s/.test(lines[i]) || /^\d{1,2}\s*[.)]\s+/.test(line)) break;
      parts.push(line);
    }
    instructions = parts.join(" ").replace(/\s+/g, " ").trim();
  }

  // Questions: numbered blocks, stopping at the answer key. Uppercase
  // A./B./C. lines inside a block are MCQ options; lowercase a./b. are
  // sub-parts of the question and stay in the text.
  const questions = [];
  const numbers = [];
  const keyByNumber = new Map();
  let current = null;
  let inKey = false;

  const flush = () => {
    if (!current) return;
    const { num, lines: rawLines } = current;
    current = null;
    const body = rawLines
      .map(stripMarkdown)
      .filter(Boolean)
      .filter(line => !/^-{3,}$/.test(line) && !/^end of (the )?(paper|exam)/i.test(line));
    if (!body.length) return;
    const segments = body.flatMap(splitInlineOptions);
    const optionAt = [];
    segments.forEach((line, index) => { if (/^[A-F][.)]\s+/.test(line)) optionAt.push(index); });
    let questionLines = segments;
    let options = null;
    if (optionAt.length >= 2) {
      options = optionAt.map(index => segments[index].replace(/^[A-F][.)]\s+/, "").trim());
      questionLines = segments.slice(0, optionAt[0]);
    }
    const questionJoined = questionLines.join(" ").replace(/\s+/g, " ").trim();
    if (!questionJoined) return;
    const marks = questionJoined.match(/\(?(\d{1,3})\s*marks?\)?/i);
    const question = questionJoined.replace(/\s*\(?(\d{1,3})\s*marks?\)?\.?$/i, "").trim() || questionJoined;
    const item = { question, marks: marks ? Number(marks[1]) : 10 };
    if (options && options.length >= 2) item.options = options;
    questions.push(item);
    numbers.push(num);
  };

  for (let i = 0; i < lines.length; i++) {
    const line = stripped[i];
    if (!line) continue;
    if (/^answer\s*key\b/i.test(line)) {
      flush();
      inKey = true;
      continue;
    }
    if (/^(?:answer\s*guides?|suggested\s+answers?|model\s+answers?|marking\s+(?:schemes?|guides?))/i.test(line)) {
      flush();
      inKey = true;
      continue;
    }
    if (inKey) {
      const key = line.match(/^(\d{1,2})\s*[.)]\s*([A-F])\b/);
      if (key) keyByNumber.set(Number(key[1]), key[2]);
      continue;
    }
    if (/^#{1,6}\s/.test(lines[i])) { flush(); continue; }
    const start = line.match(/^(\d{1,2})\s*[.)]\s+(.+)/);
    if (start) {
      flush();
      current = { num: Number(start[1]), lines: [start[2]] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  flush();

  if (!questions.length) return null;

  // Answer key letters only apply when numbering ran 1..n cleanly.
  const sequential = numbers.every((num, index) => num === index + 1);
  if (sequential && keyByNumber.size === questions.length) {
    questions.forEach((item, index) => {
      const letter = keyByNumber.get(index + 1);
      if (!letter || !item.options) return;
      const answer = letter.charCodeAt(0) - 65;
      if (answer >= 0 && answer < item.options.length) item.answer = answer;
    });
  }

  // Course and title: a course-code line ("LAW 271 – CONSTITUTIONAL LAW"),
  // else an explicit "Course:" line; title falls back to the first heading.
  let course = "";
  let title = "";
  const courseLine = stripped.find(line =>
    COURSE_CODE.test(line) && !/\bmarks?\b|\bminutes?\b|allowed|session/i.test(line));
  if (courseLine) {
    const code = courseLine.match(COURSE_CODE)[0];
    if (/[-–—]/.test(courseLine)) {
      const parts = courseLine.split(/\s*[-–—]\s+/);
      course = parts[0];
      title = parts.slice(1).join(" – ");
    } else {
      course = code;
      title = courseLine.replace(code, "").replace(/^[\s:–—-]+/, "");
    }
  } else {
    const explicit = stripped.find(line => /^course\s*[:\-]/i.test(line));
    if (explicit) course = explicit.replace(/^course\s*[:\-]\s*/i, "");
    const heading = lines.find(line =>
      /^#{1,6}\s+/.test(line) && !/answer\s*key|section\s+[a-z0-9]|fire counsel exam/i.test(stripMarkdown(line)));
    if (heading) title = stripMarkdown(heading);
  }
  if (!title) title = course || "Examination";

  const packet = normalizeExaminerPacket({
    course,
    title,
    minutes: minutes ?? undefined,
    totalMarks: totalMarks ?? undefined,
    instructions,
    questions
  });
  if (!packet) return null;
  return {
    course: packet.course,
    title: packet.title,
    minutes: packet.minutes,
    total_marks: packet.totalMarks,
    instructions: packet.instructions,
    questions: packet.questions
  };
}
