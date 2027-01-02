// Fire Counsel Unified API Client for Student Workspace & Dashboard.
// Uses Fire Counsel's single Firebase Auth session + single Express API (/api/v1/*)
// on the same Render origin. NO separate student-side auth gate or backend.
import type { UserProfile } from '../shared/types.ts';
import { FIRE_COUNSEL_URL } from './fireCounselSite.ts';
import { currentFirebaseUser, currentIdToken, fireCounselSignInUrl, googleIdentityFor, signOutOfGoogle } from './firebase.ts';
import { browserInstallation, INSTALLATION_HEADER } from '../../../installation.mjs';

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Maps student-workspace UI API paths onto Fire Counsel's single Express /api/v1/* routes. */
export function resolveFireCounselApiPath(input: string): string {
  if (!input.startsWith('/')) return input;
  if (input.startsWith('/api/v1/')) return input;
  if (input === '/api/health') return '/api/health';
  if (input === '/api/workspace-config') return '/api/v1/workspace/config';
  if (input === '/api/student/profile' || input.startsWith('/api/student/') || input.startsWith('/api/student?')) {
    return input.replace(/^\/api\/student/, '/api/v1/student');
  }
  if (input.startsWith('/api/social/') || input === '/api/social') {
    return input.replace(/^\/api\/social/, '/api/v1/social');
  }
  if (input.startsWith('/api/study/memory')) {
    return input.replace(/^\/api\/study\/memory/, '/api/v1/student/memory');
  }
  if (input.startsWith('/api/study/import')) {
    return input.replace(/^\/api\/study\/import/, '/api/v1/student/import');
  }
  if (input.startsWith('/api/study')) {
    return input.replace(/^\/api\/study/, '/api/v1/workspace/study');
  }
  if (input.startsWith('/api/flashcards')) {
    return input.replace(/^\/api\/flashcards/, '/api/v1/workspace/flashcards');
  }
  if (input.startsWith('/api/student-workspace/')) {
    return input.replace(/^\/api\/student-workspace\//, '/api/v1/workspace/');
  }
  if (input.startsWith('/api/admin/')) {
    return input.replace(/^\/api\/admin\//, '/api/v1/workspace/admin/');
  }
  if (
    input.startsWith('/api/subjects') ||
    input.startsWith('/api/exams') ||
    input.startsWith('/api/exam-attempts') ||
    input.startsWith('/api/reading-groups') ||
    input.startsWith('/api/students') ||
    input.startsWith('/api/notifications') ||
    input.startsWith('/api/notification-preferences') ||
    input.startsWith('/api/shared-materials')
  ) {
    return input.replace(/^\/api\//, '/api/v1/workspace/');
  }
  return input;
}

/** Fetch against Fire Counsel's single Express backend using the student's Fire Counsel Firebase ID token. */
export async function authorizedFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const target = resolveFireCounselApiPath(input);
  const headers = new Headers(init.headers || {});
  if (!headers.has('Authorization')) {
    const token = await currentIdToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  // Profile endpoints are bound to the browser installation marker, exactly
  // like the main site's own fetch client (installation.mjs).
  if (/^\/api\/v1\/(?:profile|materials|research|search)(?:\/|$)/.test(target)) {
    headers.set(INSTALLATION_HEADER, await browserInstallation());
  }
  let res = await fetch(target, { ...init, headers });
  if (res.status === 401) {
    const fresh = await currentIdToken(true);
    if (fresh) {
      headers.set('Authorization', `Bearer ${fresh}`);
      res = await fetch(target, { ...init, headers });
    }
  }
  return res;
}

/** Unwraps Fire Counsel's `{ data: T }` envelope (and passes through plain JSON responses). */
export async function apiFetch<T>(input: string, init: RequestInit = {}): Promise<T> {
  const target = resolveFireCounselApiPath(input);
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await authorizedFetch(target, { ...init, headers });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || (typeof body?.error === 'string' ? body.error : null) || body?.message || `Request failed (${res.status})`;
    const code = body?.code || body?.error?.code;
    throw new ApiError(msg, res.status, code);
  }
  if (body && typeof body === 'object' && 'data' in body) {
    return body.data as T;
  }
  return body as T;
}

interface UnifiedUser {
  id: string;
  firebaseUid: string;
  email: string;
  fullName: string;
  username: string;
  role: 'student' | 'admin';
  academicLevel: string;
  institution?: string;
  faculty?: string;
  department?: string;
  bio: string;
  avatarUrl: string | null;
  studentId?: string | null;
  phone?: string | null;
  stateOfOrigin?: string | null;
  localGovernmentArea?: string | null;
}

/** The raw Neon row is retained for backwards compatibility with older APIs. */
interface UnifiedProfileRow {
  id?: string;
  firebase_uid?: string;
  email?: string;
  full_name?: string;
  preferred_name?: string;
  username?: string;
  academic_level?: string;
  membership_level?: string;
  institution_name?: string;
  faculty?: string;
  department?: string;
  bio?: string;
  avatar_url?: string | null;
  profile_photo_url?: string | null;
  fire_counsel_student_id?: string | null;
  created_at?: string;
  universityName?: string;
  facultyName?: string;
  departmentName?: string;
  level?: string;
  matricNumber?: string;
  avatarUrl?: string | null;
  phone_number?: string | null;
  state_of_origin?: string | null;
  local_government_area?: string | null;
}

interface UnifiedProfileResponse {
  user?: UnifiedUser;
  profile?: UnifiedProfileRow | null;
  uid?: string;
  registration?: {
    completed?: boolean;
    missing?: string[];
    fireCounselStudentId?: string | null;
    institutionName?: string | null;
    academicLevel?: string | null;
    status?: string;
  };
  role?: 'student' | 'admin';
}

/** Maps Fire Counsel's unified Neon user profile into the workspace UserProfile shape. */
export interface GoogleAccountIdentity {
  displayName?: string | null;
  photoURL?: string | null;
}

const cleanName = (value: unknown, max = 160) =>
  String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

/** Only real Google photos, over https, never an arbitrary URL. */
export function safeGooglePhotoUrl(value: unknown): string | null {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port && url.hostname.endsWith('.googleusercontent.com')) {
      return url.href;
    }
  } catch {
    /* initials are used instead */
  }
  return null;
}

