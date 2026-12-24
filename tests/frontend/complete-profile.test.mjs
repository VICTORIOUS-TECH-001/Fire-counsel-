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

test("Google sign-in routes incomplete and missing profiles to /complete-profile", () => {
  const authPage = read("auth-page.mjs");
  assert.match(authPage, /allowedNextFiles = new Set\(\[[^\]]*"complete-profile\.html"/, "the next= parameter may target the page");
  assert.match(authPage, /registration\?\.completed === false && !wantsExaminer/, "completed Google sign-in alone is not registration");
  assert.match(authPage, /PROFILE_NOT_CREATED[\s\S]{0,400}complete-profile\.html/, "a missing profile continues at the page");
  const gate = read("auth-gate.mjs");
  assert.match(gate, /redirectIncompleteProfile/, "the dashboard checks completion");
  assert.match(gate, /access === "unlocked" && page === "study\.html"/, "only the study dashboard redirects");
  assert.match(gate, /if \(!response\.ok\) return;/, "an unreachable profile API never blocks the dashboard");
});

test("the page layout matches the design spec: dark tokens, two columns, four sections", () => {
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/, "never indexed");
  assert.match(html, /#080808/, "background token");
  assert.match(css, /--cp-surface: #111111/, "surface token");
  assert.match(css, /--cp-orange: #ff7900/, "primary orange");
  assert.match(css, /--cp-amber: #f59e0b/, "secondary amber");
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
  assert.match(mjs, /Save failed — you are not registered yet\./, "failure states never claim completion");
  assert.match(mjs, /location\.assign\("\.\/study\.html#dashboard"\)/, "success continues to the dashboard");
  assert.match(mjs, /location\.replace\("\.\/auth\.html\?next=complete-profile\.html"\)/, "signed-out visitors return after Google sign-in");
  assert.match(mjs, /runAutosave/, "partial drafts autosave once the backend confirms them");
  assert.match(mjs, /terms_consent/, "the server's missing-field list is honoured");
});

test("client validation mirrors the server rules for phone, session, LGA and institution", () => {
  assert.ok(mjs.includes("234\\d{10}") && mjs.includes("0\\d{10}"), "Nigerian phone formats");
  assert.ok(mjs.includes("\\d{4}\\/\\d{4}"), "session shape YYYY/YYYY");
  assert.match(mjs, /__other__/, "structured LGA list with an explicit request path");
  assert.match(mjs, /institution_id/, "institution must come from the directory");
  assert.match(mjs, /cp-institution-request/, "request-to-add flow for missing institutions");
  assert.match(mjs, /searchInstitutions/, "searchable institution field");
});

test("the dashboard offers the full registration form alongside the quick card", () => {
  const study = read("study.html");
  assert.match(study, /href="\.\/complete-profile\.html"/, "link to the completion page");
  assert.ok(existsSync(resolve(root, "tests/browser/sas-registration.spec.mjs")), "quick card spec still present");
});
