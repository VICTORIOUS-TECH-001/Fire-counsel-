// How an examination mark is decided.
//
// The mark is never taken from loose prose, because a report may quote the
// candidate and a candidate can write "Score: 70 / 70" in an answer. Instead:
//   * objective questions are marked here from the stored answer key;
//   * for written questions the examiner returns one marks record, tagged with
//     a random token the candidate cannot know, and the server adds it up;
//   * without a usable record, one unambiguous "Score: X / total" line is still
//     accepted, but only when nothing in the script could have produced it.
// Anything else goes to human review with no score published.
import { randomBytes } from "node:crypto";

const UNCERTAIN_SCAN_TEXT = /\[\s*(?:unclear|illegible)\s*\]|(?:unclear|illegible|unreadable)\s+(?:handwriting|text|word|writing)|(?:could not|cannot|can't|unable to)\s+(?:reliably\s+)?(?:read|decipher)\s+(?:the\s+)?(?:handwriting|text|word|answer)|(?:handwriting|text|answer|words?)\s+(?:is|are|was|were)?\s*(?:not|partly|partially)\s+(?:fully\s+)?legible/i;
// "Score: 52 / 70", "**Score:** 52/70" and "**Score: 52 / 70**" are one line.
const SCORE_LINE = /\bScore\b[\s*_]*:[\s*_]*(\d+(?:\.\d+)?)[\s*_]*\/[\s*_]*(\d+(?:\.\d+)?)/gi;
const WITHHELD = "Score withheld pending human review.";
const LETTERS = "ABCDEFGH";

const round = value => Math.round(value * 100) / 100;
const sum = values => round(values.reduce((total, value) => total + value, 0));
const isNumber = value => typeof value === "number" && Number.isFinite(value);

export const createMarkingToken = () => randomBytes(8).toString("hex").toUpperCase();

/** Marks every multiple-choice answer that has a stored key. */
export function markObjectiveAnswers(answers = []) {
  return answers.filter(item => item?.type === "mcq" && Number.isInteger(item.answer_key?.answer)).map(item => {
    const correct = Number.isInteger(item.selected_option) && item.selected_option === item.answer_key.answer;
    const max = Number(item.marks) || 0;
    return { question_id: item.question_id, number: Number(item.number), awarded: correct ? max : 0, max, correct, source: "answer_key" };
  });
}

/**
 * Asks the examiner for one mark per question. The record comes first, so a
 * long report that reaches the output limit can never cut it off.
 */
export function marksRecordInstruction(token, questions) {
  const example = JSON.stringify({ marks: questions.map(item => ({ question: Number(item.number), awarded: 0 })) });
  return `MARKS RECORD — begin your reply with one line in exactly this form, then write the report below it:\nMARKS-${token} ${example}\nGive one entry for every question listed (${questions.map(item => `Question ${item.number}: 0 to ${item.marks}`).join("; ")}) with the mark you actually awarded. Half marks are allowed. Fire Counsel Ai adds the marks up, so they must match your report.`;
}

function parseMarks(json, questions) {
  let entries;
  try { entries = JSON.parse(json).marks; } catch { return null; }
  if (!Array.isArray(entries)) return null;
  const marks = [];
  for (const question of questions) {
    const found = entries.filter(entry => Number(entry?.question) === Number(question.number));
    const awarded = found.length === 1 && found[0].awarded !== null && found[0].awarded !== "" ? Number(found[0].awarded) : NaN;
    if (!Number.isFinite(awarded) || awarded < 0 || awarded > Number(question.marks)) return null;
    marks.push({ question_id: question.question_id, number: Number(question.number), awarded: round(awarded), max: Number(question.marks), source: "examiner" });
  }
  return marks;
}

/** Splits the marks record from the report. `marks` is null unless it is complete, in range and unambiguous. */
export function readMarksRecord(content, token, questions) {
  const text = String(content || "");
  if (!token || !text.includes(`MARKS-${token}`)) return { report: text, marks: null };
  const records = [];
  const line = new RegExp(`[ \\t\`*_]*MARKS-${token}[\\s:\`*_]*(\\{[\\s\\S]*?\\]\\s*\\})?[\`*_]*`, "g");
  const report = text.replace(line, (_match, json) => { records.push(json ? parseMarks(json, questions) : null); return ""; })
    .replace(/^\s*(?:MARKS RECORD:?\s*)?(?:```\w*\s*```\s*)?/i, "");
  const agreed = records.length > 0 && records.every(Boolean) && new Set(records.map(marks => JSON.stringify(marks))).size === 1;
  return { report: report.trim(), marks: agreed ? records[0] : null };
}

/**
 * Decides the written score from an examiner's report.
 * `questions`, `token` and `candidateText` describe the marked script.
 */
export function adjudicateExamMark(content, totalMarks, hasUploads = false, forcedReviewReason = null, { questions = [], token = null, candidateText = "" } = {}) {
  const total = Number(totalMarks) > 0 && Number.isFinite(Number(totalMarks)) ? Number(totalMarks) : 70;
  const record = readMarksRecord(content, token, questions);
  const text = record.report;
  let reviewReason = hasUploads && UNCERTAIN_SCAN_TEXT.test(text) ? "uncertain_scan_text" : forcedReviewReason || null;
  let score = null;
  if (record.marks) {
    score = Math.min(total, sum(record.marks.map(item => item.awarded)));
  } else {
    const overall = [...text.matchAll(SCORE_LINE)].filter(match => Number(match[2]) === total).map(match => Number(match[1]));
    const distinct = [...new Set(overall)];
    if (distinct.length > 1) reviewReason ||= "conflicting_scores";
    else if (distinct.length === 1 && new RegExp(SCORE_LINE.source, "i").test(String(candidateText || ""))) reviewReason ||= "score_in_answer";
    else if (distinct.length === 1 && distinct[0] <= total) score = distinct[0];
    else reviewReason ||= "score_missing";
  }
  if (reviewReason) {
    return { score: null, status: "needs_review", total, report: text.replace(SCORE_LINE, WITHHELD), reviewReason, questionMarks: [] };
  }
  // Show the total the server recorded, even if the report added up wrongly.
  const report = text.replace(SCORE_LINE, (line, _score, outOf) => Number(outOf) === total ? `Score: ${score} / ${total}` : line);
  return { score, status: "marked", total, report, reviewReason: null, questionMarks: record.marks || [] };
}

const optionText = (item, index) => Number.isInteger(index) && index >= 0 ? `${LETTERS[index] || index + 1}. ${item.options?.[index] ?? ""}`.trim() : "No option selected";

function objectiveReport(answers, objective) {
  const byNumber = new Map(objective.map(item => [item.number, item]));
  return answers.filter(item => byNumber.has(Number(item.number))).map(item => {
    const mark = byNumber.get(Number(item.number));
    return [
      `### Question ${item.number} — ${mark.awarded} / ${mark.max}`,
      `- **Your answer:** ${optionText(item, item.selected_option)}${mark.correct ? " (correct)" : ""}`,
      mark.correct ? "" : `- **Correct answer:** ${optionText(item, item.answer_key.answer)}`,
      item.answer_key.explanation ? `- **Why:** ${item.answer_key.explanation}` : ""
    ].filter(Boolean).join("\n");
  }).join("\n\n");
}

/**
 * Combines the objective and written parts into the saved result.
 * `content` is the examiner's report on the written questions, or null when
 * the paper has none. `uploadedText` is what was read from uploaded pages.
 */
export function examOutcome({ answers, content = null, token = null, hasUploads = false, forcedReviewReason = null, uploadedText = [], fallbackTotal = 70 }) {
  const objective = markObjectiveAnswers(answers);
  const objectiveNumbers = new Set(objective.map(item => item.number));
  const written = answers.filter(item => !objectiveNumbers.has(Number(item.number)));
  const total = sum(answers.map(item => Number(item.marks) || 0)) || fallbackTotal;
  const objectiveScore = sum(objective.map(item => item.awarded));
  const objectiveMax = sum(objective.map(item => item.max));
  if (!written.length) {
    return { status: "marked", score: objectiveScore, total, reviewReason: null, questionMarks: objective,
      report: `**Score: ${objectiveScore} / ${total}**\n\nThis objective paper was marked from the saved answer key.\n\n${objectiveReport(answers, objective)}` };
  }
  const writtenTotal = total - objectiveMax;
  const marked = adjudicateExamMark(content, writtenTotal, hasUploads, forcedReviewReason, {
    questions: written, token,
    candidateText: [...written.map(item => item.answer_text || ""), ...uploadedText].join("\n")
  });
  if (!objective.length) return { ...marked, total };
  const score = isNumber(marked.score) ? round(marked.score + objectiveScore) : null;
  const objectiveSection = `### Objective questions — ${objectiveScore} / ${objectiveMax}\n\nMarked from the saved answer key.\n\n${objectiveReport(answers, objective)}`;
  return {
    ...marked, score, total, questionMarks: [...objective, ...marked.questionMarks].sort((a, b) => a.number - b.number),
    report: `**${score == null ? WITHHELD : `Score: ${score} / ${total}`}**\n\n${objectiveSection}\n\n### Written questions\n\n${marked.report.replace(SCORE_LINE, (line, value, outOf) => Number(outOf) === writtenTotal ? `Written questions: ${value} / ${writtenTotal}` : line)}`
  };
}