/**
 * The signed-in student's one Fire Counsel identity.
 *
 * The profile set in Fire Counsel is authoritative and overrides Google. Only
 * when the student has never set one does the Google account stand in as their
 * profile, name and photo, so their own details show up everywhere, Fire
 * Counsel Social included.
 */
export function mapUnifiedUserToProfile(payload: UnifiedProfileResponse, google: GoogleAccountIdentity = {}): UserProfile {
  if (!payload.user && !payload.profile) {
    throw new Error('The profile service returned no student profile.');
  }
  // New servers return `user`; accepting the raw `profile` row as a fallback
  // keeps an older deployment from crashing while it is being upgraded.
  const u: Partial<UnifiedUser> = payload.user || {};
  const p: UnifiedProfileRow = payload.profile || {};
  const role = payload.role === 'admin' || u.role === 'admin' ? 'admin' : 'student';
  const email = u.email || p.email || '';
  const emailUsername = email ? email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24) : '';
  // Everything the profile holds, in the order the student set it. The email is
  // deliberately NOT part of this chain: it only speaks when neither the
  // profile nor the Google account gives a name.
  const storedName = cleanName(p.preferred_name) || cleanName(p.full_name) || cleanName(u.fullName) || cleanName(u.username) || cleanName(p.username);
  const googleName = cleanName(google.displayName);
  // A server that already resolved the identity wins; otherwise the profile the
  // student set beats the Google name, and the Google name beats the email.
  const fullName = storedName && storedName !== 'New Fire Counsel student'
    ? storedName
    : (googleName || cleanName(emailUsername) || 'Fire Counsel Student');
  const username = u.username || p.username || emailUsername || 'student';
  const fireCounselStudentId = payload.registration?.fireCounselStudentId
    || u.studentId || p.fire_counsel_student_id || undefined;
  const storedAvatar = cleanName(p.avatarUrl, 500) || cleanName(u.avatarUrl, 500) || cleanName(p.avatar_url, 500) || cleanName(p.profile_photo_url, 500);
  return {
    id: u.firebaseUid || u.id || p.firebase_uid || payload.uid || '',
    email,
    username,
    fullName,
    role,
    institution: p.universityName || u.institution || p.institution_name || payload.registration?.institutionName || '',
    academicLevel: p.level || u.academicLevel || p.membership_level || p.academic_level || payload.registration?.academicLevel || '',
    faculty: p.facultyName || u.faculty || p.faculty || '',
    department: p.departmentName || u.department || p.department || '',
    bio: p.bio || u.bio || '',
    headline: u.bio || p.bio || (p.facultyName ? `${p.facultyName} · ${p.universityName || 'Law Student'}` : 'Fire Counsel Law Student'),
    avatarUrl: storedAvatar || safeGooglePhotoUrl(google.photoURL) || null,
    phone: u.phone || p.phone_number || null,
    stateOfOrigin: u.stateOfOrigin || p.state_of_origin || null,
    localGovernmentArea: u.localGovernmentArea || p.local_government_area || null,
    studentNumber: fireCounselStudentId || p.matricNumber || undefined,
    emailNotifications: true,
    inAppNotifications: true,
    createdAt: p.created_at || new Date().toISOString(),
  };
}

