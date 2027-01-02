// The built Publications Portal, served as one page — /publications — whose
// <head> is written per article before the response leaves the server.
//
// `/publications` and `/publications/<slug>` both return the same React shell;
// the article's title, description, canonical link, Open Graph/Twitter tags,
// Scholar citation tags and Article + Breadcrumb JSON-LD are written into
// <head>, so Google and social previews read the article without running
// JavaScript. The portal then opens that article from the address
// (see publications-app/src/utils/share.ts and publications-app/src/App.tsx).
//
// The old standalone server-rendered listing and article pages
// (services/publications/render.js) are deleted: there is only one portal.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  publicBaseUrl,
  escapeHtml,
  canonicalUrl,
  seoDefaults
} from "./core.js";

const SITE_NAME = "Fire Counsel Ai";
const SHELL = path.resolve(import.meta.dirname, "../../../../publications/index.html");
const DEFAULT_SOCIAL_IMAGE = "/assets/images/law-bg-dark.jpg";

let cache = { path: "", mtimeMs: 0, html: "" };

function escapeAttribute(value) {
  return escapeHtml(String(value ?? "")).replace(/"/g, "&quot;");
}

/** The built portal shell, re-read whenever the build changes it. */
export function portalShell(shellPath = SHELL) {
  const stats = statSync(shellPath);
  if (cache.path !== shellPath || cache.mtimeMs !== stats.mtimeMs) {
    cache = { path: shellPath, mtimeMs: stats.mtimeMs, html: readFileSync(shellPath, "utf8") };
  }
  return cache.html;
}

function setTitle(html, title) {
  return html.replace(/<title>[^<]*<\/title>/i, `<title>${escapeHtml(title)}</title>`);
}

function setMeta(html, attribute, key, content) {
  const existing = new RegExp(`<meta ${attribute}="${key}" content="[^"]*"\\s*/?>`, "i");
  const tag = `<meta ${attribute}="${key}" content="${escapeAttribute(content)}">`;
  return existing.test(html) ? html.replace(existing, tag) : html.replace("</head>", `${tag}\n</head>`);
}

function setCanonical(html, href) {
  const existing = /<link rel="canonical" href="[^"]*"\s*\/?>/i;
  const tag = `<link rel="canonical" href="${escapeAttribute(href)}">`;
  return existing.test(html) ? html.replace(existing, tag) : html.replace("</head>", `${tag}\n</head>`);
}

function addHead(html, markup) {
  return markup ? html.replace("</head>", `${markup}\n</head>`) : html;
}

