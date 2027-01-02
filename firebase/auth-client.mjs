// Firebase owns all credentials; Neon owns only the editable student profile.
// The verified `admin: true` claim is the only source of admin permission.
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  getAuth,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  onIdTokenChanged,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  TotpMultiFactorGenerator,
  getMultiFactorResolver,
  updatePassword,
  updateProfile,
  verifyBeforeUpdateEmail
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { firebaseApp, firebaseSetupError } from "./client.mjs";

if (!firebaseApp) {
  throw new Error(firebaseSetupError() || "Firebase Web configuration is incomplete.");
}

export const firebaseAuth = getAuth(firebaseApp);
export { getRedirectResult, onAuthStateChanged, onIdTokenChanged, signOut };

export async function updateAccountPhoto(photoURL) {
  const user = currentAccount();
  if (!photoURL) return;
  await updateProfile(user, { photoURL });
}

let pendingMfaResolver = null;

export function beginMfaChallenge(error) {
  if (error?.code !== "auth/multi-factor-auth-required") return null;
  const resolver = getMultiFactorResolver(firebaseAuth, error);
  const hint = resolver.hints.find((item) => item.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  if (!hint) throw new Error("This account's second factor is not a Google Authenticator (TOTP) code, so this page cannot finish sign-in.");
  pendingMfaResolver = resolver;
  return { displayName: hint.displayName || "Google Authenticator" };
}

export async function completeMfaChallenge(code) {
  if (!pendingMfaResolver) throw new Error("Start sign-in again, then enter the authenticator code.");
  const hint = pendingMfaResolver.hints.find((item) => item.factorId === TotpMultiFactorGenerator.FACTOR_ID);
  const assertion = TotpMultiFactorGenerator.assertionForSignIn(hint.uid, String(code).replace(/\s/g, ""));
  const result = await pendingMfaResolver.resolveSignIn(assertion);
  pendingMfaResolver = null;
  return result;
}

function currentAccount() {
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error("Sign in with Firebase Auth before managing your account.");
  return user;
}

function assertSameAccount(user) {
  if (firebaseAuth.currentUser !== user) throw new Error("Your session changed. Please try again with the current account.");
}

export function hasPasswordProvider(user = firebaseAuth.currentUser) {
  return Boolean(user?.providerData?.some(provider => provider.providerId === "password"));
}

// UI check only; the API and Firebase rules independently require the verified
// token's provider. providerData is insufficient for accounts linked to both
// Google and a password: it does not say how THIS session signed in.
const ALLOWED_SESSION_PROVIDERS = new Set(["google.com", "password"]);

export async function hasAccountSession(user = firebaseAuth.currentUser) {
  if (!user) return false;
  const token = await user.getIdTokenResult();
  assertSameAccount(user);
  return ALLOWED_SESSION_PROVIDERS.has(token.claims.firebase?.sign_in_provider);
}

// Legacy name kept for older callers; both Google and password sessions pass.
export const hasGoogleSession = hasAccountSession;

export async function signUpWithEmailPassword(email, password, fullName = "") {
  const cleanEmail = String(email || "").trim();
  const result = await createUserWithEmailAndPassword(firebaseAuth, cleanEmail, password);
  if (fullName) await updateProfile(result.user, { displayName: fullName.trim().slice(0, 120) });
  try { await sendEmailVerification(result.user); } catch { /* verification email is best-effort */ }
  return result.user;
}

export async function signInWithEmailPassword(email, password) {
  return signInWithEmailAndPassword(firebaseAuth, String(email || "").trim(), password);
}

export async function sendPasswordReset(email) {
  return sendPasswordResetEmail(firebaseAuth, String(email || "").trim());
}

/** Add an email/password credential to a Google-only account as a backup sign-in. */
export async function linkPasswordToAccount(email, password) {
  const user = currentAccount();
  if (hasPasswordProvider(user)) throw new Error("This account already has a password. Use Change password instead.");
  if (String(email || "").trim().toLowerCase() !== String(user.email || "").trim().toLowerCase()) {
    throw new Error("The email must match the email on your signed-in account.");
  }
  const credential = EmailAuthProvider.credential(user.email, password);
  const result = await linkWithCredential(user, credential);
  assertSameAccount(user);
  return result.user;
}

export async function signInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.addScope("email");
  provider.addScope("profile");
  provider.setCustomParameters({ prompt: "select_account" });
  // Popups fail inside a cross-origin preview frame. Redirect stays on this page.
  const framed = typeof window !== "undefined" && window.top && window.top !== window;
  if (framed) {
    await signInWithRedirect(firebaseAuth, provider);
    return null;
  }
  try {
    return await signInWithPopup(firebaseAuth, provider);
  } catch (error) {
    if (["auth/popup-blocked", "auth/operation-not-supported-in-this-environment"].includes(error.code)) {
      await signInWithRedirect(firebaseAuth, provider);
      return null;
    }
    throw error;
  }
}

