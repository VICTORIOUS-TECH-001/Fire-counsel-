import { type CaseSubject, type LegalCase } from '../data/cases';

// These are artwork assets only. Published case records never come from the
// bundled SAMPLE_CASES array, so removing that fallback cannot change the
// reader's visual design.
const PUBLISHED_CASE_IMAGES = [
  'case_donoghue_bottle_1798733452186.jpg',
  'case_abacha_courthouse_1798733453190.jpg',
  'case_carlill_scales_1798733452352.jpg',
  'case_dudley_ocean_1798733451951.jpg',
  'case_ajilo_deeds_1798733454212.jpg',
  'case_hadley_mill_1798733452961.jpg',
];

export interface PublishedCaseRecord {
  id?: string | number;
  slug?: string;
  case_name?: string;
  citation?: string | null;
  court?: string | null;
  jurisdiction?: string | null;
  year?: number | null;
  subject_area?: string | null;
  summary?: string | null;
  material_facts?: string | null;
  legal_issues?: string | null;
  decision?: string | null;
  ratio_decidendi?: string | null;
  obiter_dicta?: string | null;
  full_text?: string | null;
  topics?: string[] | null;
  keywords?: string[] | null;
  bench?: string | null;
  counsel?: string | null;
  views?: number | null;
  pdf_storage?: string | boolean | null;
  has_file?: boolean;
  file_path?: string | null;
  offline_pdf_url?: string | null;
  full_judgment_url?: string | null;
  portal_status?: string | null;
  sample?: boolean;
}

interface PublishedCasePage {
  cases?: PublishedCaseRecord[];
  total?: number;
  sample?: boolean;
  data?: PublishedCasePage;
}

interface PublishedCaseDetail {
  case?: PublishedCaseRecord;
  data?: { case?: PublishedCaseRecord };
}

const PAGE_SIZE = 48;
const MAX_PAGES = 200;
const SUBJECTS: CaseSubject[] = ['Constitutional', 'Contract', 'Tort', 'Criminal', 'Land Law'];

function paragraphs(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((part) => String(part)).filter(Boolean);
  return String(value || '').split(/\n{2,}|\r?\n/).map((part) => part.trim()).filter(Boolean);
}

function subjectFor(record: PublishedCaseRecord): CaseSubject {
  const subject = [record.subject_area, ...(record.topics || [])].join(' ').toLowerCase();
  if (subject.includes('constitution')) return 'Constitutional';
  if (subject.includes('contract')) return 'Contract';
  if (subject.includes('criminal') || subject.includes('crime')) return 'Criminal';
  if (subject.includes('land') || subject.includes('property')) return 'Land Law';
  if (subject.includes('tort') || subject.includes('negligence')) return 'Tort';
  return 'Other';
}

