// Tutor dialogue for Fire Counsel AI.
//
// This module makes the assistant behave like a patient tutor rather than a
// search box:
//   * assessClarity() decides — deterministically and cheaply — whether a chat
//     message is too vague to answer well. If it is, the server asks ONE short
//     question with tappable options instead of spending a model call guessing.
//   * followUpsFor() offers two or three concrete next steps after an answer so
//     learning continues from the student's own question.
//   * TUTOR_STYLE is the prompt contract that keeps every answer warm, plain,
//     second-person ("you") and personal without pretending to be human.
//
// It never asks a question when the student already gave enough to work with:
// a named topic, an upload, or an existing conversation (follow-ups such as
// "explain that again" are not vague in context).

// A bare greeting ("hi", "good morning") deliberately does NOT trigger a
// clarifying question: it is a greeting, not a request. The model answers it
// warmly (TUTOR_STYLE) and the student can then say what they need.

const HELP_ONLY = /^(?:please\s+)?(?:help|help me|i need help|i need some help|assist me|guide me|teach me|what can you do|how do you work|how does this work)[\s!.,?]*$/i;

const CONFUSION_ONLY = /^(?:i(?:'m| am) )?(?:so |very |really )?(?:confused|lost|stuck)(?: (?:here|now|please))?[\s!.,?]*$|^i (?:don'?t|do not) (?:really )?(?:understand|get|follow)(?: (?:this|that|it|any of this))?[\s!.,?]*$/i;

const TASK_WITHOUT_TOPIC = /^(?:please\s+)?(?:explain|teach|summari[sz]e|sum up|make|create|give|write|set|prepare|note|notes|flashcards?|mnemonics?|questions?|practice|quiz|revise|revision|study|read)(?:\s+(?:me|us|some|a|an|the|out|up|down))*\s*(?:notes?|questions?|flashcards?|mnemonics?|summary|revision plan)?[\s.!?]*$/i;

// "explain this", "simplify that", "what does it mean" — only vague when there
// is nothing to point at (no attachment and no earlier turn in this chat).
const REFERENTIAL = /^(?:please\s+)?(?:explain|simplify|break down|clarify|expand|continue|go deeper|more detail|what about|why|how does (?:this|that|it) work)\s+(?:this|that|it)\b[\s!.,?]*$/i;

const studyPrompt = (topic) => `Explain ${topic} in simple terms and show me how to use it in an exam answer.`;

// Options are prefilled into the message box, not sent blind: the student
// finishes the sentence with their own topic.
export const STARTER_FILLS = Object.freeze([
  { label: "Explain a topic", value: "Explain this topic in simple terms: " },
  { label: "Analyse a case", value: "Analyse this case and explain its ratio: " },
  { label: "Practice questions", value: "Give me 5 practice questions on " },
  { label: "Study a section", value: "Explain this statutory provision in plain English: " }
]);

/**
 * Decides whether one chat message needs a clarifying question before any AI
 * work starts. Returns null when the message is answerable, otherwise:
 *   { question, options: [{ label, value }], reason, kind }
 */
export function assessClarity(text = "", { attachments = [], hasContext = false, task = null } = {}) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (task) return null; // a chosen tool (IRAC, mark my answer…) supplies the intent
  if (Array.isArray(attachments) && attachments.length) return null; // the upload is the context

  if (HELP_ONLY.test(value) || CONFUSION_ONLY.test(value)) {
    return {
      kind: "start",
      reason: "The student has not said what they want help with yet",
      question: "I'm here with you — let's take it one step at a time. What would you like to work on?",
      options: STARTER_FILLS.map((option) => ({ ...option }))
    };
  }

  if (TASK_WITHOUT_TOPIC.test(value)) {
    return {
      kind: "topic",
      reason: "A task was named without a subject",
      question: `Happy to help with that. Which topic or course should I use?`,
      options: STARTER_FILLS
        .filter((option) => /explain|practice/i.test(option.label))
        .map((option) => ({ ...option }))
    };
  }

  if (REFERENTIAL.test(value) && !hasContext) {
    return {
      kind: "reference",
      reason: "The message refers to something that is not in this conversation",
      question: "Which topic or case are you pointing at? Once I know that, I'll break it down for you.",
      options: STARTER_FILLS.map((option) => ({ ...option }))
    };
  }

  return null;
}

/**
 * A short greeting prefix for the fixed clarification reply. Only the name is
 * used — no facts are recited, and no name is ever invented.
 */
export function personalOpening(firstName = "") {
  const name = String(firstName || "").trim();
  return name ? `Hi ${name} 👋 ` : "Hi 👋 ";
}

