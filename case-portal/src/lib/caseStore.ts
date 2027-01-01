import { SAMPLE_CASES, type LegalCase } from '../data/cases';
import { fetchPublishedCases } from './publishedCases';

export const CASE_PACK_FORMAT = 'fire-counsel-case-pack';
export const CASE_PACK_VERSION = 1;

const DB_NAME = 'fire-counsel-case-portal';
const DB_VERSION = 1;
const CASES_STORE = 'cases';
const META_STORE = 'meta';
const LOCAL_CASES_KEY = 'fc_case_portal_offline_cases_v1';
const LOCAL_SNAPSHOT_KEY = 'fc_case_portal_offline_library_v1';
const IMAGE_CACHE = 'fire-counsel-case-images-v1';
const PDF_CACHE = 'fire-counsel-case-pdfs-v1';

export type CaseSource = 'bundled' | 'published' | 'admin' | 'imported';

export interface StoredCase extends LegalCase {
  source: CaseSource;
  published: boolean;
  updatedAt: string;
}

export interface LibrarySnapshot {
  key: 'current';
  cases: StoredCase[];
  downloadedAt: string;
}

export interface CasePack {
  format: typeof CASE_PACK_FORMAT;
  version: number;
  exportedAt: string;
  cases: StoredCase[];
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

/** A complete, harmless starting point for the offline admin form. */
export function blankCase(): LegalCase {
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
    trendingLabel: 'Admin case',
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
  // Drive data and older case packs use root-relative source paths. The
  // production bundle copies those files below /cases, so normalize them here
  // as well as in the Vite output rewrite.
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

/** Normalise imported data instead of trusting arbitrary JSON in the browser. */
export function normaliseCase(value: unknown, source: CaseSource = 'imported'): StoredCase {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Each case in a case pack must be an object.');
  }
  const raw = value as Partial<LegalCase> & {
    source?: CaseSource;
    published?: boolean;
    updatedAt?: string;
    obiter_dicta?: unknown;
    full_text?: unknown;
  };
  const base = blankCase();
  const title = text(raw.title || raw.shortTitle).trim();
  if (!title) throw new Error('Every case needs a case title.');
  const application = raw.application && typeof raw.application === 'object' ? raw.application : base.application;
  const id = slugifyCase(text(raw.id) || title);
  const normalised: StoredCase = {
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
    trendingLabel: text(raw.trendingLabel) || 'Admin case',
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
    source,
    published: raw.published !== false,
    updatedAt: text(raw.updatedAt) || new Date().toISOString(),
  };
  return normalised;
}

function bundledCases(): StoredCase[] {
  return SAMPLE_CASES.map((item) => normaliseCase(item, 'bundled'));
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is unavailable.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(CASES_STORE)) {
        database.createObjectStore(CASES_STORE, { keyPath: 'id' });
      }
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

async function idbPutCases(cases: StoredCase[]): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(CASES_STORE, 'readwrite');
    const store = transaction.objectStore(CASES_STORE);
    // This is a replace operation, not an append: deleting the final case
    // must remove its IndexedDB row too, rather than leaving it resurrected
    // ahead of the localStorage fallback on the next read.
    store.clear();
    cases.forEach((item) => store.put(item));
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not save the offline cases.'));
    };
    transaction.onabort = () => {
      database.close();
      reject(transaction.error || new Error('The offline case save was stopped.'));
    };
  });
}

