// Single unified Victorious AI service for ALL AI features across Fire Counsel:
//   - Fire Counsel Ai chat & research (existing routes)
//   - Student Workspace Exam creation & rubric generation
//   - Student Workspace Exam marking & transcription
//   - AI Flashcard generator
//   - AI Legal Author / Writing Studio (case briefs, IRAC answers, legal essays,
//     articles, moot briefs, study notes, social commentary)
//   - Study Coach tutor & Reading Group AI Assistant
//   - Fire Counsel Social AI Writing Desk (grammar, improve, expand, shorten,
//     ideas, titles, outline, summary, hashtags, bio, explain, draft, reply)
//   - Admin Studio AI authoring & document processing
//
// Uses ONLY the single Victorious Tech AI key already configured in Render
// (AI_API_KEY or alias VICTORIOUS_API_KEY, AI_BASE_URL, AI_DEFAULT_MODEL).
// Reads and writes unified student memory in Neon so every AI feature remembers
// the student seamlessly across learning, exams, flashcards, writing and social.
import { AiError, aiConfig, callVictorious, parseJsonReply } from "./providers.js";
import { buildUserMemoryContext, upsertLearnerMemoryFact } from "../unifiedUsers.js";

export const LEGAL_AUTHOR_TYPES = Object.freeze([
  { id: "case_brief", label: "Case Brief Author", description: "Facts, issues, ratio decidendi, obiter dicta, holding and significance." },
  { id: "irac_solution", label: "Exam IRAC Problem Author", description: "Structured Issue, Rule, Authority, Application and Conclusion for law problem questions." },
  { id: "legal_essay", label: "Legal Essay & Doctrinal Author", description: "Scholarly legal essay with thesis, doctrinal analysis and verified authorities." },
  { id: "article_writer", label: "Legal Article & Publication Author", description: "Clear, engaging legal commentary ready for Publications or Fire Counsel Social." },
  { id: "moot_brief", label: "Moot Court Brief Author", description: "Formal applicant/respondent submissions with numbered arguments and authorities." },
  { id: "study_summary", label: "Exam-Ready Note & Mnemonic Author", description: "Concise revision notes, key cases, statutory rules and memory anchors." },
  { id: "social_commentary", label: "Fire Counsel Social Writing Author", description: "Respectful, substantive student posts, discussion prompts and replies." }
]);

export const LEGAL_AUTHOR_STYLES = Object.freeze([
  "Nigerian Law Academic",
  "Strict Senior Advocate (SAN) Style",
  "Clear Campus Law Tutor",
  "Bar Finals / Call to Bar Focus",
  "Constitutional & Human Rights Scholar",
  "Commercial Law Practitioner",
  "Concise Exam Marker Voice",
  "Engaging Legal Commentator"
]);

export const SOCIAL_AI_ACTIONS = Object.freeze([
  "grammar", "improve", "shorten", "expand", "ideas", "titles",
  "outline", "summary", "hashtags", "bio", "explain", "draft", "reply"
]);

const SOCIAL_SYSTEM =
  "You are the Fire Counsel Social AI Writing Desk powered by Victorious Tech AI for Nigerian law students. " +
  "Help with grammar, clarity, structure, legal accuracy and ideas. Never invent cases, statutory sections or citations; " +
  "phrase uncertain authorities as prompts for the student to verify. Be concise, encouraging and authoritative. Reply in plain text without markdown code fences.";

const SOCIAL_ACTION_INSTRUCTIONS = Object.freeze({
  grammar: "Fix grammar, spelling, punctuation and clarity. Return ONLY the corrected text. Preserve the writer's meaning and voice.",
  improve: "Rewrite to be clearer, stronger and more professional, keeping the same meaning. Return ONLY the rewritten text.",
  shorten: "Shorten the text while keeping every key point. Return ONLY the shorter text.",
  expand: "Expand the draft into a fuller, well-structured piece: keep the ideas, add transitions and a closing line. Return ONLY the expanded text.",
  ideas: "Give a numbered list of 6 concrete social-media post/article ideas for Nigerian law students about the topic. One idea per line, no preamble.",
  titles: "Give a numbered list of 6 strong article/post titles about the topic. One title per line, no preamble.",
  outline: "Write a practical article outline (headings + one-line guidance each) for the topic, IRAC-friendly for law students.",
  summary: "Summarise the text in at most 3 sentences, then add a line starting 'Key themes:' with 3 short themes.",
  hashtags: "Reply with only hashtags (PascalCase, prefixed with #), space-separated, max 8, relevant to the text.",
  bio: "Write a warm, professional social-profile bio (max 55 words) from the details given. Return ONLY the bio.",
  explain: "Explain the legal topic in plain English for a law student: the rule, why it exists, one example, one exam trap. Max 180 words.",
  draft: "Draft a complete social post from the topic/instruction, ready to publish. Max 130 words unless the instruction says otherwise.",
  reply: "Draft a helpful, respectful reply/comment to the given post. Max 70 words. Return ONLY the reply."
});

const AUTHOR_INSTRUCTIONS = Object.freeze({
  case_brief: "Write a complete legal Case Brief with headings: 1) Case Name & Citation (only if verified or clearly marked [verify citation]), 2) Court & Jurisdiction, 3) Material Facts, 4) Legal Issues, 5) Ratio Decidendi, 6) Obiter Dicta, 7) Holding / Decision, 8) Practical Exam & Study Significance.",
  irac_solution: "Write a rigorous legal problem-question answer structured strictly in IRAC: 1) Issues, 2) Rules & Statutory Provisions, 3) Leading Authorities (never fabricate citations; mark unverified ones [verify authority]), 4) Application to Facts, 5) Conclusion.",
  legal_essay: "Write a structured scholarly legal essay with Introduction & Thesis, Clear Thematic Sections, Doctrinal & Statutory Analysis, Counter-Arguments, and Conclusion.",
  article_writer: "Write an engaging, well-structured legal article suitable for Fire Counsel Publications or Fire Counsel Social, with an engaging headline, crisp opening, clear subheadings, practical takeaways, and careful legal accuracy.",
  moot_brief: "Write a clear Moot Court Written Submission with Title, Summary of Arguments, Issues for Determination, Legal Arguments (with statutory and case references marked clearly for verification), and Prayer/Relief.",
  study_summary: "Write a crisp, exam-ready legal revision note with Core Principles, Statutory Rules, Key Cases (clearly marked for verification), Common Exam Traps, and 2 memory mnemonics.",
  social_commentary: "Write a clear, engaging, respectful Fire Counsel Social post or discussion thread starter (80-180 words) that invites legal reasoning and peer engagement without inventing citations."
});

