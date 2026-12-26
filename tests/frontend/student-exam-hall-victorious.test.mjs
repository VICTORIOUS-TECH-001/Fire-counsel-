import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFile(new URL(`../../${p}`, import.meta.url), "utf8");

test("built-in Examination Hall (examiner.html) provides native Create Exam and Saved Exams views", async () => {
  const html = await read("examiner.html");
  assert.match(html, /id="ex-create"/);
  assert.match(html, /id="ex-create-form"/);
  assert.match(html, /id="ex-create-course"/);
  assert.match(html, /id="ex-create-topics"/);
  assert.match(html, /id="ex-create-type"/);
  assert.match(html, /id="ex-create-duration"/);
  assert.match(html, /id="ex-create-marks"/);
  assert.match(html, /id="ex-create-submit"/);
  assert.match(html, /id="ex-top-create"/);
  assert.match(html, /id="ex-open-create"/);
  assert.match(html, /id="ex-saved-exams-section"/);
  assert.match(html, /id="ex-saved-exams-list"/);
  assert.match(html, /id="ex-create-saved-section"/);
  assert.match(html, /Victorious AI/);
});

test("examiner.mjs supports ?create=1, ?from=student, Victorious AI creation, and saved Exam Hall list", async () => {
  const mjs = await read("examiner.mjs");
  assert.match(mjs, /create:\s*\$\("\#ex-create"\)/);
  assert.match(mjs, /\/create-with-ai/);
  assert.match(mjs, /\/mine/);
  assert.match(mjs, /isFromStudentDashboard/);
  assert.match(mjs, /openCreateView/);
  assert.match(mjs, /Approve|open|Opening the built-in Examination Hall|setup|invitation/);
  assert.doesNotMatch(mjs, /localStorage/);
  assert.doesNotMatch(mjs, /\/api\/v1\/ai\/messages/);
});

test("auth-gate.mjs and auth-page.mjs preserve ?create=1 and from=student back to examiner.html", async () => {
  const gate = await read("auth-gate.mjs");
  const auth = await read("auth-page.mjs");
  assert.match(gate, /create === "1"/);
  assert.match(gate, /from === "student"/);
  assert.match(auth, /wantsExaminer/);
  assert.match(auth, /registrationUrl\(nextUrl\.href, location\.href\)/);
  assert.match(readFileSync(resolve(root, "registration-gate.mjs"), "utf8"), /"examiner\.html"/, "the Examiner is an allowed return address");
});

test("Student Dashboard routes Create Exam and Open/Take Exam straight into the built-in Exam Hall powered by Victorious AI", async () => {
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

  assert.match(hallHelper, /\/examiner\.html\?create=1&from=student/);
  assert.match(hallHelper, /\/examiner\.html\?exam_id=/);
  assert.match(hallHelper, /\/open-hall/);

  assert.match(app, /openCreateExamInBuiltInHall/);
  assert.match(app, /openExamInBuiltInHall/);
  assert.match(app, /\/api\/v1\/exams\/mine/);

  assert.match(shell, /Create Exam \(Exam Hall\)/);
  assert.match(shell, /Open Exam Hall/);

  assert.match(overview, /Create Exam in Exam Hall/);
  assert.match(overview, /Open in Exam Hall/);
  assert.doesNotMatch(overview, /bg-blue-/);

  assert.match(examCentre, /Create examination in Exam Hall/);
  assert.match(examCentre, /Built-in Examination Hall · Victorious AI Does All the Work/);
  assert.match(examCentre, /Approve &amp; Open in Exam Hall/);
  assert.match(examCentre, /aiProviderPreference: 'victorious'/);

  assert.match(schedule, /Create Exam in Exam Hall/);
  assert.match(schedule, /Open in Exam Hall/);

  assert.match(results, /Built-in Exam Hall Results · Marked by Victorious AI/);
  assert.match(results, /\/exam-results\.html/);

  // The Workspace Governance card that used to repeat these links on the
  // profile page was removed; Create Exam / Exam Hall live in the shell.
  assert.doesNotMatch(settings, /Victorious AI performs all exam creation/);
  assert.doesNotMatch(settings, /Workspace Governance/);

  const jsMatch = builtHtml.match(/\/student-workspace\/bundle\/(index-[A-Za-z0-9_-]+\.js)/);
  assert.ok(jsMatch, "Built bundle script must exist in index.html");
  const builtJs = await read(`assets/student-workspace/bundle/${jsMatch[1]}`);
  assert.match(builtJs, /examiner\.html\?create=1&from=student/);
  assert.match(builtJs, /open-hall/);
});
