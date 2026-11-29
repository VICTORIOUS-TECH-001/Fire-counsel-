import assert from "node:assert/strict";
import { test } from "node:test";
import { planPaperBatches, validatePaperReply, readPaper, PAPER_LIMITS } from "../src/services/documents/paperBatches.js";

const question = n => `${n}. Problem ${n}: ${"Ade paid Bisi for the original goods. ".repeat(110)}\n(a) Discuss the contract.\n(b) Advise both parties, retaining the facts.\n`;
const reply = (questions, instructions = "") => ({ text: JSON.stringify({ questions, instructions }) });

test("long papers split at complete top-level questions, never inside facts, page continuations or subparts", () => {
  const source = ["LAW 211 examination", question(1), "[Page 22]\n", question(2), question(3), question(4)].join("\n");
  const plan = planPaperBatches(source);
  assert.ok(plan.batches.length > 1);
  assert.equal(plan.batches.map(batch => batch.text).join(""), source.trim());
  for (const q of [1, 2, 3, 4]) assert.equal(plan.batches.filter(batch => batch.text.includes(`Problem ${q}:`) && batch.text.includes("(b) Advise both parties")).length, 1);
  assert.ok(plan.batches.every(batch => batch.text.length <= PAPER_LIMITS.question_characters));
});

test("a paper beginning mid-question keeps its continuation with the same batch instead of inventing missing pages", () => {
  const source = `Past Questions - Pages 21–30\n4(b) Critically examine capacity.\nSECTION C\nWale engaged Itohan. ${"Preserve the original facts. ".repeat(100)}\n\n${question(5)}\n${question(6)}`;
  const plan = planPaperBatches(source);
  assert.equal(plan.batches.map(batch => batch.text).join(""), source.trim());
  assert.match(plan.batches[0].text, /4\(b\).*capacity[\s\S]*Wale engaged Itohan/);
});

test("an oversized indivisible question or unrecognised long paper fails before any provider call; no 120k slicing", async () => {
  for (const source of [`1. ${"Long problem facts. ".repeat(2000)}`, "Unnumbered paragraph ".repeat(10000), "x".repeat(PAPER_LIMITS.source_characters + 1)]) {
    await assert.rejects(readPaper(source, { generate: () => assert.fail("never send an unsafe partial paper") }), error => /PAPER_/.test(error.code));
  }
});

test("batched validation rejects lost facts, omissions, reordering, duplicate questions, hallucinated text and truncation", () => {
  const text = "1. Ada paid Bisi 500 naira.\n(a) Advise Ada.\n(b) Discuss damages.\n\n2. Chidi sold land to Efe. Discuss title.";
  const batch = planPaperBatches(text).batches[0];
  const good = [{ question_text: "Ada paid Bisi 500 naira.\n(a) Advise Ada.\n(b) Discuss damages." }, { question_text: "Chidi sold land to Efe. Discuss title." }];
  assert.equal(validatePaperReply(reply(good), batch, { strict: true }), true);
  for (const questions of [[good[0]], [good[1], good[0]], [good[0], good[0]], [{ question_text: "Ada paid Bisi. Advise Ada." }, good[1]], [{ question_text: "Invented question that was never supplied." }, good[1]]]) {
    assert.equal(validatePaperReply(reply(questions), batch, { strict: true }), false);
  }
  assert.equal(validatePaperReply({ ...reply(good), truncated: true }, batch, { strict: true }), false);
  assert.equal(validatePaperReply(reply([{ question_text: "Valid question" }, { question_text: "" }]), batch), false);
});

