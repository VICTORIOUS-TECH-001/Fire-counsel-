// Synchronized examination schedule. Every rule is derived from the host's
// start time stored on the server, so a restart, cold start or phone clock
// cannot change the official deadlines.
//
// Minute 0–100: answer writing (editor open, autosave allowed).
// Minute 100–120: upload only (the writing editor is locked).
// Minute 120: session closed; new submissions and uploads are rejected.

export const WRITING_MINUTES = 100;
export const UPLOAD_MINUTES = 20;
export const TOTAL_MINUTES = WRITING_MINUTES + UPLOAD_MINUTES;

const MINUTE_MS = 60_000;

function toMs(value) {
  if (value == null || value === "") return null;
  const ms = typeof value === "number" ? value : value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** The three deadlines for a session the host started at `startedAt`. */
export function scheduleFor(startedAt) {
  const start = toMs(startedAt);
  if (start == null) return null;
  return {
    startedAt: new Date(start).toISOString(),
    writingEndsAt: new Date(start + WRITING_MINUTES * MINUTE_MS).toISOString(),
    closesAt: new Date(start + TOTAL_MINUTES * MINUTE_MS).toISOString()
  };
}

/**
 * The phase at server time `now`. `not_started` before the host starts;
 * `writing`, `upload`, or `closed` afterwards. Remaining time is for display only.
 */
export function examPhase({ startedAt, now = new Date() } = {}) {
  const start = toMs(startedAt);
  const current = toMs(now);
  if (start == null || current == null) return { phase: "not_started", writable: false, uploadable: false, submittable: false, remainingMs: null, phaseRemainingMs: null, schedule: null };
  const schedule = scheduleFor(start);
  const writingEnd = start + WRITING_MINUTES * MINUTE_MS;
  const closeAt = start + TOTAL_MINUTES * MINUTE_MS;
  if (current < start) return { phase: "not_started", writable: false, uploadable: false, submittable: false, remainingMs: null, phaseRemainingMs: null, schedule };
  if (current < writingEnd) {
    return { phase: "writing", writable: true, uploadable: false, submittable: true, remainingMs: closeAt - current, phaseRemainingMs: writingEnd - current, schedule };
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
