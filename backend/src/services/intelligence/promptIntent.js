// Deterministic prompt classifier for Fire Counsel Ai.
//
// Every student prompt is turned into one typed decision before any model call.
// Keywords are signals, not commands: negation removes the clause it governs,
// practice wording beats a bare "exam" word, and a bare exam topic asks one
// question instead of guessing. Confidence comes from these rules, never from a
// model's own number. Intent names follow the Exam Intent & Synchronized
// Examiner spec v2.0, which wins over the other attached specs on conflict.

export const INTENTS = Object.freeze({
  CREATE_EXAM: "CREATE_EXAM",
  EDIT_EXAM: "EDIT_EXAM",
  SCHEDULE_EXAM: "SCHEDULE_EXAM",
  START_EXAM: "START_EXAM",
  JOIN_EXAM: "JOIN_EXAM",
  EXAM_EXPLANATION: "EXAM_EXPLANATION",
  PRACTICE_QUESTION: "PRACTICE_QUESTION",
  GENERATE_QUIZ: "GENERATE_QUIZ",
  ORDINARY_LEGAL_QUESTION: "ORDINARY_LEGAL_QUESTION",
  UNKNOWN: "UNKNOWN"
});

// Where each intent is sent. "AI_CHAT" intents are answered in the chat; the
// others are handed to Student Workspace > Examiner, never printed in chat.
export const DESTINATIONS = Object.freeze({
  CREATE_EXAM: "EXAMINER_SETUP",
  SCHEDULE_EXAM: "EXAMINER_SETUP",
  EDIT_EXAM: "EXAMINER_SETUP",
  START_EXAM: "EXAM_WAITING_ROOM",
  JOIN_EXAM: "EXAM_WAITING_ROOM",
  EXAM_EXPLANATION: "AI_CHAT",
  ORDINARY_LEGAL_QUESTION: "AI_CHAT",
  PRACTICE_QUESTION: "AI_CHAT",
  GENERATE_QUIZ: "AI_CHAT",
  UNKNOWN: "CLARIFY"
});

// Common typing slips. Only whole words are corrected, so real words stay intact.
const TYPOS = [
  [/\b(?:crate|craete|creat|crete|creatte)\b/g, "create"],
  [/\b(?:sett|sete)\b/g, "set"],
  [/\b(?:exma|exame|exm)\b/g, "exam"],
  [/\b(?:examniation|examintion|examinaton|examinatoin|examnation)\b/g, "examination"]
];

const EXAM_WORD = /\b(?:exams?|examinations?|mock|mocks|timed test|test paper)\b/;
const PRACTICE_WORD = /\b(?:practice|revision|revise|revising|mock questions?|some|few|several)\b/;
// A bare question count is practice wording ("give me five questions") but can
// also state a paper's size ("set an exam on tort law with five questions"), so
// the two are matched apart and the rule below decides per request.
const QUESTION_COUNT_WORD = /\b\d{1,3}\s+(?:practice\s+|revision\s+)?questions?\b|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:practice\s+|revision\s+)?questions?\b/;
const EXAM_CREATE_NOUN = /\b(?:exams?|examinations?|mocks?|timed test|test paper|tests?\s+(?:on|for|about))\b/;
// Words that make a request a formal hall request even when "practice" appears.
const HARD_EXAM_WORD = /\b(?:timed|formal|hall|examiner|scheduled|sit|sit-in|semester|final|past paper|real|full|live)\b/;
const NEGATION_CLAUSE = /\b(?:do not|don't|dont|never|without|must not|please don't|no need to|not)\b[^.;!?\n]{0,60}?\b(?:exams?|examinations?|hall|timed|paper|test|mock)\b/;
const CREATE_VERB = /\b(?:create|set|make|prepare|generate|draft|build|arrange|conduct|design|compose|write up|put together)\b/;
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };

export function normalizePrompt(text = "") {
  let s = String(text || "").slice(0, 4000).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
  for (const [pattern, replacement] of TYPOS) s = s.replace(pattern, replacement);
  return s;
}

function clauses(text) {
  return text.split(/[.;!?\n]+|,\s*but\s+|\bbut\b/).map(part => part.trim()).filter(Boolean);
}

