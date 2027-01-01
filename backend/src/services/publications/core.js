// Publications core helpers: slugs, SEO defaults, share links, sanitising.
// Pure functions (no I/O) so they are unit-testable without a database.
import { marked } from "marked";

export const PUBLICATION_CATEGORIES = [
  "Constitution", "Contract", "Criminal", "Evidence", "Torts", "Company",
  "Family", "Land", "Civil Procedure", "Human Rights", "General"
];
export const PUBLICATION_STATUSES = ["draft", "published", "archived"];
export const DEFAULT_BASE_URL = "https://firecounselai.com.ng";
export const FALLBACK_IMAGE_URL = "/assets/images/law-bg-dark.jpg";

export function publicBaseUrl(env = process.env) {
  const explicit = String(env.PUBLIC_BASE_URL || "").trim().replace(/\/+$/, "");
  if (explicit) {
    try { return new URL(explicit).origin; } catch { /* fall through */ }
  }
  // Render always sets RENDER_EXTERNAL_URL to the *.onrender.com service URL.
  // Canonical, sitemap, robots and llms.txt URLs must never point at that
  // staging host once a custom domain exists (the live sitemap did exactly
  // that when PUBLIC_BASE_URL was unset on the dashboard), so an onrender
  // fallback is ignored in favour of the production domain. A non-onrender
  // RENDER_EXTERNAL_URL (custom preview domain) is still honoured.
  const rendered = String(env.RENDER_EXTERNAL_URL || "").trim().replace(/\/+$/, "");
  if (rendered) {
    try {
      const url = new URL(rendered);
      if (!url.hostname.endsWith(".onrender.com")) return url.origin;
    } catch { /* fall through */ }
  }
  return DEFAULT_BASE_URL;
}

export function canonicalUrl(slug, env = process.env) {
  return `${publicBaseUrl(env)}/publications/${slug}`;
}

