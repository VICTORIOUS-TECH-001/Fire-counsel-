import { Article, CitationStyle } from '../types';

/** Citation for a DB-backed publication. The archive has no volume/page
 * numbers, so the citation is built from author, title and year. */
export function formatCitation(article: Article, style: CitationStyle): string {
  const authorParts = article.authorName.trim().split(/\s+/).filter(Boolean);
  const surname = authorParts.length > 1 ? authorParts[authorParts.length - 1] : article.authorName;
  const initials = authorParts
    .slice(0, -1)
    .map((part) => `${part[0]}.`)
    .join(' ');
  const year = article.year ? String(article.year) : 'n.d.';
  const shortTitle = String(article.title || '').trim();

  switch (style) {
    case 'OSCOLA':
      return `${article.authorName}, '${shortTitle}' (${year}) Fire Counsel Publications`;
    case 'APA':
      return `${surname}${initials ? `, ${initials}` : ''} (${year}). ${shortTitle}. Fire Counsel Publications.`;
    case 'Bluebook':
      return `${article.authorName}, ${shortTitle}, Fire Counsel Publications (${year}).`;
  }
}

export function formatReadableDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getStatusLabel(_status: Article['status']): string {
  return 'Published';
}

export function getStatusColorClass(_status: Article['status']): string {
  return 'text-[#22C55E]';
}

export function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');
}
