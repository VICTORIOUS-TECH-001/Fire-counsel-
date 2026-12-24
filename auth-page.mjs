import { createRequestScope } from "./request-scope.mjs";
import { authErrorText } from "./firebase/auth-errors.mjs";

// Google is the only sign-in option. The session's token provider is checked
// as well, so a saved legacy password session cannot enable continuation.
// TOTP still appears when Firebase requires an enrolled second factor.
const $ = selector => document.querySelector(selector);
const message = $("#auth-message");
const googleButton = $("#google-signin-button");
const mfaForm = $("#mfa-form");
const signedInPanel = $("#signed-in-panel");
const continueButton = $("#continue-button");
const signOutButton = $("#sign-out-button");
const requestedNext = new URLSearchParams(location.search).get("next") || "study.html#dashboard";
// Homepage entry points: "login" sends an existing account straight in and
// sends an account that does not exist yet to sign-up; "signup" creates one.
const authMode = new URLSearchParams(location.search).get("mode");
const loginMode = authMode === "login";
const signupMode = authMode === "signup";
const noAccountNotice = new URLSearchParams(location.search).get("notice") === "no-account";
const allowedNextFiles = new Set(["study.html", "admin.html", "index.html", "ai.html", "examiner.html", "exam-results.html", "results.html", "sas.html", "library.html", "complete-profile.html"]);
let authClient;
const sessionScope = createRequestScope();

function safeNextUrl(value) {
  try {
    const url = new URL(value, location.href);
    const file = url.pathname.split("/").filter(Boolean).at(-1) || "index.html";
    if (url.origin !== location.origin || !allowedNextFiles.has(file)) return new URL("./study.html#dashboard", location.href);
    return url;
  } catch { return new URL("./study.html#dashboard", location.href); }
}

const nextUrl = safeNextUrl(requestedNext);
const wantsAdmin = nextUrl.pathname.endsWith("/admin.html");
const wantsAI = nextUrl.pathname.endsWith("/ai.html");
const wantsExaminer = nextUrl.pathname.endsWith("/examiner.html");
const wantsResults = nextUrl.pathname.endsWith("/exam-results.html");
let continueUrl = nextUrl;
$("#manage-profile-link").hidden = wantsAdmin || wantsResults;
if (wantsAdmin) $("#auth-intro").textContent = "Sign in to an existing administrator account with Google. The server must verify the Firebase admin claim; Google sign-in and profile creation never grant administrator permission.";

if (wantsAI) $("#auth-intro").textContent = "Sign in with Google to open Fire Counsel Ai. Your existing account and student profile checks still apply.";
if (wantsExaminer) $("#auth-intro").textContent = "Sign in with Google to open the FIRE COUNSEL Ai Examiner and sit the theory examination set for you.";
if (wantsResults) $("#auth-intro").textContent = "Sign in with Google to securely open saved exam results for this account. No separate student profile or Fire Counsel Ai registration is required.";
if (!wantsAdmin && !wantsAI && !wantsExaminer && !wantsResults) {
  if (loginMode) $("#auth-intro").textContent = "Sign in with the Google account you already use for FIRE COUNSEL Ai. Your existing account goes straight in.";
  if (signupMode) $("#auth-intro").textContent = noAccountNotice
    ? "No FIRE COUNSEL Ai account was found for that Google account. Create one to continue."
    : "Create your FIRE COUNSEL Ai account with Google to get started.";
}

function setMessage(text, kind = "") {
  message.textContent = text;
  message.dataset.kind = kind;
}

function showMfa(info) {
  googleButton.hidden = true;
  signedInPanel.hidden = true;
  mfaForm.hidden = false;
  $("#mfa-submit").disabled = false;
  $("#mfa-hint").textContent = `Enter the current 6-digit code from ${info.displayName}. Firebase Authentication with Identity Platform must have TOTP enabled, this email must be verified, and the account must already be enrolled. Codes change about every 30 seconds.`;
  setMessage(`Google accepted the first step. Finish with ${info.displayName}.`, "");
  $("#mfa-code").focus();
}

function hideMfa() {
  mfaForm.hidden = true;
  $("#mfa-code").value = "";
}

