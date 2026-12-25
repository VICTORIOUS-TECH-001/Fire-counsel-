// FIRE COUNSEL Ai EXAMINER — packet handoff, page wiring and safety regressions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  EXAMINER_PACKET_KEY, EXAMINER_URL,
  clearExaminerPacket, normalizeExaminerPacket,
  parseExamMarkdown, readExaminerPacket, saveExaminerPacket
} from "../../examiner-packet.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

function fakeStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key)
  };
}

const validPaper = {
  id: "msg-1",
  createdAt: 10,
  course: "Contract Law",
  title: "Contract Law — Theory Examination",
  minutes: 120,
  totalMarks: 40,
  instructions: "Answer all questions. Cite Nigerian authorities.",
  questions: [
    { type: "essay", question: "Discuss the doctrine of consideration.", marks: 20, guide: "definition, requirements, exceptions" },
    { type: "mcq", question: "Privity binds?", options: ["A only", "B only", "C only", "D only"], answer: 2, explanation: "Dunlop v Selfridge", marks: 20 }
  ]
};

test("examiner packet: a full paper round-trips through storage", () => {
  const storage = fakeStorage();
  const saved = saveExaminerPacket(validPaper, storage);
  assert.ok(saved);
  const loaded = readExaminerPacket(storage);
  assert.equal(loaded.title, validPaper.title);
  assert.equal(loaded.course, "Contract Law");
  assert.equal(loaded.minutes, 120);
  assert.equal(loaded.totalMarks, 40);
  assert.equal(loaded.questions.length, 2);
  assert.equal(loaded.questions[1].type, "mcq");
  assert.equal(loaded.questions[1].answer, 2);
  clearExaminerPacket(storage);
  assert.equal(readExaminerPacket(storage), null);
});

test("examiner packet: malformed or partial data never opens an exam", () => {
  const storage = fakeStorage();
  assert.equal(normalizeExaminerPacket(null), null);
  assert.equal(normalizeExaminerPacket({ title: "No questions" }), null);
  assert.equal(normalizeExaminerPacket({ questions: [{ marks: 5 }] }), null);
  assert.equal(saveExaminerPacket({ questions: [] }, storage), null);
  assert.equal(readExaminerPacket(storage), null);
  storage.setItem(EXAMINER_PACKET_KEY, "{not json");
  assert.equal(readExaminerPacket(storage), null);
});

test("examiner packet: values are clamped and cleaned", () => {
  const packet = normalizeExaminerPacket({
    title: `  ${"T".repeat(400)}  `,
    minutes: 99999,
    instructions: "   ",
    questions: [
      { question: "Q1", marks: -4 },
      { question: "", marks: 10 },
      { type: "mcq", question: "Q2", options: ["a", "b"], answer: 7 }
    ]
  });
  assert.equal(packet.title.length, 160);
  assert.equal(packet.minutes, 180);
  assert.equal(packet.instructions, "Answer all questions.");
  assert.equal(packet.questions.length, 2);
  assert.equal(packet.questions[0].marks, 1, "marks are clamped into range");
  assert.equal(packet.questions[1].answer ?? null, null, "out-of-range answer key is dropped");
  assert.equal(packet.totalMarks, 11, "marks are summed when not supplied");
});

