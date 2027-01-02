// Shared sign-in screen for private Fire Counsel pages. This is a UI
// gate, not the security boundary: API tokens and direct Firebase writes are
// independently checked on the server.
import {
  REGISTRATION_REQUIRED_PAGES, leavesForRegistration, registrationDecision, registrationUrl
} from "./registration-gate.mjs";

export const AUTH_GATE_SESSION_KEY = "fire-counsel-auth-gate-v2";

/** A known unsupported session never unlocks, even with a past offline marker. */
export function resolveGateAccess({ user, googleSession = false, authReady, hadSession, allowOffline = true }) {
  if (user) return googleSession ? "unlocked" : "locked";
  if (authReady) return "locked";
  return allowOffline && hadSession ? "offline-unlocked" : "locked";
}

const AUTH_IMPORT_TIMEOUT_MS = 8_000;

// Registration completion is decided by the server. A signed-in student whose
// registration is unfinished is sent to /complete-profile from every private
// student page, and comes back to the page they asked for once it is saved. An
// unreachable, unconfigured or disabled profile API cannot answer, and never
// traps a student on a form that could not be saved.
async function enforceRegistration(authClient, user, returnTo) {
  let admin = false;
  try { admin = await authClient.hasAdminClaim(user); } catch { admin = false; }
  if (admin) return; // a server-verified administrator is never sent to the student form.
  let status = 0;
  let body = null;
  try {
    const response = await authClient.apiRequest("/api/v1/profile");
    status = response.status;
    body = await response.json().catch(() => ({}));
  } catch { /* offline or no profile service: the page stays available */ }
  if (!leavesForRegistration(registrationDecision({ admin, status, body }))) return;
  location.replace(registrationUrl(returnTo, location.href).href);
}

const MESSAGES = {
  locked: "This page is private. Sign in to your FIRE COUNSEL Ai account (Google or email and password) to open it, there is no preview without an account.",
  offlineLocked: "Sign-in is unavailable and this browser has not unlocked the app before. Connect and sign in once; after that offline features work locally.",
  offlineUnlocked: "Offline mode, previously loaded features remain available. Sign-in-only features wait for the connection."
};

// Private pages: the gate unlocks only for a verified Google or password sign-in.
export const GATED_PAGES = new Set([
  "ai.html", "examiner.html", "library.html",
  "exam-results.html", "sas.html", "admin.html", "smas.html"
]);

