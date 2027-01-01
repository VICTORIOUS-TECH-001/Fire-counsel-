// Deep links for one case.
//
// Every case has exactly one public address — /cases/<slug> — and it is the
// same address the server-rendered page (backend/src/services/cases/render.js)
// advertises as canonical. The portal therefore:
//
//   1. reads /cases/<slug> on entry and opens that case,
//   2. pushes the same address into the history when a student opens a case,
//   3. hands the same address to the share sheet, and
//   4. writes the case title, description, canonical link and Article JSON-LD
//      into <head> so a crawler that runs the app still sees case-specific
//      metadata.
//
// Google's primary path is still the Express case page and the sitemap entry;
// this keeps the browser and the share sheet pointed at that same URL.
import type { LegalCase } from '../data/cases';

const SITE_NAME = 'Fire Counsel Ai';
const SITE_ORIGIN = 'https://firecounselai.com.ng';
const PORTAL_PATH = '/cases/';

// Segments under /cases/ that are files, not case slugs.
const RESERVED_SEGMENTS = new Set([
  'assets',
  'icons',
  'files',
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'case-placeholder.svg',
  'pwa-install.mjs',
  'pwa-install.css',
  'apple-touch-icon.png',
]);

/** The portal is served from /cases/ in production and / by the dev server. */
export function portalBasePath(): string {
  const base = (import.meta.env.BASE_URL || '/').trim() || '/';
  return base.endsWith('/') ? base : `${base}/`;
}

/** The in-app path for one case, e.g. /cases/donoghue-v-stevenson-1932. */
export function caseDeepLinkPath(slug: string): string {
  return `${portalBasePath()}${encodeURIComponent(slug)}`;
}

/** The absolute, shareable address for one case. */
export function caseDeepLink(slug: string): string {
  const path = caseDeepLinkPath(slug);
  if (typeof window === 'undefined') return `${SITE_ORIGIN}${PORTAL_PATH}${encodeURIComponent(slug)}`;
  try {
    return new URL(path, window.location.origin).toString();
  } catch {
    return `${window.location.origin}${path}`;
  }
}

/** The case slug in a portal address, or null when the address is the library. */
export function slugFromLocation(pathname: string): string | null {
  const path = pathname || '/';
  const base = portalBasePath().replace(/\/+$/, '');
  let rest = path;
  if (base && (path === base || path.startsWith(`${base}/`))) {
    rest = path.slice(base.length) || '/';
  } else if (path === '/cases' || path.startsWith('/cases/')) {
    // A shared link is always /cases/<slug>, even when the dev server serves
    // the portal from the site root.
    rest = path.slice('/cases'.length) || '/';
  }
  const match = rest.match(/^\/([^/]+)\/?$/);
  if (!match) return null;
  let slug = match[1];
  try {
    slug = decodeURIComponent(slug);
  } catch {
    /* keep the raw segment */
  }
  slug = slug.replace(/\.html?$/i, '').toLowerCase();
  if (!slug || RESERVED_SEGMENTS.has(slug)) return null;
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

type MetaKey = { attr: 'name' | 'property'; key: string };

const MANAGED_META: MetaKey[] = [
  { attr: 'name', key: 'description' },
  { attr: 'name', key: 'robots' },
  { attr: 'property', key: 'og:type' },
  { attr: 'property', key: 'og:title' },
  { attr: 'property', key: 'og:description' },
  { attr: 'property', key: 'og:url' },
  { attr: 'property', key: 'og:image' },
  { attr: 'name', key: 'twitter:card' },
  { attr: 'name', key: 'twitter:title' },
  { attr: 'name', key: 'twitter:description' },
  { attr: 'name', key: 'twitter:image' },
];

const originalMeta = new Map<string, string | null>();
let originalTitle: string | null = null;
let originalCanonical: string | null = null;
const CASE_JSON_LD_ID = 'fc-case-json-ld';

function metaSelector({ attr, key }: MetaKey): string {
  return `meta[${attr}="${key}"]`;
}

function snapshotHead(): void {
  if (originalTitle !== null) return;
  originalTitle = document.title;
  originalCanonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.getAttribute('href') ?? null;
  for (const entry of MANAGED_META) {
    originalMeta.set(metaSelector(entry), document.head.querySelector(metaSelector(entry))?.getAttribute('content') ?? null);
  }
}

function writeMeta(entry: MetaKey, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(metaSelector(entry));
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(entry.attr, entry.key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

function writeCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function clamp(text: string, limit: number): string {
  const clean = String(text || '').replace(/[#>*_`]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1).replace(/[\s,;:.-]+$/, '')}…`;
}

/** The title search engines show for a case — mirrors the server renderer. */
export function caseSeoTitle(legalCase: LegalCase): string {
  const citation = legalCase.citation ? ` ${legalCase.citation}` : '';
  return `${legalCase.title}${citation} — Case Summary, Facts and Ratio | ${SITE_NAME}`;
}

/** The meta description for a case — the student-facing headnote first. */
export function caseSeoDescription(legalCase: LegalCase): string {
  const source = legalCase.headlinePrinciple || legalCase.summaryHook || legalCase.ratio || legalCase.facts[0] || '';
  const description = clamp(source, 158);
  if (description) return description;
  const citation = legalCase.citation ? ` (${legalCase.citation})` : '';
  return `${legalCase.title}${citation} — facts, legal issues, decision and ratio decidendi on the ${SITE_NAME} Case Portal.`;
}

function caseJsonLd(legalCase: LegalCase, url: string, description: string): string {
  const keywords = [
    legalCase.title,
    legalCase.citation,
    legalCase.subject,
    legalCase.court,
    legalCase.year ? String(legalCase.year) : '',
    ...legalCase.examKeywords,
    ...legalCase.statutes,
    legalCase.jurisdiction,
  ].filter(Boolean);
  return JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${url}#case`,
        headline: caseSeoTitle(legalCase),
        description,
        url,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        articleSection: legalCase.subject,
        keywords: [...new Set(keywords)].join(', '),
        datePublished: legalCase.year ? `${legalCase.year}-01-01` : undefined,
        inLanguage: 'en-NG',
        image: legalCase.image,
        isPartOf: {
          '@type': 'CollectionPage',
          name: `${SITE_NAME} Case Portal`,
          url: caseDeepLinkForPortal(),
        },
        publisher: {
          '@type': 'Organization',
          name: SITE_NAME,
          parentOrganization: { '@type': 'Organization', name: 'Victorious Tech Institute' },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: absolute(SITE_ORIGIN, '/') },
          { '@type': 'ListItem', position: 2, name: 'Case Portal', item: caseDeepLinkForPortal() },
          { '@type': 'ListItem', position: 3, name: legalCase.title, item: url },
        ],
      },
    ],
  });
}

