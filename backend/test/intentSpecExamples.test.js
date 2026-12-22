// Every example phrase in the two intent specifications (Render Free directive
// Parts 4–5 and Exam Intent & Synchronized Examiner v2.0 Part 2) is a test.
import test from "node:test";
import assert from "node:assert/strict";
import { classifyPrompt, opensExaminerDraft } from "../src/services/intelligence/promptIntent.js";

const OPENS_HALL = [
  "Set a timed examination on consideration and let me answer it.",
  "Create a 60-minute paper from the uploaded notes",
  "Prepare a formal exam on the rule of law and open the exam setup.",
  "I want to sit for an examination on this case.",
  "Create exam for me on Constitutional Law, Rule of Law.",
  "Set a test on Carlill v Carbolic Smoke Ball Co.",
  "Create an exam and explain the answers.",
  "set an examination on contract",
  "set exam questions on torts",
  "prepare an exam for me on evidence",
  "generate an examination on land law",
  "make me an exam on criminal law",
  "draft an exam paper on equity",
  "prepare examination questions on contract",
  "I want to write an exam on the constitution",
  "examine me on the rule of law",
  "test me on Carlill v Carbolic Smoke Ball Co",
  "conduct a mock examination on contract law",
  "create a timed test on negligence",
  "set a law examination for me",
  "create an exam on Constitutional Law",
  "prepare a case-law examination on consideration",
  "Set an examination from these notes that I can write"
];

const NOT_HALL = [
  "Do not open the exam hall; explain consideration.",
  "Explain what an examination-in-chief means.",
  "What is the meaning of exam?",
  "Summarise these notes.",
  "Give me revision questions, but don't start a timed exam.",
  "I uploaded notes. Tell me what they contain.",
  "Explain this case.",
  "Explain the Rule of Law.",
  "Give me one practice question on Rule of Law.",
  "Make practice questions from this",
  "Explain this page",
  "Summarise this",
  "Explain constitutional supremacy",
  "Give me five questions on contract law",
  "Test my knowledge of offer and acceptance",
  "How do I prepare for my exam?",
  "Set five practice questions for my Constitutional Law exam"
];

test("spec phrases that must open the Examiner draft", () => {
  const failures = OPENS_HALL.filter(text => !opensExaminerDraft(classifyPrompt(text, { attachments: [{ name: "notes.pdf" }] })));
  assert.deepEqual(failures, []);
});

test("spec phrases that must stay in chat", () => {
  const failures = NOT_HALL.filter(text => opensExaminerDraft(classifyPrompt(text, { attachments: [{ name: "notes.pdf" }] })));
  assert.deepEqual(failures, []);
});

test("a count and a duration size an examination; they never make one into practice questions", () => {
  for (const text of [
    "Set an exam on tort law with five questions, two hours",
    "Set an exam on tort law with five questions",
    "Set a test on Carlill v Carbolic Smoke Ball Co, five questions, 30 minutes"
  ]) assert.equal(opensExaminerDraft(classifyPrompt(text)), true, text);
  for (const text of [
    "Set five practice questions for my Constitutional Law exam",
    "Give me five questions on contract law",
    "Give me five questions for my two-hour exam",
    "Prepare five questions for my exam"
  ]) assert.equal(opensExaminerDraft(classifyPrompt(text)), false, text);
});

test("the spec's 'exam explanation' and 'practice' examples are not exam creation", () => {
  assert.equal(classifyPrompt("Explain what an examination-in-chief means.").intent, "EXAM_EXPLANATION");
  assert.equal(classifyPrompt("Give me one practice question on Rule of Law.").intent, "PRACTICE_QUESTION");
  assert.equal(classifyPrompt("Make practice questions from this", { attachments: [{ name: "a.pdf" }] }).intent, "PRACTICE_QUESTION");
});
