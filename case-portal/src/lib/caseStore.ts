import { type LegalCase } from '../data/cases';
import { fetchPublishedCases } from './publishedCases';

const DB_NAME = 'fire-counsel-case-portal';
const DB_VERSION = 1;
const META_STORE = 'meta';
const LOCAL_SNAPSHOT_KEY = 'fc_case_portal_offline_library_v1';
const IMAGE_CACHE = 'fire-counsel-case-images-v1';
const PDF_CACHE = 'fire-counsel-case-pdfs-v1';

/** Only records published through Admin Studio are visible to students. */
export interface StoredCase extends LegalCase {
  source: 'published';
  published: true;
  updatedAt: string;
}

export interface LibrarySnapshot {
  key: 'current';
  cases: StoredCase[];
  downloadedAt: string;
}

export interface DownloadResult {
  snapshot: LibrarySnapshot;
  imagesCached: number;
  pdfFilesCached: number;
}

function isDeployedCasesPath(): boolean {
  if (typeof window === 'undefined' || !import.meta.env.PROD) return false;
  const pathname = window.location.pathname;
  return pathname === '/cases' || pathname === '/cases.html' || pathname.startsWith('/cases/');
}

export function placeholderImage(): string {
  return isDeployedCasesPath() ? '/cases/case-placeholder.svg' : '/case-placeholder.svg';
}

function emptyCase(): LegalCase {
  return {
    id: '',
    title: '',
    shortTitle: '',
    citation: '',
    court: '',
    courtHandle: '@fire_counsel',
    courtCode: 'FC',
    year: new Date().getFullYear(),
    subject: 'Constitutional',
    jurisdiction: 'Nigeria',
    judges: '',
    image: placeholderImage(),
    imageAlt: 'Fire Counsel case placeholder',
    headlinePrinciple: '',
    summaryHook: '',
    facts: [''],
    issues: [''],
    held: [''],
    ratio: '',
    obiterDicta: '',
    fullText: '',
    statutes: [],
    examKeywords: [],
    views: 0,
    likes: 0,
    saves: 0,
    shares: 0,
    trendingLabel: 'Published case',
    accentColor: '#FF8A00',
    application: {
      examFocus: '',
      realLife: [{ title: '', description: '' }],
      examSteps: [''],
      distinguishWith: '',
    },
    comments: [],
  };
}

export function slugifyCase(value: string): string {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || `case-${Date.now()}`;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value == null ? fallback : String(value);
}

function stringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean);
  if (typeof value === 'string') return value.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean);
  return [];
}

function numberValue(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeUrl(value: unknown, caseFile = false): string {
  const raw = text(value).trim();
  if (!raw) return '';
  if (caseFile && /^\/(?:case-files|cases\/files)\/[a-z0-9-]+\.pdf$/i.test(raw)) return raw;
  try {
    const url = new URL(raw);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : '';
  } catch {
    return '';
  }
}

function imageValue(value: unknown): string {
  const fallback = placeholderImage();
  const image = text(value).trim() || fallback;
  if (image === '/case-placeholder.svg' || image === '/cases/case-placeholder.svg') return fallback;
  // The production bundle keeps the bundled artwork below /cases. This is
  // artwork only; it never makes a bundled case record visible to students.
  if (isDeployedCasesPath() && image.startsWith('/src/assets/')) return `/cases${image}`;
  if (image.startsWith('/') || /^https?:\/\//i.test(image) || /^data:image\/(?:jpeg|png|webp);base64,/i.test(image)) {
    return image;
  }
  return fallback;
}

function normaliseComments(value: unknown): LegalCase['comments'] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 100).map((item, index) => {
    const comment = item && typeof item === 'object' ? item as Record<string, unknown> : {};
    return {
      id: text(comment.id) || `comment-${index}`,
      author: text(comment.author) || 'Student',
      handle: text(comment.handle) || '@law_student',
      role: text(comment.role) || 'Fire Counsel Member',
      avatarInitials: text(comment.avatarInitials) || 'FC',
      avatarBg: text(comment.avatarBg) || '#EA580C',
      text: text(comment.text),
      timestamp: text(comment.timestamp),
      likes: numberValue(comment.likes),
    };
  }).filter((comment) => comment.text);
}

