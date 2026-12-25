// The Student Workspace is served from its own origin, so Firebase's saved
// Google sign-in from the main Fire Counsel site is not readable here. A student
// already signed into Google in this browser is therefore signed in silently
// (prompt=none) instead of being shown the login wall again.
//
// The attempt is remembered for the tab, not the browser: the flag survives the
// trip to Google and back, so a failed attempt cannot bounce round in a loop,
// while a later visit can still try once with a fresh Google session.

export const SILENT_SIGN_IN_FLAG = 'fire-counsel-student-silent-sign-in-v1';

/** The part of sessionStorage this needs, so it can be tested without a browser. */
export interface AttemptStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * This tab's storage, or null when it cannot be reached. Without a place to
 * remember the attempt, sign-in stays manual: a redirect loop is worse than a
 * button.
 */
export function browserAttemptStore(): AttemptStore | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function shouldAttemptSilentSignIn(store: AttemptStore | null | undefined): boolean {
  if (!store) return false;
  try {
    return store.getItem(SILENT_SIGN_IN_FLAG) !== '1';
  } catch {
    return false;
  }
}

export function markSilentSignInAttempt(store: AttemptStore | null | undefined): void {
  if (!store) return;
  try {
    store.setItem(SILENT_SIGN_IN_FLAG, '1');
  } catch {
    // Storage full or blocked; the page simply keeps the sign-in button.
  }
}

/** After the student chose to sign out, do not sign them straight back in. */
export function clearSilentSignInAttempt(store: AttemptStore | null | undefined): void {
  if (!store) return;
  try {
    store.removeItem(SILENT_SIGN_IN_FLAG);
  } catch {
    // Nothing to do; the flag is only read once per tab.
  }
}