function handleAuthError(error) {
  if (error?.code === "auth/multi-factor-auth-required") {
    try {
      const info = authClient.beginMfaChallenge(error);
      if (info) {
        showMfa(info);
        return;
      }
    } catch (challengeError) {
      setMessage(authErrorText(challengeError), "error");
      return;
    }
  }
  setMessage(authErrorText(error), "error");
}

// Plain-language reason when the server cannot check sign-ins (text only, never keys).
function adminSetupProblem(status, body) {
  if (body?.code === "FIREBASE_ADMIN_KEY_REJECTED") return "Signed in, but Google rejected the server's Firebase Admin key. Create a new key in Firebase → Service accounts and paste it into FIREBASE_SERVICE_ACCOUNT_JSON on Render.";
  if (body?.code === "FIREBASE_ADMIN_NOT_READY") return `Signed in, but the server's Firebase Admin key (FIREBASE_SERVICE_ACCOUNT_JSON on Render) is not usable${body.reason ? ` (reason: ${body.reason})` : ""}. Check server logs or /api/v1/admin/health once configured.`;
  return `Signed in, but the admin API could not verify permission (server reply ${status}). Live admin actions remain disabled.`;
}

async function verifyServerAccess(user) {
  const isCurrent = sessionScope.capture();
  const userLabel = user.email || "your Firebase account";
  if (wantsResults) {
    setMessage(`Signed in as ${userLabel}. Opening your saved results.`, "ok");
    return { label: "Open Results Centre", url: nextUrl };
  }

  if (wantsAdmin) {
    try {
      const response = await authClient.apiRequest("/api/v1/admin/me");
      if (!isCurrent()) return null;
      if (!response.ok) {
        let body = {};
        try { body = await response.json(); } catch { /* not JSON */ }
        if (!isCurrent()) return null;
        if (response.status === 403 && body.code === "ADMIN_CLAIM_AVAILABLE") {
          setMessage(`Signed in as ${userLabel}. Open the admin page and press "Make this account the administrator" once.`, "ok");
          return { label: "Open admin page", url: nextUrl };
        }
        setMessage(response.status === 403
          ? `Signed in as ${userLabel}, but the server did not grant this account admin permission.`
          : adminSetupProblem(response.status, body), "error");
        return null;
      }
      setMessage(`Server verified administrator access for ${userLabel}.`, "ok");
      return { label: "Open admin preview", url: nextUrl };
    } catch {
      if (isCurrent()) setMessage("Firebase sign-in succeeded, but the API is not connected on this origin. Admin access is not verified; only the local preview is available.", "error");
      return null;
    }
  }

  try {
    const response = await authClient.apiRequest("/api/v1/profile");
    let body = {};
    try { body = await response.json(); } catch { /* use the connection fallback */ }
    if (!isCurrent()) return null;
    if (response.ok && body.data) {
      // Google sign-in is never registration: an incomplete profile continues
      // at /complete-profile. The Examiner keeps its own profile-free flow.
      if (body.data.registration?.completed === false && !wantsExaminer) {
        setMessage(`Signed in as ${userLabel}. Finish your student registration before continuing.`, "ok");
        return { label: "Complete my profile", url: new URL("./complete-profile.html", location.href), verified: true };
      }
      setMessage(`Signed in as ${userLabel}. Your student profile is ready.`, "ok");
      return { label: wantsAI ? "Open Fire Counsel Ai" : wantsExaminer ? "Open the Examiner" : "Continue to study", url: nextUrl, verified: true };
    }
    if (response.status === 404 && body.code === "PROFILE_NOT_CREATED" && wantsExaminer) {
      // The Examiner does not need a student profile. Going to profile setup
      // here would drop the invitation link in the return address.
      setMessage(`Signed in as ${userLabel}. Opening your examination.`, "ok");
      return { label: "Open the Examiner", url: nextUrl };
    }
    if (response.status === 404 && body.code === "PROFILE_NOT_CREATED" && loginMode) {
      // Log In with no account yet: the sign-up page takes over (no loop, since
      // mode=signup never redirects here).
      location.replace(new URL(`./auth.html?mode=signup&notice=no-account&next=${encodeURIComponent(requestedNext)}`, location.href).href);
      return null;
    }
    if (response.status === 404 && body.code === "PROFILE_NOT_CREATED") {
      setMessage(`Signed in as ${userLabel}. Complete your student registration next. No course or payment is needed.`, "ok");
      return { label: "Set up my student profile", url: new URL("./complete-profile.html", location.href) };
    }
    if (response.status === 401 || response.status === 403) {
      setMessage(body.error || "The server could not authorize this account on this browser installation.", "error");
      return null;
    }
    setMessage(`Firebase sign-in succeeded for ${userLabel}; student profiles are not ready on this server. Your local study space is still available.`);
  } catch (error) {
    if (!isCurrent()) return null;
    setMessage(`Firebase sign-in succeeded for ${userLabel}, but its student profile could not be checked. ${error.message || "Local study remains available."}`, "error");
  }
  return { label: wantsAI ? "Open Fire Counsel Ai" : wantsExaminer ? "Open the Examiner" : "Continue to local study", url: nextUrl };
}