/** Normalise one public API record without trusting browser-authored data. */
export function normaliseCase(value: unknown): StoredCase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Each published case must be an object.');
  }
  const raw = value as Partial<LegalCase> & {
    source?: unknown;
    published?: unknown;
    updatedAt?: unknown;
    obiter_dicta?: unknown;
    full_text?: unknown;
  };
  const base = emptyCase();
  const title = text(raw.title || raw.shortTitle).trim();
  if (!title) throw new Error('Every published case needs a case title.');
  const application = raw.application && typeof raw.application === 'object' ? raw.application : base.application;
  const id = slugifyCase(text(raw.id) || title);
  return {
    ...base,
    ...raw,
    id,
    title,
    shortTitle: text(raw.shortTitle) || title,
    citation: text(raw.citation),
    court: text(raw.court),
    courtHandle: text(raw.courtHandle) || '@fire_counsel',
    courtCode: text(raw.courtCode) || 'FC',
    year: (() => {
      const year = numberValue(raw.year, new Date().getFullYear());
      return year >= 1000 && year <= 3000 ? year : new Date().getFullYear();
    })(),
    subject: (['Constitutional', 'Contract', 'Tort', 'Criminal', 'Land Law', 'Other'].includes(raw.subject || '')
      ? raw.subject
      : 'Constitutional') as LegalCase['subject'],
    pdfUrl: safeUrl(raw.pdfUrl, true) || undefined,
    officialUrl: safeUrl(raw.officialUrl) || undefined,
    jurisdiction: text(raw.jurisdiction) || 'Nigeria',
    judges: text(raw.judges),
    image: imageValue(raw.image),
    imageAlt: text(raw.imageAlt) || title,
    headlinePrinciple: text(raw.headlinePrinciple),
    summaryHook: text(raw.summaryHook) || text(raw.ratio).slice(0, 240),
    facts: stringArray(raw.facts).length ? stringArray(raw.facts) : [''],
    issues: stringArray(raw.issues).length ? stringArray(raw.issues) : [''],
    held: stringArray(raw.held).length ? stringArray(raw.held) : [''],
    ratio: text(raw.ratio),
    obiterDicta: text(raw.obiterDicta ?? raw.obiter_dicta),
    fullText: text(raw.fullText ?? raw.full_text),
    statutes: stringArray(raw.statutes),
    examKeywords: stringArray(raw.examKeywords),
    views: numberValue(raw.views),
    likes: numberValue(raw.likes),
    saves: numberValue(raw.saves),
    shares: numberValue(raw.shares),
    trendingLabel: text(raw.trendingLabel) || 'Published case',
    accentColor: text(raw.accentColor) || '#FF8A00',
    application: {
      examFocus: text(application.examFocus),
      realLife: Array.isArray(application.realLife) && application.realLife.length
        ? application.realLife.map((scenario) => ({
            title: text(scenario?.title),
            description: text(scenario?.description),
          }))
        : [{ title: '', description: '' }],
      examSteps: stringArray(application.examSteps).length ? stringArray(application.examSteps) : [''],
      distinguishWith: text(application.distinguishWith),
    },
    comments: normaliseComments(raw.comments),
    source: 'published',
    published: true,
    updatedAt: text(raw.updatedAt) || new Date().toISOString(),
  };
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      // The old cases object store is deliberately unused. Existing local
      // authoring records are ignored; only the published meta snapshot remains.
      if (!database.objectStoreNames.contains(META_STORE)) {
        database.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open the offline case database.'));
  });
}

async function idbRequest<T>(storeName: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  return new Promise<T>((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const request = operation(transaction.objectStore(storeName));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('The offline case database request failed.'));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('The offline case database transaction failed.'));
    };
  });
}

async function idbPutMeta(value: LibrarySnapshot): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(META_STORE, 'readwrite');
    transaction.objectStore(META_STORE).put(value);
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not save the offline library state.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('The offline library save was stopped.'));
    };
  });
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined') return fallback;
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key: string, value: unknown): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // IndexedDB remains available when localStorage is full or private.
  }
}

/** Read only published records, including when upgrading an older snapshot. */
function publishedSnapshot(value: unknown): LibrarySnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as { cases?: unknown; downloadedAt?: unknown };
  if (!Array.isArray(candidate.cases)) return null;
  const cases: StoredCase[] = [];
  for (const item of candidate.cases) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { source?: unknown; published?: unknown; sample?: unknown; portal_status?: string | null };
    if (record.source !== 'published' || record.published === false || record.sample === true
      || (record.portal_status && record.portal_status !== 'published')) continue;
    try {
      cases.push(normaliseCase(item));
    } catch {
      // A malformed legacy row must not make the whole offline library fail.
    }
  }
  return {
    key: 'current',
    cases,
    downloadedAt: typeof candidate.downloadedAt === 'string' ? candidate.downloadedAt : new Date(0).toISOString(),
  };
}