test("all batches validate before returning one complete paper, with bounded outputs and truthful metadata conflicts", async () => {
  const source = [question(1), question(2), question(3), question(4)].join("\n");
  const plan = planPaperBatches(source), calls = [], warnings = [];
  const paper = await readPaper(source, { warnings, generate: async (request, options) => {
    const index = calls.length; calls.push(request);
    assert.ok(request.maxTokens < 16384); assert.ok(request.messages[0].text.includes(plan.batches[index].text));
    assert.ok(options.timeoutMs > 0);
    const result = { text: JSON.stringify({ examination_year: index ? 2024 : 2023, questions: [{ question_text: plan.batches[index].text.trim() }] }) };
    assert.equal(options.validateReply(result), true);
    return result;
  } });
  assert.equal(calls.length, plan.batches.length); assert.equal(paper.questions.length, plan.batches.length);
  assert.equal(paper.examination_year, null); assert.match(warnings.join(" "), /disagree|conflict/i);
});

test("one total import budget is passed to later batches, rather than restarting the full timeout", async () => {
  let now = 1000, calls = 0;
  await assert.rejects(readPaper([question(1), question(2), question(3)].join("\n"), { now: () => now, timeoutMs: 5000,
    generate: async (request, options) => {
      calls++; assert.equal(options.timeoutMs, 5000); now += 5001;
      return reply([{ question_text: planPaperBatches([question(1), question(2), question(3)].join("\n")).batches[0].text.trim() }]);
    }
  }), { code: "ADMIN_PAPER_TIMEOUT" });
  assert.equal(calls, 1);
});

test("unknown narrative lead-ins cannot be hidden in instructions instead of the question's facts", async () => {
  const source = "Ada employed Bisi to sell her land.\n1. Advise Ada on Bisi's authority.\n(a) Discuss damages.";
  const batch = planPaperBatches(source).batches[0];
  assert.equal(validatePaperReply(reply([{ question_text: "Advise Ada on Bisi's authority.\n(a) Discuss damages." }], "Ada employed Bisi to sell her land."), batch), false);
  assert.equal(validatePaperReply(reply([{ question_text: source }]), batch), true);
  const partial = "A landlord paid Efe 500 naira.\nAdvise Efe.";
  const paper = await readPaper(partial, { generate: async () => reply([{ question_text: "AlandlordpaidEfe500naira.AdviseEfe." }]) });
  assert.equal(paper.questions[0].question_text, partial, "the original source spacing, not a model's merged words, is saved");
});

test("reset numbering/internal numbered lists are rejected rather than cutting problem facts into separate batches", () => {
  for (const source of ["1. A problem about title.\n1. The first fact.\n2. The second fact.", "1. First paper.\n2. Second question.\nSECTION B\n1. A different paper/section.",
    "4(b) Original continuation.\n4 (a) Repeated question number.", "4(b) Original continuation.\n3. Question numbering restarted."]) {
    assert.throws(() => planPaperBatches(source), { code: "PAPER_BOUNDARIES_UNCLEAR" });
  }
  const source = "Question 1. Ada's original facts.\n(a) Discuss title.\n(b) Advise her.\n2 (a) Further original facts.\n(b) Discuss remedies.";
  assert.equal(planPaperBatches(source).batches[0].units.length, 2);
});

test("provider failures identify the failed batch without mutating a cached error or replaying earlier batches", async () => {
  const { AiError } = await import("../src/services/ai/providers.js");
  const held = new AiError(503, "Admin provider temporarily unavailable.", "ADMIN_PROVIDER_UNAVAILABLE", { retryable: true });
  const source = [question(1), question(2), question(3)].join("\n"), plan = planPaperBatches(source);
  let calls = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    let batch = 0;
    await assert.rejects(readPaper(source, { generate: async () => {
      calls++; const index = batch++;
      if (index === 1) throw held;
      return reply(plan.batches[index].units.map(unit => ({ question_text: unit.body.trim() })));
    } }), error => {
      assert.equal(error.code, held.code); assert.equal(error.status, 503);
      assert.match(error.message, /Past-paper batch 2 of 3:/); return true;
    });
    assert.equal(held.message, "Admin provider temporarily unavailable.");
  }
  assert.equal(calls, 4, "one requested attempt per batch, no automatic import replay");
});
