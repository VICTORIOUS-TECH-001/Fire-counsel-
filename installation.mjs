// Optional, best-effort local connection metadata for older clients.
//
// Student accounts are cloud-backed in Neon and authenticated by Firebase Auth
// (Google or email/password). A browser-local marker is never required, never
// compared for access control, and never an reason to block sign-in. Clearing
// browser data or changing phones only clears local cache; the student record
// remains in Neon/Firebase and the student signs in again with their account.
export const INSTALLATION_KEY = "fire-counsel-installation-v1";
export const INSTALLATION_HEADER = "X-Fire-Counsel-Installation";
export const INSTALLATION_POLICY = "cloud-account-v1";

export async function browserInstallation(options = {}) {
  try {
    function persist() {
      const storage = options.storage ?? globalThis.localStorage;
      const random = options.random ?? globalThis.crypto;
      const saved = storage.getItem(INSTALLATION_KEY);
      if (saved !== null) {
        if (!/^[A-Za-z0-9_-]{43}$/.test(saved)) return null;
        return saved;
      }
      const bytes = random.getRandomValues(new Uint8Array(32));
      const value = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
      storage.setItem(INSTALLATION_KEY, value);
      return storage.getItem(INSTALLATION_KEY) === value ? value : null;
    }
    const locks = options.locks ?? globalThis.navigator?.locks;
    return locks ? await locks.request(INSTALLATION_KEY, persist) : persist();
  } catch {
    // Local cache is optional; never throw or break sign-in over it.
    return null;
  }
}

export function needsStudentInstallation(_pathname) {
  // No endpoint requires a browser installation header.
  return false;
}