function absolute(origin: string, path: string): string {
  return `${origin.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

function caseDeepLinkForPortal(): string {
  const path = portalBasePath();
  if (typeof window === 'undefined') return absolute(SITE_ORIGIN, PORTAL_PATH);
  return absolute(window.location.origin, path);
}

/** Point the document head at one case. Safe to call on every open. */
export function applyCaseSeo(legalCase: LegalCase): void {
  if (typeof document === 'undefined') return;
  snapshotHead();
  const url = caseDeepLink(legalCase.id);
  const title = caseSeoTitle(legalCase);
  const description = caseSeoDescription(legalCase);

  document.title = title;
  writeMeta({ attr: 'name', key: 'description' }, description);
  writeMeta({ attr: 'name', key: 'robots' }, 'index, follow, max-image-preview:large');
  writeMeta({ attr: 'property', key: 'og:type' }, 'article');
  writeMeta({ attr: 'property', key: 'og:title' }, title);
  writeMeta({ attr: 'property', key: 'og:description' }, description);
  writeMeta({ attr: 'property', key: 'og:url' }, url);
  if (legalCase.image) writeMeta({ attr: 'property', key: 'og:image' }, legalCase.image);
  writeMeta({ attr: 'name', key: 'twitter:card' }, 'summary_large_image');
  writeMeta({ attr: 'name', key: 'twitter:title' }, title);
  writeMeta({ attr: 'name', key: 'twitter:description' }, description);
  if (legalCase.image) writeMeta({ attr: 'name', key: 'twitter:image' }, legalCase.image);
  writeCanonical(url);

  document.getElementById(CASE_JSON_LD_ID)?.remove();
  const script = document.createElement('script');
  script.id = CASE_JSON_LD_ID;
  script.type = 'application/ld+json';
  script.textContent = caseJsonLd(legalCase, url, description);
  document.head.appendChild(script);
}

/** Put the head back the way the portal shipped it. */
export function clearCaseSeo(): void {
  if (typeof document === 'undefined' || originalTitle === null) return;
  document.title = originalTitle;
  for (const entry of MANAGED_META) {
    const selector = metaSelector(entry);
    const previous = originalMeta.get(selector);
    const element = document.head.querySelector(selector);
    if (previous === null || previous === undefined) {
      element?.remove();
    } else {
      element?.setAttribute('content', previous);
    }
  }
  const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (originalCanonical === null) canonical?.remove();
  else if (canonical) canonical.setAttribute('href', originalCanonical);
  document.getElementById(CASE_JSON_LD_ID)?.remove();
  originalMeta.clear();
  originalTitle = null;
  originalCanonical = null;
}
