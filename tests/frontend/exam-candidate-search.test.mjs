import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

test("the examiner invite form searches students by name and invites the picked students", () => {
  const html = read("examiner.html");
  const mjs = read("examiner.mjs");
  assert.match(html, /id="ex-candidate-search"/, "there is a type-a-name box");
  assert.match(html, /id="ex-candidate-results"/, "search matches appear under the box");
  assert.match(html, /id="ex-candidate-selected"/, "picked students are listed before sending");
  assert.match(html, /id="ex-invite-emails"/, "typing emails manually still works");
  assert.match(mjs, /\/candidate-search\?q=/, "typed names are searched on the server");
  assert.match(mjs, /student_uids: studentUids/, "picked students are sent by uid, never by harvested email");
  assert.match(mjs, /data-candidate-uid/, "search results are selectable");
  assert.match(mjs, /data-remove-candidate/, "picked students can be removed before inviting");
  assert.match(mjs, /escapeHTML\(candidate\.full_name\)/, "names are escaped before rendering");
  assert.match(mjs, /Search for a student by name above/, "empty invites are explained");
});

test("candidate search never selects an email column on the server", () => {
  const route = read("backend/src/routes/exams.js");
  const block = route.slice(route.indexOf('"/candidate-search"'), route.indexOf('"/:examId/invitations"'));
  assert.ok(block.length > 0, "the candidate-search route exists before the invitation routes");
  assert.doesNotMatch(block, /u\.email/, "the search response cannot contain email addresses");
  assert.match(block, /firebase_uid <> \$1/, "the searcher never sees their own account");
  assert.match(block, /account_status = 'active'/, "suspended accounts never appear");
  assert.match(block, /LIMIT 10/, "results are capped");
  assert.match(route, /student_uids/, "invitations accept searched students by uid");
  assert.match(route, /INVITATION_SELF_NOT_ALLOWED/, "inviting yourself is refused with its own code");
  assert.match(route, /STUDENT_NOT_FOUND/, "unknown picked students are refused");
});
