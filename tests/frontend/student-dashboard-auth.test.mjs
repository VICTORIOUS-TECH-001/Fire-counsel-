import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");

test("student workspace removes separate auth gate and signs in via main Fire Counsel /auth.html", () => {
  const app = read("student-workspace/src/App.tsx");
  const api = read("student-workspace/src/lib/api.ts");
  const fb = read("student-workspace/src/lib/firebase.ts");

  // Separate sign-in gate and sample login are completely gone.
  assert.equal(existsSync(resolve(root, "student-workspace/src/components/SignInPage.tsx")), false);
  assert.doesNotMatch(app, /SignInPage|silentGoogleSignIn|openSampleSession/);
  assert.doesNotMatch(api, /\/api\/auth\/firebase|\/api\/auth\/sample|openSampleSession/);
  assert.doesNotMatch(fb, /silentGoogleSignIn|signInWithRedirect/);

  // Unauthenticated visitors are routed cleanly to Fire Counsel's single /auth.html Google sign-in.
  assert.match(app, /redirectToMainFireCounselSignIn/);
  assert.match(fb, /\/auth\.html\?next=/);
  assert.match(api, /\/api\/v1\/student\/profile/);
});

test("main Fire Counsel /auth.html Google sign-in lands students directly on the student dashboard", () => {
  const authPage = read("auth-page.mjs");
  const completeProfile = read("complete-profile.mjs");
  const completeHtml = read("complete-profile.html");

  assert.match(authPage, /"student-workspace"/);
  assert.match(authPage, /const requestedNext = new URLSearchParams\(location\.search\)\.get\("next"\) \|\| "student-workspace"/);
  assert.match(authPage, /const wantsDashboard = nextUrl\.pathname\.endsWith\("\/student-workspace"\)/);
  assert.match(authPage, /\(wantsDashboard \|\| wantsSocial\) && result\.verified/);
  assert.match(authPage, /Open Student Dashboard/);

  assert.match(read("registration-gate.mjs"), /STUDENT_DASHBOARD_PAGE = "\.\/student-workspace"/, "the dashboard is the default destination");
  assert.match(completeProfile, /STUDENT_DASHBOARD_PAGE/, "the registration form uses the shared destination");
  assert.match(completeHtml, /id="cp-dashboard" href="\.\/student-workspace"/);
});

test("student dashboard routes and built bundle are wired cleanly with Fire Counsel black + orange theme", () => {
  const manifest = JSON.parse(read("public-files.json"));
  const redirectsFile = read("_redirects");
  const websiteJs = read("backend/src/website.js");
  const builtHtml = read("assets/student-workspace/index.html");
  const overview = read("student-workspace/src/components/OverviewPage.tsx");

  assert.equal(manifest.redirects["/dashboard"], "/student-workspace");
  assert.equal(manifest.redirects["/dashboard/"], "/student-workspace");
  assert.match(redirectsFile, /^\/dashboard\s+\/student-workspace\s+301$/m);
  assert.match(websiteJs, /trimmed === "student-workspace" \|\| trimmed === "student-workspace\/"/);

  assert.match(builtHtml, /Fire Counsel Ai — Student Dashboard/);
  assert.match(builtHtml, /\/student-workspace\/bundle\/index-/);
  assert.doesNotMatch(builtHtml, /<script>(?!<)/, "no inline script violates strict CSP");

  assert.match(overview, /Fire Counsel Student Dashboard/);
  // The owner removed the AI status line from the dashboard card: the greeting
  // names the account owner instead.
  assert.doesNotMatch(overview, /Victorious AI Active · Neon Memory On/);
  assert.doesNotMatch(overview, /Neon Memory On/);
  assert.match(overview, /\{displayName\}/);
  assert.match(overview, /Open Fire Counsel Social/);
  assert.doesNotMatch(overview, /bg-blue-/);
  assert.doesNotMatch(read("student-workspace/src/components/FlashcardsPage.tsx"), /bg-blue-/);
  assert.doesNotMatch(read("student-workspace/src/components/AuthorStudioPage.tsx"), /bg-blue-/);
});
