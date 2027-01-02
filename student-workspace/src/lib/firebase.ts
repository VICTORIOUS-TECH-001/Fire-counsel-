// Single Fire Counsel Firebase Auth integration.
// Students sign in ONCE via Fire Counsel's main /auth.html Google sign-in.
// The student dashboard reads that exact same browser Firebase session on the
// same Render origin - NO separate student-side login wall or auth gate.
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signOut as firebaseSignOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { FIRE_COUNSEL_URL } from './fireCounselSite.ts';

// Public web settings of Fire Counsel's Firebase project (same as
// /firebase/firebase-config.mjs, including storageBucket, without which
// getStorage() throws storage/no-default-bucket and photo uploads fail).
export const FIREBASE_STORAGE_BUCKET = 'fire-counsel.firebasestorage.app';
export const auth = getAuth(
  initializeApp({
    apiKey: 'AIzaSyA8dUZ2F2cMVVxN8j9DoplnOqDBaCi0-gg',
    authDomain: 'fire-counsel.firebaseapp.com',
    projectId: 'fire-counsel',
    storageBucket: FIREBASE_STORAGE_BUCKET,
    messagingSenderId: '754484132934',
    appId: '1:754484132934:web:d39c2075187f754a195e47',
    measurementId: 'G-8ETFZVZS7W',
  })
);

export function subscribeToFireCounselAuth(callback: (user: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export function currentFirebaseUser(): FirebaseUser | null {
  return auth.currentUser;
}

/** The current Fire Counsel Google ID token, or null when not signed in on this browser. */
export interface GoogleAccountIdentity {
  displayName: string;
  photoURL: string;
}

/**
 * The Google account behind the current session. It is only ever the stand-in
 * profile: the student profile set inside Fire Counsel is shown first, and this
 * is what a student who has not set one yet keeps as their name and photo.
 * The linked-provider entry covers a session whose top-level fields were never
 * refreshed after the account was linked.
 */
export function googleIdentityFor(user: FirebaseUser | null): GoogleAccountIdentity {
  const linked = user?.providerData?.find((info) => info.providerId === 'google.com');
  return {
    displayName: String(user?.displayName || linked?.displayName || '').trim(),
    photoURL: String(user?.photoURL || linked?.photoURL || '').trim(),
  };
}

export async function currentIdToken(forceRefresh = false): Promise<string | null> {
  await auth.authStateReady();
  if (!auth.currentUser) return null;
  return auth.currentUser.getIdToken(forceRefresh);
}

export async function signOutOfGoogle(): Promise<void> {
  await firebaseSignOut(auth);
}

/** Fire Counsel's single main Google sign-in URL returning straight back to the student dashboard. */
export function fireCounselSignInUrl(nextPath?: string): string {
  const cleanNext = nextPath && nextPath.trim() ? nextPath.trim() : 'student-workspace';
  const base = FIRE_COUNSEL_URL || '';
  return `${base}/auth?next=${encodeURIComponent(cleanNext)}`;
}
