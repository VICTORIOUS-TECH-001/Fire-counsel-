// Tutor behaviour: ask once when a request is vague, never guess, and keep the
// companion tone in every system prompt.
import test from "node:test";
import assert from "node:assert/strict";
import { STARTER_FILLS, TUTOR_STYLE, assessClarity, followUpsFor, personalOpening } from "../src/services/intelligence/tutorDialogue.js";
import { composeSystem } from "../src/services/ai/prompts.js";
import { learnerBrief } from "../src/services/intelligence/learnerMemory.js";

test("a vague request gets exactly one question with concrete starting points", () => {
  for (const text of ["help", "help me", "I need help", "I'm confused", "I don't understand", "i don't get it"]) {
    const clarity = assessClarity(text);
    assert.ok(clarity, `"${text}" should ask a question`);
    assert.equal(clarity.kind, "start");
    assert.match(clarity.question, /\?$/);
    assert.ok(clarity.options.length >= 2 && clarity.options.length <= 4);
    for (const option of clarity.options) assert.ok(option.label && option.value);
  }
});

test("a task without a subject asks for the topic, once", () => {
  for (const text of ["explain", "summarise", "make notes", "give me questions", "please teach"]) {
    const clarity = assessClarity(text);
    assert.ok(clarity, `"${text}" should ask for a topic`);
    assert.equal(clarity.kind, "topic");
    assert.match(clarity.question, /Which topic or course/);
  }
});

test("a reference to something outside the conversation asks what it points at", () => {
  assert.equal(assessClarity("explain this")?.kind, "reference");
  assert.equal(assessClarity("simplify that")?.kind, "reference");
  assert.equal(assessClarity("explain this", { hasContext: true }), null, "a follow-up in a live chat is not vague");
  assert.equal(assessClarity("explain this", { attachments: [{ name: "notes.pdf" }] }), null, "the upload is the context");
});

test("real questions and greetings are answered, not interrogated", () => {
  for (const text of [
    "What is consideration in contract law?",
    "Explain the rule in Rylands v Fletcher",
    "hi",
    "good morning",
    "Give me five practice questions on constitutional supremacy",
    "Analyse Donoghue v Stevenson and explain the neighbour principle"
  ]) {
    assert.equal(assessClarity(text), null, `"${text}" is answerable`);
  }
  assert.equal(assessClarity("anything", { task: "irac" }), null, "a chosen tool supplies the intent");
});

test("the fixed opener is warm and never invents a name", () => {
  assert.match(personalOpening("Ada"), /^Hi Ada/);
  assert.match(personalOpening(""), /^Hi/);
  assert.doesNotMatch(personalOpening(""), /Ada|student|user/i);
});

test("follow-up suggestions are short next steps, not commands", () => {
  const chat = followUpsFor({ mode: "chat" });
  assert.ok(chat.length >= 2 && chat.length <= 4);
  for (const item of chat) {
    assert.ok(item.label.length <= 40);
    assert.ok(item.value.length >= 10 && item.value.length <= 160);
  }
  const takeExam = chat.find((item) => item.action === "take_exam");
  assert.ok(takeExam, "the tutor offers the guided Take exam action");
  assert.equal(takeExam.label, "Take exam");
  assert.deepEqual(followUpsFor({ mode: "case" }), [], "long-form documents get no chips");
  assert.equal(followUpsFor({ mode: "chat", task: "mock" }).length, 2);
});

test("the tone contract is part of every system prompt and keeps accuracy first", () => {
  const system = composeSystem("chat", null);
  assert.match(system, /^You are FIRE COUNSEL Ai/);
  assert.ok(system.includes(TUTOR_STYLE));
  assert.match(system, /Speak directly to the student as "you"/);
  assert.match(system, /ask ONE short question/);
  assert.match(system, /Never invent a case, citation/);
  // The accuracy rules come before the tone block.
  assert.ok(system.indexOf("Never invent a case") < system.indexOf("HOW YOU TALK TO THE STUDENT"));
});

test("the learner brief personalises tone without reciting a profile", () => {
  const brief = learnerBrief({
    name: "Ada Nwosu",
    firstName: "Ada",
    memories: { preferred_name: "Ada", level: "300 level", struggling_topic: "Consideration" },
    courses: ["LAW 201 — Law of Contract"]
  });
  assert.match(brief, /Their name is Ada/);
  assert.match(brief, /300 level/);
  assert.match(brief, /Consideration/);
  assert.match(brief, /never list these facts back/);
  const system = composeSystem("chat", null, "", "", brief);
  assert.ok(system.includes(brief));
  assert.ok(system.indexOf("You are FIRE COUNSEL Ai") < system.indexOf("Their name is Ada"));
});

test("starter fills are editable sentences, never pre-sent questions", () => {
  for (const fill of STARTER_FILLS) {
    assert.ok(fill.value.length >= 10);
    assert.ok(/[:：]$/.test(fill.value) || /\s$/.test(fill.value), "the student finishes the sentence");
  }
});

test("what is silently remembered shapes one next step and is never read back", () => {
  const items = followUpsFor({ mode: "chat", learner: { memories: { struggling_topic: "the rule in Rylands v Fletcher" } } });
  assert.equal(items.length, 5, "one remembered step joins the four next steps");
  assert.match(items[0].label, /^Rework /);
  assert.ok(items.find((item) => item.action === "take_exam"), "the guided Take exam action stays available");
  for (const item of items) {
    assert.ok(item.label.length <= 40);
    assert.ok(item.value.length >= 10 && item.value.length <= 160);
  }
  const dated = followUpsFor({ mode: "chat", learner: { memories: { exam_date: "2027-01-15" } } });
  assert.match(dated[0].value, /2027-01-15/);
  assert.equal(followUpsFor({ mode: "chat", learner: { memories: {} } }).length, 4, "without memories the four steps stand alone");
});
