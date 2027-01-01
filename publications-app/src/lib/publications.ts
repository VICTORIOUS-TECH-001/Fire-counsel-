import { Article, AuthorProfile, CitationStyle } from '../types';

const SITE_NAME = 'Fire Counsel AI';
const BASE_PATH = '/publications';

export function portalBasePath(): string {
  return BASE_PATH;
}

/** Extract the article slug from the current /publications/:slug URL. */
export function slugFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === BASE_PATH || path === `${BASE_PATH}/` || path === `${BASE_PATH}/index.html`) return null;
  if (path === `${BASE_PATH}/authors`) return null;
  const match = path.match(new RegExp(`^${BASE_PATH}/([a-z0-9]+(?:-[a-z0-9]+)*)$`, 'i'));
  return match ? decodeURIComponent(match[1]) : null;
}

export function portalRouteFromPath(): { name: 'home' } | { name: 'article'; slug: string } | { name: 'authors' } {
  const raw = typeof window === 'undefined' ? '/' : window.location.pathname.replace(/\/+$/, '');
  if (raw === `${BASE_PATH}/authors`) return { name: 'authors' };
  const slug = slugFromLocation();
  if (slug) return { name: 'article', slug };
  return { name: 'home' };
}

export function pageUrlFor(target: { name: 'home' } | { name: 'article'; slug: string } | { name: 'authors' }): string {
  if (target.name === 'authors') return `${BASE_PATH}/authors`;
  if (target.name === 'article') return `${BASE_PATH}/${encodeURIComponent(target.slug)}`;
  return `${BASE_PATH}/`;
}

export function slugifyName(name: string): string {
  return String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'unknown';
}

