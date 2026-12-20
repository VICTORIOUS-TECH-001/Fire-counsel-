import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

test("Examiner hands off the session/attempt ID instead of the exam ID", () => {
  const source = read("examiner.mjs");
  assert.match(source, /response\.attempt_id \|\| submission\?\.session_id/);
  assert.match(source, /UUID_RE\.test\(String\(attemptId/);
  assert.match(source, /Results are keyed by the student's session\/attempt ID/);
  assert.doesNotMatch(source, /location\.href = "\/exam-results\/" \+ \(serverExam\?\.id/);
});

test("Results Centre uses authenticated API requests and polls the existing saved job", () => {
  const page = read("exam-results.html");
  const source = read("exam-results.mjs");
  assert.match(page, /<script type="module" src="\/exam-results\.mjs"><\/script>/);
  assert.match(page, /href="\/examiner\.css"/);
  assert.match(page, /src="\/assets\/images\/fire-counsel-flame\.png"/);
  assert.match(source, /import\('\.\/firebase\/auth-client\.mjs'\)/);
  assert.match(source, /apiRequest\(`\$\{apiBase\}/);
  assert.match(source, /\/status`\)/);
  assert.match(source, /will not start another run/);
  assert.match(source, /\/uploads\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(source, /id="course-filter"/);
  assert.match(source, /id="type-filter"/);
  assert.match(source, /id="date-filter"/);
  assert.match(source, /summary\?\.average_percentage/);
  assert.match(source, /summary\?\.best_percentage/);
  assert.match(source, /summary\?\.awaiting_review/);
  assert.match(source, /const signedIn=Boolean\(authUser\?\.currentUser\)/);
  assert.match(source, /import \{ formatExaminerFeedback \} from '\.\/exam-results-format\.mjs'/);
  assert.equal((source.match(/formatExaminerFeedback\(d\.report_text\)/g) || []).length, 2, "both feedback panels render the formatted report");
  assert.match(source, /const signin=signedIn\?'':/);
  assert.match(source, /no new account or student profile is needed/i);
});

test("Results Centre scripts are served as same-origin public assets for Helmet CSP", () => {
  const manifest = JSON.parse(read("public-files.json"));
  assert.ok(manifest.files.includes("exam-results.html"));
  assert.ok(manifest.files.includes("exam-results.mjs"));
  assert.match(read("_redirects"), /\/exam-results\/\* \/exam-results\.html\?attempt=:splat 200/);
  assert.match(read("tools/dev_server.py"), /Preserve the browser URL/);
});

test("results sign-in skips student-profile signup and returns to the private Results Centre", () => {
  const auth = read("auth-page.mjs");
  assert.match(auth, /"exam-results\.html"/);
  assert.match(auth, /const wantsResults = nextUrl\.pathname\.endsWith\("\/exam-results\.html"\)/);
  assert.match(auth, /\$\("#manage-profile-link"\)\.hidden = wantsAdmin \|\| wantsResults/);
  assert.match(auth, /No separate student profile or Fire Counsel registration is required/);
  assert.match(auth, /if \(wantsResults\)[\s\S]*?Open Results Centre/);
});