function safeExternalUrl(value: unknown): string | undefined {
  try {
    const url = new URL(String(value || ''));
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function pdfUrlFor(record: PublishedCaseRecord): string | undefined {
  // Prefer the portal-scoped alias: the service worker can then serve this PDF
  // offline. Retain the original route as a fallback for older API responses.
  if (record.offline_pdf_url && /^\/cases\/files\/[a-z0-9-]+\.pdf$/i.test(record.offline_pdf_url)) return record.offline_pdf_url;
  if ((record.pdf_storage || record.has_file || record.file_path || record.offline_pdf_url) && record.slug) {
    return `/cases/files/${encodeURIComponent(record.slug)}.pdf`;
  }
  if (record.file_path && /^\/case-files\/[a-z0-9-]+\.pdf$/i.test(record.file_path)) return record.file_path;
  return undefined;
}

function isPublishedRecord(record: PublishedCaseRecord): boolean {
  return !record.sample && (!record.portal_status || record.portal_status === 'published');
}

function assertPublishedRecords(records: PublishedCaseRecord[]): void {
  if (records.some((record) => record.sample)) {
    throw new Error('The published case API is using its sample fallback.');
  }
  if (records.some((record) => !isPublishedRecord(record))) {
    throw new Error('The published case API returned an unpublished record.');
  }
}

/** Convert the existing public case API into the portal's reader model. */
export function publishedCaseToLegalCase(record: PublishedCaseRecord): LegalCase {
  const title = String(record.case_name || 'Untitled case');
  const citation = String(record.citation || '');
  const court = String(record.court || 'Court not specified');
  const year = Number(record.year) || 0;
  const slug = String(record.slug || title);
  const facts = paragraphs(record.material_facts);
  const issues = paragraphs(record.legal_issues);
  const held = paragraphs(record.decision);
  const ratio = String(record.ratio_decidendi || record.decision || record.summary || '');
  const summary = String(record.summary || record.decision || facts[0] || '');
  const topics = [...(record.topics || []), ...(record.keywords || [])].filter(Boolean);
  const imageIndex = [...slug].reduce((sum, character) => sum + character.charCodeAt(0), 0) % PUBLISHED_CASE_IMAGES.length;
  const image = `${import.meta.env.BASE_URL}src/assets/images/${PUBLISHED_CASE_IMAGES[imageIndex]}`;

  return {
    id: slug,
    title,
    shortTitle: title,
    citation,
    court,
    courtHandle: '@firecounsel',
    courtCode: court.split(/\s+/).map((word) => word[0]).join('').slice(0, 3).toUpperCase() || 'FC',
    year,
    subject: subjectFor(record),
    jurisdiction: String(record.jurisdiction || 'Nigeria'),
    judges: String(record.bench || 'Not specified'),
    image,
    imageAlt: `${title} case library illustration`,
    headlinePrinciple: ratio.split(/[.!?]/)[0] || summary,
    summaryHook: summary,
    facts: facts.length ? facts : [summary || 'No material facts are available for this case.'],
    issues: issues.length ? issues : ['The legal issues are not separately recorded.'],
    held: held.length ? held : [ratio || summary || 'No holding is available for this case.'],
    ratio,
    obiterDicta: String(record.obiter_dicta || ''),
    fullText: String(record.full_text || ''),
    statutes: topics.length ? topics : ['Reported case law'],
    examKeywords: topics,
    views: Number(record.views) || 0,
    likes: 0,
    saves: 0,
    shares: 0,
    pdfUrl: pdfUrlFor(record),
    officialUrl: safeExternalUrl(record.full_judgment_url),
    trendingLabel: 'Published case',
    accentColor: '#FF8A00',
    application: {
      examFocus: summary || ratio,
      realLife: [],
      examSteps: ['Read the material facts and identify the relevant legal issue.', `Review the decision: ${record.decision || 'No decision recorded.'}`, 'Compare the stated ratio with the facts of the problem.'],
      distinguishWith: '',
    },
    comments: [],
  };
}

function pageData(payload: unknown): PublishedCasePage {
  const page = payload as PublishedCasePage;
  return page?.data && typeof page.data === 'object' ? page.data : page;
}

async function requestJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Published cases are unavailable (${response.status}).`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Fetch published records when online; callers retain their offline fallback. */
export async function fetchPublishedCases(signal?: AbortSignal): Promise<LegalCase[]> {
  const first = pageData(await requestJson(`/api/v1/public/cases?limit=${PAGE_SIZE}&page=1&include_full_text=1`, signal));
  if (!Array.isArray(first.cases)) throw new Error('The published case response is invalid.');
  if (first.sample) throw new Error('The published case API is using its sample fallback.');
  assertPublishedRecords(first.cases);
  const records = [...first.cases];
  const total = Number(first.total);
  const pages = Number.isFinite(total) && total > records.length
    ? Math.min(Math.ceil(total / PAGE_SIZE), MAX_PAGES)
    : 1;
  for (let page = 2; page <= pages; page += 1) {
    const next = pageData(await requestJson(`/api/v1/public/cases?limit=${PAGE_SIZE}&page=${page}&include_full_text=1`, signal));
    if (!Array.isArray(next.cases)) throw new Error('The published case response is invalid.');
    if (next.sample) throw new Error('The published case API is using its sample fallback.');
    assertPublishedRecords(next.cases);
    records.push(...next.cases);
  }
  return records.map(publishedCaseToLegalCase);
}

/** Fetch one published case for a clean /cases/<slug> link. */
export async function fetchPublishedCaseBySlug(slug: string, signal?: AbortSignal): Promise<LegalCase | null> {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const payload = await requestJson(`/api/v1/public/cases/${encodeURIComponent(slug)}`, signal) as PublishedCaseDetail;
  const record = payload?.data?.case || payload.case;
  // The unconfigured development API can return a clearly marked sample
  // detail. It is not an Admin Studio publication and must not bypass the
  // student portal's published-only rule.
  return record && isPublishedRecord(record) ? publishedCaseToLegalCase(record) : null;
}
