import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const html = await readFile(new URL("../../examiner.html", import.meta.url), "utf8");
const js = await readFile(new URL("../../examiner.mjs", import.meta.url), "utf8");

test("the host setup screen shows the saved paper, settings and the start control", () => {
  assert.match(html, /<section class="ex-view" id="ex-setup" hidden>/);
  for (const id of ["ex-setup-facts", "ex-setup-form", "ex-setup-title", "ex-setup-instructions", "ex-setup-questions", "ex-setup-invite", "ex-setup-start"]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id}`);
  }
});

test("a host who has not started the exam lands on setup, while candidates land in the waiting room", () => {
  assert.match(js, /if \(serverExam\.is_host\) \{\s*renderSetup\(\);\s*show\("setup"\);\s*\} else \{\s*renderHostWait\(\);\s*show\("hostWait"\);/);
  assert.match(js, /setup: \$\("#ex-setup"\)/);
});

test("saving details calls the server and refreshes the view from the server response", () => {
  assert.match(js, /examApi\(`\/\$\{serverExam\.id\}\/details`, "PUT", \{ title: \$\("#ex-setup-title"\)\.value, instructions: \$\("#ex-setup-instructions"\)\.value \}\);\s*applyServerExam\(saved\.exam\);/);
});

test("the setup start button and the waiting-room start button use the same server start", () => {
  assert.match(js, /\$\("#ex-setup-start"\)\.addEventListener\("click", event => startHostedExam\(event\.currentTarget\)\)/);
  assert.match(js, /\$\("#ex-host-start"\)\.addEventListener\("click", event => startHostedExam\(event\.currentTarget\)\)/);
  assert.match(js, /examApi\(`\/\$\{serverExam\.id\}\/host-start`, "POST", \{\}\);/);
});

test("before the start the host cannot begin as a candidate, and can go back to setup", () => {
  assert.match(js, /const beforeStart = Boolean\(serverExam\.synchronized && !serverExam\.schedule && serverExam\.is_host\);/);
  assert.match(js, /\$\("#ex-review-instructions"\)\.hidden = beforeStart;/);
  assert.match(js, /\$\("#ex-invite-back"\)\.addEventListener\("click", \(\) => \{ renderSetup\(\); show\("setup"\); \}\);/);
});

test("setup renders titles and questions with escaping, never raw HTML", () => {
  assert.match(js, /escapeHTML\(question\.text\)/);
  assert.doesNotMatch(js, /\$\{question\.text\}/);
});