function json(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function siteJsonLd(env, site) {
  return json({
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: `${site}/`,
    logo: { "@type": "ImageObject", url: `${site}/assets/fire-counsel-192.png` },
    parentOrganization: { "@type": "Organization", name: "Victorious Tech Institute" }
  });
}

function imageUrl(value, env) {
  const raw = String(value || "").trim() || DEFAULT_SOCIAL_IMAGE;
  if (/^https?:\/\//i.test(raw)) return raw;
  return `${publicBaseUrl(env)}${raw.startsWith("/") ? "" : "/"}${raw}`;
}

function verification(env) {
  return [
    env.GOOGLE_SITE_VERIFICATION
      ? `<meta name="google-site-verification" content="${escapeAttribute(env.GOOGLE_SITE_VERIFICATION)}">` : "",
    env.BING_SITE_VERIFICATION
      ? `<meta name="msvalidate.01" content="${escapeAttribute(env.BING_SITE_VERIFICATION)}">` : ""
  ].filter(Boolean).join("\n");
}

function articleSeo(article, env) {
  const defaults = seoDefaults(article);
  const title = article.seo_title || defaults.seoTitle;
  const description = String(article.meta_description || defaults.metaDescription || article.excerpt || "").trim();
  return { title, description, image: imageUrl(article.featured_image_url, env) };
}

/**
 * The portal, headed for one published article.
 */
export function renderPublicationPage({ article, env = process.env, shellPath = SHELL }) {
  const site = publicBaseUrl(env);
  const canonical = canonicalUrl(article.slug, env);
  const { title, description, image } = articleSeo(article, env);
  const noindex = article.indexable === false || article.status !== "published";
  const tags = (Array.isArray(article.hashtags) ? article.hashtags : []).map((tag) => String(tag).replace(/^#/, "").trim()).filter(Boolean);

  let html = portalShell(shellPath);
  html = setTitle(html, title);
  html = setCanonical(html, canonical);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "name", "robots", noindex ? "noindex, follow" : "index, follow, max-image-preview:large");
  html = setMeta(html, "property", "og:type", "article");
  html = setMeta(html, "property", "og:title", title);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "og:url", canonical);
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "name", "twitter:card", "summary_large_image");
  html = setMeta(html, "name", "twitter:title", title);
  html = setMeta(html, "name", "twitter:description", description);
  html = setMeta(html, "name", "twitter:image", image);
  if (tags.length) {
    html = setMeta(html, "name", "keywords", tags.map((tag) => `#${tag}`).join(", "));
    html = html.replace("</head>", tags.map((tag) => `<meta property="article:tag" content="${escapeAttribute(tag)}">`).join("\n") + "\n</head>");
  }

  // Google Scholar reads these tags to link a page to the article it reports.
  const scholar = [
    `<meta name="citation_title" content="${escapeAttribute(article.title)}">`,
    article.author_name ? `<meta name="citation_author" content="${escapeAttribute(article.author_name)}">` : "",
    article.published_at ? `<meta name="citation_publication_date" content="${escapeAttribute(String(article.published_at).slice(0, 10))}">` : "",
    `<meta name="citation_journal_title" content="${SITE_NAME} Publications">`,
    `<meta name="citation_public_url" content="${escapeAttribute(canonical)}">`
  ].filter(Boolean).join("\n");

  const structured = [
    siteJsonLd(env, site),
    json({
      "@context": "https://schema.org",
      "@type": "Article",
      headline: article.title,
      description,
      url: canonical,
      mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
      image,
      inLanguage: "en-NG",
      articleSection: article.category || "General",
      keywords: [...(article.secondary_keywords || []), ...(article.related_phrases || []), ...tags.map((t) => `#${t}`)].join(", ") || undefined,
      about: [article.jurisdiction, article.legal_subject].filter(Boolean).map((name) => ({ "@type": "Thing", name })),
      isPartOf: { "@type": "CollectionPage", name: `${SITE_NAME} Publications`, url: `${site}/publications/` },
      publisher: {
        "@type": "Organization",
        name: SITE_NAME,
        url: `${site}/`,
        logo: { "@type": "ImageObject", url: `${site}/assets/fire-counsel-192.png` }
      },
      ...(article.published_at ? { datePublished: new Date(article.published_at).toISOString() } : {}),
      ...(article.updated_at ? { dateModified: new Date(article.updated_at).toISOString() } : {})
    }),
    json({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
        { "@type": "ListItem", position: 2, name: "Publications", item: `${site}/publications/` },
        { "@type": "ListItem", position: 3, name: article.title, item: canonical }
      ]
    })
  ].map((block) => `<script type="application/ld+json">${block}</script>`).join("\n");

  return addHead(html, `${scholar}\n${structured}\n${verification(env)}`);
}

/** The portal, for an article that is not published. Same page, noindex. */
export function renderPublicationNotFound({ env = process.env, shellPath = SHELL } = {}) {
  const site = publicBaseUrl(env);
  let html = portalShell(shellPath);
  html = setTitle(html, "Publication not found | Fire Counsel Publications");
  html = setCanonical(html, `${site}/publications/`);
  html = setMeta(html, "name", "description", "That publication is not published on the Fire Counsel Publications portal. Search the portal for another article.");
  html = setMeta(html, "name", "robots", "noindex, follow");
  html = setMeta(html, "property", "og:title", "Publication not found | Fire Counsel Publications");
  html = setMeta(html, "property", "og:url", `${site}/publications/`);
  return addHead(html, verification(env));
}

/** The portal, for a temporarily unavailable article. Same page, noindex. */
export function renderPublicationUnavailable({ env = process.env, shellPath = SHELL } = {}) {
  const site = publicBaseUrl(env);
  let html = portalShell(shellPath);
  html = setTitle(html, "Publications is updating | Fire Counsel Ai");
  html = setMeta(html, "name", "description", "The Publications portal is updating. Reload in a moment to read the published article.");
  html = setMeta(html, "name", "robots", "noindex, follow");
  html = setMeta(html, "property", "og:url", `${site}/publications/`);
  return addHead(html, verification(env));
}