/** SEO-friendly slug from a title. Falls back to "article" when empty. */
export function slugify(title) {
  const slug = String(title || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
  return slug || "article";
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

export function truncateText(value, max = 160) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export function readingMinutes(markdown) {
  const words = String(markdown || "").replace(/[#>*`_~[\]()!]/g, " ").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

/** Remove anything that could execute script from rendered Markdown. */
export function sanitizeHtml(html) {
  return String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<(iframe|object|embed|form|input|button|link|meta|title)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<\/?(iframe|object|embed|form|input|button|link|meta|title)\b[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, '$1="#"')
    .replace(/xlink:href\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
}

export function renderMarkdown(markdown) {
  return sanitizeHtml(marked.parse(String(markdown || ""), { async: false, breaks: true }));
}

function plainText(markdown) {
  return String(markdown || "").replace(/[#>*`_~]/g, " ").replace(/\[(.*?)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
}

export function seoDefaults(article) {
  const excerpt = article.excerpt || truncateText(plainText(article.content_markdown), 160);
  return {
    seoTitle: article.seo_title || (article.title ? `${article.title} | Fire Counsel AI Publications` : "Fire Counsel AI Publications"),
    metaDescription: article.meta_description || excerpt || "Legal study articles from Fire Counsel AI - Nigerian law explained clearly.",
    excerpt
  };
}

export function absoluteImageUrl(imageUrl, env = process.env) {
  if (!imageUrl) return null;
  if (/^https?:\/\//i.test(imageUrl)) return imageUrl;
  return `${publicBaseUrl(env)}${imageUrl.startsWith("/") ? "" : "/"}${imageUrl}`;
}

export function shareUrls({ title, excerpt, url, imageUrl } = {}) {
  const text = `${title}\n\n${excerpt || "Explore this legal article on Fire Counsel AI."}\n\nRead here: ${url}`;
  const short = `${title} - Fire Counsel AI`;
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`,
    x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(short)}&url=${encodeURIComponent(url)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(short)}`,
    reddit: `https://www.reddit.com/submit?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title || "")}`,
    pinterest: `https://pinterest.com/pin/create/button/?url=${encodeURIComponent(url)}&description=${encodeURIComponent(title || "")}${imageUrl ? `&media=${encodeURIComponent(imageUrl)}` : ""}`,
    email: `mailto:?subject=${encodeURIComponent(title || "Fire Counsel AI article")}&body=${encodeURIComponent(text)}`,
    instagram: "https://www.instagram.com/"
  };
}

/**
 * Hashtags help readers, sharing apps and search bots connect related
 * articles. Stored WITHOUT the leading "#" as one searchable word each
 * (for example "NigerianLaw"), and displayed with the "#" added.
 */
export function toHashtag(value) {
  const words = String(value || "")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/#/g, " ")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length < 2) return word.toUpperCase();
      // Keep an existing CamelCase hashtag readable ("NigerianLaw").
      if (/[a-z][A-Z]/.test(word)) return word.charAt(0).toUpperCase() + word.slice(1);
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    });
  const tag = words.join("").slice(0, 60).replace(/-+$/g, "");
  return /^[A-Za-z0-9]+$/.test(tag) && /[A-Za-z]/.test(tag) ? tag : null;
}

export function normalizeHashtags(input, limit = 15) {
  const items = Array.isArray(input)
    ? input
    : String(input || "").split(/[,;]+/).flatMap((part) => {
      // A comma-separated field holds phrases ("Nigerian Law, Contract").
      // A single space-separated run of #-tags holds separate hashtags.
      const trimmed = part.trim();
      if (!trimmed) return [];
      return trimmed.includes("#") && !trimmed.includes(",") && trimmed.split(/\s+/).length > 1 && trimmed.split(/\s+/).every((w) => w.startsWith("#") || /^[A-Za-z0-9]+$/.test(w) && w.length > 2 && /[A-Z]/.test(w.slice(1)))
        ? trimmed.split(/\s+/)
        : [trimmed];
    });
  const seen = new Set();
  const tags = [];
  for (const item of items) {
    const tag = toHashtag(item);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length >= limit) break;
  }
  return tags;
}

/** Hashtags derived from an article's own keywords when none were typed. */
export function hashtagsFromKeywords(article = {}) {
  const list = (...values) => values.flatMap((v) => Array.isArray(v) ? v : v ? [v] : []);
  const tags = normalizeHashtags([
    ...list(article.primary_keyword),
    ...list(article.legal_subject),
    ...list(article.secondary_keywords),
    ...(article.category && article.category !== "General" ? [article.category] : []),
    ...list(article.related_phrases).slice(0, 3)
  ]);
  if (tags.length) return tags;
  const titleWords = String(article.title || "").split(/[^A-Za-z0-9]+/)
    .filter((w) => w.length > 2 && !/^(with|from|under|about|their|there|which|would|the|and|for|essentials)$/i.test(w));
  const bigrams = titleWords.slice(0, 6).flatMap((w, i, arr) => i + 1 < arr.length ? [`${w} ${arr[i + 1]}`] : []);
  return normalizeHashtags([...bigrams, ...titleWords.filter((w) => w.length > 4).slice(0, 2), article.category, "NigerianLaw"]);
}

/** The hashtags to show and index for an article (stored ones win). */
export function articleHashtags(article = {}) {
  const stored = normalizeHashtags(article.hashtags || []);
  return stored.length ? stored : hashtagsFromKeywords(article);
}

/** One hashtag from a ?tag= value, in stored form (no "#"). */
export function tagFromParam(value) {
  return toHashtag(String(value || "").replace(/^#/, "")) || "";
}

export function articleJsonLd(article, related = [], env = process.env) {
  const { seoTitle, metaDescription } = seoDefaults(article);
  const base = publicBaseUrl(env);
  const image = absoluteImageUrl(article.featured_image_url, env);
  const data = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: seoTitle.replace(/ \| Fire Counsel AI Publications$/, ""),
    description: metaDescription,
    image: image ? [image] : undefined,
    author: {
      "@type": "Organization",
      name: article.author_name || "Fire Counsel Ai",
      url: `${base}/`
    },
    publisher: {
      "@type": "Organization",
      name: "Fire Counsel Ai",
      alternateName: ["Fire Counsel", "Fire Counsel AI", "FIRE COUNSEL Ai"],
      url: `${base}/`,
      logo: { "@type": "ImageObject", url: `${base}/assets/fire-counsel-192.png` },
      parentOrganization: { "@type": "Organization", name: "Victorious Tech Institute" }
    },
    datePublished: article.published_at || article.created_at,
    dateModified: article.updated_at || article.created_at,
    mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl(article.slug, env) },
    articleSection: article.category || undefined,
    keywords: [article.primary_keyword, ...(article.secondary_keywords || []), ...(article.related_phrases || []), ...articleHashtags(article).map((tag) => `#${tag}`)].filter(Boolean).join(", ") || undefined,
    inLanguage: "en-NG",
    ...(related.length ? { relatedLink: related.map((r) => canonicalUrl(r.slug, env)) } : {})
  };
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function breadcrumbJsonLd(crumb, env = process.env) {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${publicBaseUrl(env)}/` },
      { "@type": "ListItem", position: 2, name: "Publications", item: `${publicBaseUrl(env)}/publications/` },
      ...(crumb.category ? [{ "@type": "ListItem", position: 3, name: crumb.category, item: `${publicBaseUrl(env)}/publications/?category=${encodeURIComponent(crumb.category)}` }] : []),
      ...(crumb.title ? [{ "@type": "ListItem", position: crumb.category ? 4 : 3, name: crumb.title, item: canonicalUrl(crumb.slug, env) }] : [])
    ]
  }).replace(/</g, "\\u003c");
}
