// Fire Counsel Unified API Client for Student Workspace & Dashboard.
// Uses Fire Counsel's single Firebase Auth session + single Express API (/api/v1/*)
// on the same Render origin. NO separate student-side auth gate or backend.
import type { UserProfile } from '../shared/types.ts';
import { FIRE_COUNSEL_URL } from './fireCounselSite.ts';
import { currentIdToken, fireCounselSignInUrl, signOutOfGoogle } from './firebase.ts';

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

interface UnifiedProfileResponse {
  user: {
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
  };
  profile?: {
    universityName?: string;
    facultyName?: string;
    departmentName?: string;
    level?: string;
    matricNumber?: string;
    avatarUrl?: string | null;
    bio?: string;
  } | null;
  registration?: { completed?: boolean; fireCounselStudentId?: string | null; status?: string };
  role?: 'student' | 'admin';
}

/** Maps Fire Counsel's unified Neon user profile into the workspace UserProfile shape. */
export function mapUnifiedUserToProfile(payload: UnifiedProfileResponse): UserProfile {
  const u = payload.user;
  const p = payload.profile;
  const role = payload.role === 'admin' || u.role === 'admin' ? 'admin' : 'student';
  const fullName = u.fullName && u.fullName !== 'New Fire Counsel student' ? u.fullName : (u.username || 'Law Student');
  const username = u.username || (u.email ? u.email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 24) : 'student');
  const fireCounselStudentId = payload.registration?.fireCounselStudentId || u.studentId || undefined;
  return {
    id: u.firebaseUid || u.id,
    email: u.email || '',
    username,
    fullName,
    role,
    institution: p?.universityName || u.institution || '',
    academicLevel: p?.level || u.academicLevel || '',
    faculty: p?.facultyName || u.faculty || '',
    department: p?.departmentName || u.department || '',
    bio: p?.bio || u.bio || '',
    headline: u.bio || (p?.facultyName ? `${p.facultyName} · ${p.universityName || 'Law Student'}` : 'Fire Counsel Law Student'),
    avatarUrl: p?.avatarUrl || u.avatarUrl || null,
    studentNumber: fireCounselStudentId || p?.matricNumber || undefined,
    emailNotifications: true,
    inAppNotifications: true,
    createdAt: new Date().toISOString(),
  };
}

/** Reads the currently signed-in Fire Counsel user from Neon using their main Firebase session. */
export async function loadCurrentStudentProfile(): Promise<{
  user: UserProfile;
  registrationCompleted: boolean;
  fireCounselStudentId: string | null;
}> {
  const payload = await apiFetch<UnifiedProfileResponse>('/api/v1/student/profile');
  const fireCounselStudentId = payload.registration?.fireCounselStudentId || payload.user?.studentId || null;
  return {
    user: mapUnifiedUserToProfile(payload),
    registrationCompleted: Boolean(payload.registration?.completed),
    fireCounselStudentId,
  };
}

/** Updates the signed-in student's unified Neon profile. */
export async function updateStudentProfile(patch: {
  fullName?: string;
  academicLevel?: string;
  bio?: string;
}): Promise<UserProfile> {
  const payload = await apiFetch<UnifiedProfileResponse>('/api/v1/student/profile', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return mapUnifiedUserToProfile(payload);
}

/** Sends an unauthenticated visitor straight to Fire Counsel's main /auth.html Google sign-in. */
export function redirectToMainFireCounselSignIn(nextOverride?: string): void {
  const currentNext = nextOverride || getStudentDashboardNextUrl();
  window.location.replace(fireCounselSignInUrl(currentNext));
}

/**
 * An unfinished registration is not a banner the student may ignore: the
 * dashboard closes and sends them to /complete-profile, remembering the tab
 * they asked for. The server's own answer decides — a profile service that
 * cannot answer never traps anyone on a form that could not be saved.
 */
export function redirectToCompleteRegistration(nextOverride?: string): void {
  const next = encodeURIComponent(nextOverride || getStudentDashboardNextUrl());
  window.location.replace(`${FIRE_COUNSEL_URL || ''}/complete-profile.html?next=${next}`);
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
  window.location.assign(`${FIRE_COUNSEL_URL || ''}/index.html`);
}