async function idbPutMeta(value: LibrarySnapshot | null): Promise<void> {
  const database = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(META_STORE, 'readwrite');
    const store = transaction.objectStore(META_STORE);
    if (value) store.put(value);
    else store.delete('current');
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => {
      database.close();
      reject(transaction.error || new Error('Could not save the offline library state.'));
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

async function readCustomCases(): Promise<StoredCase[]> {
  try {
    const rows = await idbRequest<StoredCase[]>(CASES_STORE, 'readonly', (store) => store.getAll() as IDBRequest<StoredCase[]>);
    // An empty IndexedDB result is authoritative: it represents a deleted
    // final case. Only an IndexedDB error should use the localStorage mirror.
    if (Array.isArray(rows)) return rows.map((item) => normaliseCase(item, item.source || 'admin'));
  } catch {
    // Fall through to localStorage on browsers without IndexedDB.
  }
  const local = readLocal<StoredCase[]>(LOCAL_CASES_KEY, []);
  return Array.isArray(local) ? local.map((item) => normaliseCase(item, item.source || 'admin')) : [];
}

async function writeCustomCases(cases: StoredCase[]): Promise<void> {
  try {
    await idbPutCases(cases);
  } catch {
    // The localStorage mirror below still gives offline authoring a fallback.
  }
  writeLocal(LOCAL_CASES_KEY, cases);
}

async function readSnapshot(): Promise<LibrarySnapshot | null> {
  try {
    const snapshot = await idbRequest<LibrarySnapshot | undefined>(META_STORE, 'readonly', (store) => store.get('current') as IDBRequest<LibrarySnapshot | undefined>);
    if (snapshot && Array.isArray(snapshot.cases)) return snapshot;
  } catch {
    // Use the local fallback below.
  }
  const local = readLocal<LibrarySnapshot | null>(LOCAL_SNAPSHOT_KEY, null);
  return local && Array.isArray(local.cases) ? local : null;
}

async function writeSnapshot(snapshot: LibrarySnapshot | null): Promise<void> {
  try {
    await idbPutMeta(snapshot);
  } catch {
    // localStorage is the fallback for this small metadata record.
  }
  writeLocal(LOCAL_SNAPSHOT_KEY, snapshot);
}

/** Keep downloaded published/bundled records when local authoring changes. */
async function updateSnapshotAfterLocalChange(): Promise<void> {
  const snapshot = await readSnapshot();
  if (!snapshot) return;
  const custom = await readCustomCases();
  const retained = snapshot.cases.filter((item) => item.source === 'bundled' || item.source === 'published');
  await writeSnapshot({ ...snapshot, cases: [...retained, ...custom] });
}

function mergeAvailableCases(
  saved: StoredCase[],
  published: StoredCase[],
  custom: StoredCase[],
): StoredCase[] {
  const byId = new Map<string, StoredCase>();
  // A downloaded snapshot can contain published records. The caller supplies
  // either fresh API records or the saved ones as the offline fallback.
  saved.filter((item) => item.source !== 'published')
    .forEach((item) => byId.set(item.id, normaliseCase(item, item.source)));
  published.forEach((item) => byId.set(item.id, normaliseCase(item, 'published')));
  // Locally authored and imported cases always win over server records.
  custom.forEach((item) => byId.set(item.id, item));
  return [...byId.values()];
}

/** Cases visible in the portal, including published and offline case data. */
export async function getAvailableCases({ refreshPublished = false }: { refreshPublished?: boolean } = {}): Promise<StoredCase[]> {
  const [custom, snapshot] = await Promise.all([readCustomCases(), readSnapshot()]);
  const saved = snapshot?.cases || bundledCases();
  let published = saved.filter((item) => item.source === 'published');
  if (refreshPublished && typeof navigator !== 'undefined' && navigator.onLine) {
    try {
      published = (await fetchPublishedCases()).map((item) => normaliseCase(item, 'published'));
    } catch {
      // The bundled cases and any downloaded snapshot remain searchable.
    }
  }
  return mergeAvailableCases(saved, published, custom);
}

export async function getCustomCases(): Promise<StoredCase[]> {
  return readCustomCases();
}

export async function getLibrarySnapshot(): Promise<LibrarySnapshot | null> {
  return readSnapshot();
}

/** Save an admin case locally. This function never performs a network request. */
export async function saveLocalCase(input: LegalCase, existingId?: string): Promise<StoredCase> {
  const custom = await readCustomCases();
  const id = existingId || input.id || slugifyCase(input.title);
  let uniqueId = id;
  if (!existingId && custom.some((item) => item.id === id)) {
    let suffix = 2;
    while (custom.some((item) => item.id === `${id}-${suffix}`)) suffix += 1;
    uniqueId = `${id}-${suffix}`;
  }
  const record = normaliseCase({ ...input, id: uniqueId }, 'admin');
  record.published = true;
  record.updatedAt = new Date().toISOString();
  const next = [...custom.filter((item) => item.id !== uniqueId), record];
  await writeCustomCases(next);
  await updateSnapshotAfterLocalChange();
  return record;
}

export async function deleteLocalCase(id: string): Promise<void> {
  const custom = await readCustomCases();
  await writeCustomCases(custom.filter((item) => item.id !== id));
  await updateSnapshotAfterLocalChange();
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
  for (const item of cases.slice(0, 40)) {
    if (!item.image || item.image.startsWith('data:')) {
      cached += 1;
      continue;
    }
    try {
      const url = new URL(item.image, window.location.href).href;
      if (await cache.match(url)) {
        cached += 1;
        continue;
      }
      const response = await fetch(url, { mode: 'cors' });
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      cached += 1;
    } catch {
      // A missing image must not prevent the textual case library downloading.
    }
  }
  return cached;
}

/** Cache judgment PDFs in the portal's own Cache Storage namespace. */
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
      // The original /case-files route remains public, but the portal alias is
      // inside this worker's scope and is the copy used for offline reading.
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/cases/files/')) continue;
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) continue;
      await cache.put(url, response.clone());
      cached += 1;
    } catch {
      // A missing or cross-origin judgment must not prevent the text sync.
    }
  }
  return cached;
}

