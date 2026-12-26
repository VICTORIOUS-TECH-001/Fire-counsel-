// One student identity, resolved the same way everywhere it is needed:
// the student workspace dashboard, the unified profile API, Fire Counsel Social,
// messages, reading groups and every place a name or a photo is displayed.
//
// The rule the owner asked for:
//   1. A profile the student (or an administrator on their behalf) has set in
//      Fire Counsel is authoritative and overrides the Google account.
//   2. Until the student sets one, their Google account IS their profile, and it
//      keeps following Google instead of freezing the name copied at first sign-in.
//
// `app_users.workspace_profile.nameSource` records which of the two wrote the
// stored name: "student" (or absent, for every row that predates this rule) or
// "google" (a name this service copied from the Google account itself).
export const NAME_SOURCE_KEY = "nameSource";
export const NAME_SOURCE_STUDENT = "student";
export const NAME_SOURCE_GOOGLE = "google";

const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

export function cleanName(value, max = 160) {
  return String(value ?? "").replace(CONTROL_CHARACTERS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

/** `workspace_profile` arrives as an object from pg, but as text from some stubs. */
export function parseJsonObject(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export function nameSourceOf(appUser) {
  const source = parseJsonObject(appUser?.workspace_profile)[NAME_SOURCE_KEY];
  return source === NAME_SOURCE_GOOGLE ? NAME_SOURCE_GOOGLE : NAME_SOURCE_STUDENT;
}

/** True when the stored name was written by the student/administrator, not copied from Google. */
export function hasChosenName(appUser) {
  if (!appUser) return false;
  if (cleanName(appUser.preferred_name)) return true;
  return nameSourceOf(appUser) === NAME_SOURCE_STUDENT && Boolean(cleanName(appUser.full_name));
}

/**
 * Resolves the display name for a student.
 * `appUser` is the Neon `app_users` row (or a partial projection of it);
 * `googleName`/`email` are the live Firebase account values for this request.
 */
export function resolveStudentName({ appUser, googleName = "", email = "" } = {}) {
  const storedPreferred = cleanName(appUser?.preferred_name, 120);
  const storedFull = cleanName(appUser?.full_name);
  const liveGoogle = cleanName(googleName);
  const emailLocal = cleanName(String(email || "").split("@")[0].replace(/[^a-zA-Z0-9._-]+/g, " "));
  if (hasChosenName(appUser)) return storedPreferred || storedFull || liveGoogle || emailLocal;
  return liveGoogle || storedPreferred || storedFull || emailLocal;
}

/**
 * The avatar: a photo the student set in Fire Counsel always wins; otherwise the
 * Google account photo is kept so the profile looks like the account owner's.
 */
export function resolveStudentAvatar({ storedAvatar = null, googlePhoto = null } = {}) {
  const stored = String(storedAvatar || "").trim();
  if (stored) return stored;
  return safeGooglePhoto(googlePhoto);
}

/** Only real Google photo hosts, over https — never an arbitrary client-supplied URL. */
export function safeGooglePhoto(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol === "https:" && !url.username && !url.password && !url.port && url.hostname.endsWith(".googleusercontent.com")) {
      return url.href;
    }
  } catch { /* initials are used instead */ }
  return null;
}

/** The object stored in `app_users.workspace_profile` once a name is marked. */
export function withNameSource(workspaceProfile, source) {
  const current = parseJsonObject(workspaceProfile);
  return { ...current, [NAME_SOURCE_KEY]: source === NAME_SOURCE_GOOGLE ? NAME_SOURCE_GOOGLE : NAME_SOURCE_STUDENT };
}

/**
 * A Fire Counsel Social profile row projected from the unified student identity.
 * `display_name` follows the resolved name; fields the social profile owns and
 * that the unified row leaves empty are kept rather than blanked.
 */
export function socialIdentityFields({ displayName, avatarUrl, headline, bio, institution, academicLevel }) {
  return {
    displayName: cleanName(displayName, 120),
    avatarUrl: String(avatarUrl || "").trim() || null,
    headline: cleanName(headline, 200),
    bio: cleanName(bio, 2000),
    institution: cleanName(institution, 160),
    academicLevel: cleanName(academicLevel, 60)
  };
}