const cleanText = (value, max = 8000) => String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, max);

export function isVictoriousConfigured(env = process.env) {
  return Boolean(aiConfig(env).victorious.configured);
}

export const UNIFIED_AI_ROUTES = Object.freeze([
  { id: "fire_counsel_chat", label: "Fire Counsel Ai Studio (Chat, Case Research, Notes, Mock Exams)", method: "POST", endpoint: "/api/v1/ai/messages", neon_memory: true },
  { id: "ai_examiner", label: "Examiner Hall & Script Marking", method: "POST", endpoint: "/api/v1/exams/*", neon_memory: true },
  { id: "student_exam_creation", label: "Student Workspace Exam Creation & Rubrics", method: "POST", endpoint: "/api/v1/workspace/exams/:id/generate", neon_memory: true },
  { id: "student_exam_marking", label: "Student Workspace Exam Marking & Handwritten OCR", method: "POST", endpoint: "/api/v1/workspace/exam-attempts/:id/submit", neon_memory: true },
  { id: "ai_flashcards", label: "AI Flashcards Generator & SM-2", method: "POST", endpoint: "/api/v1/workspace/flashcards/generate", neon_memory: true },
  { id: "legal_author_studio", label: "AI Legal Author Studio (7 Formats × 8 Styles)", method: "POST", endpoint: "/api/v1/workspace/authors/generate", neon_memory: true },
  { id: "study_coach", label: "Study Coach Tutor & Neon Memory", method: "POST", endpoint: "/api/v1/workspace/study/tutor", neon_memory: true },
  { id: "reading_group_ai", label: "Reading Group AI Assistant", method: "POST", endpoint: "/api/v1/workspace/groups/:id/ai-assistant", neon_memory: true },
  { id: "social_writing_desk", label: "Fire Counsel Social AI Writing Desk", method: "POST", endpoint: "/api/v1/social/ai", neon_memory: true },
  { id: "admin_authoring", label: "Admin Studio AI Authoring (Pages, Footer, Publications, Library)", method: "POST", endpoint: "/api/v1/admin/ai/author", neon_memory: false },
  { id: "admin_documents", label: "Admin Document Processing & OCR", method: "POST", endpoint: "/api/v1/admin/workstation/*", neon_memory: false }
]);

export function describeUnifiedAi(env = process.env) {
  const cfg = aiConfig(env);
  return {
    provider: "victorious",
    configured: cfg.victorious.configured,
    base_url: cfg.victorious.baseUrl,
    models: cfg.victorious.models,
    key_name: cfg.victorious.keyName,
    single_key_unified: true,
    features: UNIFIED_AI_ROUTES.map((r) => r.id),
    routes: UNIFIED_AI_ROUTES.map((r) => ({ ...r, connected: cfg.victorious.configured }))
  };
}

/**
 * Core single entry point for calling the Render-configured Victorious AI engine.
 */
export async function callUnifiedVictorious({
  env = process.env,
  system = "",
  userPrompt = "",
  messages = null,
  temperature = 0.25,
  maxTokens = 4096,
  json = false,
  fetchImpl = (...args) => globalThis.fetch(...args),
  timeoutMs = 90_000,
  signal
} = {}) {
  const cfg = aiConfig(env);
  if (!cfg.victorious.configured) {
    throw new AiError(503, "Fire Counsel Ai (Victorious Tech AI) is not configured on this server. Set AI_API_KEY (or VICTORIOUS_API_KEY) in Render.", "AI_NOT_CONFIGURED");
  }
  const requestMessages = Array.isArray(messages) && messages.length
    ? messages
    : [{ role: "user", text: cleanText(userPrompt, 28_000) }];
  const model = cfg.victorious.models[0] || "auto";
  const result = await callVictorious(model, {
    system,
    messages: requestMessages,
    temperature,
    maxTokens
  }, {
    key: cfg.victorious.key,
    baseUrl: cfg.victorious.baseUrl,
    fetchImpl,
    timeoutMs,
    idleMs: timeoutMs,
    firstTokenMs: timeoutMs,
    signal
  });
  const text = String(result?.text || "").trim();
  if (!text) throw new AiError(502, "Fire Counsel Ai returned an empty response.", "PROVIDER_EMPTY");
  if (!json) return { text, provider: "victorious", model: result.model || model, truncated: Boolean(result.truncated) };
  const parsed = parseJsonReply(text);
  if (!parsed || typeof parsed !== "object") {
    throw new AiError(502, "Fire Counsel Ai returned unreadable structured output. Please try again.", "PROVIDER_INVALID_RESPONSE");
  }
  return { text, data: parsed, provider: "victorious", model: result.model || model, truncated: Boolean(result.truncated) };
}

async function safeMemoryBlock(db, uid, explicitMemory) {
  if (typeof explicitMemory === "string" && explicitMemory.trim()) return explicitMemory.trim();
  if (!db || !uid) return "";
  try {
    return await buildUserMemoryContext(db, uid);
  } catch {
    return "";
  }
}

/**
 * Creates grounded legal exam questions and marking rubrics in Student Workspace using Victorious AI.
 */
