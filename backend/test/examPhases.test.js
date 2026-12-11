import test from "node:test";
import assert from "node:assert/strict";
import { examPhase, scheduleFor, acceptsWrite, WRITING_MINUTES, TOTAL_MINUTES } from "../src/services/intelligence/examPhases.js";

const START = "2026-12-11T10:00:00.000Z";
const at = (minutes) => new Date(Date.parse(START) + minutes * 60_000);

test("the spec's 100 + 20 minute schedule", () => {
  assert.equal(WRITING_MINUTES, 100);
  assert.equal(TOTAL_MINUTES, 120);
  const schedule = scheduleFor(START);
  assert.equal(schedule.writingEndsAt, "2026-12-11T11:40:00.000Z");
  assert.equal(schedule.closesAt, "2026-12-11T12:00:00.000Z");
});

test("phases change exactly at minute 0, 100 and 120", () => {
  assert.equal(examPhase({ startedAt: START, now: at(-1) }).phase, "not_started");
  assert.equal(examPhase({ startedAt: START, now: at(0) }).phase, "writing");
  assert.equal(examPhase({ startedAt: START, now: at(99.99) }).phase, "writing");
  assert.equal(examPhase({ startedAt: START, now: at(100) }).phase, "upload");
  assert.equal(examPhase({ startedAt: START, now: at(119.99) }).phase, "upload");
  assert.equal(examPhase({ startedAt: START, now: at(120) }).phase, "closed");
});

test("only the writing phase accepts answers; uploads wait for minute 100", () => {
  const writing = examPhase({ startedAt: START, now: at(50) });
  assert.deepEqual([writing.writable, writing.uploadable, writing.submittable], [true, false, true]);
  const upload = examPhase({ startedAt: START, now: at(110) });
  assert.deepEqual([upload.writable, upload.uploadable, upload.submittable], [false, true, true]);
  const closed = examPhase({ startedAt: START, now: at(121) });
  assert.deepEqual([closed.writable, closed.uploadable, closed.submittable], [false, false, false]);
});

test("remaining time is computed from server timestamps, so a reload recalculates it", () => {
  const info = examPhase({ startedAt: START, now: at(30) });
  assert.equal(info.phaseRemainingMs, 70 * 60_000);
  assert.equal(info.remainingMs, 90 * 60_000);
  assert.equal(examPhase({ startedAt: START, now: at(30) }).remainingMs, info.remainingMs);
});

test("a write request arriving after the writing deadline is refused", () => {
  const info = examPhase({ startedAt: START, now: at(50) });
  assert.equal(acceptsWrite(info, at(99)), true);
  assert.equal(acceptsWrite(info, at(100)), false);
  assert.equal(acceptsWrite(examPhase({ startedAt: null, now: at(10) }), at(10)), false);
});

test("no start time means the exam has not started", () => {
  const info = examPhase({ startedAt: null, now: at(10) });
  assert.equal(info.phase, "not_started");
  assert.equal(info.submittable, false);
});