const TENS = { fifteen: 15, twenty: 20, thirty: 30, forty: 40, "forty-five": 45, fifty: 50, sixty: 60, ninety: 90 };
const AMOUNT = "\\d{1,3}(?:\\.\\d{1,2})?|forty[\\s-]five|fifteen|twenty|thirty|forty|fifty|sixty|ninety|one|two|three|four|five|six|seven|eight|nine|ten";
const HOURS = new RegExp(`(?<![\\d.])\\b(${AMOUNT}|an?)(\\s+and\\s+(?:a\\s+)?half|½|\\s+1\\/2)?[\\s-]*(?:hours?|hrs?|h)(?![a-z])(\\s+and\\s+(?:a\\s+)?half)?(?:\\s*(?:,|and)?\\s*(\\d{1,2})[\\s-]*(?:minutes?|mins?|m)(?![a-z]))?`);
const MINUTES = new RegExp(`(?<![\\d.])\\b(${AMOUNT})[\\s-]*(?:minutes?|mins?)\\b`);

function amount(word) {
  const key = String(word).replace(/\s+/g, "-");
  if (/^\d/.test(key)) return Number(key);
  return key === "a" || key === "an" ? 1 : NUMBER_WORDS[key] ?? TENS[key] ?? null;
}

/** "1.5 hours", "one and a half hours", "two-hour", "1 hour 30 minutes", "half an hour", "90 mins" in minutes. */
export function parseDurationMinutes(text) {
  if (/\bhalf[\s-]+(?:an[\s-]+)?hour\b/.test(text) && !/\b(?:and|one|two|three|\d)\s+(?:a\s+)?half[\s-]+hours?\b/.test(text)) return 30;
  const hours = text.match(HOURS);
  if (hours) {
    const whole = amount(hours[1]);
    if (whole != null) return Math.round((whole + (hours[2] || hours[3] ? 0.5 : 0)) * 60) + (Number(hours[4]) || 0);
  }
  const minutes = text.match(MINUTES);
  return minutes ? amount(minutes[1]) : null;
}

export function extractCountAndDuration(text) {
  const count = text.match(/\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:practice\s+|revision\s+|timed\s+|mock\s+)?(?:questions?|mcqs?|multiple[- ]choice)\b/i);
  const durationMinutes = parseDurationMinutes(text);
  let questionCount = null;
  if (count) questionCount = /^\d/.test(count[1]) ? Number(count[1]) : NUMBER_WORDS[count[1].toLowerCase()];
  return { questionCount, durationMinutes };
}

function requestedDurationMinutes(text) {
  return extractCountAndDuration(text).durationMinutes;
}

function extractTopic(text) {
  const match = text.match(/\b(?:on|about|covering|regarding|in|from)\s+(.{3,140})$/);
  if (!match) return null;
  return match[1]
    .replace(/\b(?:for me|please|thanks|thank you|now|today)\b/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s,]+$/, "") || null;
}

function extractCases(original) {
  const found = original.match(/\b[A-Z][\w.'&-]+(?:\s+[A-Z][\w.'&-]+)*\s+v\.?s?\.?\s+[A-Z][\w.'&-]+(?:\s+[A-Z][\w.'&-]+)*/g) || [];
  return [...new Set(found.map(item => item.trim()))].slice(0, 10);
}

function extractStatutes(text) {
  const found = text.match(/\b(?:section|sections|s\.|ss\.|article|paragraph)\s*\d+[a-z()0-9]*/gi) || [];
  return [...new Set(found.map(item => item.trim()))].slice(0, 10);
}

function sourceModeFor(text, attachments) {
  const uploadWord = /\b(?:this|these|uploaded|my notes|the document|this page|this pdf|attached|photo|image|scan)\b/.test(text);
  const databaseWord = /\b(?:database|library|approved|fire counsel|course materials?|textbook)\b/.test(text);
  if (attachments.length && uploadWord && !databaseWord) return "uploaded_file";
  if (attachments.length) return "database_and_upload";
  return "database";
}

function decision(intent, band, fields) {
  return {
    intent,
    confidenceBand: band,
    destination: DESTINATIONS[intent],
    explicitExamRequest: ["CREATE_EXAM", "SCHEDULE_EXAM"].includes(intent) && band === "high",
    requiresClarification: band !== "high" && intent !== "ORDINARY_LEGAL_QUESTION" && intent !== "EXAM_EXPLANATION",
    evidence: [],
    sourceMode: "database",
    requestedTopic: null,
    requestedCases: [],
    requestedStatutes: [],
    requestedQuestionCount: null,
    requestedDurationMinutes: null,
    clarificationQuestion: null,
    reason: "",
    ...fields
  };
}

