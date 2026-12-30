// Account email change for the student workspace. All reauthentication and
// verification happens with Firebase Auth itself; the backend only mirrors the
// verified Firebase identity into Neon after the student confirms the new email.
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  verifyBeforeUpdateEmail,
  type User,
} from 'firebase/auth';
import { currentFirebaseUser, googleIdentityFor } from './firebase.ts';
import { apiFetch, mapUnifiedUserToProfile } from './api.ts';
import type { UserProfile } from '../shared/types.ts';

function hasPasswordProvider(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === 'password');
}

function hasGoogleProvider(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === 'google.com');
}

export async function requestEmailChange(newEmail: string, currentPassword = ''): Promise<void> {
  const user = currentFirebaseUser();
  if (!user) throw new Error('Your session expired. Sign in again to change your email.');
  const email = newEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (user.email && user.email.toLowerCase() === email) throw new Error('This is already your account email.');

  if (hasPasswordProvider(user)) {
    if (!currentPassword) throw new Error('Enter your current password to confirm this change.');
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email || '', currentPassword));
  } else if (hasGoogleProvider(user)) {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    // Reauthenticate confirms this exact Firebase UID, never a different account.
    await reauthenticateWithPopup(user, provider);
    if (currentFirebaseUser()?.uid !== user.uid) {
      throw new Error('Please choose the same Google account to change your email.');
    }
  } else {
    throw new Error('Your sign-in provider does not support email changes here.');
  }
  await verifyBeforeUpdateEmail(user, email);
}

/** Pull the verified Firebase email/photo into Neon after verification (or a Google email change). */
export async function syncAccountDetails(): Promise<UserProfile> {
  const user = currentFirebaseUser();
  if (!user) throw new Error('Your session expired. Sign in again to refresh your account.');
  await user.getIdToken(true);
  const response = await apiFetch<{ user?: unknown; profile?: unknown; role?: unknown }>(
    '/api/v1/student/refresh-account',
    { method: 'POST' }
  );
  return mapUnifiedUserToProfile(response as never, googleIdentityFor(currentFirebaseUser()));
}
