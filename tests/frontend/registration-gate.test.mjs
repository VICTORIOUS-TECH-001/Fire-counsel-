import assert from "node:assert/strict";
import test from "node:test";
import {
  REGISTRATION_PAGE, REGISTRATION_REQUIRED_PAGES, STUDENT_DASHBOARD_PAGE,
  leavesForRegistration, registrationDecision, registrationUrl, safeReturnUrl
} from "../../registration-gate.mjs";

const base = "https://fire-counsel.example/study.html";

test("an unfinished registration always sends the student to the registration page", () => {
  assert.equal(registrationDecision({ status: 200, body: { data: { registration: { completed: false, missing: ["faculty"] } } } }), "redirect");
  assert.equal(registrationDecision({ status: 404, body: { code: "PROFILE_NOT_CREATED" } }), "redirect");
  assert.equal(registrationDecision({ status: 403, body: { code: "INSTALLATION_MISMATCH" } }), "mismatch");
  assert.ok(leavesForRegistration("redirect") && leavesForRegistration("mismatch"));
  assert.ok(!leavesForRegistration("allow"));
});

test("a finished registration opens the page", () => {
  assert.equal(registrationDecision({ status: 200, body: { data: { registration: { completed: true, missing: [] } } } }), "allow");
});

test("an administrator is never sent to the student registration form", () => {
  assert.equal(registrationDecision({ admin: true, status: 404, body: { code: "PROFILE_NOT_CREATED" } }), "allow");
  assert.equal(registrationDecision({ admin: true, status: 200, body: { data: { registration: { completed: false } } } }), "allow");
});

test("a profile service that cannot answer never traps a student on an unsaveable form", () => {
  // Offline, no API on this origin, profiles switched off, an unauthorised
  // account or an older API without the registration block.
  assert.equal(registrationDecision({ status: 0, body: null }), "allow");
  assert.equal(registrationDecision({ status: 404, body: { error: "Not found" } }), "allow");
  assert.equal(registrationDecision({ status: 503, body: { code: "STUDENT_PROFILES_DISABLED" } }), "allow");
  assert.equal(registrationDecision({ status: 503, body: { code: "DATABASE_NOT_CONFIGURED" } }), "allow");
  assert.equal(registrationDecision({ status: 401, body: {} }), "allow");
  assert.equal(registrationDecision({ status: 200, body: { data: { full_name: "Ada" } } }), "allow");
  assert.equal(registrationDecision({ status: 200, body: null }), "allow");
  assert.equal(registrationDecision({}), "allow");
});

test("every private student page is gated, and no administration page is", () => {
  for (const page of ["study.html", "ai.html", "library.html", "examiner.html", "exam-results.html", "student-dashboard.html"]) {
    assert.ok(REGISTRATION_REQUIRED_PAGES.has(page), `${page} needs a finished registration`);
  }
  for (const page of ["admin.html", "sas.html", "complete-profile.html", "auth.html", "index.html"]) {
    assert.ok(!REGISTRATION_REQUIRED_PAGES.has(page), `${page} is not a student page`);
  }
});

test("the registration page remembers where the student was going, and nothing else", () => {
  assert.equal(registrationUrl("ai.html", base).href, `https://fire-counsel.example/complete-profile.html?next=ai.html`);
  assert.equal(registrationUrl("examiner.html?invite=abc", base).searchParams.get("next"), "examiner.html?invite=abc");
  assert.equal(registrationUrl("study.html#library", base).searchParams.get("next"), "study.html#library");
  // An off-site or unknown return address is never honoured.
  assert.equal(registrationUrl("https://attacker.invalid/steal", base).searchParams.get("next"), "student-dashboard.html");
  assert.equal(registrationUrl("javascript:alert(1)", base).searchParams.get("next"), "student-dashboard.html");
  assert.equal(registrationUrl("admin.html", base).searchParams.get("next"), "student-dashboard.html");
  assert.equal(registrationUrl(null, base).href, `https://fire-counsel.example/complete-profile.html`);
});

test("the return address is same-origin and allowlisted", () => {
  assert.equal(safeReturnUrl("library.html", base).pathname, "/library.html");
  assert.equal(safeReturnUrl("./study.html#planner", base).hash, "#planner");
  assert.equal(safeReturnUrl("//evil.example/x", base).href, new URL(STUDENT_DASHBOARD_PAGE, base).href);
  assert.equal(safeReturnUrl("complete-profile.html", base).href, new URL(STUDENT_DASHBOARD_PAGE, base).href);
  assert.equal(safeReturnUrl("", base).href, new URL(STUDENT_DASHBOARD_PAGE, base).href);
  assert.equal(REGISTRATION_PAGE, "./complete-profile.html");
});
