import assert from "node:assert/strict";
import test from "node:test";

import { messageRow } from "../src/routes/ai.js";

const PAPER = "## Constitutional Law\n\n1. Explain the rule of law with authority.\n\nMarking guide: ...";
const base = { id: 7, role: "assistant", status: "done", content: PAPER, attachments: [], provider: "x", model: "y", created_at: "2026-12-11T00:00:00Z" };

test("an exam-hall paper never reaches the chat as text", () => {
  const row = messageRow({ ...base, meta: { exam_hall: true, exam_card: { title: "Constitutional Law" }, quiz: { questions: [{ question: "secret" }] } } });
  assert.equal(row.content, "", "the full paper must not be returned to the chat");
  assert.equal(row.meta.exam_hall, true);
  assert.deepEqual(row.meta.exam_card, { title: "Constitutional Law" });
  assert.equal(row.meta.quiz, undefined, "answer key and questions stay server-side");
  assert.doesNotMatch(JSON.stringify(row), /Marking guide/);
});

test("exam-hall messages without an exam card still hide the paper", () => {
  const row = messageRow({ ...base, meta: { exam_hall: true, course: { label: "Constitutional law" } } });
  assert.equal(row.content, "");
  assert.equal(row.meta.course.label, "Constitutional law");
});

test("failed exam-hall messages keep their friendly error text", () => {
  const row = messageRow({ ...base, status: "failed", content: "Fire Counsel Ai could not finish. Try again.", meta: { exam_hall: true } });
  assert.equal(row.content, "Fire Counsel Ai could not finish. Try again.");
});

test("ordinary chat answers are unchanged", () => {
  const row = messageRow({ ...base, meta: { task: "answer" } });
  assert.equal(row.content, PAPER);
});