/** Reads the currently signed-in Fire Counsel user from Neon using their main Firebase session. */
export async function loadCurrentStudentProfile(): Promise<{
  user: UserProfile;
  registrationCompleted: boolean;
  fireCounselStudentId: string | null;
}> {
  const payload = await apiFetch<UnifiedProfileResponse>('/api/v1/student/profile');
  const fireCounselStudentId = payload.registration?.fireCounselStudentId
    || payload.user?.studentId || payload.profile?.fire_counsel_student_id || null;
  const registration = payload.registration;
  return {
    user: mapUnifiedUserToProfile(payload, googleIdentityFor(currentFirebaseUser())),
    // A completion flag with a non-empty server missing-field list is not
    // complete; the API sends the same list used by Complete Profile.
    registrationCompleted: registration?.completed === true
      && (!Array.isArray(registration.missing) || registration.missing.length === 0),
    fireCounselStudentId,
  };
}

/** The academic levels the server accepts, in the order the form shows them. */
export const ACADEMIC_LEVEL_OPTIONS = Object.freeze([
  '100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level', 'Postgraduate', 'Other',
]);

/**
 * Every field the Student Profile card can edit, saved in one request.
 * Institution, level and state + LGA are written by the same validated
 * registration code Complete Profile uses, so they are always accepted here.
 * on any phone or browser, with no installation binding in the way.
 */
export interface StudentProfilePatch {
  fullName?: string;
  preferredName?: string | null;
  academicLevel?: string;
  institutionId?: string;
  institutionRequest?: string;
  stateOfOrigin?: string;
  localGovernmentArea?: string;
  bio?: string;
  headline?: string;
  avatarUrl?: string | null;
  phone?: string | null;
  faculty?: string;
  department?: string;
  interests?: string[];
}

