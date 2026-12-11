// Every AI feature carries the topic-scope rule, including when an admin
// replaces the feature prompt or stored background text is used.
import assert from "node:assert/strict";
import test from "node:test";

import { composeSystem } from "../src/services/ai/prompts.js";

const SCOPE_MARK = "TOPIC SCOPE:";
const CUSTOM = "Write a careful study answer that cites only supplied sources and states limits clearly.";

test("the chat prompt carries the topic scope and the no-timed-paper rule", () => {
  const system = composeSystem("chat");
  assert.ok(system.includes(SCOPE_MARK));
  assert.match(system, /reply in one or two sentences that this assistant is for law study/);
  assert.match(system, /Never print a complete timed examination paper in chat/);
});

test("every mode keeps the scope, including a custom admin prompt and stored background", () => {
  for (const kind of ["chat", "case_research", "exam_note", "question_setter"]) {
    assert.ok(composeSystem(kind).includes(SCOPE_MARK), `${kind} default`);
    assert.ok(composeSystem(kind, CUSTOM).includes(SCOPE_MARK), `${kind} custom`);
    assert.ok(composeSystem(kind, "", "", "Stored background for this feature, long enough to be used.").includes(SCOPE_MARK), `${kind} background`);
  }
});

test("the scope comes before the feature task, so the task cannot override it by position", () => {
  const system = composeSystem("chat", CUSTOM);
  assert.ok(system.indexOf(SCOPE_MARK) < system.indexOf(CUSTOM));
});