/**
 * Download the current published set and merge it into this device's snapshot.
 * A successful response is authoritative, including removals and edits. If the
 * request fails, the previous snapshot is left untouched for offline use.
 */
export async function syncPublishedCases({ cacheFiles = true }: { cacheFiles?: boolean } = {}): Promise<DownloadResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('You are offline. Reconnect to update the published case library.');
  }
  const [custom, snapshot] = await Promise.all([readCustomCases(), readSnapshot()]);
  // Do not catch this request here: callers must not mistake a failed refresh
  // for a successful download or overwrite a good offline snapshot with stale data.
  const published = (await fetchPublishedCases()).map((item) => normaliseCase(item, 'published'));
  const saved = snapshot?.cases || bundledCases();
  const cases = mergeAvailableCases(saved, published, custom);
  const nextSnapshot: LibrarySnapshot = {
    key: 'current',
    cases,
    downloadedAt: new Date().toISOString(),
  };
  await writeSnapshot(nextSnapshot);
  // Keep locally authored/imported records in their own store as well as in the
  // complete snapshot, so later local edits do not discard downloaded cases.
  await writeCustomCases(cases.filter((item) => item.source !== 'bundled' && item.source !== 'published'));
  const imagesCached = await cacheCaseImages(cases);
  const pdfFilesCached = cacheFiles ? await cacheCasePdfs(cases) : 0;
  return { snapshot: nextSnapshot, imagesCached, pdfFilesCached };
}

/** Download the complete searchable library, images and available PDFs. */
export async function downloadLibraryForOfflineUse(): Promise<DownloadResult> {
  return syncPublishedCases();
}

export function makeCasePack(cases: StoredCase[]): CasePack {
  return {
    format: CASE_PACK_FORMAT,
    version: CASE_PACK_VERSION,
    exportedAt: new Date().toISOString(),
    cases: cases.map((item) => normaliseCase(item, item.source === 'bundled' ? 'imported' : item.source)),
  };
}

export async function importCasePack(contents: string): Promise<StoredCase[]> {
  if (contents.length > 10_000_000) {
    throw new Error('Case packs must be 10 MB or smaller.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  const pack = parsed as Partial<CasePack>;
  if (pack?.format !== CASE_PACK_FORMAT || !Array.isArray(pack.cases)) {
    throw new Error('Choose a Fire Counsel case pack (.json) exported from Case Studio.');
  }
  if (pack.version !== CASE_PACK_VERSION) {
    throw new Error(`This case pack version (${String(pack.version)}) is not supported.`);
  }
  const imported = pack.cases.map((item) => normaliseCase(item, 'imported'));
  if (!imported.length) throw new Error('This case pack does not contain any cases.');
  const custom = await readCustomCases();
  const byId = new Map(custom.map((item) => [item.id, item]));
  imported.forEach((item) => {
    byId.set(item.id, { ...item, source: 'imported', published: true, updatedAt: new Date().toISOString() });
  });
  await writeCustomCases([...byId.values()]);
  await updateSnapshotAfterLocalChange();
  return imported;
}

/** Register the app shell worker; the worker is optional on older browsers. */
export async function registerCasePortalWorker(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  const deployedCasesPath = isDeployedCasesPath();
  const workerUrl = deployedCasesPath ? '/cases/sw.js' : '/sw.js';
  const scope = deployedCasesPath ? '/cases/' : '/';
  try {
    // Registration resolves when the worker is registered; it need not wait for
    // a browser-specific `ready` promise (which can remain pending across
    // reloads when another installer registered the same scoped worker).
    const registration = await navigator.serviceWorker.register(workerUrl, { scope });
    return Boolean(registration);
  } catch {
    return false;
  }
}
