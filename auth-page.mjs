import { createRequestScope } from "./request-scope.mjs";
import { authErrorText } from "./firebase/auth-errors.mjs";
import { registrationDecision, registrationUrl } from "./registration-gate.mjs";

// Students sign in with Google or with email + password. Their account record
// lives online (Firebase Auth + Neon), never in this browser, so clearing site
// data or changing phone simply means signing in again. TOTP still appears
// when Firebase requires an enrolled second factor.
const $ = selector => document.querySelector(selector);
const message = $("#auth-message");
const googleButton = $("#google-signin-button");
const emailForm = $("#email-form");
const emailSubmit = $("#email-submit");
const mfaForm = $("#mfa-form");
const signedInPanel = $("#signed-in-panel");
const continueButton = $("#continue-button");
const signOutButton = $("#sign-out-button");
const requestedNext = new URLSearchParams(location.search).get("next") || "student-workspace";
// Homepage entry points: "login" sends an existing account straight in and
// sends an account that does not exist yet to sign-up; "signup" creates one.
const authMode = new URLSearchParams(location.search).get("mode");
const loginMode = authMode === "login";
const signupMode = authMode === "signup";
const noAccountNotice = new URLSearchParams(location.search).get("notice") === "no-account";
const allowedNextFiles = new Set(["admin.html", "smas.html", "smas", "index.html", "ai.html", "examiner.html", "exam-results.html", "results.html", "sas.html", "library.html", "complete-profile.html", "student-workspace", "dashboard", "social.html", "social", "admin", "index", "ai", "examiner", "exam-results", "results", "sas", "library", "complete-profile"]);
let authClient;
const sessionScope = createRequestScope();

function safeNextUrl(value) {
  try {
    const trimmed = String(value || "").trim();
    if (!trimmed || trimmed === "student-workspace" || trimmed === "dashboard") {
      return new URL("./student-workspace", location.href);
    }
    if (trimmed === "social" || trimmed === "social.html") {
      return new URL("./social", location.href);
    }
    if (trimmed === "index.html" || trimmed === "index") {
      return new URL("./student-workspace", location.href);
    }
    const url = new URL(trimmed, location.href);
    if (url.origin !== location.origin) return new URL("./student-workspace", location.href);
    const parts = url.pathname.split("/").filter(Boolean);
    const file = parts.at(-1) || "";
    if (file === "student-workspace") return url;
    if (!allowedNextFiles.has(file)) return new URL("./student-workspace", location.href);
    return url;
  } catch { return new URL("./student-workspace", location.href); }
}

const nextUrl = safeNextUrl(requestedNext);
const wantsAdmin = nextUrl.pathname.endsWith("/admin.html") || nextUrl.pathname.endsWith("/admin") || nextUrl.pathname.endsWith("/smas.html") || nextUrl.pathname.endsWith("/smas");
const wantsAI = nextUrl.pathname.endsWith("/ai.html") || nextUrl.pathname.endsWith("/ai");
const wantsExaminer = nextUrl.pathname.endsWith("/examiner.html") || nextUrl.pathname.endsWith("/examiner");
const wantsResults = nextUrl.pathname.endsWith("/exam-results.html") || nextUrl.pathname.endsWith("/exam-results");
const wantsDashboard = nextUrl.pathname.endsWith("/student-workspace");
const wantsSocial = nextUrl.pathname.endsWith("/social.html") || nextUrl.pathname.endsWith("/social");
let continueUrl = nextUrl;
$("#manage-profile-link").hidden = wantsAdmin || wantsResults;
if (wantsAdmin) $("#auth-intro").textContent = "Sign in to an existing administrator account. The server must verify the Firebase admin claim; sign-in and profile creation never grant administrator permission.";