/** Updates the signed-in student's unified Neon profile. */
export async function updateStudentProfile(patch: StudentProfilePatch): Promise<UserProfile> {
  const payload = await apiFetch<UnifiedProfileResponse>('/api/v1/student/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return mapUnifiedUserToProfile(payload, googleIdentityFor(currentFirebaseUser()));
}

/**
 * Uploads the already-cropped photo bytes and returns the URL the profile now
 * carries. The photo is stored with the profile in Neon and served from this
 * same origin (/media/avatar/…), so nothing depends on a reachable third party.
 */
export async function uploadStudentPhoto(image: Blob): Promise<string> {
  const res = await authorizedFetch('/api/v1/student/photo', {
    method: 'POST',
    headers: { 'Content-Type': image.type || 'image/jpeg' },
    body: image,
  });
  const body = await res.json().catch(() => null) as
    | { data?: { url?: string; user?: { avatarUrl?: string | null } }; error?: unknown; code?: string }
    | null;
  const message = typeof body?.error === 'string'
    ? body.error
    : (body?.error as { message?: string } | undefined)?.message;
  if (!res.ok) throw new ApiError(message || `Could not save your photo (${res.status}).`, res.status, body?.code);
  const url = body?.data?.url || body?.data?.user?.avatarUrl;
  if (!url) throw new ApiError('Your photo was saved but the profile did not come back. Reload the page.', 500, 'PHOTO_URL_MISSING');
  return url;
}

/** A readable sentence for any failure the student can hit while saving. */
export function describeSaveError(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.message) return err.message;
  const message = err instanceof Error ? err.message : '';
  if (/failed to fetch|network ?error|load failed|networkrequestfailed|fetch failed/i.test(message)) {
    return 'We could not reach Fire Counsel. Check your connection and try again.';
  }
  if (/timeout|timed out/i.test(message)) return 'The save timed out. Check your connection and try again.';
  return message || fallback;
}

/** Nigeria states + LGAs and the accepted academic levels, from the profile API. */
export interface ProfileGeoState {
  state: string;
  lgas: string[];
}

export async function loadProfileGeo(): Promise<{ states: ProfileGeoState[]; levels: string[] }> {
  return apiFetch<{ states: ProfileGeoState[]; levels: string[] }>('/api/v1/profile/geo');
}

/** Searchable institution directory used by the profile card's Institution select. */
export interface InstitutionDirectoryEntry {
  id: string;
  name: string;
  commonName?: string | null;
  abbreviation?: string | null;
  state?: string | null;
  city?: string | null;
}

export async function loadInstitutionDirectory(query = ''): Promise<InstitutionDirectoryEntry[]> {
  const rows = await apiFetch<{ data?: InstitutionDirectoryEntry[] } | InstitutionDirectoryEntry[]>(
    `/api/v1/profile/institutions?q=${encodeURIComponent(query)}`
  );
  return Array.isArray(rows) ? rows : rows.data || [];
}

/**
 * Saves registration-block fields (state + LGA, institution membership) through
 * the same validated endpoint Complete Profile uses, for the signed-in student.
 */
export async function saveStudentRegistration(patch: Record<string, unknown>): Promise<void> {
  await apiFetch<unknown>('/api/v1/profile/registration', {
    method: 'POST',
    body: JSON.stringify(patch),
  });
}

/** Sends an unauthenticated visitor straight to Fire Counsel's main /auth.html Google sign-in. */
export function redirectToMainFireCounselSignIn(nextOverride?: string): void {
  const currentNext = nextOverride || getStudentDashboardNextUrl();
  window.location.replace(fireCounselSignInUrl(currentNext));
}

/**
 * An unfinished registration is not a banner the student may ignore: the
 * dashboard closes and sends them to /complete-profile, remembering the tab
 * they asked for. The server's own answer decides, a profile service that
 * cannot answer never traps anyone on a form that could not be saved.
 */
export function redirectToCompleteRegistration(nextOverride?: string): void {
  const next = encodeURIComponent(nextOverride || getStudentDashboardNextUrl());
  window.location.replace(`${FIRE_COUNSEL_URL || ''}/complete-profile?next=${next}`);
}

export function getStudentDashboardNextUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab && tab !== 'overview') {
    return `student-workspace?tab=${encodeURIComponent(tab)}`;
  }
  return 'student-workspace';
}

export async function signOutOfFireCounsel(): Promise<void> {
  await signOutOfGoogle();
  window.location.assign(`${FIRE_COUNSEL_URL || ''}/`);
}