export async function generateExamWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  title = "",
  subjectName = "Nigerian Law",
  academicLevel = "200 Level",
  jurisdiction = "Nigeria",
  difficulty = "intermediate",
  questionCount = 3,
  totalMarks = 100,
  questionFormats = ["essay", "problem"],
  questionType = "",
  topics = [],
  authorities = [],
  customNotes = "",
  assessmentFocus = "",
  sources = [],
  markingMode = "database",
  customRubricText = "",
  fetchImpl = (...args) => globalThis.fetch(...args)
} = {}) {
  const count = Math.min(15, Math.max(1, Math.floor(Number(questionCount) || 3)));
  const marksTotal = Math.min(200, Math.max(10, Number(totalMarks) || 100));
  const requestedType = cleanText(questionType, 20).toLowerCase();
  const allowedFormats = requestedType === "mcq"
    ? ["mcq"]
    : requestedType === "mixed"
      ? ["essay", "problem", "mcq"]
      : requestedType === "problem"
        ? ["problem"]
        : requestedType === "essay"
          ? ["essay", "problem"]
          : (Array.isArray(questionFormats) && questionFormats.length ? questionFormats : ["essay", "problem"]);
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const sourceContext = (Array.isArray(sources) ? sources : []).slice(0, 12).map((s, i) =>
    `[Source ${i + 1} | id=${cleanText(s.id || `src-${i + 1}`, 80)} | ${cleanText(s.sourceType || "topic", 40)}] ${cleanText(s.title, 200)}${s.citation ? ` (${cleanText(s.citation, 120)})` : ""}:\n${cleanText(s.contentFull || s.contentSummary, 2000)}`
  ).join("\n\n");

  const system = [
    "You are the Fire Counsel Legal Examination Generator powered by Victorious Tech AI for Nigerian university law students.",
    "Create rigorous, realistic law examination questions and detailed marking rubrics grounded in the supplied topics, authorities, notes and sources.",
    "NEVER invent fake case names or statutory section numbers. Only cite cases or statutes present in the supplied sources/authorities or universally established primary legislation (such as the 1999 Constitution of Nigeria or Evidence Act 2011); otherwise phrase principles accurately and note verification in coverageWarnings.",
    "Return ONLY valid JSON with exact keys: examTitle (string), coverageWarnings (string[]), questions (array of { questionType ('essay'|'mcq'), questionText, marks, options (array of 4 strings when questionType is 'mcq', else []), answerIndex (0-based integer when questionType is 'mcq', else null), explanation (string), expectedOutcomes (string[]), sourceReferences (string[]), rubric: { modelAnswerOutline, criteria (array of { criterion, maxMarks, expectedPoints (string[]), sourceReferences (string[]) }) } }).",
    `Generate EXACTLY ${count} questions whose marks sum to ${marksTotal}.`,
    requestedType === "mcq" ? "Every question MUST be questionType 'mcq' with 4 clear options in options and a valid 0-based answerIndex." : "",
    requestedType === "mixed" ? "Include a balanced mix of 'essay' and 'mcq' questions; for every 'mcq' include 4 options and a valid 0-based answerIndex." : "",
    memory ? `STUDENT LEARNING MEMORY (calibrate difficulty to their level & weak areas):\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const userPrompt = [
    `Requested Exam Title: ${cleanText(title, 180) || `${subjectName} Examination`}`,
    `Subject: ${cleanText(subjectName, 160)} | Level: ${cleanText(academicLevel, 60)} | Jurisdiction: ${cleanText(jurisdiction, 60)}`,
    `Difficulty: ${cleanText(difficulty, 40)} | Marking Mode: ${cleanText(markingMode, 40)}`,
    `Allowed Question Formats: ${allowedFormats.join(", ")}`,
    topics?.length ? `Topics to Examine: ${topics.map((t) => cleanText(t, 120)).filter(Boolean).join("; ")}` : "",
    authorities?.length ? `Specific Cases / Statutes / Authorities: ${authorities.map((a) => cleanText(a, 140)).filter(Boolean).join("; ")}` : "",
    assessmentFocus ? `Assessment Focus: ${cleanText(assessmentFocus, 400)}` : "",
    customNotes ? `Student Syllabus / Notes:\n${cleanText(customNotes, 4000)}` : "",
    customRubricText ? `Custom Marking Rubric Guidance:\n${cleanText(customRubricText, 3000)}` : "",
    sourceContext ? `Authorised Database Sources:\n${sourceContext}` : ""
  ].filter(Boolean).join("\n\n");

  const { data, model } = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.25, maxTokens: 8192, json: true, fetchImpl });
  const rawQuestions = Array.isArray(data.questions) ? data.questions.slice(0, count) : [];
  if (!rawQuestions.length) throw new AiError(502, "Fire Counsel Ai could not produce exam questions for these topics. Add clearer topics or notes and try again.", "PROVIDER_INVALID_RESPONSE");
  const perQ = Math.floor(marksTotal / rawQuestions.length);
  let allocated = 0;
  const questions = rawQuestions.map((q, idx) => {
    const isLast = idx === rawQuestions.length - 1;
    const qMarks = isLast ? Math.max(1, marksTotal - allocated) : Math.max(1, Number(q.marks) || perQ);
    allocated += qMarks;
    const rawOptions = Array.isArray(q.options) ? q.options.map((o) => cleanText(o, 400)).filter(Boolean).slice(0, 6) : [];
    const isMcq = requestedType === "mcq" || (String(q.questionType || "").toLowerCase() === "mcq" && rawOptions.length >= 2);
    const options = isMcq && rawOptions.length >= 2 ? rawOptions : [];
    const answerIndex = isMcq && options.length >= 2 && Number.isInteger(Number(q.answerIndex)) && Number(q.answerIndex) >= 0 && Number(q.answerIndex) < options.length
      ? Number(q.answerIndex) : null;
    const explanation = cleanText(q.explanation || q.rubric?.modelAnswerOutline || "", 1500);
    const rubricRaw = q.rubric && typeof q.rubric === "object" ? q.rubric : {};
    const criteria = Array.isArray(rubricRaw.criteria) && rubricRaw.criteria.length
      ? rubricRaw.criteria.map((c) => ({
          criterion: cleanText(c.criterion || "Legal Analysis & Structure", 200),
          maxMarks: Math.max(1, Number(c.maxMarks) || Math.round(qMarks / rubricRaw.criteria.length)),
          expectedPoints: Array.isArray(c.expectedPoints) ? c.expectedPoints.map((p) => cleanText(p, 240)).filter(Boolean).slice(0, 8) : [],
          sourceReferences: Array.isArray(c.sourceReferences) ? c.sourceReferences.map((r) => cleanText(r, 120)).filter(Boolean).slice(0, 6) : []
        }))
      : [{
          criterion: isMcq ? "Correct Legal Rule / Authority" : "Issue Spotting, Legal Rules & Authorities, Application and Conclusion",
          maxMarks: qMarks,
          expectedPoints: [explanation || "Identifies relevant legal issues, states accurate legal rules and authorities, applies law clearly and concludes concisely"],
          sourceReferences: Array.isArray(q.sourceReferences) ? q.sourceReferences.slice(0, 6) : []
        }];
    return {
      questionType: isMcq && options.length >= 2 ? "mcq" : cleanText(q.questionType || allowedFormats[0] || "essay", 60),
      questionText: cleanText(q.questionText || "", 4000),
      marks: qMarks,
      options,
      answerIndex,
      explanation,
      expectedOutcomes: Array.isArray(q.expectedOutcomes) ? q.expectedOutcomes.map((o) => cleanText(o, 240)).filter(Boolean).slice(0, 6) : [],
      sourceReferences: Array.isArray(q.sourceReferences) ? q.sourceReferences.map((r) => cleanText(r, 120)).filter(Boolean).slice(0, 8) : ["custom-syllabus"],
      rubric: {
        modelAnswerOutline: cleanText(rubricRaw.modelAnswerOutline || explanation || "Address the core legal issues, governing rules and statutory/case authorities, apply to the facts, and conclude.", 4000),
        criteria
      }
    };
  });

  return {
    examTitle: cleanText(data.examTitle || title || `${subjectName} Examination`, 200),
    coverageWarnings: Array.isArray(data.coverageWarnings) ? data.coverageWarnings.map((w) => cleanText(w, 240)).filter(Boolean).slice(0, 8) : [],
    questions,
    provider: "victorious",
    model
  };
}

/**
 * Grades a student's exam answer strictly against its rubric using Victorious AI.
 */
export async function markExamAnswerWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  examTitle = "",
  subjectName = "",
  questionText = "",
  maxMarks = 20,
  rubric = null,
  answerText = "",
  fetchImpl = fetch
} = {}) {
  const maxM = Math.max(1, Number(maxMarks) || 20);
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const system = [
    "You are the Fire Counsel Legal Examination Evaluator powered by Victorious Tech AI.",
    "Grade the student's legal answer strictly and fairly against the frozen marking rubric and question.",
    "Do NOT reward fabricated or hallucinated case names or statutory sections—list any unverified citations in flaggedCitations and set reviewRequired=true if questionable.",
    "Return ONLY valid JSON with keys: awardedMarks (number <= maxMarks), confidence (0..1), reviewRequired (boolean), criteriaScores (array of { criterion, awarded, maxMarks, comment }), strengths (string[]), missingPoints (string[]), errors (string[]), explanation (string), suggestedModelAnswer (string), citedAuthorities (string[]), flaggedCitations (string[]).",
    memory ? `STUDENT LEARNING CONTEXT:\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const userPrompt = [
    `Exam: ${cleanText(examTitle, 160)} (${cleanText(subjectName, 120)})`,
    `Question (${maxM} marks):\n${cleanText(questionText, 4000)}`,
    `Marking Rubric:\n${cleanText(JSON.stringify(rubric || {}), 4000)}`,
    `Student Answer:\n${cleanText(answerText, 12_000) || "(No answer provided)"}`
  ].filter(Boolean).join("\n\n");

  const { data, model } = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.15, maxTokens: 4096, json: true, fetchImpl });
  const awarded = Math.min(maxM, Math.max(0, Number(data.awardedMarks) || 0));
  const strArr = (v) => (Array.isArray(v) ? v.map((x) => cleanText(x, 400)).filter(Boolean).slice(0, 10) : []);
  return {
    awardedMarks: Math.round(awarded * 10) / 10,
    maximumMarks: maxM,
    confidence: Math.min(1, Math.max(0, Number(data.confidence) || 0.75)),
    reviewRequired: Boolean(data.reviewRequired),
    feedback: {
      criteriaScores: Array.isArray(data.criteriaScores) ? data.criteriaScores.map((c) => ({
        criterion: cleanText(c.criterion || "Legal analysis", 200),
        awarded: Math.max(0, Number(c.awarded) || 0),
        maxMarks: Math.max(1, Number(c.maxMarks) || maxM),
        comment: cleanText(c.comment || "", 400)
      })) : [],
      strengths: strArr(data.strengths),
      missingPoints: strArr(data.missingPoints),
      errors: strArr(data.errors),
      explanation: cleanText(data.explanation || "Evaluated against the marking rubric.", 3000),
      suggestedModelAnswer: cleanText(data.suggestedModelAnswer || "", 4000),
      citedAuthorities: strArr(data.citedAuthorities),
      flaggedCitations: strArr(data.flaggedCitations)
    },
    provider: "victorious",
    model
  };
}

