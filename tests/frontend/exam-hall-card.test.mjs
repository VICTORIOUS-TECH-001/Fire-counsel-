import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../../ai-studio.mjs", import.meta.url), "utf8");

test("an exam-hall answer always renders the Examiner card, never its text", () => {
  assert.match(source, /if \(examCard \|\| meta\.exam_hall === true \|\| quiz\?\.questions\?\.length\) \{/);
});

test("the Examiner card does not crash without a parsed quiz", () => {
  assert.doesNotMatch(source, /: quiz\.title \|\| "Timed examination"/);
  assert.match(source, /quiz\?\.title \|\| \(meta\.course\?\.label/);
});

test("the button opens Examiner setup, where the student confirms", () => {
  assert.match(source, /Open Examiner setup/);
  assert.doesNotMatch(source, /Enter Examiner Hall<\/button>/);
});