async function reauthenticateAccount(user, password) {
  if (hasPasswordProvider(user)) {
    if (!password) throw new Error("Enter your current Firebase password to confirm this change.");
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } else if (user.providerData?.some(provider => provider.providerId === "google.com")) {
    const provider = new GoogleAuthProvider();
    provider.addScope("email");
    provider.addScope("profile");
    provider.setCustomParameters({ prompt: "select_account" });
    // Reauthentication must confirm this exact Firebase user, not sign in to a
    // different account. A blocked popup is an error, never a silent transfer.
    await reauthenticateWithPopup(user, provider);
  } else throw new Error("This sign-in provider does not support account changes here.");
  assertSameAccount(user);
}

export async function requestAccountEmailChange(email, password = "") {
  const user = currentAccount();
  await reauthenticateAccount(user, password);
  return verifyBeforeUpdateEmail(user, email.trim());
}

export async function changeAccountPassword(currentPassword, newPassword) {
  const user = currentAccount();
  if (!hasPasswordProvider(user)) throw new Error("Google manages your Google password. There is no Firebase password to display or change for this Google-only account.");
  await reauthenticateAccount(user, currentPassword);
  return updatePassword(user, newPassword);
}

export function requestAccountVerification() {
  return sendEmailVerification(currentAccount());
}

export async function refreshAccount() {
  const user = currentAccount();
  await reload(user);
  assertSameAccount(user);
  await user.getIdToken(true);
  assertSameAccount(user);
  return user;
}

export async function getApiAuthorizationHeader(forceRefresh = false) {
  // A full-page handoff (chat → Examiner) can import this module before the
  // browser persistence has rehydrated Firebase Auth's currentUser. Wait for
  // the initial auth state so a valid signed-in session is not mistaken for a
  // signed-out one on the first protected request.
  await firebaseAuth.authStateReady();
  const user = currentAccount();
  if (!(await hasAccountSession(user))) {
    throw Object.assign(new Error("Sign in with Google or your email and password to use FIRE COUNSEL Ai."), { code: "auth/account-session-required" });
  }
  const token = await user.getIdToken(forceRefresh);
  assertSameAccount(user);
  return { Authorization: `Bearer ${token}` };
}

// Display only. Every protected server route independently verifies the token.
export async function getDisplayRole() {
  const user = firebaseAuth.currentUser;
  if (!user) return "signed-out";
  const token = await user.getIdTokenResult();
  assertSameAccount(user);
  return token.claims.admin === true ? "admin" : "student";
}

// True when the current token carries the server-issued admin: true claim.
// Firestore/Storage rules re-check this claim on every direct client write;
// this helper only decides what the UI offers. A freshly granted claim needs
// getIdToken(true) first, the admin page does that after /api/v1/admin/claim.
export async function hasAdminClaim(user = firebaseAuth.currentUser) {
  if (!user) return false;
  const token = await user.getIdTokenResult();
  assertSameAccount(user);
  return token.claims.admin === true;
}

// Same-origin only: deployment must proxy/serve /api on this origin. Firebase
// credentials can never be sent to another host, and no browser marker is sent.
export async function apiRequest(path, options = {}) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
    throw new Error("API calls must use a same-origin /api/ path.");
  }
  const headers = new Headers(options.headers || {});
  if (options.auth !== false) {
    await firebaseAuth.authStateReady();
    const user = currentAccount();
    const authorization = await getApiAuthorizationHeader();
    headers.set("Authorization", authorization.Authorization);
    assertSameAccount(user);
  }
  const isBinaryBody = (typeof FormData !== "undefined" && options.body instanceof FormData)
    || (typeof Blob !== "undefined" && options.body instanceof Blob)
    || options.body instanceof ArrayBuffer
    || ArrayBuffer.isView(options.body)
    || (typeof URLSearchParams !== "undefined" && options.body instanceof URLSearchParams)
    || (typeof ReadableStream !== "undefined" && options.body instanceof ReadableStream);
  if (options.body && !isBinaryBody && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const { auth: _auth, ...fetchOptions } = options;
  return fetch(url, { ...fetchOptions, headers, credentials: "same-origin", mode: "same-origin", redirect: "error", cache: "no-store" });
}
