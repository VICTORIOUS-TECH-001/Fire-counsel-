import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

import { examFormatView, resolveExamFormat, validateExamFormat } from "../src/services/examFormat.js";
import { validateQuestionSelection } from "../src/routes/exams.js";

const UNN = {
  format_key: "unn", institution_name: "University of Nigeria, Nsukka (UNN)", institution_match: "university of nigeria|unn",
  question_count: 5, answer_count: 3, duration_seconds: 7200, required_question_number: 1,
  required_question_marks: 24, other_question_marks: 23,
  instructions: "Answer Question 1 and any TWO other questions."
};

test("migration 007 installs an additive Neon-compatible format and exam schema with the approved UNN default", async () => {
  const db = new PGlite();
  try {
    await db.exec("CREATE TABLE ai_messages (id bigserial PRIMARY KEY);");
    await db.exec(await readFile(new URL("../migrations/007_examiner_hall.sql", import.meta.url), "utf8"));
    const unn = await resolveExamFormat(db, "University of Nigeria, Nsukka");
    assert.equal(unn.format_key, "unn");
    assert.deepEqual(examFormatView(unn), {
      format_key: "unn", institution_name: "University of Nigeria, Nsukka (UNN)", question_count: 5,
      answer_count: 3, duration_seconds: 7200, required_question_number: 1,
      required_question_marks: 24, other_question_marks: 23, total_marks: 70,
      instructions: "Answer Question 1 and any TWO other questions. Each of Questions 2–5 carries 23 marks; Question 1 carries 24 marks. The examination lasts two hours."
    });
    assert.equal((await resolveExamFormat(db, "unknown school")).format_key, "default");
    const { rows } = await db.query("SELECT count(*)::int AS count FROM exam_formats");
    assert.equal(rows[0].count, 2);
  } finally { await db.close(); }
});

test("exam format validation rejects invalid regex, impossible slots, and out-of-range timing", () => {
  assert.deepEqual(validateExamFormat(UNN), UNN);
  assert.throws(() => validateExamFormat({ ...UNN, institution_match: "(" }), /valid regular expression/);
  assert.throws(() => validateExamFormat({ ...UNN, answer_count: 6 }), /answer_count/);
  assert.throws(() => validateExamFormat({ ...UNN, duration_seconds: 90 }), /duration_seconds/);
});

test("the required first question, unique selection count, and paper membership are enforced", () => {
  const q = [1, 2, 3, 4, 5].map((number) => ({ id: `q${number}`, question_number: number }));
  const format = { answer_count: 3, required_question_number: 1 };
  assert.deepEqual(validateQuestionSelection(format, ["q1", "q3", "q5"], q), { ok: true, ids: ["q1", "q3", "q5"] });
  assert.equal(validateQuestionSelection(format, ["q2", "q3", "q5"], q).code, "REQUIRED_QUESTION_MISSING");
  assert.equal(validateQuestionSelection(format, ["q1", "q1", "q3"], q).code, "SELECTION_COUNT_INVALID");
  assert.equal(validateQuestionSelection(format, ["q1", "q3", "not-in-paper"], q).code, "SELECTION_INVALID");
});
