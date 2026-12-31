// Examiner home rebuild: the student create-exam landing matches the design
// (hero globe, source cards, Quick setup, shortcuts, history, bottom bar)
// and stays wired to the hall logic, extraction, marking scheme and invites.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

test("examiner home: screenshot sections, ids and bottom bar are present", () => {
  const html = read("examiner.html");
  for (const needle of [
    'id="ex-home-start"',
    "Create your exam with",
    'data-ex-source-mode="upload"',
    'data-ex-source-mode="past"',
    'data-ex-source-mode="hybrid"',
    'id="ex-home-quick-form"',
    'id="ex-home-course"',
    'id="ex-home-topic"',
    'id="ex-home-type"',
    'id="ex-home-duration"',
    'id="ex-home-count"',
    'id="ex-home-card-scheme"',
    'id="ex-home-scheme-panel"',
    'id="ex-create-marking-scheme"',
    'id="ex-create-source-text"',
    'id="ex-home-bell"',
    'id="ex-home-bell-badge"',
    'id="ex-home-invitations"',
    'class="ex-home-bottom"',
    "Dashboard",
    'id="ex-saved-exams-section"',
    'id="ex-saved-exams-list"',
    'id="ex-open-create"',
    'id="ex-create-form"'
  ]) {
    assert.ok(html.includes(needle), `examiner.html contains ${needle}`);
  }
  // The hero globe artwork ships as a public asset and is styled in.
  const css = read("examiner-home.css");
  assert.match(css, /examiner-globe\.jpg/);
  assert.ok(read("public-files.json").includes("examiner-globe.jpg"));
  assert.ok(read("sw.js").includes("examiner-globe.jpg"));
});

test("examiner home: uploads, scheme, quick setup and invites call the APIs", () => {
  const home = read("examiner-home.mjs");
  for (const needle of [
    "/api/v1/exams/extract-source",
    "/api/v1/exams/invitations/mine",
    "/api/v1/exams/invitations/accept-by-id",
    "/api/v1/exams/push/public-key",
    "/api/v1/exams/push/subscriptions",
    "Notification.requestPermission",
    "#ex-create-source-text",
    "#ex-create-marking-scheme",
    "requestSubmit"
  ]) {
    assert.ok(home.includes(needle), `examiner-home.mjs contains ${needle}`);
  }
  // The hall payload carries the extracted material and scheme to the AI.
  const hall = read("examiner.mjs");
  for (const needle of ["sourceText", "markingScheme", "sourceMode"]) {
    assert.ok(hall.includes(needle), `examiner.mjs sends ${needle}`);
  }
  assert.match(hall, /ex-history-score/);
});

test("examiner home: PyMuPDF extractor and push plumbing exist server-side", () => {
  const python = read("backend/python/exam_extract.py");
  assert.match(python, /pymupdf/);
  assert.match(python, /pytesseract/);
  assert.ok(read("backend/python/requirements.txt").includes("PyMuPDF"));
  const service = read("backend/src/services/exams/sourceExtract.js");
  assert.match(service, /readPdfText/);
  assert.match(service, /OCR_SPACE_API_KEY/);
  const push = read("backend/src/services/exams/pushNotify.js");
  assert.match(push, /sendNotification/);
  assert.ok(read("backend/migrations/032_exam_push_subscriptions.sql").includes("exam_push_subscriptions"));
  assert.ok(read("sw.js").includes('"push"') || read("sw.js").includes("addEventListener(\"push\""));
});
