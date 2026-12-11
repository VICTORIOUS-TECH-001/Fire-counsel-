import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const html = await readFile(new URL("../../examiner.html", import.meta.url), "utf8");
const js = await readFile(new URL("../../examiner.mjs", import.meta.url), "utf8");

test("the host-wait panel exists with a host-only start button and a re-check button", () => {
  assert.match(html, /id="ex-host-wait"/);
  assert.match(html, /<button id="ex-host-start"[^>]*hidden>/);
  assert.match(html, /id="ex-host-recheck"/);
});

test("an exam that is not yet started by its host never opens the writing steps", () => {
  assert.match(js, /if \(serverExam\.synchronized && !serverExam\.schedule\) \{\s*if \(serverExam\.is_host\) \{\s*renderSetup\(\);\s*show\("setup"\);\s*\} else \{\s*renderHostWait\(\);\s*show\("hostWait"\);\s*\}\s*return;/);
  assert.match(js, /hostWait: \$\("#ex-host-wait"\)/);
});

test("the host start button calls the server and reloads the exam state", () => {
  assert.match(js, /examApi\(`\/\$\{serverExam\.id\}\/host-start`, "POST", \{\}\);\s*await bootServerExam\(\{ examId: serverExam\.id \}\);/);
});

test("only the host sees the start button", () => {
  assert.match(js, /\$\("#ex-host-start"\)\.hidden = !host;/);
});
