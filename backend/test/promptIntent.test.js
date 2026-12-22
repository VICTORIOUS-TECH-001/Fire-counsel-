import test from "node:test";
import assert from "node:assert/strict";
import { classifyPrompt, opensExaminerDraft, normalizePrompt, parseDurationMinutes } from "../src/services/intelligence/promptIntent.js";
import { ACTIONS, guardReply, mergeClarificationAnswer, planRequest, suggestExamMinutes } from "../src/services/intelligence/orchestrator.js";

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
  ["Set an exam on tort law with five questions, two hours", "CREATE_EXAM", "high"],
  ["Set an exam on tort law with five questions", "CREATE_EXAM", "high"],
  ["Give me five questions for my two-hour exam", "PRACTICE_QUESTION", "high"],
  ["Prepare five questions for my exam", "PRACTICE_QUESTION", "high"],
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

test("a duration is understood the way people write it", () => {
  for (const [text, minutes] of [
    ["set a 1.5 hour exam", 90], ["a two-hour paper on tort", 120], ["1 hour 30 minutes", 90], ["one and a half hours", 90], ["an hour and a half", 90],
    ["2 1/2 hours", 150], ["half an hour", 30], ["45 mins", 45], ["ninety minutes", 90], ["2 hrs", 120], ["an hour", 60],
    ["five questions on contract", null], ["set 3 questions", null]
  ]) assert.equal(parseDurationMinutes(text), minutes, text);
});

test("a question count sizes the paper the student asked for, and stays practice otherwise", () => {
  for (const text of ["Set an exam on tort law with five questions, two hours", "set an exam on tort with five questions, 2 hours"]) {
    const plan = planRequest(text);
    assert.equal(plan.action, ACTIONS.EXAM_DRAFT, text);
    assert.equal(opensExaminerDraft(classifyPrompt(text)), true, text);
  }
  // Without a stated time the planner asks first and suggests one — the days
  // of a silent 120-minute default are over.
  const asked = planRequest("Set an exam on tort law with five questions");
  assert.equal(asked.action, ACTIONS.CLARIFY, "a paper with no time is not drafted silently");
  assert.match(asked.clarificationQuestion, /How long should this exam on tort law take/);
  assert.equal(asked.suggestedDurationMinutes, 40, "five unspecified questions suggest about 8 minutes each");
  const plan = planRequest("Set an exam on tort law with five questions, two hours");
  assert.deepEqual([plan.subject, plan.durationMinutes, plan.requestedQuestionCount], ["tort law", 120, 5]);
  // The same count without an examination to size stays in the chat.
  for (const text of ["Give me five questions on contract law", "Give me five questions for my two-hour exam", "Prepare five questions for my exam", "Set five practice questions for my Constitutional Law exam"]) {
    assert.equal(opensExaminerDraft(classifyPrompt(text)), false, text);
  }
});

test("an exam request that states its length first keeps its subject", () => {
  for (const [text, minutes] of [["Set a two-hour exam on tort law", 120], ["Set a 2 hour exam on tort law", 120], ["Create a 1.5 hour paper on tort law", 90], ["Set me a 90-minute mock exam in tort law", 90], ["Set an hour and a half exam on tort law", 90], ["Set a 1 hour 30 minutes test on tort law", 90]]) {
    const plan = planRequest(text);
    assert.deepEqual([plan.action, plan.subject, plan.durationMinutes], [ACTIONS.EXAM_DRAFT, "tort law", minutes], text);
  }
});

test("the study tool a student picked decides what happens, whatever the wording", () => {
  const wording = "Create flashcards for my two-hour tort law exam";
  assert.equal(planRequest("Set a timed exam on tort law for 45 minutes").action, ACTIONS.EXAM_DRAFT);
  assert.equal(planRequest(wording, { tool: "flashcards" }).action, ACTIONS.ANSWER_CHAT);
  const marking = planRequest("Mark my answer", { tool: "marker" });
  const report = "Question 1 (20 marks)\nYou identified the rule.\nQuestion 2 (20 marks)\nAnswer ALL questions. Time allowed: 2 hours.";
  assert.deepEqual(guardReply(marking, { content: report }), { content: report, blocked: false, reason: null });
  assert.match(guardReply(planRequest("Contract", { tool: "mock" }), { content: `${report}\nAnswer key: B` }).content, /^Your timed mock exam is ready/, "a mock paper opens in the Examiner, without its key in the chat");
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

test("the planner asks for the exam time first and then decides from the student's answer", () => {
  const asked = planRequest("Set a timed exam on tort law");
  assert.equal(asked.action, ACTIONS.CLARIFY);
  assert.match(asked.clarificationQuestion, /How long should this exam on tort law take/);
  assert.match(asked.clarificationQuestion, /3 minutes to 2 hours/);
  assert.equal(asked.suggestedDurationMinutes, 45);

  // Their own time wins.
  const merged = mergeClarificationAnswer("Set a timed exam on tort law", "for 30 minutes", { routing: { intent: "CREATE_EXAM", clarification: true, suggested_duration_minutes: 45 } });
  assert.equal(planRequest(merged.planText).durationMinutes, 30);

  // Accepting the suggestion uses the suggested time — never a silent 120.
  const accepted = mergeClarificationAnswer("Set a timed exam on tort law", "use your suggestion", { routing: { intent: "CREATE_EXAM", clarification: true, suggested_duration_minutes: 50 } });
  assert.equal(accepted.durationMinutes, 50);
  assert.equal(planRequest(accepted.planText).durationMinutes, 50);

  // The count and format they answer with are merged too.
  const all = mergeClarificationAnswer("Set an exam on tort law", "10 MCQs, 30 minutes", { routing: { intent: "CREATE_EXAM", clarification: true, suggested_duration_minutes: 45 } });
  const fullPlan = planRequest(all.planText);
  assert.deepEqual([fullPlan.action, fullPlan.durationMinutes, fullPlan.requestedQuestionCount], [ACTIONS.EXAM_DRAFT, 30, 10]);

  // Outside 3 minutes – 2 hours the range is asked again, not silently clamped.
  const far = mergeClarificationAnswer("Set a timed exam on tort law", "300 minutes", { routing: { intent: "CREATE_EXAM", clarification: true, suggested_duration_minutes: 45 } });
  assert.equal(far.durationMinutes, null);
  const reasked = planRequest(far.planText);
  assert.equal(reasked.action, ACTIONS.CLARIFY);
  assert.match(reasked.clarificationQuestion, /3 minutes to 2 hours/);

  // A reply that is itself a fresh request plans that request instead.
  const moved = mergeClarificationAnswer("Set a timed exam on tort law", "explain consideration instead", { routing: { intent: "CREATE_EXAM", clarification: true, suggested_duration_minutes: 45 } });
  assert.equal(moved.planText, "explain consideration instead");

  // "Use the default" now means accepting the suggestion.
  const defaulted = planRequest("Set a timed exam on tort law, use the default");
  assert.equal(defaulted.action, ACTIONS.EXAM_DRAFT);
  assert.equal(defaulted.durationMinutes, 45);

  // The suggestion follows the questions and their format, inside 3–120.
  assert.equal(suggestExamMinutes(5, "essay questions"), 100);
  assert.equal(suggestExamMinutes(10, "mcq"), 20);
  assert.equal(suggestExamMinutes(null), 45);
  assert.equal(suggestExamMinutes(30), 120);
});