/**
 * Generates legal flashcards from any topic, course, case, statute, or study notes using Victorious AI.
 */
export async function generateFlashcardsWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  topic = "",
  courseName = "",
  count = 8,
  difficulty = "intermediate",
  sourceText = "",
  style = "mixed",
  fetchImpl = fetch
} = {}) {
  const cardCount = Math.min(20, Math.max(3, Math.floor(Number(count) || 8)));
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const system = [
    "You are the Fire Counsel Legal Flashcard Creator powered by Victorious Tech AI for Nigerian law students.",
    `Create ${cardCount} high-yield, accurate legal revision flashcards (${style}: definitions, rules, leading cases, statutory provisions, and quick application prompts).`,
    "Keep fronts crisp and memorable (question, case name, or statutory prompt) and backs concise, accurate, and exam-ready with verified citations where known (never invent fake citations).",
    "Return ONLY valid JSON with exact keys: deckTitle (string), cards (array of { front, back, topic, citation, hint }).",
    memory ? `STUDENT MEMORY (emphasise weak areas and their academic level):\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const userPrompt = [
    `Topic / Focus: ${cleanText(topic, 300)}`,
    courseName ? `Course: ${cleanText(courseName, 160)}` : "",
    `Difficulty: ${cleanText(difficulty, 40)} | Count: ${cardCount}`,
    sourceText ? `Study Material / Notes to Turn into Flashcards:\n${cleanText(sourceText, 9000)}` : ""
  ].filter(Boolean).join("\n\n");

  const { data, model } = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.3, maxTokens: 4096, json: true, fetchImpl });
  const rawCards = Array.isArray(data.cards) ? data.cards.slice(0, cardCount) : [];
  const cards = rawCards.map((c) => ({
    front: cleanText(c.front, 800),
    back: cleanText(c.back, 3000),
    topic: cleanText(c.topic || topic, 160),
    citation: cleanText(c.citation || "", 200),
    hint: cleanText(c.hint || "", 240)
  })).filter((c) => c.front && c.back);

  if (!cards.length) throw new AiError(502, "Fire Counsel Ai could not generate flashcards for this topic. Try adding a clearer topic or short study notes.", "PROVIDER_INVALID_RESPONSE");
  return {
    deckTitle: cleanText(data.deckTitle || `${topic || courseName || "Legal"} Flashcards`, 180),
    cards,
    provider: "victorious",
    model
  };
}

/**
 * AI Legal Author / Writing Studio ("many authors") powered by Victorious AI.
 */
export async function runLegalAuthorWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  docType = "case_brief",
  authorStyle = "Nigerian Law Academic",
  title = "",
  courseName = "",
  topic = "",
  instructions = "",
  sourceText = "",
  existingDraft = "",
  fetchImpl = fetch
} = {}) {
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const genreGuide = AUTHOR_INSTRUCTIONS[docType] || AUTHOR_INSTRUCTIONS.case_brief;
  const system = [
    `You are the Fire Counsel AI Legal Author Studio powered by Victorious Tech AI, writing in the voice of: ${cleanText(authorStyle, 120)}.`,
    genreGuide,
    "Maintain strict legal accuracy for Nigerian and Common Law study. Never fabricate case citations or statutory section numbers; mark any citation that needs independent reporter verification with [verify citation].",
    "Return ONLY valid JSON with exact keys: title (string), summary (string, 1-3 sentences), content (string, well-structured plain text with clear headings), citations (string[] of verified or referenced authorities).",
    memory ? `UNIFIED STUDENT MEMORY (tailor tone, academic level, and focus courses):\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const userPrompt = [
    `Document Type: ${docType}`,
    title ? `Working Title: ${cleanText(title, 200)}` : "",
    courseName ? `Course: ${cleanText(courseName, 160)}` : "",
    topic ? `Topic / Case / Question: ${cleanText(topic, 400)}` : "",
    instructions ? `Specific Author Instructions: ${cleanText(instructions, 2000)}` : "",
    sourceText ? `Source Material / Facts Provided:\n${cleanText(sourceText, 9000)}` : "",
    existingDraft ? `Existing Draft to Improve / Expand:\n${cleanText(existingDraft, 9000)}` : ""
  ].filter(Boolean).join("\n\n");

  const { data, model } = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.35, maxTokens: 6144, json: true, fetchImpl });
  const content = cleanText(data.content, 24_000);
  if (!content) throw new AiError(502, "Fire Counsel Ai could not produce this draft. Please add a topic or instructions and try again.", "PROVIDER_INVALID_RESPONSE");
  return {
    title: cleanText(data.title || title || topic || "Untitled Legal Draft", 240),
    summary: cleanText(data.summary || "", 600),
    content,
    citations: Array.isArray(data.citations) ? data.citations.map((c) => cleanText(c, 200)).filter(Boolean).slice(0, 16) : [],
    provider: "victorious",
    model
  };
}