function snapshotTimestamp(snapshot: LibrarySnapshot | null): number {
  const timestamp = snapshot ? Date.parse(snapshot.downloadedAt) : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

async function readSnapshot(): Promise<LibrarySnapshot | null> {
  let indexed: LibrarySnapshot | null = null;
  try {
    const stored = await idbRequest<unknown>(META_STORE, 'readonly', (store) => store.get('current') as IDBRequest<unknown>);
    indexed = publishedSnapshot(stored);
  } catch {
    // Use the localStorage fallback below.
  }
  const local = publishedSnapshot(readLocal<unknown>(LOCAL_SNAPSHOT_KEY, null));
  // Each backend can be the only successful write during a previous sync.
  // Choose the newest valid snapshot rather than letting an older IndexedDB
  // row hide a newer localStorage snapshot (or vice versa).
  if (indexed && local) return snapshotTimestamp(local) > snapshotTimestamp(indexed) ? local : indexed;
  return indexed || local;
}

async function writeSnapshot(snapshot: LibrarySnapshot): Promise<LibrarySnapshot> {
  const published = publishedSnapshot(snapshot);
  if (!published) throw new Error('The offline library snapshot is invalid.');
  try {
    await idbPutMeta(published);
  } catch {
    // localStorage is the fallback for browsers without IndexedDB.
  }
  writeLocal(LOCAL_SNAPSHOT_KEY, published);
  return published;
}

/** Cases visible in the portal: the last published snapshot only. */
export async function getAvailableCases(): Promise<StoredCase[]> {
  const snapshot = await readSnapshot();
  return snapshot?.cases || [];
}

export async function getLibrarySnapshot(): Promise<LibrarySnapshot | null> {
  return readSnapshot();
}

async function cacheCaseImages(cases: StoredCase[]): Promise<number> {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined') return 0;
  let cache: Cache;
  try {
    cache = await caches.open(IMAGE_CACHE);
  } catch {
    return 0;
  }
  let cached = 0;
  for (const item of cases) {
    if (!item.image || item.image.startsWith('data:')) {
      cached += 1;
      continue;
    }
    try {
      const url = new URL(item.image, window.location.href).href;
      // Revalidate on every automatic sync so a replaced image at the same
      // URL is not hidden by the previous offline copy.
      const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      cached += 1;
    } catch {
      // A missing image must not prevent the textual case library downloading.
    }
  }
  return cached;
}

/** Cache judgment PDFs automatically during the entry/reload sync. */
async function cacheCasePdfs(cases: StoredCase[]): Promise<number> {
  if (typeof caches === 'undefined' || typeof fetch === 'undefined' || typeof window === 'undefined') return 0;
  let cache: Cache;
  try {
    cache = await caches.open(PDF_CACHE);
  } catch {
    return 0;
  }
  let cached = 0;
  for (const item of cases) {
    if (!item.pdfUrl) continue;
    try {
      const url = new URL(item.pdfUrl, window.location.href);
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/cases/files/')) continue;
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      cached += 1;
    } catch {
      // A missing PDF must not prevent the text library from updating.
    }
  }
  return cached;
}

/**
 * Replace the offline snapshot with the current Admin Studio published set.
 * A failed request is allowed to propagate so the previous snapshot is retained.
 */
export async function syncPublishedCases({ cacheFiles = true }: { cacheFiles?: boolean } = {}): Promise<DownloadResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Reconnect to update the published case library.');
  }
  const records = await fetchPublishedCases();
  const cases = records.map((item) => normaliseCase(item));
  const snapshot = await writeSnapshot({
    key: 'current',
    cases,
    downloadedAt: new Date().toISOString(),
  });
  const imagesCached = await cacheCaseImages(snapshot.cases);
  const pdfFilesCached = cacheFiles ? await cacheCasePdfs(snapshot.cases) : 0;
  return { snapshot, imagesCached, pdfFilesCached };
}

/** Register the app shell worker; the worker is optional on older browsers. */
export async function registerCasePortalWorker(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const deployedCasesPath = isDeployedCasesPath();
  const workerUrl = deployedCasesPath ? '/cases/sw.js' : '/sw.js';
  const scope = deployedCasesPath ? '/cases/' : '/';
  try {
    const registration = await navigator.serviceWorker.register(workerUrl, { scope });
    return Boolean(registration);
  } catch {
    return false;
  }
}