if (wantsAI) $("#auth-intro").textContent = "Sign in to open Fire Counsel Ai. Your student registration is completed once, then it opens.";
if (wantsExaminer) $("#auth-intro").textContent = "Sign in to open the FIRE COUNSEL Ai Examiner and sit the theory examination set for you. Your student registration is completed once, then this invitation opens.";
if (wantsResults) $("#auth-intro").textContent = "Sign in to securely open saved exam results for this account. Your student registration is completed once, then your results open.";
if (wantsSocial) $("#auth-intro").textContent = "Sign in to open Fire Counsel Social. Your student registration is completed once, then it opens.";
if (!wantsAdmin && !wantsAI && !wantsExaminer && !wantsResults && !wantsSocial) {
  if (loginMode) $("#auth-intro").textContent = "Sign in with the Google account or email and password you already use for FIRE COUNSEL Ai. You will land directly on your student dashboard.";
  else if (signupMode) $("#auth-intro").textContent = noAccountNotice
    ? "No FIRE COUNSEL Ai account was found for that email yet. Create one below, then complete your student registration."
    : "Create your FIRE COUNSEL Ai account with Google, or with email and password below, then complete your student registration.";
  else $("#auth-intro").textContent = "Sign in to open your student dashboard. Every student completes their registration once, right after signing in.";
}

function setMessage(text, kind = "") {
  message.textContent = text;
  message.dataset.kind = kind;
}

function showMfa(info) {
  googleButton.hidden = true;
  if (emailForm) emailForm.hidden = true;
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
  // A server-verified administrator is never treated as a student here: the
  // student registration form can never lock an administrator out.
  let administrator = false;
  try { administrator = await authClient.hasAdminClaim(user); } catch { administrator = false; }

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
    const decision = registrationDecision({ admin: administrator, status: response.status, body });
    // Google sign-in is never registration. Every student whose registration is
    // unfinished, missing profile or unfinished fields, whatever they signed in
    // for, the Examiner and the Results Centre included, goes straight on to
    // the registration form, and comes back to the page they asked for once it
    // is saved.
    if (decision === "redirect") {
      const destination = registrationUrl(nextUrl.href, location.href);
      // Log In with a Google account that has no student record yet says so,
      // and then continues to the same registration form as everyone else.
      setMessage(loginMode && body.code === "PROFILE_NOT_CREATED"
        ? `No FIRE COUNSEL Ai account was found for ${userLabel}. Create one now by completing your student registration, no course or payment is needed.`
        : `Signed in as ${userLabel}. Complete your student registration to continue, it takes a minute and no course or payment is needed.`, "ok");
      return { label: "Complete my registration", url: destination, verified: true, redirect: true };
    }
    // Legacy servers could answer a browser-installation mismatch. Cloud
    // accounts are never bound to a browser, so treat any such stale answer
    // as an unfinished registration instead of trapping the student.
    if (decision === "mismatch") {
      return { label: "Complete my registration", url: registrationUrl(nextUrl.href, location.href), verified: true, redirect: true };
    }
    if (response.ok && body.data) {
      setMessage(wantsResults
        ? `Signed in as ${userLabel}. Opening your saved results.`
        : `Signed in as ${userLabel}. Your student profile is ready. Opening your dashboard…`, "ok");
      return {
        label: wantsAI ? "Open Fire Counsel Ai" : wantsExaminer ? "Open the Examiner" : wantsResults ? "Open Results Centre" : wantsSocial ? "Open Fire Counsel Social" : wantsDashboard ? "Open Student Dashboard" : "Continue to Fire Counsel",
        url: nextUrl,
        verified: true
      };
    }
    if (response.status === 404 && body.code === "PROFILE_NOT_CREATED") {
      // The decision above already sends a student without a record to the
      // registration form; this keeps the same answer if that ever changes.
      setMessage(`Signed in as ${userLabel}. Complete your student registration next. No course or payment is needed.`, "ok");
      return { label: "Complete my registration", url: registrationUrl(nextUrl.href, location.href), verified: true, redirect: true };
    }
    if (response.status === 401 || response.status === 403) {
      setMessage(body.error || "The server could not authorize this account. Sign out and sign in again.", "error");
      return null;
    }
    setMessage(`Firebase sign-in succeeded for ${userLabel}; student profiles are not ready on this server yet.`);
  } catch (error) {
    if (!isCurrent()) return null;
    setMessage(`Firebase sign-in succeeded for ${userLabel}, but its student profile could not be checked. ${error.message || "Please try again."}`, "error");
  }
  return { label: wantsAI ? "Open Fire Counsel Ai" : wantsExaminer ? "Open the Examiner" : wantsSocial ? "Open Fire Counsel Social" : "Open Student Dashboard", url: nextUrl };
}

