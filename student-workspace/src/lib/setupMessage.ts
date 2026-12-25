// The sign-in page is the only screen a student sees when a deployment is
// unfinished, so it has to say which setting the owner still has to add. The
// names are environment variable names, never values: `/api/health` already
// reports the same list publicly.
import type { SystemHealthStatus } from '../shared/types.ts';

export type SignInSetting = 'DATABASE_URL' | 'SESSION_SECRET';

const OWNER_HINT: Record<SignInSetting, string> = {
  DATABASE_URL: 'the shared Fire Counsel database',
  SESSION_SECRET: 'the sign-in secret',
};

/**
 * One sentence naming what is missing, or null when sign-in is ready. Kept
 * short: this sits inside the sign-in card on a phone.
 */
export function describeSignInSetup(
  health: { signIn?: SystemHealthStatus['signIn']; sampleSignIn?: boolean } | null | undefined
): string | null {
  // A local server on sample data is intentionally database-free.
  if (health?.sampleSignIn) return null;
  const signIn = health?.signIn;
  if (!signIn || signIn.ready) return null;
  const missing = signIn.missing?.length
    ? signIn.missing
    : [
        ...(signIn.databaseConnected ? [] : (['DATABASE_URL'] as SignInSetting[])),
        ...(signIn.sessionSecretConfigured ? [] : (['SESSION_SECRET'] as SignInSetting[])),
      ];
  if (!missing.length) return null;
  const named = missing.map((name) => `${name} (${OWNER_HINT[name] ?? 'a required setting'})`).join(' and ');
  return `This workspace is not finished being set up: ${named} is missing on the server. Tell the Fire Counsel administrator.`;
}
