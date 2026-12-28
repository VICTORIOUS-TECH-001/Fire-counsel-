// Students can delete an examination, a single take, or their whole exam
// history from every place exam records are shown. These checks pin the
// wiring: confirm prompts, DELETE endpoints, and refresh after deletion.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

test("Exam Centre offers delete for hall exams, workspace exams, single takes and full history", () => {
  const source = read("student-workspace/src/components/ExamCentrePage.tsx");
  assert.match(source, /handleDeleteHallExam/);
  assert.match(source, /apiFetch\(`\/api\/v1\/exams\/\$\{hall\.id\}`, \{ method: 'DELETE' \}\)/);
  assert.match(source, /handleDeleteWorkspaceExam/);
  assert.match(source, /apiFetch\(`\/api\/student-workspace\/exams\/\$\{exam\.id\}`, \{ method: 'DELETE' \}\)/);
  assert.match(source, /handleDeleteTake/);
  assert.match(source, /apiFetch\(`\/api\/student-workspace\/exam-attempts\/\$\{attemptId\}`, \{ method: 'DELETE' \}\)/);
  assert.match(source, /handleClearExamHistory/);
  assert.match(source, /apiFetch\('\/api\/student-workspace\/exams\/history', \{ method: 'DELETE' \}\)/);
  assert.match(source, /apiFetch\('\/api\/v1\/exams\/mine\/history', \{ method: 'DELETE' \}\)/);
  assert.match(source, /Clear exam history/);
  assert.match(source, /window\.confirm/);
  assert.match(source, /Trash2/);
  assert.match(source, /await onRefreshExams\(\)/);
});

test("Exam Hall saved lists offer per-exam delete and clear-history to the owner-scoped API", () => {
  const source = read("examiner.mjs");
  const page = read("examiner.html");
  assert.match(source, /data-exam-delete=/);
  assert.match(source, /data-exam-host=/);
  assert.match(source, /async function deleteSavedExam\(button\)/);
  assert.match(source, /examApi\(`\/\$\{id\}`, "DELETE"\)/);
  assert.match(source, /examApi\("\/mine\/history", "DELETE"\)/);
  assert.match(source, /window\.confirm/);
  assert.match(source, /await loadSavedExamsForHall\(\)/);
  assert.equal((page.match(/data-exam-clear-history/g) || []).length, 2, "both saved-exam sections can clear history");
});

test("Results Centre can delete one take and clear all exam history", () => {
  const source = read("exam-results.mjs");
  assert.match(source, /id="delete-take"/);
  assert.match(source, /async function deleteCurrentTake\(\)/);
  assert.match(source, /method:'DELETE'/);
  assert.match(source, /data-delete-attempt=/);
  assert.match(source, /id="clear-history"/);
  assert.match(source, /'\/api\/v1\/exams\/mine\/history',\{method:'DELETE'\}/);
  assert.match(source, /window\.confirm/);
  assert.match(read("exam-results.css"), /\.btn\.danger/);
});

test("workspace Results page can delete workspace takes and Exam Hall takes", () => {
  const source = read("student-workspace/src/components/ResultsMarkingPage.tsx");
  assert.match(source, /handleDeleteWorkspaceTake/);
  assert.match(source, /apiFetch\(`\/api\/student-workspace\/exam-attempts\/\$\{activeAttempt\.id\}`, \{ method: 'DELETE' \}\)/);
  assert.match(source, /handleDeleteHallTake/);
  assert.match(source, /apiFetch\(`\/api\/v1\/exam-results\/\$\{sessionId\}`, \{ method: 'DELETE' \}\)/);
  assert.match(source, /Delete this take/);
  assert.match(source, /Trash2/);
});

test("Exam Hall records carry host and started flags for delete scoping", () => {
  const types = read("student-workspace/src/shared/types.ts");
  assert.match(types, /is_host\?: boolean/);
  assert.match(types, /started\?: boolean/);
  const backend = read("backend/src/routes/exams.js");
  assert.match(backend, /router\.delete\("\/mine\/history"/);
  assert.match(backend, /router\.delete\("\/:examId"/);
  assert.match(read("backend/src/routes/examResults.js"), /router\.delete\("\/:attemptId"/);
  const workspace = read("backend/src/routes/studentWorkspace.js");
  assert.match(workspace, /router\.delete\("\/exams\/history"/);
  assert.match(workspace, /router\.delete\("\/exam-attempts\/:attemptId"/);
});