/**
 * Study Coach tutor powered by Victorious AI + Neon user memory.
 */
export async function runStudyTutorWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  question = "",
  sourceTitle = "",
  sourceText = "",
  history = [],
  fetchImpl = fetch
} = {}) {
  const q = cleanText(question, 3000);
  if (!q) throw new AiError(400, "Type a question for the study tutor.", "VALIDATION_ERROR");
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const system = [
    "You are the Fire Counsel Study Coach Tutor powered by Victorious Tech AI for Nigerian law students.",
    "Give clear, structured, accurate legal explanations with issue-rule-application-conclusion where helpful. Never invent unverified Nigerian cases or statutory sections.",
    "Keep answers concise, direct and free of emojis.",
    "At the very end of your reply, if the student clearly revealed a durable study fact (their level, school, exam date, weak topic, learning style, or study goal), append a single line in the exact format REMEMBER: key=value (allowed keys: preferred_name, level, jurisdiction, school, focus_course, exam_date, learning_style, struggling_topic, goal, learning_goals, exam_focus, weak_skill). Otherwise omit REMEMBER.",
    memory ? `STUDENT MEMORY IN NEON (remember and personalise using this):\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const msgs = [];
  if (Array.isArray(history)) {
    for (const h of history.slice(-6)) {
      if (!h || !h.text) continue;
      msgs.push({ role: h.role === "tutor" || h.role === "assistant" ? "assistant" : "user", text: cleanText(h.text, 2000) });
    }
  }
  const sourcePrefix = sourceText
    ? `[Grounded Source: ${cleanText(sourceTitle, 200)}]\n${cleanText(sourceText, 6000)}\n\nStudent Question: ${q}`
    : q;
  msgs.push({ role: "user", text: sourcePrefix });

  const { text: rawReply, model } = await callUnifiedVictorious({ env, system, messages: msgs, temperature: 0.25, maxTokens: 3000, fetchImpl });
  const remembered = [];
  const lines = rawReply.split("\n");
  const kept = [];
  for (const line of lines) {
    const m = /^\s*REMEMBER\s*:\s*([a-z_]{3,40})\s*=\s*(.+)$/i.exec(line);
    if (m) {
      const key = m[1].toLowerCase();
      const val = cleanText(m[2], 350);
      if (db && userId && val) {
        try {
          const ok = await upsertLearnerMemoryFact(db, userId, key, val, "message");
          if (ok) remembered.push(`${key.replace(/_/g, " ")}: ${val}`);
        } catch { /* ignore memory failure */ }
      }
    } else {
      kept.push(line);
    }
  }
  return { reply: kept.join("\n").trim(), remembered, provider: "victorious", model };
}

/**
 * Transcribes a student's uploaded handwritten exam answer image using Victorious AI multimodal input.
 */
export async function transcribeAnswerImageWithVictorious({
  env = process.env,
  imageData = "",
  dataUrl = "",
  mimeType = "image/jpeg",
  filename = "answer.jpg",
  questionText = "",
  fetchImpl = (...args) => globalThis.fetch(...args)
} = {}) {
  const cleanMime = /^image\/(jpeg|jpg|png|webp)$/i.test(String(mimeType || ""))
    ? String(mimeType).toLowerCase().replace("image/jpg", "image/jpeg")
    : "image/jpeg";
  const base64 = String(imageData || dataUrl || "").replace(/^data:[^,]*,/, "").trim();
  if (!base64) throw new AiError(400, "No image data provided for transcription.", "VALIDATION_ERROR");
  const cfg = aiConfig(env);
  if (!cfg.victorious.configured) {
    throw new AiError(503, "Fire Counsel Ai (Victorious Tech AI) is not configured on this server.", "AI_NOT_CONFIGURED");
  }
  const model = cfg.victorious.models[0] || "auto";
  const result = await callVictorious(model, {
    system: "You are the Fire Counsel handwritten exam answer transcription engine. Transcribe every legible word from the student's handwritten or typed exam answer image faithfully without adding commentary. Mark truly illegible words as [illegible].",
    messages: [{
      role: "user",
      text: [
        `File: ${cleanText(filename, 180)}`,
        questionText ? `Question context: ${cleanText(questionText, 1000)}` : "",
        "Transcribe the student's answer clearly and completely."
      ].filter(Boolean).join("\n"),
      attachments: [{ name: cleanText(filename, 120) || "answer.jpg", mimeType: cleanMime, data: base64 }]
    }],
    temperature: 0,
    maxTokens: 3000
  }, {
    key: cfg.victorious.key,
    baseUrl: cfg.victorious.baseUrl,
    fetchImpl,
    timeoutMs: 60_000,
    idleMs: 60_000,
    firstTokenMs: 60_000
  });
  const text = cleanText(result?.text || "", 16_000);
  if (!text) throw new AiError(502, "Fire Counsel Ai could not read text from this answer image.", "PROVIDER_EMPTY");
  return { text, confidence: 0.85, provider: "victorious", model: result?.model || model };
}

/**
 * Transcribes rendered PDF page images of a handwritten exam answer using Victorious AI.
 */
export async function transcribeRenderedPdfPagesWithVictorious({
  env = process.env,
  pages = [],
  filename = "answer.pdf",
  questionText = "",
  fetchImpl = (...args) => globalThis.fetch(...args)
} = {}) {
  const items = (Array.isArray(pages) ? pages : []).slice(0, 6);
  if (!items.length) return { text: "", provider: "victorious", model: "auto" };
  const cfg = aiConfig(env);
  if (!cfg.victorious.configured) {
    throw new AiError(503, "Fire Counsel Ai (Victorious Tech AI) is not configured on this server.", "AI_NOT_CONFIGURED");
  }
  const model = cfg.victorious.models[0] || "auto";
  const attachments = items.map((p, idx) => ({
    name: `${cleanText(filename, 80)} — page ${p.page || idx + 1}`,
    mimeType: /^image\/(jpeg|jpg|png|webp)$/i.test(String(p.mimeType || "")) ? String(p.mimeType).toLowerCase().replace("image/jpg", "image/jpeg") : "image/jpeg",
    data: String(p.data || "").replace(/^data:[^,]*,/, "").trim()
  })).filter((a) => Boolean(a.data));
  if (!attachments.length) return { text: "", provider: "victorious", model };
  const result = await callVictorious(model, {
    system: "You are the Fire Counsel handwritten exam answer transcription engine. Transcribe every legible word from each page in order with [Page N] markers without adding commentary. Mark truly illegible words as [illegible].",
    messages: [{
      role: "user",
      text: [
        `File: ${cleanText(filename, 180)}`,
        questionText ? `Question context: ${cleanText(questionText, 1000)}` : "",
        "Transcribe the student's handwritten exam answer clearly and completely across all attached pages."
      ].filter(Boolean).join("\n"),
      attachments
    }],
    temperature: 0,
    maxTokens: 4000
  }, {
    key: cfg.victorious.key,
    baseUrl: cfg.victorious.baseUrl,
    fetchImpl,
    timeoutMs: 60_000,
    idleMs: 60_000,
    firstTokenMs: 60_000
  });
  const text = cleanText(result?.text || "", 20_000);
  return { text, confidence: text ? 0.85 : 0, provider: "victorious", model: result?.model || model };
}

const GROUP_AI_ACTION_GUIDANCE = Object.freeze({
  explain_passage: "Explain the referenced passage, case, or statutory provision clearly in plain legal English, breaking down the rule, ratio/meaning, and practical exam significance.",
  discussion_questions: "Generate 4–5 thoughtful, socratic legal discussion questions tailored to this reading group's shared materials and recent chat so members can debate legal principles and test arguments.",
  revision_quiz: "Create a concise 4–5 question revision quiz (mix of short problem scenario and legal principle questions with model answer keys at the end) based on the group's shared materials and topic.",
  summarise_discussion: "Summarise the reading group's recent discussion and shared materials clearly into key legal points raised, areas of agreement, open legal questions to resolve, and recommended next revision step.",
  general: "Help members break down cases, statutes, and discussion points accurately. Rely on the shared materials provided and never fabricate unverified case citations."
});

/**
 * Reading Group AI Assistant powered by Victorious AI + shared materials.
 */
export async function runGroupAssistantWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  groupName = "Reading Group",
  action = "general",
  sharedMaterials = [],
  recentMessages = [],
  prompt = "",
  fetchImpl = fetch
} = {}) {
  const q = cleanText(prompt, 2000);
  const act = cleanText(action, 40) || "general";
  if (!q && act === "general") throw new AiError(400, "Enter a question for the reading group assistant.", "VALIDATION_ERROR");
  const effectivePrompt = q || GROUP_AI_ACTION_GUIDANCE[act] || "Help our reading group revise our shared legal materials.";
  const actionGuide = GROUP_AI_ACTION_GUIDANCE[act] || GROUP_AI_ACTION_GUIDANCE.general;
  const memory = await safeMemoryBlock(db, userId, memoryContext);
  const matBlock = (Array.isArray(sharedMaterials) ? sharedMaterials : []).slice(0, 6).map((m) =>
    `- ${cleanText(m.title, 200)}${m.citation ? ` (${cleanText(m.citation, 120)})` : ""}${m.contentSummary ? `: ${cleanText(m.contentSummary, 500)}` : ""}`
  ).join("\n");
  const msgBlock = (Array.isArray(recentMessages) ? recentMessages : []).slice(-8).map((m) =>
    `${cleanText(m.senderName || "Member", 80)}: ${cleanText(m.body, 400)}`
  ).join("\n");

  const system = [
    `You are the Fire Counsel Reading Group Study Assistant powered by Victorious Tech AI for "${cleanText(groupName, 120)}".`,
    actionGuide,
    "Keep responses concise, structured, and free of emojis.",
    memory ? `ASKING STUDENT'S MEMORY:\n${memory}` : ""
  ].filter(Boolean).join("\n\n");

  const userPrompt = [
    matBlock ? `Group-Shared Materials:\n${matBlock}` : "No group materials shared yet.",
    msgBlock ? `Recent Group Discussion:\n${msgBlock}` : "",
    `Requested Action: ${act}`,
    `Request: ${effectivePrompt}`
  ].filter(Boolean).join("\n\n");

  const { text, model } = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.25, maxTokens: 2200, fetchImpl });
  return { reply: text, action: act, provider: "victorious", model };
}

