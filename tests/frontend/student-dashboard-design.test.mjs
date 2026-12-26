import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

test("student dashboard card follows the new black + flame-orange mobile design", async () => {
  const overview = read("student-workspace/src/components/OverviewPage.tsx");

  // One glowing card holds the greeting, the consistency tracker, both CTAs and the launch list.
  assert.match(overview, /Fire Counsel Student Dashboard/);
  assert.match(overview, /border-2 border-\[#FF8C1A\]/);
  assert.match(overview, /Every Week/);
  assert.match(overview, /Stay consistent\. Excel more\./);
  assert.match(overview, /This Week/);

  // Full-width primary CTA, then the compact site-home shortcut.
  assert.match(overview, /Open Fire Counsel Ai/);
  assert.match(overview, /Fire Counsel Home/);

  // The four quick-launch rows, in the order the design specifies.
  const order = ["Fire Counsel Ai Tutor", "AI Flashcards", "AI Legal Author Studio", "Create Exam in Exam Hall"];
  let cursor = -1;
  for (const label of order) {
    const at = overview.indexOf(label);
    assert.ok(at > cursor, `${label} appears after the previous quick-launch row`);
    cursor = at;
  }
  assert.match(overview, /Ask Nigerian law questions/);
  assert.match(overview, /Generate & spaced-revise/);
  assert.match(overview, /8 author personas/);
  assert.match(overview, /Built & marked by Victorious AI/);

  // The replaced layout is gone: no photographic hero and no four-across tile grid.
  assert.doesNotMatch(overview, /hero_law_library/);
  assert.doesNotMatch(overview, /xl:grid-cols-4/);

  // Status and Student ID survive the redesign as the card's footer strip.
  assert.match(overview, /Victorious AI Active · Neon Memory On/);
  assert.match(overview, /border-t border-neutral-200 dark:border-\[#FF8C1A\]\/15/);
  assert.match(overview, /user\.studentNumber/);
  assert.doesNotMatch(overview, /bg-blue-/);
});

test("consistency tracker is driven by the student's own records, not fixed numbers", () => {
  const overview = read("student-workspace/src/components/OverviewPage.tsx");
  assert.match(overview, /const CONSISTENCY_PERIODS/);
  assert.match(overview, /daysActive/);
  assert.match(overview, /examsSubmittedInWindow/);
  assert.match(overview, /tasksOpenInWindow/);
  assert.match(overview, /attempts\.forEach/);
  assert.match(overview, /hallExams\.forEach/);
  assert.match(overview, /fc-student-dashboard-period/);
});

test("mobile shell matches the new design: Social is desktop-only, tabs carry the AI labels", () => {
  const shell = read("student-workspace/src/components/WorkspaceShell.tsx");
  assert.match(shell, /hidden lg:flex items-center gap-1\.5 min-h-\[40px\] rounded-xl px-3 text-sm font-bold text-white bg-\[#FF8C1A\]/);
  assert.match(shell, /label: 'Social', suffix: '\(AI\)'/);
  assert.match(shell, /label: 'Exams', suffix: '\(AI\)'/);
  assert.match(shell, /label: 'Home'/);
  assert.match(shell, /label: 'Library'/);
  assert.match(shell, /label: 'Profile'/);
  assert.match(shell, /active && \(\s*<span className="absolute bottom-0\.5 h-\[3px\] w-8 rounded-full bg-\[#FF8C1A\]"/);
});

test("the shipped student-workspace bundle carries the new dashboard", () => {
  const builtHtml = read("assets/student-workspace/index.html");
  const jsMatch = builtHtml.match(/\/student-workspace\/bundle\/(index-[A-Za-z0-9_-]+\.js)/);
  assert.ok(jsMatch, "Built bundle script must exist in index.html");
  const builtJs = read(`assets/student-workspace/bundle/${jsMatch[1]}`);
  assert.ok(existsSync(resolve(root, "assets/student-workspace/bundle", jsMatch[1])));
  for (const marker of ["Fire Counsel Student Dashboard", "Stay consistent. Excel more.", "Create Exam in Exam Hall"]) {
    assert.ok(builtJs.includes(marker), `built bundle contains "${marker}"`);
  }
  assert.ok(!builtJs.includes("hero_law_library_"), "built bundle dropped the old photo hero");
});
