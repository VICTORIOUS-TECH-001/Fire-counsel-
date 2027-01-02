import { Article } from '../types';

const BASE_PATH = '/publications';

/** Extract an article slug from the current /publications/<slug> address. */
export function parseDeepLinkSlug(): string | null {
  if (typeof window === 'undefined') return null;
  const path = window.location.pathname.replace(/\/+$/, '');
  const match = path.match(new RegExp(`^${BASE_PATH}/([a-z0-9]+(?:-[a-z0-9]+)*)$`, 'i'));
  return match ? decodeURIComponent(match[1]) : null;
}

/** Every article gets its own deep link: /publications/<slug>. */
export function buildArticleDeepLink(article: Pick<Article, 'slug'>): string {
  if (typeof window === 'undefined') return `${BASE_PATH}/${encodeURIComponent(article.slug)}`;
  return `${window.location.origin}${BASE_PATH}/${encodeURIComponent(article.slug)}`;
}

export function buildShareUrls(article: Article) {
  const url = buildArticleDeepLink(article);
  const encodedUrl = encodeURIComponent(url);
  const text = `${article.title} — ${article.authorName} | Fire Counsel Publications`;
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