test("examiner page: wired for voice, auth, branding and server-owned marking", () => {
  const html = read("examiner.html");
  const source = read("examiner.mjs");
  assert.match(html, /type="module" src="\.\/examiner\.mjs"/);
  assert.match(html, /type="module" src="\.\/auth-gate\.mjs"/);
  assert.match(html, /auth\.html\?next=examiner\.html/);
  assert.match(html, /fire-counsel-flame\.png/);
  assert.match(html, /fc-brand-lockup/);
  assert.match(html, /id="ex-invitation"/);
  assert.match(html, /id="ex-launch"/);
  assert.match(html, /id="ex-selection"/);
  assert.match(html, /id="ex-review"/);
  assert.match(source, /\/api\/v1\/exams/);
  assert.match(source, /serverOffsetMs/);
  assert.match(source, /savedQuestionIds/);
  assert.match(source, /function redirectToExamSignIn\(\)/);
  assert.match(source, /messageId && \/\^\\d\{1,18\}\$\//, "only a validated AI message ID survives a sign-in redirect");
  assert.match(source, /location\.replace\(signIn\.href\)/);
  // Voice engines: the free device voice plus the opt-in on-device Kokoro.
  assert.match(read("examiner-voice.mjs"), /speechSynthesis/);
  assert.match(read("examiner-voice.mjs"), /kokoro-js/);
  // Answers, submissions, attachments, and results are all server-owned.
  assert.match(source, /\/api\/v1\/exams/);
  assert.match(source, /\/submit/);
  assert.match(source, /\/retry-marking/);
  assert.doesNotMatch(source, /\/api\/v1\/ai\/messages|localStorage|demoMarking|offline preview|Saved on this device/i);
  assert.doesNotMatch(source, /generativelanguage|openrouter\.ai\/api|localhost|AIza[0-9A-Za-z_-]{20}|sk-/i);
});

test("Examiner redesign keeps full-width readable questions and places marks below their text", () => {
  const css = read("examiner.css");
  const source = read("examiner.mjs");
  assert.match(source, /escapeHTML\(question\.question\)\}<\/span><span class="ex-qmarks"/,
    "the briefing renders the complete question instead of truncating it");
  assert.match(css, /\.ex-brief-questions \.ex-qmarks\s*\{[^}]*grid-column:\s*2/s,
    "question-paper marks appear below the question text");
  assert.match(css, /\.ex-selection-card em\s*\{[^}]*grid-column:2/s,
    "selected-question marks appear below their question, not beside it");
  assert.match(css, /\.ex-paper-q[\s\S]*?text-align:\s*justify/,
    "the writing-workspace question is justified");
  assert.match(css, /\.ex-paper\s*\{[^}]*width:\s*100%/s,
    "the question paper uses the full available width");
});

