// Shared sign-in screen for the study workspace and AI studio. This is a UI
// gate, not the security boundary: API tokens and direct Firebase writes are
// independently checked on the server. A browser that signed in with Google
// before may still open its local study tools when Firebase cannot be reached.
import {
  REGISTRATION_REQUIRED_PAGES, leavesForRegistration, registrationDecision, registrationUrl
} from "./registration-gate.mjs";

export const AUTH_GATE_SESSION_KEY = "fire-counsel-auth-gate-v2";

/** A known non-Google session never unlocks, even with a past offline marker. */
export function resolveGateAccess({ user, googleSession = false, authReady, hadSession, allowOffline = true }) {
  if (user) return googleSession ? "unlocked" : "locked";
  if (authReady) return "locked";
  return allowOffline && hadSession ? "offline-unlocked" : "locked";
}

const AUTH_IMPORT_TIMEOUT_MS = 8_000;

// The Student Workspace is served from a separate origin (a Cloudflare Worker)
// from the main Fire Counsel site, so its Firebase sign-in state is not shared.
// When a student who is already signed into Google on the main site opens the
// workspace, finish their sign-in here silently (prompt=none) instead of
// showing the login wall. Same Google account + same Firebase project => same
// UID => same Neon student data, with no backend or Firestore rule changes.
const STUDENT_WORKSPACE_HOSTS = new Set(["student.fire-counsel-student-workspace.workers.dev"]);
const STUDENT_SSO_FLAG = "fc-student-silent-sso";
function isStudentWorkspace() {
  return STUDENT_WORKSPACE_HOSTS.has(location.host);
}
function studentSsoAttempted() {
  try { return sessionStorage.getItem(STUDENT_SSO_FLAG) === "1"; } catch { return false; }
}
function markStudentSsoAttempted() {
  try { sessionStorage.setItem(STUDENT_SSO_FLAG, "1"); } catch { /* ignore */ }
}
function clearStudentSsoAttempt() {
  try { sessionStorage.removeItem(STUDENT_SSO_FLAG); } catch { /* ignore */ }
}

// Registration completion is decided by the server. A signed-in Google student whose
// registration is unfinished is sent to /complete-profile from every private
// student page — not only the dashboard, and never while they stay unfinished.
// An unreachable, unconfigured or disabled profile API cannot answer, and never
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
  locked: "This page is private. Sign in with your FIRE COUNSEL Ai Google account to open it — there is no preview without an account.",
  offlineLocked: "Sign-in is unavailable and this browser has not unlocked the app with Google before. Connect and sign in once; after that your local tools work offline.",
  offlineUnlocked: "Offline mode — your local study tools are available. Sign-in-only features wait for the connection."
};

// Private pages: the gate unlocks only for a verified Google sign-in.
// Expertise order is irrelevant; the basename decides where sign-in returns.
export const GATED_PAGES = new Set([
  "study.html", "ai.html", "examiner.html", "library.html",
  "exam-results.html", "sas.html", "admin.html", "student-dashboard.html"
]);

function boot() {
  const body = document.body;
  const gate = document.querySelector("#auth-gate");
  const message = document.querySelector("#auth-gate-message");
  const status = document.querySelector("#auth-gate-status");
  const signin = document.querySelector("#auth-gate-signin");
  if (!gate || !message || !status || !signin) return;

  // Static hosts may canonicalize /ai.html to /ai (and /study.html to /study),
  // so sign-in always returns to the file name the page is published as. The
  // Results Centre is published at /exam-results/<attempt id> and
  // /exam-results/dashboard while the file that answers is exam-results.html
  // (see _redirects), so the name of the page can be an earlier segment.
  // Every private page carries this gate; anything unknown falls back to study.
  const segments = location.pathname.split("/").filter(Boolean).map(part => part.replace(/\.html$/, ""));
  const named = segments.find(part => GATED_PAGES.has(`${part}.html`));
  const page = named ? `${named}.html` : "study.html";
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
    if (invite && /^[A-Za-z0-9_-]{40,48}$/.test(invite)) returnPage += `?invite=${encodeURIComponent(invite)}`;
    else if (messageId && /^\d{1,18}$/.test(messageId)) returnPage += `?message_id=${encodeURIComponent(messageId)}`;
    else if (examId && /^[0-9a-f-]{36}$/i.test(examId)) returnPage += `?exam_id=${encodeURIComponent(examId)}`;
  } else if (page === "exam-results.html") {
    // The attempt may be in the query or, on /exam-results/<id>, in the path.
    const inPath = segments.length > 1 ? lastSegment : "";
    const attempt = query.get("attempt") || (inPath === "dashboard" ? "" : inPath);
    const view = query.get("view") || (inPath === "dashboard" ? "list" : "");
    if (attempt && /^[0-9a-f-]{36}$/i.test(attempt)) returnPage += `?attempt=${encodeURIComponent(attempt)}`;
    else if (view && /^[a-z]{1,20}$/.test(view)) returnPage += `?view=${encodeURIComponent(view)}`;
  } else if (page === "study.html" && location.hash.slice(1) && /^[a-z-]{1,20}$/.test(location.hash.slice(1))) {
    returnPage += `#${location.hash.slice(1)}`;
  }
  signin.href = `./auth.html?next=${encodeURIComponent(returnPage)}`;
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
      // Fixed copy built from DOM nodes (never innerHTML): "Checking your sign-in…"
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
      // Process any returning Google redirect (including a silent SSO handoff)
      // so the auth state settles and onIdTokenChanged fires with the user.
      authClient.getRedirectResult(authClient.firebaseAuth).catch(() => {});
      // Load the redirect sign-in helper from the same Firebase CDN module the
      // app already uses. Kept optional so a CDN hiccup falls back to the gate.
      let silentSignIn = null;
      try {
        const redirectAuth = await import("https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js");
        silentSignIn = async auth => {
          const provider = new redirectAuth.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: "none" });
          return redirectAuth.signInWithRedirect(auth, provider);
        };
      } catch { /* silent SSO unavailable; the normal gate still works */ }
      authClient.onIdTokenChanged(authClient.firebaseAuth, async user => {
        const current = ++revision;
        if (!user) {
          forget();
          // On the Student Workspace the visitor is usually already signed into
          // Google on the main site. Reuse that session to sign them in with no
          // login prompt instead of showing the locked screen.
          if (silentSignIn && isStudentWorkspace() && !studentSsoAttempted()) {
            markStudentSsoAttempted();
            apply("pending");
            try {
              await silentSignIn(authClient.firebaseAuth);
              return; // navigates to Google and back; the listener re-runs
            } catch {
              clearStudentSsoAttempt();
            }
          }
          apply("locked");
          return;
        }
        clearStudentSsoAttempt();
        apply("pending");
        try {
          const googleSession = await authClient.hasGoogleSession(user);
          if (current !== revision) return; // A late token cannot undo sign-out.
          if (googleSession) remember(user); else forget();
          const access = resolveGateAccess({ user, googleSession, authReady: true, hadSession: false });
          apply(access);
          // Every private student page checks the registration, not just the
          // dashboard, and no fragment keeps an unfinished student out of it.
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