function boot() {
  const body = document.body;
  const gate = document.querySelector("#auth-gate");
  const message = document.querySelector("#auth-gate-message");
  const status = document.querySelector("#auth-gate-status");
  const signin = document.querySelector("#auth-gate-signin");
  if (!gate || !message || !status || !signin) return;

  // Static hosts may canonicalize /ai.html to /ai, so sign-in always returns
  // to the file name the page is published as. The Results Centre is published
  // at /exam-results/<attempt id> and /exam-results/dashboard while the file
  // that answers is exam-results.html (see _redirects), so the name of the page
  // can be an earlier segment. Every private page carries this gate; anything
  // unknown falls back to the AI studio.
  const segments = location.pathname.split("/").filter(Boolean).map(part => part.replace(/\.html$/, ""));
  const named = segments.find(part => GATED_PAGES.has(`${part}.html`));
  const page = named ? `${named}.html` : "ai.html";
  const lastSegment = segments.at(-1) || "";
  let returnPage = page;
  // An invitation, an open examination or a saved result survives both the
  // sign-in detour and the registration detour: only reviewed, well-formed
  // parameters are carried, never an arbitrary query string.
  const query = new URLSearchParams(location.search);
  if (page === "examiner.html") {
    const invite = query.get("invite");
    const messageId = query.get("message_id");
    const examId = query.get("exam_id");
    const from = query.get("from");
    const fromSuffix = from === "student" ? "&from=student" : "";
    if (invite && /^[A-Za-z0-9_-]{40,48}$/.test(invite)) returnPage += `?invite=${encodeURIComponent(invite)}${fromSuffix}`;
    else if (messageId && /^\d{1,18}$/.test(messageId)) returnPage += `?message_id=${encodeURIComponent(messageId)}${fromSuffix}`;
    else if (examId && /^[0-9a-f-]{36}$/i.test(examId)) returnPage += `?exam_id=${encodeURIComponent(examId)}${fromSuffix}`;
    else if (from === "student") returnPage += `?from=student`;
  } else if (page === "exam-results.html") {
    // The attempt may be in the query or, on /exam-results/<id>, in the path.
    const inPath = segments.length > 1 ? lastSegment : "";
    const attempt = query.get("attempt") || (inPath === "dashboard" ? "" : inPath);
    const view = query.get("view") || (inPath === "dashboard" ? "list" : "");
    if (attempt && /^[0-9a-f-]{36}$/i.test(attempt)) returnPage += `?attempt=${encodeURIComponent(attempt)}`;
    else if (view && /^[a-z]{1,20}$/.test(view)) returnPage += `?view=${encodeURIComponent(view)}`;
  }
  signin.href = `./auth?next=${encodeURIComponent(returnPage.replace(/\.html(?=\?|$)/, ""))}`;
  let revision = 0;

  function apply(state) {
    body.dataset.authGate = state === "offline-unlocked" ? "unlocked" : state;
    if (state === "locked") {
      message.textContent = navigator.onLine === false ? MESSAGES.offlineLocked : MESSAGES.locked;
    } else if (state === "offline-unlocked") {
      const detail = document.getElementById("connection-detail");
      if (detail) detail.textContent = MESSAGES.offlineUnlocked;
    }
    status.textContent = "";
    if (state === "pending") {
      status.append("Checking your ");
      const strong = document.createElement("strong");
      strong.textContent = "sign-in\u2026";
      status.append(strong);
    }
  }

  function remember(user) {
    try { localStorage.setItem(AUTH_GATE_SESSION_KEY, user.uid); } catch { /* private mode: lock again next visit */ }
  }
  function forget() {
    try { localStorage.removeItem(AUTH_GATE_SESSION_KEY); } catch { /* ignore */ }
  }
  function hadSession(user = null) {
    try {
      const uid = localStorage.getItem(AUTH_GATE_SESSION_KEY);
      return Boolean(uid && (!user || uid === user.uid));
    } catch { return false; }
  }
  function unavailable(user = null) {
    apply(resolveGateAccess({ user: null, authReady: false, hadSession: hadSession(user) }));
  }

  (async () => {
    let timer;
    try {
      const authClient = await Promise.race([
        import("./firebase/auth-client.mjs"),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Sign-in module timed out")), AUTH_IMPORT_TIMEOUT_MS);
        })
      ]);
      clearTimeout(timer);
      authClient.getRedirectResult(authClient.firebaseAuth).catch(() => {});
      authClient.onIdTokenChanged(authClient.firebaseAuth, async user => {
        const current = ++revision;
        if (!user) {
          forget();
          apply("locked");
          return;
        }
        apply("pending");
        try {
          const checkSession = authClient.hasAccountSession ?? authClient.hasGoogleSession;
          const googleSession = await checkSession(user);
          if (current !== revision) return; // A late token cannot undo sign-out.
          if (googleSession) remember(user); else forget();
          const access = resolveGateAccess({ user, googleSession, authReady: true, hadSession: false });
          apply(access);
          // Every private student page checks the registration, and nothing
          // on the page keeps an unfinished student out of it.
          if (access === "unlocked" && REGISTRATION_REQUIRED_PAGES.has(page)) void enforceRegistration(authClient, user, returnPage);
        } catch {
          if (current === revision) unavailable(user);
        }
      }, () => { revision++; unavailable(); });
    } catch {
      clearTimeout(timer);
      unavailable();
    }
  })();
}

if (typeof document !== "undefined" && document.querySelector("#auth-gate")) boot();