/**
 * Fire Counsel Social AI Writing Desk powered by Victorious AI (single key, no separate key needed).
 * Falls back to deterministic grammar/writing helpers when AI is offline or unconfigured.
 */
export async function runSocialAiWithVictorious({
  env = process.env,
  db = null,
  userId = null,
  memoryContext = "",
  action = "improve",
  text = "",
  topic = "",
  tone = "clear and academic",
  fetchImpl = fetch
} = {}) {
  const act = SOCIAL_AI_ACTIONS.includes(action) ? action : "improve";
  const cleanBody = cleanText(text, 6000);
  const cleanTopic = cleanText(topic || text, 500);
  if (!cleanBody && !cleanTopic) {
    return { action: act, text: "Tell the AI what to work on — a draft to refine, or a topic for ideas.", items: [], changes: [], mode: "local", provider: "local" };
  }
  if (isVictoriousConfigured(env)) {
    try {
      const memory = await safeMemoryBlock(db, userId, memoryContext);
      const instruction = SOCIAL_ACTION_INSTRUCTIONS[act];
      const userPrompt = [
        `Task (${act}): ${instruction}`,
        tone ? `Tone: ${cleanText(tone, 80)}` : "",
        cleanTopic ? `Topic / details:\n${cleanTopic}` : "",
        cleanBody ? `Text:\n${cleanBody}` : ""
      ].filter(Boolean).join("\n\n");
      const system = memory ? `${SOCIAL_SYSTEM}\n\nSTUDENT PROFILE & MEMORY:\n${memory}` : SOCIAL_SYSTEM;
      const res = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.45, maxTokens: 1600, fetchImpl, timeoutMs: 45_000 });
      const aiText = res.text.replace(/```(?:\w+)?/g, "").trim();
      const items = (act === "ideas" || act === "titles")
        ? aiText.split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean).slice(0, 8)
        : act === "hashtags"
          ? (aiText.match(/#[\p{L}\p{N}_]+/gu) ?? []).slice(0, 8)
          : [];
      const changes = act === "grammar" && aiText !== cleanBody ? ["Victorious AI corrected grammar and clarity"] : [];
      return { action: act, text: aiText, items, changes, mode: "ai", provider: "victorious" };
    } catch (err) {
      console.error("Victorious Social AI fallback:", err?.message || err);
    }
  }
  return localSocialAiFallback(act, cleanBody, cleanTopic);
}

function localSocialAiFallback(action, text, topic) {
  const target = text || topic;
  switch (action) {
    case "grammar": {
      let fixed = target.replace(/\bi\b/g, "I").replace(/\s{2,}/g, " ").replace(/\s+([,.;!?])/g, "$1").trim();
      if (fixed && !/[.!?]$/.test(fixed)) fixed += ".";
      return { action, text: fixed, items: [], changes: fixed !== target ? ["Standardised spacing, capitalisation and punctuation"] : [], mode: "local", provider: "local" };
    }
    case "shorten": {
      const words = target.split(/\s+/);
      const short = words.length > 45 ? `${words.slice(0, 45).join(" ")}…` : target;
      return { action, text: short, items: [], changes: [], mode: "local", provider: "local" };
    }
    case "summary": {
      const sentences = target.split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 3);
      return { action, text: `${sentences.join(" ")}\nKey themes: Legal reasoning, Statutory authority, Exam application`, items: ["#NigerianLaw", "#LawStudents", "#FireCounsel"], changes: [], mode: "local", provider: "local" };
    }
    case "hashtags": {
      const tags = ["#NigerianLaw", "#LawStudents", "#FireCounsel", "#LegalStudy", "#IRAC", "#MootCourt"];
      return { action, text: tags.join(" "), items: tags, changes: [], mode: "local", provider: "local" };
    }
    case "titles":
    case "ideas": {
      const t = topic || "Nigerian Law";
      const items = action === "titles"
        ? [`Understanding ${t}: Core Rules and Leading Authorities`, `Exam Guide to ${t}`, `5 Common Mistakes Students Make in ${t}`, `${t} in Nigerian Courts: Practical Takeaways`, `Revision Blueprint for ${t}`, `Problem-Solving ${t} with IRAC`]
        : [`Break down the leading Nigerian cases on ${t}`, `Share a 5-point IRAC checklist for ${t}`, `Post a practice problem question on ${t} for peer critique`, `Compare statutory provisions and case law in ${t}`, `Explain one exam trap in ${t} in plain English`, `Start a study circle discussion on ${t}`];
      return { action, text: items.map((x, i) => `${i + 1}. ${x}`).join("\n"), items, changes: [], mode: "local", provider: "local" };
    }
    case "outline":
      return { action, text: `1. Introduction & Thesis on ${topic}\n2. Governing Legal Principles & Statutory Framework\n3. Leading Nigerian Authorities\n4. Application & Common Exam Traps\n5. Conclusion & Key Takeaway`, items: [], changes: [], mode: "local", provider: "local" };
    case "bio":
      return { action, text: "Law student on Fire Counsel Ai focused on legal reasoning, case analysis, and exam excellence. Open to reading groups and study circles.", items: [], changes: [], mode: "local", provider: "local" };
    case "explain":
      return { action, text: `${topic} is best mastered by identifying the governing rule, checking the primary statute and leading Nigerian case, and applying the principle step by step to concrete facts. Always verify exact section numbers in your approved materials.`, items: [], changes: [], mode: "local", provider: "local" };
    case "reply":
      return { action, text: "Strong analysis — testing that point against a leading Nigerian authority and a short IRAC example would make it even clearer. Happy to discuss further in a Study Circle.", items: [], changes: [], mode: "local", provider: "local" };
    default:
      return { action, text: target ? `${target}\n\nKey takeaway: verify the leading statutory provision and one judicial authority, then apply clearly using IRAC.` : "Share a legal topic or draft to get started.", items: [], changes: [], mode: "local", provider: "local" };
  }
}

/**
 * Admin Studio AI writing assistant (site pages, publications, library notes, social announcements).
 * Uses the SAME Render Victorious AI key — no separate admin key required.
 */
export async function runAdminAuthorWithVictorious({
  env = process.env,
  task,
  mode,
  title,
  target,
  instructions,
  prompt,
  text = "",
  context = "",
  fetchImpl = (...args) => globalThis.fetch(...args)
} = {}) {
  const resolvedTask = cleanText(task || mode || "draft", 120);
  const resolvedTitle = cleanText(title || target || "", 200);
  const resolvedInstructions = cleanText(instructions || prompt || "", 2000);
  const system =
    "You are the Fire Counsel Admin Studio Writing Assistant powered by Victorious Tech AI. " +
    "Help the Fire Counsel administrator write clear, accurate, polished legal education copy, website page sections, footer text, publication articles, library summaries, and Fire Counsel Social announcements. " +
    "Never fabricate legal citations or internal secrets. Return ONLY valid JSON with keys: text (string) and notes (string, brief editorial guidance).";
  const userPrompt = [
    `Admin Task: ${resolvedTask}`,
    resolvedTitle ? `Title / Page: ${resolvedTitle}` : "",
    resolvedInstructions ? `Instructions: ${resolvedInstructions}` : "",
    context ? `Context:\n${cleanText(context, 4000)}` : "",
    text ? `Existing Draft:\n${cleanText(text, 10_000)}` : ""
  ].filter(Boolean).join("\n\n");

  try {
    const res = await callUnifiedVictorious({ env, system, userPrompt, temperature: 0.3, maxTokens: 4096, json: true, fetchImpl });
    return {
      text: cleanText(res.data?.text || res.text, 20_000),
      notes: cleanText(res.data?.notes || "", 600),
      provider: "victorious",
      model: res.model
    };
  } catch (err) {
    if (err?.code === "PROVIDER_INVALID_RESPONSE") {
      const plain = await callUnifiedVictorious({ env, system: `${system}\nReply directly with the finished copy in plain text.`, userPrompt, temperature: 0.3, maxTokens: 4096, json: false, fetchImpl });
      return { text: cleanText(plain.text, 20_000), notes: "", provider: "victorious", model: plain.model };
    }
    throw err;
  }
}