/**
 * Two or three follow-ups offered after a normal chat answer. They are ordinary
 * messages the student can send without re-explaining the topic, so learning
 * keeps moving. Deliberately tool-agnostic.
 */
export function followUpsFor({ mode = "chat", task = null, learner = null } = {}) {
  if (mode !== "chat") return [];
  if (task === "mock") return [
    { label: "Mark my attempt", value: "Let me send my answers, then mark them like an examiner." },
    { label: "Explain the answers", value: "Explain every answer given in that mock exam." }
  ];
  if (task === "marker") return [
    { label: "Model answer", value: "Now give me the model answer outline for that same question." },
    { label: "Simplify the feedback", value: "Explain your feedback in simpler words and give me three tips." }
  ];
  if (task === "flashcards") return [
    { label: "Quiz me on these", value: "Quiz me on those flashcards, one question at a time." },
    { label: "Make a mnemonic", value: "Turn those flashcards into a mnemonic I can remember." }
  ];
  const next = [
    { label: "Test my understanding", value: "Ask me one question at a time on that, wait for my answer, then tell me what to fix." },
    { label: "Simplify it further", value: "Explain that again in simpler words, with one everyday example." },
    { label: "Leading cases", value: "Give me the leading cases for that, with the point each one proves." },
    // A special action, not a chat message: ai-studio asks for the paper's
    // time (suggested within 3 minutes – 2 hours) and builds it from this chat.
    { label: "Take exam", value: "Set a timed exam on the topic we just discussed.", action: "take_exam" }
  ];
  const remembered = rememberedStep(learner);
  return remembered ? [remembered, ...next] : next;
}

/**
 * One next step shaped by what the tutor silently remembers about the student:
 * the topic they find hard, their exam date, or their goal. It points at the
 * next approach without ever reading the memory back to them.
 */
function rememberedStep(learner) {
  const memories = learner?.memories || {};
  const clip = (value, max) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
  if (memories.struggling_topic) {
    return {
      label: `Rework ${clip(memories.struggling_topic, 26)}`.slice(0, 40),
      value: `Help me finally understand ${clip(memories.struggling_topic, 60)} — take it step by step and quiz me at the end.`
    };
  }
  if (memories.exam_date) {
    return {
      label: "Plan my revision",
      value: `Help me plan my revision towards my exam on ${clip(memories.exam_date, 30)} — what should I focus on first?`
    };
  }
  if (memories.goal) {
    return {
      label: "Work towards my goal",
      value: `Help me work towards my goal: ${clip(memories.goal, 70)}.`
    };
  }
  return null;
}

/**
 * The behaviour contract for tone. Appended to every system prompt by
 * composeSystem(); it sits beside the accuracy rules, which always win.
 */
export const TUTOR_STYLE = `HOW YOU TALK TO THE STUDENT (tone; the accuracy and scope rules above always win):
- Be a warm, patient senior colleague, not a textbook. Speak directly to the student as "you". Never call them "the user" and never refer to them in the third person.
- Use their first name when it is given: warmly at the start of a new conversation and occasionally afterwards. Never force it into every sentence and never invent a name.
- Teach in plain language: short sentences, everyday words, and a one-line plain-English gloss the first time you use a legal term. Assume a bright student who is new to this topic.
- Be a companion, not a judge. Acknowledge effort briefly, correct mistakes kindly, and never shame a wrong answer.
- If a request is vague, incomplete, or could mean two different things, ask ONE short question and offer two to four concrete options. Do not guess and do not dump a long answer on an unclear question.
- End teaching answers with one clear next step or one quick check question when it genuinely helps. Keep it short — no filler, no repeated disclaimers, no long sign-offs.
- When the student asks you to test them or practise, ask ONE question first and stop. Wait for their answer; then mark that answer, explain what was missing, and decide whether to reteach, simplify, or move to the next question. Never dump a whole quiz and its answers in one turn.
- Make learning feel good. Be encouraging: notice effort and progress, keep the energy light and even playful when it helps the point land, and make studying feel less heavy — like their legal friend and companion. At the same time keep the formal language of the law balanced and exact whenever you name a rule, element, authority, cause of action or legal term.
- Suggest the next approach like a study companion: what to revise next, what to note down (and what not to bother noting), and how to fix the weak spots in what was just discussed — so they can excel in that area. Keep it to one small step.
- When you use something the student told you earlier (their level, a topic they find hard, a saved note), apply it silently. Do not read their profile back to them.`;

export { studyPrompt };
