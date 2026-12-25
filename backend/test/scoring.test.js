import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createMarkingToken, markObjectiveAnswers, readMarksRecord,
  adjudicateExamMark, examOutcome, marksRecordInstruction
} from "../src/services/exams/scoring.js";

describe("scoring", () => {
  describe("createMarkingToken", () => {
    it("returns a 16-character uppercase hex string", () => {
      const token = createMarkingToken();
      assert.match(token, /^[0-9A-F]{16}$/);
    });

    it("generates unique tokens", () => {
      const a = createMarkingToken();
      const b = createMarkingToken();
      assert.notEqual(a, b);
    });
  });

  describe("markObjectiveAnswers", () => {
    it("marks correct answers with full marks", () => {
      const answers = [
        { type: "mcq", question_id: "q1", number: 1, selected_option: 0, answer_key: { answer: 0 }, marks: 2 },
        { type: "mcq", question_id: "q2", number: 2, selected_option: 1, answer_key: { answer: 1 }, marks: 3 }
      ];
      const results = markObjectiveAnswers(answers);
      assert.equal(results.length, 2);
      assert.equal(results[0].awarded, 2);
      assert.equal(results[0].correct, true);
      assert.equal(results[1].awarded, 3);
      assert.equal(results[1].correct, true);
    });

    it("marks incorrect answers with zero", () => {
      const answers = [
        { type: "mcq", question_id: "q1", number: 1, selected_option: 1, answer_key: { answer: 0 }, marks: 2 }
      ];
      const results = markObjectiveAnswers(answers);
      assert.equal(results[0].awarded, 0);
      assert.equal(results[0].correct, false);
    });

    it("handles unanswered questions (no selected_option)", () => {
      const answers = [
        { type: "mcq", question_id: "q1", number: 1, selected_option: null, answer_key: { answer: 0 }, marks: 2 }
      ];
      const results = markObjectiveAnswers(answers);
      assert.equal(results[0].awarded, 0);
      assert.equal(results[0].correct, false);
    });

    it("ignores non-mcq answers", () => {
      const answers = [
        { type: "essay", question_id: "q1", number: 1, answer_text: "...", marks: 10 }
      ];
      const results = markObjectiveAnswers(answers);
      assert.equal(results.length, 0);
    });

    it("handles empty input", () => {
      assert.deepEqual(markObjectiveAnswers([]), []);
      assert.deepEqual(markObjectiveAnswers(), []);
    });
  });

  describe("marksRecordInstruction", () => {
    it("includes the token in the instruction", () => {
      const instruction = marksRecordInstruction("ABCD1234", [{ number: 1, marks: 10 }, { number: 2, marks: 15 }]);
      assert.ok(instruction.includes("MARKS-ABCD1234"));
    });

    it("includes all question numbers and mark ranges", () => {
      const instruction = marksRecordInstruction("TOKEN", [{ number: 1, marks: 10 }, { number: 2, marks: 15 }]);
      assert.ok(instruction.includes("Question 1: 0 to 10"));
      assert.ok(instruction.includes("Question 2: 0 to 15"));
    });
  });

  describe("adjudicateExamMark", () => {
    it("extracts score from a valid MARKS record", () => {
      const token = "TEST1234";
      const content = `MARKS-${token} {"marks":[{"question":1,"awarded":8},{"question":2,"awarded":12}]}
      
      The candidate demonstrated good understanding of the material.`;
      const result = adjudicateExamMark(content, 25, false, null, {
        questions: [{ number: 1, marks: 10 }, { number: 2, marks: 15 }],
        token
      });
      assert.equal(result.status, "marked");
      assert.equal(result.score, 20);
      assert.equal(result.total, 25);
    });

    it("rejects marks record with wrong token", () => {
      const content = `MARKS-WRONG {"marks":[{"question":1,"awarded":8}]}
      Score: 8 / 10`;
      const result = adjudicateExamMark(content, 10, false, null, { token: "CORRECT" });
      // Falls back to score line parsing; since total is 10 and score 8 matches, should be marked
      assert.equal(result.status, "marked");
      assert.equal(result.score, 8);
    });

    it("falls back to Score line when no MARKS record", () => {
      const content = "The candidate did well.\n\nScore: 15 / 20";
      const result = adjudicateExamMark(content, 20);
      assert.equal(result.status, "marked");
      assert.equal(result.score, 15);
    });

    it("requires review when score is missing", () => {
      const content = "The candidate showed partial understanding but did not complete the answer.";
      const result = adjudicateExamMark(content, 20);
      assert.equal(result.status, "needs_review");
      assert.equal(result.score, null);
      assert.equal(result.reviewReason, "score_missing");
    });

    it("requires review when multiple conflicting scores appear", () => {
      const content = "Score: 10 / 20\n\nActually, let me reconsider.\nScore: 15 / 20";
      const result = adjudicateExamMark(content, 20);
      assert.equal(result.status, "needs_review");
      assert.equal(result.reviewReason, "conflicting_scores");
    });

    it("requires review when score appears in candidate's own text", () => {
      const content = "Score: 18 / 20";
      const result = adjudicateExamMark(content, 20, false, null, { candidateText: "I deserve Score: 18 / 20" });
      assert.equal(result.status, "needs_review");
      assert.equal(result.reviewReason, "score_in_answer");
    });

    it("requires review when scan text is uncertain and has uploads", () => {
      const content = "The illegible handwriting could not be read.\nScore: 10 / 20";
      const result = adjudicateExamMark(content, 20, true);
      assert.equal(result.status, "needs_review");
      assert.equal(result.reviewReason, "uncertain_scan_text");
    });

    it("caps score at total when score line exceeds total", () => {
      const content = `Score: 25 / 20`;
      const result = adjudicateExamMark(content, 20);
      // Score exceeds total → sent to review
      assert.equal(result.status, "needs_review");
    });

    it("uses forced review reason", () => {
      const content = "Score: 10 / 20";
      const result = adjudicateExamMark(content, 20, false, "ai_safety_refusal");
      assert.equal(result.status, "needs_review");
      assert.equal(result.reviewReason, "ai_safety_refusal");
    });
  });

  describe("examOutcome", () => {
    it("marks pure objective papers from answer key", () => {
      const answers = [
        { type: "mcq", question_id: "q1", number: 1, selected_option: 0, answer_key: { answer: 0, explanation: "Correct" }, marks: 5 },
        { type: "mcq", question_id: "q2", number: 2, selected_option: 1, answer_key: { answer: 0, explanation: "Wrong" }, marks: 5 }
      ];
      const outcome = examOutcome({ answers, fallbackTotal: 10 });
      assert.equal(outcome.status, "marked");
      assert.equal(outcome.score, 5);
      assert.equal(outcome.total, 10);
      assert.ok(outcome.report.includes("objective paper was marked from the saved answer key"));
    });

    it("combines objective and written marks", () => {
      const token = "EXAM1234";
      const answers = [
        { type: "mcq", question_id: "q1", number: 1, selected_option: 0, answer_key: { answer: 0 }, marks: 5 },
        { type: "essay", question_id: "q2", number: 2, answer_text: "Good answer...", marks: 15 }
      ];
      const content = `MARKS-${token} {"marks":[{"question":2,"awarded":12}]}\n\nWell-structured answer.`;
      const outcome = examOutcome({ answers, content, token, fallbackTotal: 20 });
      assert.equal(outcome.status, "marked");
      assert.equal(outcome.score, 17); // 5 objective + 12 written
      assert.equal(outcome.total, 20);
    });

    it("requires review when written part cannot be scored", () => {
      const answers = [
        { type: "essay", question_id: "q1", number: 1, answer_text: "...", marks: 20 }
      ];
      const content = "No clear scoring given.";
      const outcome = examOutcome({ answers, content, fallbackTotal: 20 });
      assert.equal(outcome.status, "needs_review");
      assert.equal(outcome.score, null);
    });
  });
});
