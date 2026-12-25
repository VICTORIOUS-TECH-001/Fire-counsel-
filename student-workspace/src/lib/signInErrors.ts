// What a student reads when Google sign-in fails. Kept apart from firebase.ts so
// the wording can be checked without starting the Firebase SDK.
export const UNKNOWN_SIGN_IN_MESSAGE = 'Google sign-in did not finish. Try again.';

/**
 * The failure the owner has to fix in a console, not the student on the page:
 * this address is not in Firebase Authentication -> Settings -> Authorized
 * domains. Firebase raises it before any Google window opens.
 */
export const UNAUTHORIZED_DOMAIN_MESSAGE =
  'Google sign-in is not switched on for this address yet. Tell the Fire Counsel administrator.';

const MESSAGES: Record<string, string> = {
  'auth/popup-blocked': 'Your browser blocked the Google window. Allow pop-ups for this site, then try again.',
  'auth/popup-closed-by-user': 'The Google window was closed before you finished. Try again.',
  'auth/cancelled-popup-request': 'The Google window was closed before you finished. Try again.',
  'auth/network-request-failed': 'Google could not be reached. Check your connection and try again.',
  'auth/unauthorized-domain': UNAUTHORIZED_DOMAIN_MESSAGE,
  'auth/operation-not-allowed': UNAUTHORIZED_DOMAIN_MESSAGE,
  'auth/user-disabled': 'This account is disabled. Contact the Fire Counsel administrator.',
  'auth/invalid-verification-code': 'That code is not right. Enter the newest code from your authenticator app.',
};

export function signInErrorCode(error: unknown): string {
  return String((error as { code?: string })?.code ?? '');
}

export function describeSignInError(error: unknown): string {
  return MESSAGES[signInErrorCode(error)] ?? UNKNOWN_SIGN_IN_MESSAGE;
}

/** True when the fix is in Firebase's console rather than in this browser. */
export function isSignInSetupError(error: unknown): boolean {
  const code = signInErrorCode(error);
  return code === 'auth/unauthorized-domain' || code === 'auth/operation-not-allowed';
}