function showSignedIn(user) {
  const isCurrent = sessionScope.capture();
  googleButton.hidden = true;
  hideMfa();
  signedInPanel.hidden = false;
  $("#signed-in-email").textContent = user.email || "Signed-in Firebase account";
  continueButton.hidden = true;
  continueButton.disabled = true;
  verifyServerAccess(user).then(result => {
    if (!result || !isCurrent()) return;
    // Log In with a confirmed existing account: send them in without a second click.
    if (loginMode && result.verified) {
      location.replace(result.url.href);
      return;
    }
    continueUrl = result.url;
    continueButton.textContent = result.label;
    continueButton.hidden = false;
    continueButton.disabled = false;
  }).catch(() => {});
}

try {
  authClient = await import("./firebase/auth-client.mjs");
} catch (error) {
  googleButton.hidden = true;
  mfaForm.hidden = true;
  setMessage(error?.message || "Firebase client configuration could not load. Put the Web API key in firebase/firebase-config.mjs, then reload.", "error");
  console.warn("Firebase Auth setup unavailable:", error?.message || error);
}
if (authClient) {
  try {
    await authClient.getRedirectResult(authClient.firebaseAuth);
  } catch (error) {
    handleAuthError(error);
  }
  authClient.onIdTokenChanged(authClient.firebaseAuth, async user => {
    sessionScope.invalidate();
    const isCurrent = sessionScope.capture();
    continueButton.hidden = true;
    continueButton.disabled = true;
    signedInPanel.hidden = true;
    $("#signed-in-email").textContent = "";
    if (!user) {
      googleButton.disabled = false;
      if (mfaForm.hidden) {
        googleButton.hidden = false;
        setMessage("");
      }
      return;
    }
    googleButton.hidden = true;
    setMessage("Checking your Google sign-in…");
    try {
      const googleSession = await authClient.hasGoogleSession(user);
      if (!isCurrent()) return;
      if (googleSession) showSignedIn(user);
      else {
        hideMfa();
        googleButton.hidden = false;
        setMessage("This saved session did not sign in with Google. Continue with Google to open FIRE COUNSEL Ai.", "error");
      }
    } catch (error) {
      if (!isCurrent()) return;
      googleButton.hidden = false;
      handleAuthError(error);
    } finally {
      if (isCurrent()) googleButton.disabled = false;
    }
  }, error => {
    sessionScope.invalidate();
    signedInPanel.hidden = true;
    continueButton.hidden = true;
    continueButton.disabled = true;
    handleAuthError(error);
  });
}

googleButton.addEventListener("click", async () => {
  if (!authClient || googleButton.disabled) return;
  googleButton.disabled = true;
  setMessage("Opening Google sign-in…");
  try { await authClient.signInWithGoogle(); }
  catch (error) { handleAuthError(error); }
  finally { googleButton.disabled = false; }
});

mfaForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!authClient) return;
  const button = $("#mfa-submit");
  button.disabled = true;
  setMessage("Checking the authenticator code…");
  try {
    await authClient.completeMfaChallenge($("#mfa-code").value);
    hideMfa();
  } catch (error) {
    handleAuthError(error);
    button.disabled = false;
  }
});

continueButton.addEventListener("click", () => { if (!continueButton.disabled) location.assign(continueUrl.href); });
signOutButton.addEventListener("click", async () => {
  if (!authClient) return;
  try { await authClient.signOut(authClient.firebaseAuth); }
  catch (error) { setMessage(authErrorText(error), "error"); }
});
