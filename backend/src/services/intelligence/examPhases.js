// Synchronized examination schedule. Every rule is derived from the host's
// start time stored on the server, so a restart, cold start or phone clock
// cannot change the official deadlines.
//
// The default paper is 120 minutes: 100 for writing, then 20 more minutes
// before the examination closes. Typed answers lock at minute 100, but
// handwritten pages (camera photos and PDFs) can be added at any time from
// the start until the examination closes — a candidate who writes on paper
// snaps each page as they finish it instead of facing every photo in the
// final minutes.
// A paper made from a chat can carry its own total time; the same five-to-one
// split then applies, so the writing lock and the upload window always add up
// to the time the student chose. The host's one start time still drives every
// participant, so an invitation cannot give a friend a different clock.

export const WRITING_MINUTES = 100;
export const UPLOAD_MINUTES = 20;
export const TOTAL_MINUTES = WRITING_MINUTES + UPLOAD_MINUTES;
const MIN_TOTAL_MINUTES = 2;
const MAX_TOTAL_MINUTES = 1080;

/** Split a total into writing + upload minutes, keeping at least one of each. */
export function splitExamMinutes(totalMinutes = TOTAL_MINUTES) {
  const asked = Number(totalMinutes);
  const total = Number.isFinite(asked) ? Math.min(MAX_TOTAL_MINUTES, Math.max(MIN_TOTAL_MINUTES, Math.round(asked))) : TOTAL_MINUTES;
  const writing = Math.min(total - 1, Math.max(1, Math.round(total * WRITING_MINUTES / TOTAL_MINUTES)));
  return { total, writing, upload: total - writing };
}

const MINUTE_MS = 60_000;

function toMs(value) {
  if (value == null || value === "") return null;
  const ms = typeof value === "number" ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** The three deadlines for a session the host started at `startedAt`. */
export function scheduleFor(startedAt, totalMinutes = TOTAL_MINUTES) {
  const start = toMs(startedAt);
  if (start == null) return null;
  const { total, writing } = splitExamMinutes(totalMinutes);
  return {
    startedAt: new Date(start).toISOString(),
    writingEndsAt: new Date(start + writing * MINUTE_MS).toISOString(),
    closesAt: new Date(start + total * MINUTE_MS).toISOString(),
    totalMinutes: total,
    writingMinutes: writing
  };
}

/**
 * The phase at server time `now`. `not_started` before the host starts;
 * `writing`, `upload`, or `closed` afterwards. Remaining time is for display only.
 */
export function examPhase({ startedAt, now = new Date(), totalMinutes = TOTAL_MINUTES } = {}) {
  const start = toMs(startedAt);
  const current = toMs(now);
  if (start == null || current == null) return { phase: "not_started", writable: false, uploadable: false, submittable: false, remainingMs: null, phaseRemainingMs: null, schedule: null };
  const schedule = scheduleFor(start, totalMinutes);
  const writingEnd = start + schedule.writingMinutes * MINUTE_MS;
  const closeAt = start + schedule.totalMinutes * MINUTE_MS;
  if (current < start) return { phase: "not_started", writable: false, uploadable: false, submittable: false, remainingMs: null, phaseRemainingMs: null, schedule };
  if (current < writingEnd) {
    return { phase: "writing", writable: true, uploadable: true, submittable: true, remainingMs: closeAt - current, phaseRemainingMs: writingEnd - current, schedule };
  }
  if (current < closeAt) {
    return { phase: "upload", writable: false, uploadable: true, submittable: true, remainingMs: closeAt - current, phaseRemainingMs: closeAt - current, schedule };
  }
  return { phase: "closed", writable: false, uploadable: false, submittable: false, remainingMs: 0, phaseRemainingMs: 0, schedule };
}

/** Answers saved after the writing deadline are refused, even if the request started earlier. */
export function acceptsWrite(phaseInfo, at = null) {
  if (!phaseInfo?.schedule) return false;
  const when = toMs(at ?? new Date());
  return when != null && when >= toMs(phaseInfo.schedule.startedAt) && when < toMs(phaseInfo.schedule.writingEndsAt);
}
