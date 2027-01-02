// Adapted for the Fire Counsel student workspace.
// Auth is Fire Counsel's single main Google sign-in (the workspace already
// gates on it before the flashcards tab renders). Firestore for cloud sync
// uses the flashcards system's own Firebase project, initialized as a named
// app so it never clashes with the workspace's default Fire Counsel app.
import { initializeApp } from "firebase/app";
import type { User } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import {
  auth as fireCounselAuth,
  fireCounselSignInUrl,
  signOutOfGoogle,
} from "../lib/firebase.ts";
import firebaseConfig from "../firebase-applet-config.json";
// `auth` is the workspace's single Fire Counsel Firebase Auth instance.
// The flashcards App subscribes to the same session via onAuthStateChanged.

const flashcardsApp = initializeApp(firebaseConfig, "fire-counsel-flashcards");

export const db = getFirestore(flashcardsApp, firebaseConfig.firestoreDatabaseId);

// The auth session is the workspace's Fire Counsel session (adapted).
export const auth = fireCounselAuth;

/**
 * The workspace already redirects unauthenticated visitors to Fire Counsel's
 * main /auth.html Google sign-in before the flashcards tab renders, so this
 * is only a fallback for the in-app Sign In button.
 */
export async function signInWithGoogle(): Promise<User> {
  window.location.href = fireCounselSignInUrl("student-workspace");
  // Unreachable in practice; the redirect above navigates away.
  throw new Error("Redirecting to Fire Counsel sign-in");
}

export async function signOutUser(): Promise<void> {
  await signOutOfGoogle();
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