function showSignedIn(user) {
  const isCurrent = sessionScope.capture();
  googleButton.hidden = true;
  if (emailForm) emailForm.hidden = true;
  hideMfa();
  signedInPanel.hidden = false;
  $("#signed-in-email").textContent = user.email || "Signed-in Firebase account";
  continueButton.hidden = true;
  continueButton.disabled = true;
  verifyServerAccess(user).then(result => {
    if (!result || !isCurrent()) return;
    // An unfinished registration is not a choice: the student is taken to the
    // form straight after Google sign-in, in every mode and for every page. The
    // button below is only the fallback if the browser blocks that navigation.
    // A confirmed existing account also continues without a click.
    if (result.redirect || (loginMode && result.verified) || ((wantsDashboard || wantsSocial) && result.verified)) {
      continueUrl = result.url;
      continueButton.textContent = result.label;
      continueButton.hidden = false;
      continueButton.disabled = false;
      location.replace(result.url.href);
      return;
    }
    if ((wantsDashboard || wantsSocial) && result.verified) {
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
  if (emailForm) emailForm.hidden = true;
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
        if (emailForm) emailForm.hidden = false;
        setMessage("");
      }
      return;
    }
    googleButton.hidden = true;
    if (emailForm) emailForm.hidden = true;
    setMessage("Checking your sign-in…");
    try {
      const accountSession = authClient.hasAccountSession
        ? await authClient.hasAccountSession(user)
        : await authClient.hasGoogleSession(user);
      if (!isCurrent()) return;
      if (accountSession) showSignedIn(user);
      else {
        hideMfa();
        googleButton.hidden = false;
        if (emailForm) emailForm.hidden = false;
        setMessage("This saved session used a sign-in method that is no longer accepted. Sign in with Google or your email and password.", "error");
      }
    } catch (error) {
      if (!isCurrent()) return;
      googleButton.hidden = false;
      if (emailForm) emailForm.hidden = false;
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

// ---- Email + password: sign in, create account, reset a lost password ------
let emailSignupMode = signupMode;
function paintEmailMode() {
  if (!emailForm) return;
  $("#fullname-row").hidden = !emailSignupMode;
  $("#password-input").autocomplete = emailSignupMode ? "new-password" : "current-password";
  emailSubmit.textContent = emailSignupMode ? "Create account with email & password" : "Sign in with email";
  $("#toggle-signup-button").textContent = emailSignupMode
    ? "Already have an account? Sign in with email instead"
    : "New here? Create an account with email & password";
}
if (emailForm) {
  paintEmailMode();
  emailForm.hidden = !(authClient && !authClient.firebaseAuth.currentUser);
  $("#toggle-signup-button").addEventListener("click", () => {
    emailSignupMode = !emailSignupMode;
    paintEmailMode();
    setMessage(emailSignupMode ? "Create your account with an email and password you will remember. You can also use Continue with Google above." : "Sign in with the email and password on your FIRE COUNSEL Ai account.", "");
  });
  $("#forgot-password-button").addEventListener("click", async () => {
    if (!authClient) return;
    const email = $("#email-input").value.trim();
    if (!email) { setMessage("Type your account email above first, then press Forgot password again.", "error"); $("#email-input").focus(); return; }
    setMessage("Sending a password-reset email…");
    try {
      await authClient.sendPasswordReset(email);
      setMessage(`If ${email} has a password account, a reset link is on its way. Check the inbox (and spam) for that email. Google-only accounts have no FIRE COUNSEL password to reset — sign in with Google instead.`, "ok");
    } catch (error) { handleAuthError(error); }
  });
  emailForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!authClient || emailSubmit.disabled) return;
    const email = $("#email-input").value.trim();
    const password = $("#password-input").value;
    emailSubmit.disabled = true;
    setMessage(emailSignupMode ? "Creating your account…" : "Signing you in…");
    try {
      if (emailSignupMode) {
        await authClient.signUpWithEmailPassword(email, password, $("#fullname-input").value.trim());
        setMessage("Account created. Please verify your email when the message arrives, then complete your student registration.", "ok");
      } else {
        await authClient.signInWithEmailPassword(email, password);
      }
      // onIdTokenChanged drives the rest of the flow.
    } catch (error) { handleAuthError(error); }
    finally { emailSubmit.disabled = false; }
  });
}

continueButton.addEventListener("click", () => { if (!continueButton.disabled) location.assign(continueUrl.href); });
signOutButton.addEventListener("click", async () => {
  if (!authClient) return;
  try { await authClient.signOut(authClient.firebaseAuth); }
  catch (error) { setMessage(authErrorText(error), "error"); }
});