test("Fire Counsel Ai hands the paper to the Examiner", () => {
  const studio = read("ai-studio.mjs");
  assert.match(studio, /data-open-examiner=/, "the mock exam card offers Open Examiner");
  assert.match(studio, /message_id=\$\{encodeURIComponent\(String\(message\.id\)\)\}/, "the server receives the stored AI message ID, not client-authored exam data");
  assert.doesNotMatch(studio, /saveExaminerPacket\(/, "the browser does not create the authoritative exam packet");
  assert.match(studio, /EXAMINER_URL/, "and opens examiner.html");
  assert.equal(EXAMINER_URL, "./examiner.html");
});

test("explicit exam requests render a private launch card in chat and wait for the candidate's click", () => {
  const studio = read("ai-studio.mjs");
  const route = read("backend/src/routes/ai.js");
  assert.match(route, /planRequest\((?:text|planText), \{ attachments, courses:/, "every chat prompt is planned first (its answer to a clarifying question merged into the request)");
  assert.match(route, /plan\?\.action === ACTIONS\.EXAM_DRAFT/, "only a validated exam-draft plan opens the hall");
  assert.match(route, /createDraftFromAiMessage\(db, req\.user\.uid/, "the draft is saved before the chat replies");
  assert.match(route, /destination = "EXAMINER_SETUP"/);
  assert.match(route, /examHallRequest \? "questions"/);
  assert.match(studio, /meta\.exam_hall === true/);
  assert.match(studio, /meta\.exam_card/);
  assert.match(studio, /Open Examiner setup/);
  assert.match(studio, /function prepareExam\(messageId\)/, "the server saves the completed paper before the hall launch is enabled");
  assert.match(studio, /\/api\/v1\/exams\/from-ai-message/);
  assert.match(studio, /method: "POST", body: JSON\.stringify\(\{ message_id: id \}\)/);
  assert.match(studio, /Saving exam…/);
  assert.match(studio, /data-prepare-exam=/, "a failed save can be retried");
  assert.match(studio, /!examPreparation\.has\(String\(message\.id\)\)/, "completed/history exam cards also enter the server-owned handoff flow");
  assert.match(studio, /exam_draft_id/, "a saved draft is opened without a second save");
  assert.match(studio, /exam_id=\$\{encodeURIComponent/, "the saved draft opens directly by exam id");
  assert.doesNotMatch(studio, /looksLikeExamPaper/, "the chat never holds back or prints the paper by text heuristic");
  assert.match(studio, /meta\.task !== "mock" \? null : resolveQuiz\(message\)/, "ordinary practice questions stay rendered as chat answers");
  assert.doesNotMatch(studio, /autoLaunchExamId/);
  assert.match(studio, /function openExaminer\(id\)[\s\S]*?message_id=\$\{encodeURIComponent\(String\(message\.id\)\)\}/);
  assert.match(read("examiner.mjs"), /escapeHTML\(question\.question\)/, "full question wording is shown before question selection");
  assert.doesNotMatch(read("examiner.mjs"), /truncate\(question\.question, 320\)/);
});

test("auth routes accept the Examiner as a sign-in destination and preserve secure invitation links", () => {
  const gate = read("auth-gate.mjs");
  assert.match(gate, /examiner\.html/);
  assert.match(gate, /returnPage \+= `\?invite=/);
  assert.match(read("auth-page.mjs"), /"examiner\.html"/);
});

// -----------------------------------------------------------------------
// Free-chat papers: the AI writes the paper straight into the reply, but
// the chat must show only an exam-ready card — so the markdown is parsed
// back into a paper for the Examiner.

const chatPaper = `# FIRE COUNSEL Ai EXAM MOCK

UNIVERSITY OF NIGERIA (UNN)

FACULTY OF LAW

**LAW 271 – CONSTITUTIONAL LAW**

First Semester, 2025/2026 Session

**TIME ALLOWED:** TWO HOURS (120 MINUTES)

**TOTAL MARKS:** 70

**INSTRUCTION:** ANSWER THREE QUESTIONS IN ALL, CHOOSING ONE QUESTION FROM EACH SECTION.

* You must answer **one question from Section A**.

## SECTION A

1. Discuss the doctrine of supremacy of the constitution in Nigeria. (20 marks)

2. Examine the fundamental rights provisions under the 1999 Constitution. (20 marks)

## SECTION B

1. Explain the amendment procedure of the 1999 Constitution. (15 marks)

2. Critically analyse the doctrine of separation of powers. (15 marks)

## SECTION C

1. Discuss the role of the judiciary in constitutional interpretation. (15 marks)

---

### Answer key

1. A`;

test("free-chat papers parse into a full Examiner packet", () => {
  const quiz = parseExamMarkdown(chatPaper);
  assert.ok(quiz, "the paper is recognised");
  assert.equal(quiz.course, "LAW 271");
  assert.equal(quiz.title, "CONSTITUTIONAL LAW");
  assert.equal(quiz.minutes, 120, "TWO HOURS (120 MINUTES) reads as 120 minutes");
  assert.equal(quiz.total_marks, 70);
  assert.match(quiz.instructions, /ANSWER THREE QUESTIONS/);
  assert.equal(quiz.questions.length, 5, "all five questions across the three sections");
  assert.deepEqual(quiz.questions.map(q => q.marks), [20, 20, 15, 15, 15]);
  assert.ok(quiz.questions.every(q => q.type === "essay"), "section questions are essays");
  assert.ok(!/\(20 marks\)/.test(quiz.questions[0].question), "trailing marks stripped from the question");
});

test("structured mock replies and MCQ options parse too", () => {
  const backend = "## Torts mock\n\n> ⏱ Time allowed: **7 minutes** · Total: **12 marks**. Answer all questions.\n\nOpen the **Exam Hall** to sit it with a countdown.\n\n1. Which case set out the neighbour principle? (1 mark)\n\n**A.** Donoghue v Stevenson\n**B.** Salomon\n**C.** Carlill\n**D.** Hadley\n\n---\n\n### Answer key\n\n1. A";
  const quiz = parseExamMarkdown(backend);
  assert.ok(quiz);
  assert.equal(quiz.title, "Torts mock");
  assert.equal(quiz.minutes, 7);
  assert.equal(quiz.total_marks, 12);
  assert.equal(quiz.questions[0].type, "mcq");
  assert.equal(quiz.questions[0].answer, 0, "the answer key letter becomes the correct option");
});

test("course-style Question Setter papers can be parsed for automatic Exam Hall handoff", () => {
  const paper = `# LAW 271 — CONSTITUTIONAL LAW\n\nTime allowed: 2 hours\nTotal marks: 60\n\nInstructions: Answer any three questions.\n\n1. Discuss the separation of powers. (20 marks)\n\n2. Explain the amendment procedure under the Constitution. (20 marks)\n\n### Suggested answer guides\n\n1. Cover the constitutional framework and leading cases.`;
  const quiz = parseExamMarkdown(paper);
  assert.ok(quiz, "the question setter's exam format is recognised");
  assert.equal(quiz.course, "LAW 271");
  assert.equal(quiz.title, "CONSTITUTIONAL LAW");
  assert.equal(quiz.minutes, 120);
  assert.equal(quiz.total_marks, 60);
  assert.equal(quiz.questions.length, 2);
  assert.deepEqual(quiz.questions.map(question => question.marks), [20, 20]);
});

test("selected question position stays within the selected-count badge and avoids duplicate paper numbering", () => {
  const source = read("examiner.mjs");
  assert.match(source, /`Question \$\{qi \+ 1\} of \$\{packet\.questions\.length\}`/);
  assert.match(source, /const questionText = String\(question\.question \|\| ""\)\.replace\(new RegExp/);
  assert.ok(source.includes('$("#ex-paper-no").textContent = `${questionNumber}.`;'));
});

test("ordinary answers never become an exam", () => {
  assert.equal(parseExamMarkdown("**Score: 7 / 10**. Good use of Donoghue v Stevenson."), null);
  assert.equal(parseExamMarkdown("Explain negligence.\n\nNegligence is a failure to take care…"), null);
  assert.equal(parseExamMarkdown("1. First point (10 marks)\n2. Second point (10 marks)"), null, "numbered points without a paper header are not a paper");
});

test("invitation errors name the reason, set the heading, and offer a safe account switch", () => {
  const page = read("examiner.html");
  const script = read("examiner.mjs");
  assert.match(script, /INVITATION_TITLES\[error\.code\]/, "each invitation error sets its own heading");
  assert.match(script, /error\.message \|\| "This paper could not be opened/, "the server's reason is shown");
  assert.match(script, /if \(goButton\) goButton\.hidden = invitationError;/, "the AI button is hidden for invitation errors");
  assert.match(script, /switchInvitationAccount\(invitationToken\)/, "the invitation token is kept for the account switch");
  assert.match(script, /auth\.signOut\(auth\.firebaseAuth\)/);
  assert.match(page, /id="ex-invite-switch"/);
  assert.match(page, /id="ex-waiting-account"/);
  assert.match(script, /data-reinvite/, "the host can create a new link for an invitee");
  assert.match(script, /A new link replaces the earlier link/, "the host is told that the old link stops working");
});

test("an examination invitation is kept through the registration detour", () => {
  const auth = read("auth-page.mjs");
  // An invited student registers once and then lands back on the same
  // invitation: the return address carries the invite parameter, and the
  // registration page honours it.
  assert.match(auth, /const wantsExaminer = nextUrl\.pathname\.endsWith\("\/examiner\.html"\)/);
  assert.match(auth, /wantsExaminer \? "Open the Examiner"/);
  assert.match(read("auth-gate.mjs"), /invite && \/\^\[A-Za-z0-9_-\]\{40,48\}\$\/\.test\(invite\)/, "an invitation survives the detour");
  assert.match(read("registration-gate.mjs"), /"examiner\.html"/, "the Examiner is registration-gated");
});
