// One page for the whole public Case Portal.
//
// `/cases/<slug>` now returns the React portal itself — the same shell, the
// same design and the same reader a student sees at `/cases/`. The case's
// title, description, canonical link, Open Graph/Twitter tags, Scholar
// citation tags and Article + Breadcrumb JSON-LD are written into <head>
// before the response leaves the server, so Google, Scholar and social
// previews read the case without running JavaScript. The portal then opens
// that case from the address (see case-portal/src/lib/caseLinks.ts).
//
// The old standalone server-rendered case page (services/cases/render.js and
// cases-detail.css) is deleted: there is only one portal.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  caseCanonical,
  caseCitationLine,
  caseMetaDescription,
  caseSeoTitle,
  escapeHtml,
  publicBaseUrl
} from "./core.js";

const SITE_NAME = "Fire Counsel Ai";
const DEFAULT_SHELL = path.resolve(import.meta.dirname, "../../../../cases/index.html");
const DEFAULT_SOCIAL_IMAGE = "/assets/images/law-bg-dark.jpg";

let cache = { path: "", mtimeMs: 0, html: "" };

function escapeAttribute(value) {
  return escapeHtml(String(value ?? "")).replace(/"/g, "&quot;");
}

/** The built portal shell, re-read whenever the build changes it. */
export function portalShell(shellPath = DEFAULT_SHELL) {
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

/** The portal, headed for one published case. */
export function renderCasePage({ record, env = process.env, shellPath = DEFAULT_SHELL }) {
  const site = publicBaseUrl(env);
  const canonical = caseCanonical(record.slug, env);
  const title = caseSeoTitle(record);
  const description = caseMetaDescription(record);
  const image = imageUrl(record.seo_image || DEFAULT_SOCIAL_IMAGE, env);
  const noindex = record.indexable === false;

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

  // Google Scholar reads these tags to link a page to the case it reports.
  const scholar = [
    `<meta name="citation_title" content="${escapeAttribute(record.case_name)}">`,
    record.court ? `<meta name="citation_author" content="${escapeAttribute(record.court)}">` : "",
    record.judgment_date ? `<meta name="citation_publication_date" content="${escapeAttribute(String(record.judgment_date).slice(0, 10))}">` : "",
    `<meta name="citation_journal_title" content="${SITE_NAME} Case Portal">`,
    `<meta name="citation_public_url" content="${escapeAttribute(canonical)}">`,
    record.pdf_storage && record.slug ? `<meta name="citation_pdf_url" content="${escapeAttribute(`${site}/case-files/${record.slug}.pdf`)}">` : ""
  ].filter(Boolean).join("\n");

  const structured = [
    siteJsonLd(env, site),
    json({
      "@context": "https://schema.org",
      "@type": "Article",
      headline: `${record.case_name}${record.citation ? ` ${record.citation}` : ""}`,
      description,
      url: canonical,
      mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
      image,
      inLanguage: "en-NG",
      articleSection: record.subject_area || "Case law",
      citation: caseCitationLine(record) || undefined,
      keywords: [...(record.keywords || []), ...(record.topics || [])].join(", "),
      about: [record.subject_area, ...(record.topics || [])].filter(Boolean).map((name) => ({ "@type": "Thing", name })),
      isPartOf: { "@type": "CollectionPage", name: `${SITE_NAME} Case Portal`, url: `${site}/cases/` },
      publisher: {
        "@type": "Organization",
        name: SITE_NAME,
        url: `${site}/`,
        logo: { "@type": "ImageObject", url: `${site}/assets/fire-counsel-192.png` }
      },
      ...(record.published_at ? { datePublished: new Date(record.published_at).toISOString() } : {}),
      ...(record.updated_at ? { dateModified: new Date(record.updated_at).toISOString() } : {})
    }),
    json({
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
        { "@type": "ListItem", position: 2, name: "Case Portal", item: `${site}/cases/` },
        { "@type": "ListItem", position: 3, name: record.case_name, item: canonical }
      ]
    })
  ].map((block) => `<script type="application/ld+json">${block}</script>`).join("\n");

  return addHead(html, `${scholar}\n${structured}\n${verification(env)}`);
}

/** The portal, for a case that is not published: same page, noindex. */
export function renderCaseNotFound({ env = process.env, shellPath = DEFAULT_SHELL } = {}) {
  const site = publicBaseUrl(env);
  let html = portalShell(shellPath);
  html = setTitle(html, "Case not found | Fire Counsel Ai Case Portal");
  html = setCanonical(html, `${site}/cases/`);
  html = setMeta(html, "name", "description", "That case is not published on the Fire Counsel Ai Case Portal. Search the portal for another case.");
  html = setMeta(html, "name", "robots", "noindex, follow");
  html = setMeta(html, "property", "og:title", "Case not found | Fire Counsel Ai Case Portal");
  html = setMeta(html, "property", "og:url", `${site}/cases/`);
  return addHead(html, verification(env));
}

/** The portal, for a temporarily unavailable case: same page, noindex. */
export function renderCaseUnavailable({ env = process.env, shellPath = DEFAULT_SHELL } = {}) {
  const site = publicBaseUrl(env);
  let html = portalShell(shellPath);
  html = setTitle(html, "Case Portal is updating | Fire Counsel Ai");
  html = setMeta(html, "name", "description", "The Case Portal is updating. Reload in a moment to read the published case.");
  html = setMeta(html, "name", "robots", "noindex, follow");
  html = setMeta(html, "property", "og:url", `${site}/cases/`);
  return addHead(html, verification(env));
}