function formatDate(value: unknown): string {
  const date = new Date(String(value || ''));
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

interface DbArticleRow {
  id?: string;
  slug?: string;
  title?: string;
  excerpt?: string;
  content_html?: string;
  content_markdown?: string;
  category?: string;
  author_name?: string;
  author_role?: string;
  featured_image_url?: string | null;
  featured_image_alt?: string | null;
  status?: string;
  featured?: boolean;
  reading_minutes?: number;
  views?: number;
  seo_title?: string | null;
  meta_description?: string | null;
  primary_keyword?: string;
  secondary_keywords?: string[];
  related_phrases?: string[];
  authorities?: string[];
  hashtags?: string[];
  jurisdiction?: string;
  legal_subject?: string;
  indexable?: boolean;
  published_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function uniqueKeywords(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const text = String(value || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result.slice(0, 16);
}

export function articleFromDbRow(row: DbArticleRow, isFallback = false): Article {
  const publishedAt = formatDate(row.published_at || row.created_at);
  const updatedAt = formatDate(row.updated_at || row.created_at);
  const year = publishedAt ? new Date(publishedAt).getFullYear() : 0;
  const authorName = String(row.author_name || 'Fire Counsel AI').trim() || 'Fire Counsel AI';
  const excerpt = String(row.excerpt || '').trim();
  const metaDescription = String(row.meta_description || '').trim();
  const title = String(row.title || 'Untitled article').trim() || 'Untitled article';
  const seoTitle = String(row.seo_title || '').trim();

  return {
    id: String(row.id || row.slug || ''),
    slug: String(row.slug || ''),
    contentType: 'article',
    title,
    subtitle: excerpt || title,
    abstract: metaDescription || excerpt || 'No abstract recorded for this publication.',
    practiceArea: String(row.category || 'General').trim() || 'General',
    status: 'published',
    category: String(row.category || 'General').trim() || 'General',
    featured: Boolean(row.featured),
    authorId: `author:${slugifyName(authorName)}`,
    authorName,
    authorTitle: String(row.author_role || '').trim(),
    authorAffiliation: '',
    coverImage: row.featured_image_url ? String(row.featured_image_url) : null,
    coverCaption: String(row.featured_image_alt || '').trim(),
    publishedAt,
    updatedAt: updatedAt || publishedAt,
    year,
    readTimeMinutes: Math.max(1, Number(row.reading_minutes) || 1),
    views: Number(row.views) || 0,
    keywords: uniqueKeywords([row.primary_keyword, ...(row.secondary_keywords || [])]),
    authorities: (row.authorities || []).map((a) => String(a).trim()).filter(Boolean),
    hashtags: (row.hashtags || []).map((tag) => String(tag).replace(/^#/, '').trim()).filter(Boolean),
    doi: '',
    contentHtml: String(row.content_html || ''),
    featuredImageAlt: String(row.featured_image_alt || '').trim(),
    seoTitle,
    metaDescription,
    isFallback
  };
}

export interface PublicationsPage {
  articles: Article[];
  total: number;
  page: number;
  limit: number;
  isFallback: boolean;
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const onAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(path, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const error = new Error(body?.error || `Request failed (${response.status})`) as Error & { status?: number; code?: string };
      error.status = response.status;
      error.code = body?.code || '';
      throw error;
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }
}

/** Fetch the published publications list. Throws when the API is unreachable. */
export async function fetchPublications(options: { page?: number; limit?: number; signal?: AbortSignal } = {}): Promise<PublicationsPage> {
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.max(1, Math.min(100, Number(options.limit) || 50));
  const payload = await requestJson<{ data?: { articles?: DbArticleRow[]; total?: number; page?: number; limit?: number; fallback?: boolean } }>(
    `/api/v1/publications?limit=${limit}&page=${page}`,
    options.signal
  );
  const data = payload?.data || {};
  const rows = Array.isArray(data.articles) ? data.articles : [];
  return {
    articles: rows.map((row) => articleFromDbRow(row, Boolean(data.fallback))),
    total: Number(data.total) || rows.length,
    page: 1,
    limit: Number(data.limit) || rows.length,
    isFallback: Boolean(data.fallback),
  };
}

/** Fetch one published publication by slug. */
export async function fetchPublicationBySlug(slug: string, options: { signal?: AbortSignal } = {}): Promise<Article | null> {
  const clean = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) return null;
  try {
    const payload = await requestJson<{ data?: DbArticleRow; fallback?: boolean }>(
      `/api/v1/publications/${encodeURIComponent(clean)}`,
      options.signal
    );
    const row = payload?.data;
    if (!row || typeof row !== 'object' || !row.slug) return null;
    return articleFromDbRow(row, Boolean((payload as { fallback?: boolean })?.fallback));
  } catch (error) {
    const status = (error as { status?: number } | null)?.status;
    if (status === 404) return null;
    throw error;
  }
}

/** Record a share event (best effort — never blocks the share sheet). */
export async function recordShare(slug: string, platform: string): Promise<void> {
  try {
    await fetch(`/api/v1/publications/${encodeURIComponent(slug)}/share`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform }),
    });
  } catch {
    // Analytics must never break reading or sharing.
  }
}

export function buildDeepLink(article: Pick<Article, 'slug'>): string {
  if (typeof window === 'undefined') return `${BASE_PATH}/${encodeURIComponent(article.slug)}`;
  return `${window.location.origin}${BASE_PATH}/${encodeURIComponent(article.slug)}`;
}

export function articleSeoTitle(article: Article): string {
  if (article.seoTitle) return `${article.seoTitle} — ${SITE_NAME}`;
  return `${article.title} — Fire Counsel Publications`;
}

export function articleSeoDescription(article: Article): string {
  const meta = String(article.metaDescription || '').trim();
  if (meta) return meta;
  const clean = article.abstract.replace(/\s+/g, ' ').trim();
  return clean.length > 200 ? `${clean.slice(0, 199).replace(/[\s,;:.-]+$/, '')}…` : clean;
}

function absolute(path: string): string {
  if (typeof window === 'undefined') return path;
  return `${window.location.origin}${path.startsWith('/') ? path : `/${path}`}`;
}

function writeMeta(attr: string, key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attr, key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
}

function writeLink(rel: string, href: string): void {
  let element = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', rel);
    document.head.appendChild(element);
  }
  element.setAttribute('href', href);
}

function currentOriginalSnapshot() {
  if (typeof document === 'undefined') return null;
  const title = document.title;
  const metaBySel = new Map<string, string | null>();
  const selectors = [
    'meta[name="description"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[property="og:url"]',
    'meta[property="og:image"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]',
    'meta[name="twitter:image"]',
    'meta[name="robots"]',
    'link[rel="canonical"]',
  ];
  for (const selector of selectors) {
    const el = document.head.querySelector(selector);
    metaBySel.set(selector, el ? (el.getAttribute('content') ?? el.getAttribute('href')) : null);
  }
  return { title, metaBySel };
}

