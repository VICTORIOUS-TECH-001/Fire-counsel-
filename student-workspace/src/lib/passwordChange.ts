// Firebase password change for the student dashboard profile card.
// Mirrors the main site's auth-client changeAccountPassword flow with the
// workspace's own Firebase session, without pulling the static-site module
// into the React bundle. Google-only accounts have no Firebase password.
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import { currentFirebaseUser } from './firebase.ts';

function hasPasswordProvider(user: User): boolean {
  return user.providerData.some((provider) => provider.providerId === 'password');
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
