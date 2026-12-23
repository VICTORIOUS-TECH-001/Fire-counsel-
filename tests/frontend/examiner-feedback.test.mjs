import assert from "node:assert/strict";
import test from "node:test";
import { formatExaminerFeedback } from "../../exam-results-format.mjs";

test("examiner feedback displays Markdown headings, emphasis, dividers, and lists as formatted text", () => {
  const rendered = formatExaminerFeedback(`# FIRE COUNSEL Ai\n\n**Score: 0 / 70**\n\n### GENERAL OVERVIEW\n\nThe answer refers to *Warlow v. Harrison***.\n\n---\n\n- **Mark Awarded:** 0 / 24\n1. Give a reason.`);
  assert.match(rendered, /<h1>FIRE COUNSEL Ai<\/h1>/);
  assert.match(rendered, /<strong>Score: 0 \/ 70<\/strong>/);
  assert.match(rendered, /<h3>GENERAL OVERVIEW<\/h3>/);
  assert.match(rendered, /<em>Warlow v\. Harrison<\/em>/);
  assert.match(rendered, /<hr>/);
  assert.match(rendered, /<ul><li><strong>Mark Awarded:<\/strong> 0 \/ 24<\/li><\/ul>/);
  assert.match(rendered, /<ol><li>Give a reason\.<\/li><\/ol>/);
  assert.doesNotMatch(rendered, /[#*]{1,}/);
});

test("examiner feedback preserves intentional title line breaks", () => {
  assert.equal(formatExaminerFeedback("FIRE COUNSEL Ai\nEXAMINATION GRADING REPORT"), "<p>FIRE COUNSEL Ai<br>EXAMINATION GRADING REPORT</p>");
});

test("examiner feedback escapes unsafe HTML and only creates safe external links", () => {
  const rendered = formatExaminerFeedback(`<script>alert("x")</script> [safe](https://example.com/legal?a=1&b=2) [unsafe](javascript:alert(1))`);
  assert.doesNotMatch(rendered, /<script>/i);
  assert.match(rendered, /&lt;script&gt;/i);
  assert.match(rendered, /<a href="https:\/\/example\.com\/legal\?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">safe<\/a>/);
  assert.doesNotMatch(rendered, /href="javascript:/i);
});
