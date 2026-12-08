// FIRE COUNSEL EXAMINER — packet handoff, page wiring and safety regressions.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  EXAMINER_PACKET_KEY, EXAMINER_URL,
  clearExaminerPacket, normalizeExaminerPacket, readExaminerPacket, saveExaminerPacket
} from "../../examiner-packet.mjs";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");

function fakeStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: key => map.delete(key)
  };
}

const validPaper = {
  id: "msg-1",
  createdAt: 10,
  course: "Contract Law",
  title: "Contract Law — Theory Examination",
  minutes: 120,
  totalMarks: 40,
  instructions: "Answer all questions. Cite Nigerian authorities.",
  questions: [
    { type: "essay", question: "Discuss the doctrine of consideration.", marks: 20, guide: "definition, requirements, exceptions" },
    { type: "mcq", question: "Privity binds?", options: ["A only", "B only", "C only", "D only"], answer: 2, explanation: "Dunlop v Selfridge", marks: 20 }
  ]
};

test("examiner packet: a full paper round-trips through storage", () => {
  const storage = fakeStorage();
  const saved = saveExaminerPacket(validPaper, storage);
  assert.ok(saved);
  const loaded = readExaminerPacket(storage);
  assert.equal(loaded.title, validPaper.title);
  assert.equal(loaded.course, "Contract Law");
  assert.equal(loaded.minutes, 120);
  assert.equal(loaded.totalMarks, 40);
  assert.equal(loaded.questions.length, 2);
  assert.equal(loaded.questions[1].type, "mcq");
  assert.equal(loaded.questions[1].answer, 2);
  clearExaminerPacket(storage);
  assert.equal(readExaminerPacket(storage), null);
});

test("examiner packet: malformed or partial data never opens an exam", () => {
  const storage = fakeStorage();
  assert.equal(normalizeExaminerPacket(null), null);
  assert.equal(normalizeExaminerPacket({ title: "No questions" }), null);
  assert.equal(normalizeExaminerPacket({ questions: [{ marks: 5 }] }), null);
  assert.equal(saveExaminerPacket({ questions: [] }, storage), null);
  assert.equal(readExaminerPacket(storage), null);
  storage.setItem(EXAMINER_PACKET_KEY, "{not json");
  assert.equal(readExaminerPacket(storage), null);
});

test("examiner packet: values are clamped and cleaned", () => {
  const packet = normalizeExaminerPacket({
    title: `  ${"T".repeat(400)}  `,
    minutes: 99999,
    instructions: "   ",
    questions: [
      { question: "Q1", marks: -4 },
      { question: "", marks: 10 },
      { type: "mcq", question: "Q2", options: ["a", "b"], answer: 7 }
    ]
  });
  assert.equal(packet.title.length, 160);
  assert.equal(packet.minutes, 180);
  assert.equal(packet.instructions, "Answer all questions.");
  assert.equal(packet.questions.length, 2);
  assert.equal(packet.questions[0].marks, 1, "marks are clamped into range");
  assert.equal(packet.questions[1].answer ?? null, null, "out-of-range answer key is dropped");
  assert.equal(packet.totalMarks, 11, "marks are summed when not supplied");
});

test("examiner page: wired for voice, auth, branding and safe same-origin marking", () => {
  const html = read("examiner.html");
  const source = read("examiner.mjs");
  assert.match(html, /type="module" src="\.\/examiner\.mjs"/);
  assert.match(html, /type="module" src="\.\/auth-gate\.mjs"/);
  assert.match(html, /auth\.html\?next=examiner\.html/);
  assert.match(html, /fire-counsel-flame\.png/);
  assert.match(html, /fc-brand-lockup/);
  // Voice engines: the free device voice plus the opt-in on-device Kokoro.
  assert.match(read("examiner-voice.mjs"), /speechSynthesis/);
  assert.match(read("examiner-voice.mjs"), /kokoro-js/);
  // Marking only through this site's own AI API — keys stay on the server.
  assert.match(source, /\/api\/v1\/ai\/messages/);
  assert.doesNotMatch(source, /generativelanguage|openrouter\.ai\/api|localhost|AIza[0-9A-Za-z_-]{20}|sk-/i);
  assert.match(source, /task:\s*"marker"/, "scripts are marked with the marker task");
});

test("Fire Counsel AI hands the paper to the Examiner", () => {
  const studio = read("ai-studio.mjs");
  assert.match(studio, /data-open-examiner=/, "the mock exam card offers Open Examiner");
  assert.match(studio, /saveExaminerPacket\(/, "the full quiz is serialised into the packet");
  assert.match(studio, /EXAMINER_URL/, "and opens examiner.html");
  assert.equal(EXAMINER_URL, "./examiner.html");
});

test("auth routes accept the Examiner as a sign-in destination", () => {
  assert.match(read("auth-gate.mjs"), /examiner\.html/);
  assert.match(read("auth-page.mjs"), /"examiner\.html"/);
});
