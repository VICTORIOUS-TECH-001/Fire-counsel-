// The registration gate. Google sign-in is not registration: a student whose
// registration is unfinished is sent to /complete-profile before any private
// student page opens. This module holds the rules only — no DOM, no fetch — so
// the decision can be tested on its own and shared by the sign-in page
// (auth-page.mjs) and the private-page gate (auth-gate.mjs). The student
// dashboard at /student-workspace applies the same rule in its own app shell.
//
// The server decides. A browser can never claim that a registration is complete
// and can never keep an unfinished one open; it only reads the answer of
// GET /api/v1/profile.

/** The one page an unfinished student is sent to. */
export const REGISTRATION_PAGE = "./complete-profile";

/** Where a registered student lands after completing the form. */
export const STUDENT_DASHBOARD_PAGE = "./student-workspace";

/**
 * Private student pages that stay closed until the registration is complete.
 * Administration pages (admin.html, sas.html) are deliberately absent: an
 * administrator is not a student and must never be locked out of their own
 * studio by the student registration form. The student dashboard is a separate
 * app at /student-workspace and applies this rule itself.
 */
export const REGISTRATION_REQUIRED_PAGES = new Set([
  "ai.html", "library.html", "examiner.html", "exam-results.html",
  "ai", "library", "examiner", "exam-results"
]);

// The pages a `next=` return address may point at. Anything else falls back to
// the student dashboard, so the registration page can never be turned into an
// open redirect.
const RETURN_FILES = new Set([
  "student-workspace", "social.html", "ai.html", "examiner.html",
  "exam-results.html", "library.html", "sas.html", "index.html",
  "social", "ai", "examiner", "exam-results", "library", "sas", "index"
]);

/**
 * What a signed-in student's page must do, given the profile service's answer.
 *
 * `redirect` — the registration is unfinished: go to /complete-profile.
 * `mismatch` — this account is registered to another browser installation. The
 *              registration page explains the administrator reset; a private
 *              page may not stay open.
 * `allow`    — nothing may be decided here, or nothing is missing.
 *
 * An unreachable, unconfigured or disabled profile service answers neither, so
 * a broken or API-less copy of the site never traps its students on a form that
 * cannot be saved. On a deployment with the profile service (the site and its
 * same-origin /api) every unfinished registration is redirected.
 */
export function registrationDecision({ admin = false, status = 0, body = null } = {}) {
  if (admin) return "allow"; // a server-verified administrator is never a student here.
  const answer = body && typeof body === "object" ? body : {};
  if (status === 200) {
    const registration = answer.data?.registration;
    // An API without the registration block cannot say anything about it.
    if (!registration || typeof registration !== "object") return "allow";
    return registration.completed === true ? "allow" : "redirect";
  }
  if (status === 404 && answer.code === "PROFILE_NOT_CREATED") return "redirect";
  if (status === 403 && answer.code === "INSTALLATION_MISMATCH") return "mismatch";
  return "allow";
}

/** True when the page must leave for the registration form. */
export function leavesForRegistration(decision) {
  return decision === "redirect" || decision === "mismatch";
}

/**
 * A safe same-origin return address: one of the known page files, with its
 * query and fragment kept. Anything else becomes the student dashboard.
 */
export function safeReturnUrl(value, base) {
  const fallback = new URL(STUDENT_DASHBOARD_PAGE, base);
  if (!value || typeof value !== "string") return fallback;
  try {
    const url = new URL(value, base);
    if (url.origin !== new URL(base).origin) return fallback;
    const parts = url.pathname.split("/").filter(Boolean);
    const file = parts.at(-1) || "";
    // /student-workspace is the unified student dashboard, published without a
    // file extension; every other destination is one of the known page files.
    if (!RETURN_FILES.has(file)) return fallback;
    return url;
  } catch { return fallback; }
}

/** The registration address that remembers where the student was going. */
export function registrationUrl(next, base) {
  // Resolve against the site root, not the current directory: a gated page may
  // live at /exam-results/<id>, where "./complete-profile" would land on
  // /exam-results/complete-profile instead of the registration form.
  const url = new URL(REGISTRATION_PAGE.replace(/^\.\//, "/"), base);
  if (next) {
    const target = safeReturnUrl(next, base);
    url.searchParams.set("next", `${target.pathname.split("/").filter(Boolean).at(-1)}${target.search}${target.hash}`);
  }
  return url;
}