/**
 * Classify one prompt. `attachments` is the list of uploaded files for this
 * message (only the count and names are used). Returns a typed decision.
 */
export function classifyPrompt(text = "", { attachments = [] } = {}) {
  const original = String(text || "").slice(0, 4000);
  const normalized = normalizePrompt(original);
  const files = Array.isArray(attachments) ? attachments : [];
  const common = {
    sourceMode: sourceModeFor(normalized, files),
    requestedCases: extractCases(original),
    requestedStatutes: extractStatutes(normalized),
    requestedTopic: extractTopic(normalized),
    ...extractCountAndDuration(normalized)
  };
  const requestedQuestionCount = common.questionCount;
  delete common.questionCount;
  const { requestedCases, requestedStatutes, requestedTopic, sourceMode, durationMinutes } = common;
  const shared = { requestedCases, requestedStatutes, requestedTopic, sourceMode, requestedQuestionCount, requestedDurationMinutes: durationMinutes };

  if (!normalized) {
    return decision(files.length ? "UNKNOWN" : "UNKNOWN", "low", {
      ...shared,
      clarificationQuestion: files.length ? "What would you like me to do with this file: explain it, summarise it, make practice questions from it, or set an examination? Send your instruction again with the file attached." : "What would you like to do?",
      reason: files.length ? "Upload without an instruction" : "Empty prompt"
    });
  }

  // 1. Negation removes the clause it governs. "Do not open the hall; explain
  //    consideration" keeps only "explain consideration".
  const evidence = [];
  const kept = [];
  for (const clause of clauses(normalized)) {
    if (NEGATION_CLAUSE.test(clause)) evidence.push(`negated: "${clause}"`);
    else kept.push(clause);
  }
  const remaining = kept.join(". ");
  const hasExamWord = EXAM_WORD.test(remaining);
  const hasPracticeWording = PRACTICE_WORD.test(remaining);
  const hasQuestionCount = QUESTION_COUNT_WORD.test(remaining);
  const hasPractice = hasPracticeWording || hasQuestionCount;
  const hasHard = HARD_EXAM_WORD.test(remaining);
  // "Set an exam on tort law with five questions, two hours" names the
  // examination before its size, with a creation verb: the count and duration
  // are the paper's parameters, not practice questions for the chat.
  const countSizesPaper = hasQuestionCount && CREATE_VERB.test(remaining)
    && remaining.search(EXAM_CREATE_NOUN) >= 0
    && remaining.search(EXAM_CREATE_NOUN) < remaining.search(QUESTION_COUNT_WORD);

  const result = (intent, band, reason, extra = {}) => decision(intent, band, { ...shared, evidence: [...evidence, ...(extra.evidence || [])], reason, ...extra.fields });

  // 2. Explicit exam workflow commands with clear verbs.
  if (/\bjoin (?:this |the |my |an? )?(?:exam|examination|invitation|hall)\b/.test(remaining)) return result("JOIN_EXAM", "high", "Asks to join an examination");
  if (/\bstart (?:my |the |this |an? )?(?:exam|examination)\b/.test(remaining)) return result("START_EXAM", "high", "Asks to start an examination");
  if (/\b(?:edit|change|update|amend)\s+(?:my |the |this |an? )?(?:exam|examination|draft|paper)\b/.test(remaining)) return result("EDIT_EXAM", "high", "Asks to edit an exam draft");
  if (/\bschedule (?:my |the |an? |this )?(?:exam|examination)\b/.test(remaining)) return result("SCHEDULE_EXAM", "high", "Asks to schedule an examination");

  // 3. Practice questions beat a bare exam word unless formal-hall wording is
  //    present — or the count sizes an examination the student asked to create.
  if ((hasPracticeWording || (hasQuestionCount && !countSizesPaper)) && !hasHard && /\bquestions?\b/.test(remaining) && !/\bquiz\b/.test(remaining)) {
    return result("PRACTICE_QUESTION", "high", "Asks for practice or revision questions; not a timed hall");
  }
  if (/\b(?:test|check|quiz) my knowledge\b/.test(remaining) && !hasHard) return result("PRACTICE_QUESTION", "high", "Self-check of knowledge; not a timed hall");
  if (/\bquiz me\b|\bgive me a quiz\b|\bquiz on\b/.test(remaining)) return result("GENERATE_QUIZ", "high", "Asks for an interactive quiz");

  // 4. Explicit creation commands.
  const timedOrMock = /\b(?:timed|mock|formal|hall|scheduled)\b/.test(remaining);
  if (/\b(?:examine|test) me on\b/.test(remaining)) return result("CREATE_EXAM", "high", "Asks to be examined on a topic", { fields: { requiresClarification: false } });
  const questionForm = /^(?:how|what|why|when|where|who)\b/.test(remaining);
  if (!questionForm && CREATE_VERB.test(remaining) && /\bpaper\b/.test(remaining) && (requestedDurationMinutes(remaining) || hasHard)) {
    return result("CREATE_EXAM", "high", "Creates a timed paper to review in Examiner setup");
  }
  // 2b. "Let me sit", "I want to write": sitting an exam, not studying for one.
  if (/\b(?:i (?:want|would like|need|'d like) to|let me|i am ready to|i'm ready to|can i) (?:write|take|sit(?: for)?|start|enter)\b/.test(remaining) && hasExamWord) {
    if (/\b(?:scheduled|invited|invitation|live)\b/.test(remaining)) return result("START_EXAM", "high", "Asks to sit an existing scheduled examination");
    return result("CREATE_EXAM", "high", "Asks to sit an examination (creates a draft to review first)");
  }
  // "Set a test on X" is an examination request; "test my knowledge" is not.
  const testCreate = /\btests?\s+(?:on|for|about)\b/.test(remaining);
  if (!questionForm && CREATE_VERB.test(remaining) && (hasExamWord || testCreate) && !/\bprepare for\b/.test(remaining)) {
    const verbAndExam = /\b(?:create|set|make|prepare|generate|draft|build|arrange|conduct|design|compose|write up|put together)\b[^.?!]{0,60}?\b(?:exams?|examinations?|mock|timed test|test paper|tests?\s+(?:on|for|about))\b/.test(remaining);
    if (verbAndExam) {
      if ((hasPracticeWording || (hasQuestionCount && !countSizesPaper)) && !hasHard) return result("PRACTICE_QUESTION", "high", "Practice questions, not a timed hall");
      return result("CREATE_EXAM", timedOrMock ? "high" : "high", timedOrMock ? "Explicit examination creation" : "Creates an examination draft to review in Examiner setup");
    }
  }
  // "Set a question for me in X" with no hall, timing or practice wording is
  // ambiguous too; ask once instead of answering in chat.
  if (/\b(?:create|set|prepare|make|generate|draft) (?:me |us )?(?:an? |some |the |\d+ |(?:one|two|three|four|five) )?(?:exam |examination )?questions?\b/.test(remaining) && !hasPractice && !hasHard && !timedOrMock && !requestedDurationMinutes(remaining)) {
    // Spec v2 lists "set questions on X" as creation, but it is ambiguous
    // between a timed paper and practice. Ask one question.
    return result("CREATE_EXAM", "medium", "Could be a timed examination or practice questions", {
      fields: { clarificationQuestion: "Do you want a timed examination set in Examiner Setup, or practice questions here in chat?", requiresClarification: true }
    });
  }

  // 5. Explanation of an examination or a legal topic.
  const explanationCue = /^(?:what|who|why|how|when|where|explain|define|describe|summari[sz]e|tell me|teach me|help me understand|meaning)\b|\bexplain\b|\bmeaning of\b|\bwhat (?:is|are|does)\b|\bhow (?:do|should|can|to)\b/.test(remaining);
  if (explanationCue) {
    return result(hasExamWord ? "EXAM_EXPLANATION" : "ORDINARY_LEGAL_QUESTION", "high", hasExamWord ? "Explanation about an examination, not a request to sit one" : "Legal explanation");
  }

  // 6. An exam word with no clear verb or cue: a bare topic. Ask instead of guessing.
  if (hasExamWord) {
    return result("UNKNOWN", "medium", "Exam word without a clear instruction", {
      fields: {
        requiresClarification: true,
        clarificationQuestion: "Do you want me to set a timed examination in Examiner Setup, or explain this topic in chat?"
      }
    });
  }

  // 7. Everything else is an ordinary legal question or a request for practice in chat.
  if (hasPractice) return result("PRACTICE_QUESTION", "medium", "Questions without an exam word");
  return result("ORDINARY_LEGAL_QUESTION", "high", "No examination signal");
}

/** True when the chat should open a saved examination draft instead of answering in chat. */
export function opensExaminerDraft(decisionValue) {
  return Boolean(decisionValue && decisionValue.explicitExamRequest && (decisionValue.intent === "CREATE_EXAM" || decisionValue.intent === "SCHEDULE_EXAM"));
}
