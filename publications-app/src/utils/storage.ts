// Storage for the Publications portal. Articles are written by the editorial
// team in the Fire Counsel admin and live in the Fire Counsel store:
// Neon keeps the metadata, R2 keeps the article bodies and featured images.
// The portal only ever reads through the public API — nothing is written in
// the browser, and no localStorage is involved.
import { Article, ArticleBlock, AuthorProfile } from '../types';
import { parseRawBodyToBlocks } from './citations';

// Same-origin by default: in production the static bundle is served next to
// the Fire Counsel backend, which owns /api. Override only in local dev.
const API_BASE = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '/api/v1/publications'
).replace(/\/+$/, '');
const LIST_ENDPOINT = API_BASE;
const DETAIL_ENDPOINT = API_BASE;

interface DbArticleRow {
  id?: string;
  slug?: string;
  title?: string;
  excerpt?: string;
  content_markdown?: string;
  content_html?: string;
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
  search_intent?: string;
  source_file_name?: string | null;
  source_format?: string | null;
  indexable?: boolean;
  published_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function slugifyName(name: string): string {
  return String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'unknown';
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

function blockWordCount(blocks: ArticleBlock[]): number {
  return blocks.reduce((total, block) => {
    const text = block.type === 'list' ? (block.items || []).join(' ') : block.text;
    return total + text.split(/\s+/).filter(Boolean).length;
  }, 0);
}

function toArticle(row: DbArticleRow): Article {
  const markdown = String(row.content_markdown || '').trim();
  const publishedAt = String(row.published_at || row.created_at || new Date().toISOString());
  const updatedAt = String(row.updated_at || row.created_at || publishedAt);
  const authorName = String(row.author_name || 'Fire Counsel AI').trim() || 'Fire Counsel AI';
  const excerpt = String(row.excerpt || '').trim();
  const blocks = markdown ? parseRawBodyToBlocks(markdown) : [];
  const wordCount = blockWordCount(blocks);
  const year = publishedAt ? new Date(publishedAt).getFullYear() : 0;
  const coverImage = row.featured_image_url ? String(row.featured_image_url) : undefined;

  return {
    id: String(row.id || row.slug || ''),
    slug: String(row.slug || ''),
    contentType: 'article',
    title: String(row.title || 'Untitled article').trim() || 'Untitled article',
    subtitle: excerpt || String(row.title || ''),
    abstract: String(row.meta_description || excerpt || 'No abstract recorded for this publication.'),
    practiceArea: (String(row.category || 'General').trim() || 'General') as Article['practiceArea'],
    status: 'published',
    volume: '',
    issue: '',
    year: Number.isNaN(year) ? 0 : year,
    pages: '',
    doi: '',
    authorId: `author:${slugifyName(authorName)}`,
    authorName,
    authorTitle: String(row.author_role || '').trim(),
    authorAffiliation: '',
    coverImage,
    coverCaption: String(row.featured_image_alt || '').trim(),
    publishedAt,
    submittedAt: String(row.created_at || publishedAt),
    updatedAt,
    readTimeMinutes: Math.max(1, Number(row.reading_minutes) || Math.ceil(wordCount / 220) || 1),
    wordCount,
    citationsCount: 0,
    keywords: uniqueKeywords([row.primary_keyword, ...(row.secondary_keywords || [])]),
    keyAuthorities: (row.authorities || []).map((a) => String(a).trim()).filter(Boolean),
    bodyBlocks: blocks,
    rawBody: markdown,
    footnotes: [],
    featured: row.featured ? 'lead' : null,
    editorNotes: '',
    reviewerName: '',
  };
}

async function requestJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const error = new Error((body && body.error) || `Request failed (${response.status})`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return (await response.json()) as T;
}

export interface PublicationsLoadResult {
  articles: Article[];
  total: number;
  fallback: boolean;
}

/** Fetch the published articles from the public API. Throws on failure. */
export async function loadArticles(options: { signal?: AbortSignal } = {}): Promise<PublicationsLoadResult> {
  const payload = await requestJson<{ data?: { articles?: DbArticleRow[]; total?: number; fallback?: boolean } }>(
    `${LIST_ENDPOINT}?limit=50`,
    options.signal
  );
  const data = payload?.data;
  const rows = Array.isArray(data?.articles) ? data!.articles : [];
  return {
    articles: rows.map(toArticle).filter((a) => a.slug && a.title),
    total: Number(data?.total) || rows.length,
    fallback: Boolean(data?.fallback),
  };
}

/** Fetch one published article by slug. Throws on failure; null when not found. */
export async function loadArticleBySlug(slug: string, options: { signal?: AbortSignal } = {}): Promise<Article | null> {
  const clean = String(slug || '').trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(clean)) return null;
  try {
    const payload = await requestJson<{ data?: DbArticleRow }>(
      `${DETAIL_ENDPOINT}/${encodeURIComponent(clean)}`,
      options.signal
    );
    const row = payload?.data;
    if (!row || typeof row !== 'object' || !row.slug) return null;
    return toArticle(row);
  } catch (error) {
    if ((error as { status?: number } | null)?.status === 404) return null;
    throw error;
  }
}

/** Derive an author profile from the published articles. */
export function deriveAuthors(articles: Article[]): AuthorProfile[] {
  const byName = new Map<string, AuthorProfile>();
  for (const article of articles) {
    const name = article.authorName.trim() || 'Fire Counsel AI';
    if (byName.has(name)) continue;
    const initials =
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase() || 'FC';
    byName.set(name, {
      id: article.authorId,
      name,
      initials,
      title: article.authorTitle || undefined,
      bio: article.authorTitle
        ? `Contributing to Fire Counsel Publications as ${article.authorTitle}.`
        : undefined,
      specialty: article.practiceArea as AuthorProfile['specialty'],
    });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}
