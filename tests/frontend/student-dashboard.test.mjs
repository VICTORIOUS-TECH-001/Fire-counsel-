import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const html = read("student-dashboard.html");
const css = read("student-dashboard.css");
const mjs = read("student-dashboard.mjs");

test("the student dashboard ships through the public manifest, redirect map and shell cache", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["student-dashboard.html", "student-dashboard.css", "student-dashboard.mjs", "registration-gate.mjs"]) {
    assert.ok(manifest.files.includes(file), `${file} is served`);
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
  }
  assert.equal(manifest.redirects["/dashboard"], "/student-dashboard.html");
  assert.match(read("_redirects"), /^\/dashboard\s+\/student-dashboard\.html\s+301$/m);
  assert.match(read("sw.js"), /"\.\/student-dashboard\.html"/);
  assert.match(read("robots.txt"), /Disallow: \/student-dashboard\.html/, "a private page stays out of search results");
  assert.match(read("backend/src/routes/publications.js"), /"\/student-dashboard\.html"/, "the publications sitemap keeps it out");
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
});

test("the dashboard is a private page with the shared sign-in gate", () => {
  for (const token of ['data-auth-gate="pending"', 'id="auth-gate"', 'id="auth-gate-signin"', "./auth-gate.mjs", "./student-dashboard.mjs"]) {
    assert.ok(html.includes(token), `the dashboard includes ${token}`);
  }
  assert.match(html, /href="\.\/auth\.html\?next=student-dashboard\.html"/, "sign-in returns to the dashboard");
  assert.ok(!existsSync(resolve(root, "student-dashboard.css.bak")));
});

test("an unfinished registration cannot open the dashboard", () => {
  assert.match(mjs, /registrationDecision\(\{ admin: false, status, body \}\)/, "the server's answer decides");
  assert.match(mjs, /if \(decision === "redirect" \|\| decision === "mismatch"\)/, "an unfinished registration is sent back to the form");
  assert.match(mjs, /registrationUrl\(NEXT, location\.href\)/, "the dashboard is the return address");
  assert.match(read("auth-gate.mjs"), /"student-dashboard\.html"/, "the shared gate covers the dashboard too");
  assert.match(read("registration-gate.mjs"), /"student-dashboard\.html"/);
});

test("everything on the dashboard comes from the server, never from browser storage", () => {
  assert.match(mjs, /authClient\.apiRequest\("\/api\/v1\/profile"\)/);
  assert.match(mjs, /profile\.registration \|\| \{\}/);
  for (const forbidden of ["localStorage", "sessionStorage", "indexedDB"]) {
    assert.ok(!mjs.includes(forbidden), `the dashboard reads no ${forbidden}`);
  }
  for (const id of ["sd-student-id", "sd-identity-list", "sd-registration-list", "sd-account-list", "sd-progress-bar"]) {
    assert.ok(mjs.includes(id), `${id} is rendered`);
    assert.ok(html.includes(`id="${id}"`), `${id} exists in the page`);
  }
});

test("a profile service that cannot answer is explained, not hidden", () => {
  assert.match(mjs, /STUDENT_PROFILES_ENABLED in Render/, "a disabled profile service names the setting");
  assert.match(mjs, /could not be reached/, "an unreachable service says so");
  assert.match(mjs, /id="sd-retry"|sd-retry/, "the student can try again");
  assert.match(html, /id="sd-retry"/);
  assert.match(html, /href="\.\/study\.html#dashboard"/, "the local study tools stay reachable");
});

test("optional study numbers never keep the dashboard closed", () => {
  assert.match(mjs, /readStudySummary\(\)/);
  assert.match(mjs, /the results service is optional here/);
  assert.match(mjs, /the AI service is optional here/);
  assert.match(mjs, /void readStudySummary\(\)\.then\(renderStudy\)/, "the cards render before the extras arrive");
});

test("the dashboard links to every student tool and back to the registration form", () => {
  for (const href of ["./study.html#dashboard", "./ai.html", "./library.html", "./examiner.html", "./exam-results.html?view=list", "./study.html#profile", "./complete-profile.html"]) {
    assert.ok(html.includes(href), `${href} is offered`);
  }
  assert.match(css, /--sd-orange:#ff7900/, "the dashboard keeps the Fire Counsel orange");
  assert.match(css, /@media \(max-width:720px\)/, "the dashboard fits a phone");
});
