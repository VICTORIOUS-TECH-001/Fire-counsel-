import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

import {
  REGISTRATION_PAGE, REGISTRATION_REQUIRED_PAGES, STUDENT_DASHBOARD_PAGE,
  leavesForRegistration, registrationDecision, registrationUrl, safeReturnUrl
} from "../../registration-gate.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const base = "https://fire-counsel.example/ai.html";

test("only a definite unfinished registration sends a student to the form", () => {
  assert.equal(registrationDecision({ status: 200, body: { data: { registration: { completed: true } } } }), "allow");
  assert.equal(registrationDecision({ status: 200, body: { data: { registration: { completed: false, missing: ["faculty"] } } } }), "redirect");
  assert.equal(registrationDecision({ status: 404, body: { code: "PROFILE_NOT_CREATED" } }), "redirect");
  assert.equal(registrationDecision({ status: 403, body: { code: "INSTALLATION_MISMATCH" } }), "mismatch");
});

test("a service that cannot answer never traps a student on a form that cannot be saved", () => {
  for (const answer of [
    {},
    { status: 0 },
    { status: 401, body: {} },
    { status: 500, body: { error: "boom" } },
    { status: 503, body: { code: "STUDENT_PROFILES_DISABLED" } },
    { status: 503, body: { code: "DATABASE_NOT_CONFIGURED" } },
    { status: 200, body: { data: { full_name: "No registration block here" } } },
    { status: 200, body: null }
  ]) assert.equal(registrationDecision(answer), "allow", JSON.stringify(answer));
});

test("a verified administrator is never treated as an unfinished student", () => {
  assert.equal(registrationDecision({ admin: true, status: 200, body: { data: { registration: { completed: false } } } }), "allow");
  assert.equal(registrationDecision({ admin: true, status: 404, body: { code: "PROFILE_NOT_CREATED" } }), "allow");
  assert.equal(registrationDecision({ admin: true, status: 403, body: { code: "INSTALLATION_MISMATCH" } }), "allow");
});

test("the decision to leave is the redirect or the denied browser, nothing else", () => {
  assert.equal(leavesForRegistration("redirect"), true);
  assert.equal(leavesForRegistration("mismatch"), true);
  assert.equal(leavesForRegistration("allow"), false);
});

test("every private student page is closed to an unfinished registration, administration is not", () => {
  assert.deepEqual([...REGISTRATION_REQUIRED_PAGES].sort(), ["ai", "ai.html", "exam-results", "exam-results.html", "examiner", "examiner.html", "library", "library.html"]);
  for (const adminPage of ["admin.html", "sas.html"]) {
    assert.ok(!REGISTRATION_REQUIRED_PAGES.has(adminPage), `${adminPage} is an administration page`);
  }
  assert.equal(REGISTRATION_PAGE, "./complete-profile");
  assert.equal(STUDENT_DASHBOARD_PAGE, "./student-workspace");
  // The student dashboard is a separate app and applies the same rule itself.
  const workspace = read("student-workspace/src/App.tsx");
  assert.match(workspace, /PROFILE_NOT_CREATED/, "a student with no record is sent to the registration form");
  assert.match(workspace, /registrationCompleted/, "an unfinished registration is remembered from the server's answer");
});

test("the return address is same-origin and allowlisted, never an open redirect", () => {
  assert.equal(safeReturnUrl("./student-workspace", base).pathname, "/student-workspace");
  assert.equal(safeReturnUrl("examiner.html?invite=abc", base).searchParams.get("invite"), "abc");
  assert.equal(safeReturnUrl("https://attacker.invalid/steal", base).href, "https://fire-counsel.example/student-workspace");
  assert.equal(safeReturnUrl("javascript:alert(1)", base).href, "https://fire-counsel.example/student-workspace");
  assert.equal(safeReturnUrl("admin.html", base).href, "https://fire-counsel.example/student-workspace");
  assert.equal(safeReturnUrl("", base).href, "https://fire-counsel.example/student-workspace");
  assert.equal(safeReturnUrl(null, base).href, "https://fire-counsel.example/student-workspace");
});

test("the registration page remembers where the student was going", () => {
  assert.equal(registrationUrl("examiner.html?invite=abc", base).searchParams.get("next"), "examiner.html?invite=abc");
  assert.equal(registrationUrl("https://attacker.invalid/steal", base).searchParams.get("next"), "student-workspace");
  assert.equal(registrationUrl("student-workspace", base).pathname, "/complete-profile");
  assert.equal(registrationUrl(null, base).searchParams.get("next"), null);
});

test("the rule is the same wherever a student can arrive", () => {
  const authPage = read("auth-page.mjs");
  const gate = read("auth-gate.mjs");
  const profile = read("complete-profile.mjs");
  for (const [name, source] of [["auth-page.mjs", authPage], ["auth-gate.mjs", gate], ["complete-profile.mjs", profile]]) {
    assert.match(source, /registration-gate\.mjs/, `${name} uses the shared rules`);
    assert.doesNotMatch(source, /localStorage\.setItem\([^)]*registration/i, `${name} never stores a registration answer`);
  }
  // Only GET /api/v1/profile decides; nothing in the browser can grant completion.
  assert.match(read("registration-gate.mjs"), /answer\.data\?\.registration/);
});
