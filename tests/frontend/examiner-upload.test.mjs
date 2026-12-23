// FIRE COUNSEL Ai EXAMINER — camera/upload page wiring regressions.
// The behaviour itself is covered end-to-end by tests/browser/examiner-hall.spec.mjs
// against the real API; these checks pin the client/server agreement so a
// refactor cannot silently re-lock uploads during writing or drop the
// camera-photo normalisation again.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

test("the Examiner page accepts handwritten pages throughout a synchronized exam", () => {
  const source = read("examiner.mjs");
  assert.match(source, /return \{ phase: "writing", writable: true, uploadable: true/m,
    "uploads stay enabled while writing is open");
  assert.match(source, /if \(now >= writingEndsAt \|\| writingRefused\) return \{ phase: "upload", writable: false, uploadable: true/m);
  assert.match(source, /input\.disabled = !hall\.uploadable/);
  assert.doesNotMatch(source, /can be added after writing time ends/, "page copy must not hide the camera until writing ends");
});

test("the server phase rules accept uploads during writing and refuse them once closed", () => {
  const phases = read("backend/src/services/intelligence/examPhases.js");
  assert.match(phases, /phase: "writing", writable: true, uploadable: true/);
  assert.match(phases, /phase: "closed", writable: false, uploadable: false/);
  const route = read("backend/src/routes/exams.js");
  assert.match(route, /"image\/heic"/, "HEIC camera photos are storable as a fallback");
  assert.doesNotMatch(route, /Uploads open at minute/, "the route must not re-impose a late upload window");
});

test("camera photos are normalised to upright bounded JPEGs before upload", () => {
  const source = read("examiner.mjs");
  assert.match(source, /createImageBitmap\(file, \{ imageOrientation: "from-image" \}\)/,
    "EXIF rotation is baked in so pages are never marked sideways");
  assert.match(source, /CONVERTED_MAX_EDGE = 2048/);
  assert.match(source, /addFiles\(event\.target\.files, \{ fromCamera: true \}\)/,
    "the camera input takes the conversion path");
  assert.match(source, /function resolvedFileType\(file\)/,
    "unlabelled camera files fall back to their extension");
});

test("the upload and camera inputs offer the formats phones actually produce", () => {
  const html = read("examiner.html");
  assert.match(html, /id="ex-upload-input"[^>]*accept="[^"]*image\/heic[^"]*"/,
    "iPhone HEIC photos are selectable in the file picker");
  assert.match(html, /id="ex-camera-input" type="file" accept="image\/\*" capture="environment"/);
});