/** Update the document head for one article. Safe to call on every open. */
export function applyArticleSeo(article: Article): void {
  if (typeof document === 'undefined') return;
  const url = buildDeepLink(article);
  const title = articleSeoTitle(article);
  const description = articleSeoDescription(article);
  const image = article.coverImage ? (article.coverImage.startsWith('http') ? article.coverImage : absolute(article.coverImage)) : null;

  document.title = title;
  writeMeta('name', 'description', description);
  writeMeta('name', 'robots', 'index, follow, max-image-preview:large');
  writeMeta('property', 'og:type', 'article');
  writeMeta('property', 'og:title', title);
  writeMeta('property', 'og:description', description);
  writeMeta('property', 'og:url', url);
  if (image) writeMeta('property', 'og:image', image);
  writeMeta('name', 'twitter:card', 'summary_large_image');
  writeMeta('name', 'twitter:title', title);
  writeMeta('name', 'twitter:description', description);
  if (image) writeMeta('name', 'twitter:image', image);
  writeLink('canonical', url);

  document.getElementById('fc-article-json-ld')?.remove();
  const script = document.createElement('script');
  script.id = 'fc-article-json-ld';
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        headline: title,
        description,
        url,
        mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        author: { '@type': 'Person', name: article.authorName },
        articleSection: article.practiceArea,
        datePublished: article.publishedAt || undefined,
        dateModified: article.updatedAt || undefined,
        inLanguage: 'en-NG',
        image: image || undefined,
        publisher: {
          '@type': 'Organization',
          name: 'Fire Counsel AI',
          parentOrganization: { '@type': 'Organization', name: 'Victorious Tech Institute' },
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: absolute('/') },
          { '@type': 'ListItem', position: 2, name: 'Publications', item: absolute(BASE_PATH) },
          { '@type': 'ListItem', position: 3, name: article.title, item: url },
        ],
      },
    ],
  });
  document.head.appendChild(script);
}

/** Put the head back the way the portal shipped it (on home/authors views). */
export function clearArticleSeo(): void {
  if (typeof document === 'undefined') return;
  const snapshot = currentOriginalSnapshot();
  document.title = 'Fire Counsel — Legal Article Publication Portal';
  document.getElementById('fc-article-json-ld')?.remove();
  // Restore the meta the portal opened with: the static document head still
  // carries good defaults, so the querySelector-based restore only unwinds the
  // per-article values we wrote onto the head.
  if (snapshot) {
    for (const [selector, value] of snapshot.metaBySel) {
      const el = document.head.querySelector(selector);
      if (!el) continue;
      if (value === null) el.remove();
      else if (el.tagName.toLowerCase() === 'link' || selector.includes('link')) el.setAttribute('href', value);
      else el.setAttribute('content', value);
    }
  }
}

export function authorsFromArticles(articles: Article[]): AuthorProfile[] {
  const byName = new Map<string, AuthorProfile>();
  for (const article of articles) {
    const name = article.authorName.trim() || 'Fire Counsel AI';
    const existing = byName.get(name);
    const articleViews = article.views || 0;
    const articleDate = article.publishedAt || null;
    if (existing) {
      existing.articleCount += 1;
      existing.totalViews += articleViews;
      if (articleDate && (!existing.latestPublishedAt || articleDate > existing.latestPublishedAt)) {
        existing.latestPublishedAt = articleDate;
      }
      continue;
    }
    const initials = name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'FC';
    byName.set(name, {
      id: `author:${slugifyName(name)}`,
      name,
      initials,
      title: article.authorTitle,
      articleCount: 1,
      latestPublishedAt: articleDate,
      totalViews: articleViews,
    });
  }
  return [...byName.values()].sort((a, b) => b.articleCount - a.articleCount || b.totalViews - a.totalViews);
}

export function buildShareLinks(article: Article) {
  const url = buildDeepLink(article);
  const text = `${article.title} — ${article.authorName} | Fire Counsel Publications`;
  const encodedUrl = encodeURIComponent(url);
  const encodedText = encodeURIComponent(text);
  const fullWhatsApp = encodeURIComponent(`${text}\n\nRead here: ${url}`);
  return {
    url,
    whatsapp: `https://wa.me/?text=${fullWhatsApp}`,
    twitter: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    email: `mailto:?subject=${encodedText}&body=${encodeURIComponent(
      `${article.title}\nBy ${article.authorName}\n\n${article.abstract}\n\nRead the full publication on Fire Counsel:\n${url}`
    )}`,
  };
}
