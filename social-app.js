import { mountSocial } from './social-core.mjs';

let authClient = null;
let authCallback = null;
let authUnsubscribe = null;
const root = document.getElementById('social-app');
const authReady = import('./firebase/auth-client.mjs').then((client) => {
  authClient = client;
  if (authCallback) authUnsubscribe = client.onAuthStateChanged(client.firebaseAuth, (user) => authCallback(user ? { id: user.uid, displayName: user.displayName, avatarUrl: user.photoURL } : null));
  return client;
}).catch(() => null);

if (root) {
  mountSocial(root, {
    subscribe: (callback) => {
      authCallback = callback;
      if (authClient) authUnsubscribe = authClient.onAuthStateChanged(authClient.firebaseAuth, (user) => callback(user ? { id: user.uid, displayName: user.displayName, avatarUrl: user.photoURL } : null));
      return () => { authCallback = null; authUnsubscribe?.(); };
    },
    api: async (path, options = {}) => {
      const client = authClient || await authReady;
      if (!client) throw new Error('Sign in to continue.');
      const res = await client.apiRequest(path, options);
      if (res.status === 204) return null;
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status}).`);
      return body.data ?? body;
    },
    photoUpdated: async (url) => {
      const client = authClient || await authReady;
      if (client?.updateAccountPhoto) await client.updateAccountPhoto(url);
    },
    signIn: async () => {
      const client = authClient || await authReady;
      if (!client) throw new Error('Sign-in is unavailable right now. Please try again.');
      await client.signInWithGoogle();
    }
  });
}
