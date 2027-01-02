// Firebase password change for the student dashboard profile card.
// Mirrors the main site's auth-client changeAccountPassword flow with the
// workspace's own Firebase session, without pulling the static-site module
// into the React bundle. Google-only accounts have no Firebase password.
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import { currentFirebaseUser } from './firebase.ts';

function hasPasswordProvider(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === 'password');
}

/** True when the signed-in account already has an email/password credential. */
export function workspaceHasPasswordProvider(): boolean {
  const user = currentFirebaseUser();
  return Boolean(user && hasPasswordProvider(user));
}

/**
 * Give a Google-only account a FIRE COUNSEL password as a backup sign-in, so
 * the student can sign in with email + password on any device (and reset it
 * by email if lost) while Google sign-in keeps working.
 */
export async function linkWorkspacePassword(newPassword: string): Promise<void> {
  const user = currentFirebaseUser();
  if (!user) throw new Error('Your session expired. Sign in again to add a password.');
  if (hasPasswordProvider(user)) throw new Error('This account already has a password. Use Change Password instead.');
  if (!user.email) throw new Error('This account has no email to attach a password to.');
  const credential = EmailAuthProvider.credential(user.email, newPassword);
  await linkWithCredential(user, credential);
}

export async function changeWorkspacePassword(currentPassword: string, newPassword: string): Promise<void> {
  const user = currentFirebaseUser();
  if (!user) throw new Error('Your session expired. Sign in again to change your password.');
  if (!hasPasswordProvider(user)) {
    throw new Error('Google manages the password for this Google-only account, so there is no Firebase password to change here.');
  }
  const credential = EmailAuthProvider.credential(user.email || '', currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}
