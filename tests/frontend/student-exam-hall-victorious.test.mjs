import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");

test("built-in Examination Hall (examiner.html) provides the home view and a Saved Exams list", async () => {
  const html = await read("examiner.html");
  assert.match(html, /id="ex-waiting"/);
  assert.match(html, /id="ex-home-quick-form"/);
  assert.match(html, /id="ex-home-generate"/);
  assert.match(html, /id="ex-saved-exams-section"/);
  assert.match(html, /id="ex-saved-exams-list"/);
  assert.match(html, /Victorious AI/);
  // The standalone Create Examination view was removed on purpose.
  assert.doesNotMatch(html, /id="ex-create"/);
  assert.doesNotMatch(html, /id="ex-create-form"/);
  assert.doesNotMatch(html, /id="ex-create-course"/);
  assert.doesNotMatch(html, /id="ex-create-topics"/);
  assert.doesNotMatch(html, /id="ex-create-type"/);
  assert.doesNotMatch(html, /id="ex-create-duration"/);
  assert.doesNotMatch(html, /id="ex-create-marks"/);
  assert.doesNotMatch(html, /id="ex-create-submit"/);
  assert.doesNotMatch(html, /id="ex-top-create"/);
  assert.doesNotMatch(html, /id="ex-open-create"/);
  assert.doesNotMatch(html, /id="ex-create-saved-section"/);
});

test("examiner.mjs serves ?from=student, Victorious AI creation through the home form, and the saved Exam Hall list", async () => {
  const mjs = await read("examiner.mjs");
  assert.match(mjs, /\/from-ai-message/);
  assert.match(mjs, /\/mine/);
  assert.match(mjs, /isFromStudentDashboard/);
  assert.match(mjs, /Approve|open|Opening the built-in Examination Hall|setup|invitation/);
  assert.doesNotMatch(mjs, /localStorage/);
  assert.doesNotMatch(mjs, /\/api\/v1\/ai\/messages/);
  // No create-view wiring left behind.
  assert.doesNotMatch(mjs, /ex-create-form/);
  assert.doesNotMatch(mjs, /openCreateView/);
  assert.doesNotMatch(mjs, /submitCreateExam/);
  assert.doesNotMatch(mjs, /create:\s*\$\("#ex-create"\)/);
});

test("auth-gate.mjs and auth-page.mjs preserve from=student back to examiner.html", async () => {
  const gate = await read("auth-gate.mjs");
  const auth = await read("auth-page.mjs");
  assert.match(gate, /from === "student"/);
  assert.doesNotMatch(gate, /create === "1"/);
  assert.match(auth, /wantsExaminer/);
  assert.match(auth, /registrationUrl\(nextUrl\.href, location\.href\)/);
  assert.match(readFileSync(resolve(root, "registration-gate.mjs"), "utf8"), /"examiner\.html"/, "the Examiner is an allowed return address");
});

test("Student Dashboard routes exam creation straight into the built-in Exam Hall powered by Victorious AI", async () => {
  const [hallHelper, app, shell, overview, examCentre, schedule, results, settings, builtHtml] = await Promise.all([
    read("student-workspace/src/lib/examHall.ts"),
    read("student-workspace/src/App.tsx"),
    read("student-workspace/src/components/WorkspaceShell.tsx"),
    read("student-workspace/src/components/OverviewPage.tsx"),
    read("student-workspace/src/components/ExamCentrePage.tsx"),
    read("student-workspace/src/components/SchedulePage.tsx"),
    read("student-workspace/src/components/ResultsMarkingPage.tsx"),
    read("student-workspace/src/components/SettingsPage.tsx"),
    read("assets/student-workspace/index.html")
  ]);

  assert.match(hallHelper, /\/examiner\?from=student/);
  assert.match(hallHelper, /\/examiner\?exam_id=/);
  assert.match(hallHelper, /\/open-hall/);
  assert.doesNotMatch(hallHelper, /create=1/);

  assert.match(app, /openExamHallHome/);
  assert.match(app, /openExamInBuiltInHall/);
  assert.match(app, /\/api\/v1\/exams\/mine/);

  assert.match(shell, /Create Exam with AI/);
  assert.match(shell, /Open Exam Hall/);

  assert.match(overview, /Create Exam with AI/);
  assert.match(overview, /Open in Exam Hall/);
  assert.doesNotMatch(overview, /bg-blue-/);

  assert.match(examCentre, /Create Exam with AI/);
  assert.match(examCentre, /Built-in Examination Hall · Victorious AI Does All the Work/);
  assert.match(examCentre, /Approve &amp; Open in Exam Hall/);
  assert.match(examCentre, /aiProviderPreference: 'victorious'/);

  assert.match(schedule, /Create Exam with AI/);
  assert.match(schedule, /Open in Exam Hall/);

  assert.match(results, /Built-in Exam Hall Results · Marked by Victorious AI/);
  assert.match(results, /\/exam-results/);

  // The Workspace Governance card that used to repeat these links on the
  // profile page was removed; Create Exam / Exam Hall live in the shell.
  assert.doesNotMatch(settings, /Victorious AI performs all exam creation/);
  assert.doesNotMatch(settings, /Workspace Governance/);

  const jsMatch = builtHtml.match(/\/student-workspace\/bundle\/(index-[A-Za-z0-9_-]+\.js)/);
  assert.ok(jsMatch, "Built bundle script must exist in index.html");
  const builtJs = await read(`assets/student-workspace/bundle/${jsMatch[1]}`);
  assert.match(builtJs, /examiner\?from=student/);
  assert.doesNotMatch(builtJs, /examiner\?create=1/);
  assert.match(builtJs, /open-hall/);
});
