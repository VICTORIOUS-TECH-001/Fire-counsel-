import test from "node:test";
import assert from "node:assert/strict";
import { classifyPrompt, opensExaminerDraft, normalizePrompt } from "../src/services/intelligence/promptIntent.js";

const CASES = [
  ["Crate exam for me constitutional law rule of law", "CREATE_EXAM", "high"],
  ["Set exam for me in constitutional law", "CREATE_EXAM", "high"],
  ["Create a 60-minute paper from the uploaded notes", "CREATE_EXAM", "high"],
  ["Prepare a formal exam on the rule of law", "CREATE_EXAM", "high"],
  ["I want to sit for an examination on this case", "CREATE_EXAM", "high"],
  ["Set a timed examination on consideration and let me answer it.", "CREATE_EXAM", "high"],
  ["Explain the rule of law and set an exam on it", "CREATE_EXAM", "high"],
  ["Test me on Carlill v Carbolic Smoke Ball Co", "CREATE_EXAM", "high"],
  ["Let me sit for my scheduled exam", "START_EXAM", "high"],
  ["Schedule my examination for Monday", "SCHEDULE_EXAM", "high"],
  ["Join this exam", "JOIN_EXAM", "high"],
  ["Do not open the exam hall; explain consideration.", "ORDINARY_LEGAL_QUESTION", "high"],
  ["Explain what an examination-in-chief means.", "EXAM_EXPLANATION", "high"],
  ["What is the meaning of exam?", "EXAM_EXPLANATION", "high"],
  ["Explain the examination of witnesses in court", "EXAM_EXPLANATION", "high"],
  ["How do I prepare for my exam?", "EXAM_EXPLANATION", "high"],
  ["Summarise these notes.", "ORDINARY_LEGAL_QUESTION", "high"],
  ["Explain constitutional supremacy", "ORDINARY_LEGAL_QUESTION", "high"],
  ["Explain this case", "ORDINARY_LEGAL_QUESTION", "high"],
  ["Mark my answer to this question", "ORDINARY_LEGAL_QUESTION", "high"],
  ["Give me revision questions, but don't start a timed exam.", "PRACTICE_QUESTION", "high"],
  ["Give me one practice question on Rule of Law.", "PRACTICE_QUESTION", "high"],
  ["Set five practice questions for my Constitutional Law exam", "PRACTICE_QUESTION", "high"],
  ["Create five practice questions about negligence", "PRACTICE_QUESTION", "high"],
  ["Give me five questions on contract law", "PRACTICE_QUESTION", "high"],
  ["Test my knowledge of offer and acceptance", "PRACTICE_QUESTION", "high"],
  ["Quiz me on negligence", "GENERATE_QUIZ", "high"],
  ["Constitutional law exam", "UNKNOWN", "medium"],
  ["Set questions on Rule of Law", "CREATE_EXAM", "medium"],
  ["", "UNKNOWN", "low"]
];

test("every prompt class is routed by the classifier", () => {
  for (const [text, intent, band] of CASES) {
    const decision = classifyPrompt(text);
    assert.equal(decision.intent, intent, text);
    assert.equal(decision.confidenceBand, band, text);
  }
});

test("only high-confidence creation opens the Examiner draft", () => {
  assert.equal(opensExaminerDraft(classifyPrompt("Crate exam for me constitutional law rule of law")), true);
  assert.equal(opensExaminerDraft(classifyPrompt("Set questions on Rule of Law")), false, "medium asks first");
  assert.equal(opensExaminerDraft(classifyPrompt("Give me five practice questions on contract")), false);
  assert.equal(opensExaminerDraft(classifyPrompt("Explain this case")), false);
});

test("clarifications are asked once, and never for a bare upload", () => {
  const bare = classifyPrompt("Constitutional law exam");
  assert.equal(bare.requiresClarification, true);
  assert.match(bare.clarificationQuestion, /timed examination/);
  assert.equal(classifyPrompt("Explain this case").requiresClarification, false);
});

test("negated clauses are removed before routing", () => {
  const decision = classifyPrompt("Do not open the exam hall; explain consideration.");
  assert.equal(decision.evidence.length, 1);
  assert.match(decision.evidence[0], /negated/);
  assert.equal(decision.intent, "ORDINARY_LEGAL_QUESTION");
});

test("topics, cases, statutes, counts and durations are extracted", () => {
  const decision = classifyPrompt("Set a 90 minute timed exam on Carlill v Carbolic Smoke Ball Co, section 36, five questions");
  assert.equal(decision.intent, "CREATE_EXAM");
  assert.deepEqual(decision.requestedCases, ["Carlill v Carbolic Smoke Ball Co"]);
  assert.deepEqual(decision.requestedStatutes, ["section 36"]);
  assert.equal(decision.requestedQuestionCount, 5);
  assert.equal(decision.requestedDurationMinutes, 90);
});

test("typo correction only changes whole words", () => {
  assert.equal(normalizePrompt("Crate exam"), "create exam");
  assert.equal(normalizePrompt("creative exams"), "creative exams");
});

test("uploads with the database default to database_and_upload", () => {
  assert.equal(classifyPrompt("Explain this page", { attachments: [{ name: "a.png" }] }).sourceMode, "uploaded_file");
  assert.equal(classifyPrompt("Explain consideration", { attachments: [{ name: "a.png" }] }).sourceMode, "database_and_upload");
  assert.equal(classifyPrompt("Explain consideration").sourceMode, "database");
});

test("joining a scheduled exam is a waiting-room pointer, not a new paper", async () => {
  const { directReplyFor } = await import("../src/routes/ai.js");
  const reply = directReplyFor(classifyPrompt("Let me sit for my scheduled exam"));
  assert.ok(reply, "a reply is produced");
  assert.equal(reply.routing.destination, "EXAM_WAITING_ROOM");
  assert.match(reply.content, /examiner\.html|\(Examiner\)|\[Examiner\]\(examiner\.html\)/);
  assert.equal(directReplyFor(classifyPrompt("Explain this case")), null, "ordinary questions use the model");
  const clarify = directReplyFor(classifyPrompt("Constitutional law exam"));
  assert.equal(clarify.routing.clarification, true);
});

test("an upload with no instruction gets one question and no model call", async () => {
  const { directReplyFor } = await import("../src/routes/ai.js");
  const reply = directReplyFor(classifyPrompt("", { attachments: [{ name: "notes.pdf" }] }));
  assert.ok(reply, "a reply is produced");
  assert.equal(reply.routing.clarification, true);
  assert.match(reply.content, /attached/);
});
