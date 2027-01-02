import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const html = read("complete-profile.html");
const css = read("complete-profile.css");
const mjs = read("complete-profile.mjs");

test("the completion page ships through the public manifest and redirect map", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["complete-profile.html", "complete-profile.css", "complete-profile.mjs"]) {
    assert.ok(manifest.files.includes(file), `${file} is served`);
  }
  assert.equal(manifest.redirects["/complete-profile"], "/complete-profile.html");
  assert.match(read("_redirects"), /^\/complete-profile\s+\/complete-profile\.html\s+301$/m);
});

test("every Google sign-in of an unfinished student goes to /complete-profile", () => {
  const authPage = read("auth-page.mjs");
  assert.match(authPage, /allowedNextFiles = new Set\(\[[^\]]*"complete-profile\.html"/, "the next= parameter may target the page");
  assert.match(authPage, /registrationDecision\(\{ admin: administrator, status: response\.status, body \}\)/, "the server's own answer decides");
  assert.match(authPage, /if \(decision === "redirect"\)/, "an unfinished registration is never a choice");
  assert.match(authPage, /return \{ label: "Complete my registration", url: destination, verified: true, redirect: true \}/,
    "the registration form is the continuation for every destination, Examiner and Results Centre included");
  assert.match(authPage, /if \(result\.redirect \|\| \(loginMode && result\.verified\)/, "the page navigates on its own after Google sign-in");
  assert.match(authPage, /hasAdminClaim\(user\)/, "a verified administrator is never sent to the student form");
  assert.doesNotMatch(authPage, /registration\?\.completed === false && !wantsExaminer/, "the Examiner is not a way around the registration");
  assert.doesNotMatch(authPage, /No separate student profile or Fire Counsel Ai registration is required/, "a saved result needs the one-off registration like everyone else");
  assert.match(authPage, /registrationUrl\(nextUrl\.href, location\.href\)/, "the requested page is remembered for after registration");
  const gate = read("auth-gate.mjs");
  assert.match(gate, /enforceRegistration/, "every private student page checks completion");
  assert.match(gate, /REGISTRATION_REQUIRED_PAGES\.has\(page\)/, "the rule covers every student page, not only the dashboard");
  assert.match(gate, /if \(admin\) return;/, "a server-verified administrator is never sent to the student form");
  assert.match(gate, /registrationDecision\(\{ admin, status, body \}\)/, "the server's own answer decides");
});

test("the page layout matches the design spec: dark tokens, two columns, four sections", () => {
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/, "never indexed");
  assert.match(html, /#080808/, "background token");
  assert.match(css, /--cp-surface: #111111/, "surface token");
  assert.match(css, /--cp-orange: #FF8C1A/, "primary orange");
  assert.match(css, /--cp-amber: #FF8C1A/, "secondary orange alias");
  assert.match(css, /grid-template-columns: minmax\(340px, 44%\)/, "desktop two-column split");
  assert.match(css, /@media \(max-width: 959px\)/, "mobile single-column fallback");
  assert.match(html, /Study Smart with Fire Counsel AI\./, "tagline");
  assert.equal((html.match(/<li>/g) || []).length, 5, "five feature bullets");
  assert.equal((html.match(/class="cp-num"/g) || []).length, 4, "four numbered sections");
  assert.ok(existsSync(resolve(root, "assets/images/lady-justice.png")), "Lady Justice artwork exists");
  assert.match(html, /assets\/images\/lady-justice\.png/, "artwork is mounted");
});

test("the form covers every spec field with beside-field error slots and verified Google email", () => {
  for (const id of [
    "cp-full-name", "cp-phone", "cp-preferred-name", "cp-gender", "cp-email-field",
    "cp-institution", "cp-institution-request", "cp-faculty", "cp-department", "cp-programme",
    "cp-level", "cp-session", "cp-matric", "cp-state", "cp-lga", "cp-lga-request",
    "cp-residence", "cp-purpose", "cp-mode", "cp-accuracy", "cp-terms"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `${id} exists`);
  }
  for (const slot of [
    "full_name", "phone_number", "preferred_name", "institution", "faculty", "department",
    "programme", "level", "academic_session", "matric_number", "state_of_origin",
    "local_government_area", "state_of_residence", "learning_purpose", "preferred_learning_mode", "consent"
  ]) {
    assert.ok(html.includes(`data-error-for="${slot}"`), `error slot ${slot}`);
  }
  assert.match(html, /cp-verified-tag/, "email shown as verified, never re-asked");
  for (const value of ["academic_study", "exam_preparation", "legal_research", "all", "reading", "ai_tutoring", "audio", "practice_exams"]) {
    assert.ok(html.includes(`value="${value}"`), `preference option ${value}`);
  }
});

test("saving is server-confirmed, resumable, guarded against double submit, and never fakes completion", () => {
  assert.match(mjs, /fire-counsel-profile-draft-v1/, "local draft key for resume across sessions");
  assert.match(mjs, /if \(submitting\) return;/, "double-submit guard");
  assert.match(mjs, /payload\.terms_accepted = true/, "consent is sent with the save");
  assert.match(mjs, /if \(data\.completed\)/, "success only after the server confirms completion");
  assert.match(mjs, /Save failed, you are not registered yet\./, "failure states never claim completion");
  assert.match(mjs, /location\.assign\(destination\)/, "success continues to the student dashboard or the page the student came from");
  assert.match(mjs, /safeReturnUrl\(new URLSearchParams\(location\.search\)\.get\("next"\) \|\| STUDENT_DASHBOARD_PAGE/, "the return address is allowlisted");
  assert.match(read("registration-gate.mjs"), /STUDENT_DASHBOARD_PAGE = "\.\/student-workspace"/, "the student dashboard is /student-workspace");
  assert.match(mjs, /location\.replace\("\.\/auth\?next=complete-profile"\)/, "signed-out visitors return after Google sign-in");
  assert.match(mjs, /runAutosave/, "partial drafts autosave once the backend confirms them");
  assert.match(mjs, /terms_consent/, "the server's missing-field list is honoured");
  assert.match(mjs, /function profileUnavailable/, "an unavailable service has an explicit state");
  assert.match(mjs, /return profileUnavailable\(profile\)/, "failed reads never open the form");
  assert.doesNotMatch(mjs, /openForm\(null\)/, "there is no unsavable-form fallback");
});

test("client validation mirrors the server rules for phone, session, LGA and institution", () => {
  assert.ok(mjs.includes("234\\d{10}") && mjs.includes("0\\d{10}"), "Nigerian phone formats");
  assert.ok(mjs.includes("\\d{4}\\/\\d{4}"), "session shape YYYY/YYYY");
  assert.match(mjs, /__other__/, "structured LGA list with an explicit request path");
  assert.match(mjs, /institution_id/, "institution must come from the directory");
  assert.match(mjs, /cp-institution-request/, "request-to-add flow for missing institutions");
  assert.match(mjs, /searchInstitutions/, "searchable institution field");
});

test("account and profile entry points link to the complete-profile registration page", () => {
  const auth = read("auth.html");
  const ai = read("ai.html");
  assert.match(auth, /href="\.\/complete-profile"/, "auth page links to complete-profile");
  assert.match(ai, /href="\.\/complete-profile"/, "AI studio links to complete-profile");
  assert.ok(existsSync(resolve(root, "tests/browser/sas-registration.spec.mjs")), "quick card spec still present");
});

test("accounts are cloud-backed: no browser registration step and no mismatch trap", () => {
  assert.doesNotMatch(mjs, /INSTALLATION_MISMATCH"\) return explainInstallationMismatch/, "a legacy mismatch never traps the student");
  assert.doesNotMatch(mjs, /function explainInstallationMismatch/, "the mismatch explanation is gone");
  assert.doesNotMatch(mjs, /askForInstallation|cp-install-save|register this browser/i, "no browser-registration step remains");
  assert.match(mjs, /createCloudProfile\(\)/, "new students get a cloud profile automatically");
  assert.match(mjs, /method: "POST", body: JSON\.stringify\(\{\}\)/, "profile creation sends no browser marker or policy");
  const html = read("complete-profile.html");
  assert.doesNotMatch(html, /cp-install|Register this browser/i, "the register-this-browser panel is removed");
  assert.match(mjs, /el\.setAttribute\("data-code", code\)/, "the code is on the page for assistive tools and tests");
});

test("student profiles are enabled for production, migration 001 is in APPLY, and Terms & Privacy pages are live", () => {
  const envExample = read("backend/.env.example");
  const renderYaml = read("render.yaml");
  const migrateJs = read("backend/scripts/migrate.js");
  const schemaTables = read("backend/src/config/schemaTables.js");
  const redirects = read("_redirects");

  assert.match(envExample, /^STUDENT_PROFILES_ENABLED=true$/m);
  assert.match(renderYaml, /STUDENT_PROFILES_ENABLED[\s\S]{0,40}"true"/);
  assert.match(migrateJs, /"001_student_profiles\.sql"/);
  assert.match(schemaTables, /"student_account_installations"/);

  for (const file of ["terms.html", "privacy.html"]) {
    assert.ok(existsSync(resolve(root, file)), `${file} exists`);
    assert.ok(JSON.parse(read("public-files.json")).files.includes(file), `${file} in public-files.json`);
  }
  assert.match(redirects, /^\/terms\s+\/terms\.html\s+301$/m);
  assert.match(redirects, /^\/privacy\s+\/privacy\.html\s+301$/m);

  for (const file of ["complete-profile.html", "complete-profile-preview.html", "index.html"]) {
    const source = read(file);
    assert.doesNotMatch(source, /href="(?:\.\/index\.html)?#privacy-note"/, `${file} has no retired #privacy-note link`);
    assert.match(source, /href="\.\/terms"/, `${file} links to terms.html`);
    assert.match(source, /href="\.\/privacy"/, `${file} links to privacy.html`);
  }
});
