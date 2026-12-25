// Server-side HTML for the public Case Portal.
//
// Titles, meta descriptions, Open Graph tags, Scholar citation tags, JSON-LD
// and the case text itself are in the first response, so Google and AI
// assistants read the case without running JavaScript. Every page here is
// public: no sign-in, no token, no personal data.
import {
  escapeHtml, publicBaseUrl, caseCanonical, casePath, caseSeoTitle, caseMetaDescription,
  caseCardSummary, caseCitationLine, caseMetaLine, caseSections
} from "./core.js";

const HERO_IMAGE = "/assets/images/pexels-law-judge.jpg";
// Card artwork: the same four photographs the rest of the site uses. The pick
// is deterministic per case, so a card never changes picture between loads.
const CARD_IMAGES = [
  "/assets/images/pexels-law-judge.jpg",
  "/assets/images/library-hero.jpg",
  "/assets/images/lady-justice.png",
  "/assets/images/law-bg-dark.jpg"
];
function cardImage(record) {
  const key = String(record.slug || record.case_name || "");
  let sum = 0;
  for (let index = 0; index < key.length; index += 1) sum += key.charCodeAt(index);
  return CARD_IMAGES[sum % CARD_IMAGES.length];
}
const FALLBACK_IMAGE_URL = `${publicBaseUrl()}/assets/images/law-bg-dark.jpg`;

function absImage(path, env) {
  if (!path) return FALLBACK_IMAGE_URL;
  if (/^https?:\/\//i.test(path)) return path;
  return `${publicBaseUrl(env)}${path.startsWith("/") ? "" : "/"}${path}`;
}

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

function paragraphs(value) {
  return String(value || "")
    .split(/\n{2,}/)
    .map((block) => block.replace(/[ \t]+\n/g, "\n").trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

function head({ title, description, canonical, image, type = "website", noindex = false, env, jsonLd = [], extraMeta = "" }) {
  const verification = env.GOOGLE_SITE_VERIFICATION
    ? `<meta name="google-site-verification" content="${escapeHtml(env.GOOGLE_SITE_VERIFICATION)}">` : "";
  const bing = env.BING_SITE_VERIFICATION ? `<meta name="msvalidate.01" content="${escapeHtml(env.BING_SITE_VERIFICATION)}">` : "";
  return `<!doctype html>
<html lang="en-NG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0b0b0d">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:type" content="${type}">
<meta property="og:locale" content="en_NG">
<meta property="og:site_name" content="Fire Counsel Ai">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">
${verification}${bing}${extraMeta}
<link rel="icon" href="/assets/fire-counsel-192.png" type="image/png">
<link rel="apple-touch-icon" href="/assets/fire-counsel-192.png">
<link rel="stylesheet" href="/cases.css">
${jsonLd.map((ld) => `<script type="application/ld+json">${ld}</script>`).join("\n")}
</head>
<body class="case-body">`;
}

const json = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

function brandHeader() {
  return `<header class="case-header">
  <a class="case-brand" href="/" aria-label="Fire Counsel Ai home">
    <img src="/assets/images/fire-counsel-flame.png" alt="" width="42" height="42">
    <span class="case-brand-text"><strong>Fire Counsel <em>Ai</em></strong><small>Study Smart. Excel in Law.</small></span>
  </a>
  <nav class="case-nav" aria-label="Main">
    <a href="/">Home</a>
    <a class="is-active" href="/cases" aria-current="page">Case Portal</a>
    <a href="/publications">Publications</a>
    <a href="/library.html">Library</a>
  </nav>
  <a class="case-signin" href="/auth.html?mode=login">Sign in</a>
</header>`;
}

function footer(env) {
  const site = publicBaseUrl(env);
  return `<footer class="case-footer">
  <div class="case-footer-brand"><img src="/assets/images/fire-counsel-flame.png" alt="" width="34" height="34"><span>FIRE COUNSEL Ai</span></div>
  <p>Case notes are published for study. They are summaries and extracts, not legal advice. Always read the full judgment and cite the official report.</p>
  <nav aria-label="Footer">
    <a href="${site}/">Home</a>
    <a href="${site}/cases">Case Portal</a>
    <a href="${site}/publications">Publications</a>
    <a href="${site}/about.html">About</a>
    <a href="${site}/llms.txt">AI summary (llms.txt)</a>
  </nav>
</footer>`;
}

function siteJsonLd(env) {
  const site = publicBaseUrl(env);
  return json({
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Fire Counsel Ai",
    alternateName: ["Fire Counsel", "Fire Counsel Ai", "Fire Counsel AI"],
    url: `${site}/`,
    logo: `${site}/assets/fire-counsel-192.png`,
    disambiguatingDescription: "Fire Counsel Ai is an educational AI legal study platform built by Victorious Tech Institute for Nigerian and Commonwealth law students.",
    parentOrganization: { "@type": "Organization", name: "Victorious Tech Institute" }
  });
}

function fieldTabs(active, filters) {
  const tabs = [["case", "⚖ Search Cases"], ["citation", "▤ Search by Citation"], ["topic", "◆ Search by Topic"], ["advanced", "⚙ Advanced Search"]];
  // A tab is a real link, so the search still works with JavaScript switched off.
  const href = (field) => {
    const query = new URLSearchParams();
    if (filters.q) query.set("q", filters.q);
    if (field !== "case") query.set("field", field);
    return `/cases${query.size ? `?${query}` : ""}#search`;
  };
  return `<div class="case-tabs" role="tablist" aria-label="Case search type">${tabs.map(([key, label]) =>
    `<a class="case-tab${active === key ? " is-active" : ""}" role="tab" aria-selected="${active === key}" href="${escapeHtml(href(key))}" data-case-field="${key}">${label}</a>`).join("")}</div>`;
}

function searchForm({ filters, facets }) {
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${String(value) === String(selected) ? " selected" : ""}>${escapeHtml(label)}</option>`;
  return `<form class="case-search" id="search" method="get" action="/cases">
  ${fieldTabs(filters.field, filters)}
  <div class="case-search-row">
    <label class="sr-only" for="case-q">Case name, citation or topic</label>
    <input id="case-q" type="search" name="q" maxlength="200" value="${escapeHtml(filters.q)}" placeholder="e.g. Donoghue v Stevenson, [1932] AC 562, Negligence…">
    <button class="case-search-btn" type="submit">⌕ Search</button>
  </div>
  <input type="hidden" name="field" value="${escapeHtml(filters.field)}" data-case-field-input>
  <div class="case-filters">
    <label>Court
      <select name="court"><option value="">All courts</option>${facets.courts.map((item) => option(item.value, `${item.value} (${item.count})`, filters.court)).join("")}</select>
    </label>
    <label>Jurisdiction
      <select name="jurisdiction"><option value="">All jurisdictions</option>${["Nigeria", "United Kingdom", "Ghana", "Kenya", "South Africa", "Commonwealth"].map((item) => option(item, item, filters.jurisdiction)).join("")}</select>
    </label>
    <label>Topic
      <select name="topic"><option value="">All topics</option>${facets.topics.map((item) => option(item.value, `${item.value} (${item.count})`, filters.topic)).join("")}</select>
    </label>
    <label>Sort
      <select name="sort"><option value="relevance"${filters.sort === "relevance" ? " selected" : ""}>Most relevant</option><option value="newest"${filters.sort === "newest" ? " selected" : ""}>Newest first</option><option value="oldest"${filters.sort === "oldest" ? " selected" : ""}>Oldest first</option><option value="name"${filters.sort === "name" ? " selected" : ""}>Case name A–Z</option></select>
    </label>
    <a class="case-clear" href="/cases">⟲ Clear</a>
  </div>
</form>`;
}

function caseCard(record) {
  const tags = [...(record.topics || []).slice(0, 3), record.subject_area].filter(Boolean);
  return `<article class="case-card">
  <a class="case-card-thumb" href="${escapeHtml(casePath(record.slug))}" tabindex="-1" aria-hidden="true">
    <img src="${cardImage(record)}" alt="" width="152" height="152" loading="lazy">
  </a>
  <a class="case-card-body" href="${escapeHtml(casePath(record.slug))}">
    <h2>${escapeHtml(record.case_name)}${record.citation ? ` <span>${escapeHtml(record.citation)}</span>` : ""}</h2>
    <div class="case-card-tags">${tags.map((tag) => `<span>${escapeHtml(tag)}</span>`).join("")}</div>
    <p class="case-card-summary">${escapeHtml(caseCardSummary(record))}</p>
    <p class="case-card-meta">${escapeHtml(caseMetaLine(record))}${record.verification_status === "verified" ? ' <span class="case-verified">✓ Source checked</span>' : ""}</p>
  </a>
  <div class="case-card-actions">
    <a class="case-view" href="${escapeHtml(casePath(record.slug))}">Read case →</a>
  </div>
</article>`;
}

function pager({ filters, page, limit, total }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages < 2) return "";
  const link = (target, label, rel) => {
    const query = new URLSearchParams();
    if (filters.q) query.set("q", filters.q);
    if (filters.field && filters.field !== "case") query.set("field", filters.field);
    if (filters.court) query.set("court", filters.court);
    if (filters.topic) query.set("topic", filters.topic);
    if (filters.jurisdiction) query.set("jurisdiction", filters.jurisdiction);
    if (filters.sort && filters.sort !== "relevance") query.set("sort", filters.sort);
    if (target > 1) query.set("page", String(target));
    return `<a rel="${rel}" href="/cases${query.size ? `?${query}` : ""}">${label}</a>`;
  };
  return `<nav class="case-pager" aria-label="More cases">
    ${page > 1 ? link(page - 1, "← Previous", "prev") : "<span></span>"}
    <span>Page ${page} of ${pages}</span>
    ${page < pages ? link(page + 1, "Next →", "next") : "<span></span>"}
  </nav>`;
}

export function renderCasesPage({ cases, total, filters, facets, page, limit, sample = false, env = process.env }) {
  const site = publicBaseUrl(env);
  const canonical = `${site}/cases`;
  const description = "Search and read Nigerian and Commonwealth cases on the Fire Counsel Ai Case Portal: verified citations, material facts, legal issues, the decision and the ratio decidendi. Free to read, no sign-in.";
  const heads = filters.q
    ? `Cases matching “${filters.q}”`
    : "Case Portal — Nigerian and Commonwealth case law";
  const jsonLd = [siteJsonLd(env), json({
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "Fire Counsel Ai Case Portal",
    url: canonical,
    description,
    inLanguage: "en-NG",
    isPartOf: { "@type": "WebSite", name: "Fire Counsel Ai", url: `${site}/` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: cases.length,
      itemListElement: cases.map((record, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: caseCanonical(record.slug, env),
        name: record.case_name
      }))
    }
  }), json({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
      { "@type": "ListItem", position: 2, name: "Case Portal", item: canonical }
    ]
  })];
  const countLine = sample
    ? "Sample case notes — the live case library is loading from the server."
    : `${total.toLocaleString("en-GB")} case${total === 1 ? "" : "s"}${filters.q ? ` for “${filters.q}”` : " published"}`;

  return `${head({ title: `${heads} | Fire Counsel Ai`, description, canonical, image: absImage(HERO_IMAGE, env), env, jsonLd })}
${brandHeader()}
<main class="case-main">
  <section class="case-hero">
    <img class="case-hero-img" src="${HERO_IMAGE}" alt="Judge's gavel resting on law books in a dark library" width="1200" height="520">
    <div class="case-hero-shade" aria-hidden="true"></div>
    <div class="case-hero-copy">
      <span class="case-hero-mark" aria-hidden="true">⌕</span>
      <div>
        <h1>Case <span>Search</span></h1>
        <p>Find and read verified cases, citations and authorities from Fire Counsel Ai. Every page is open — read first, sign in only when you want the AI Case Desk.</p>
        <span class="case-free-badge">Free to read · No sign-in</span>
      </div>
    </div>
  </section>

  ${searchForm({ filters, facets })}

  <section class="case-results" aria-labelledby="case-results-title">
    <header class="case-results-head">
      <div>
        <h2 id="case-results-title">Search Results</h2>
        <p>${escapeHtml(countLine)}</p>
      </div>
      <a class="case-portal-note" href="/ai.html?mode=case">Need an AI case analysis? Open the Case Desk →</a>
    </header>
    ${sample ? '<p class="case-sample">These are sample notes shown while the server is unreachable. Connect the API and publish cases in the Admin Studio to replace them.</p>' : ""}
    <div class="case-list">
      ${cases.length ? cases.map(caseCard).join("\n") : `<div class="case-empty">
        <h3>No case matches that search yet.</h3>
        <p>Try a case name (“Donoghue v Stevenson”), a citation (“[1932] AC 562”) or a topic (“negligence”). Administrators add cases in Admin Studio → Cases.</p>
        <a href="/cases">Browse every published case →</a>
      </div>`}
    </div>
    ${pager({ filters, page, limit, total })}
  </section>
</main>
${footer(env)}
</body>
</html>`;
}

function aboutRows(record) {
  const rows = [
    ["Citation", record.citation],
    ["Court", record.court],
    ["Jurisdiction", record.jurisdiction],
    ["Year", record.year],
    ["Judgment date", formatDate(record.judgment_date)],
    ["Subject", record.subject_area],
    ["Topics", (record.topics || []).join(", ")],
    ["Bench", record.bench],
    ["Counsel", record.counsel]
  ].filter(([, value]) => String(value ?? "").trim());
  return rows.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("");
}

export function renderCasePage({ record, related = [], env = process.env }) {
  const site = publicBaseUrl(env);
  const canonical = caseCanonical(record.slug, env);
  const title = caseSeoTitle(record);
  const description = caseMetaDescription(record);
  const image = absImage(HERO_IMAGE, env);
  const sections = caseSections(record);
  const jsonLd = [siteJsonLd(env), json({
    "@context": "https://schema.org",
    "@type": "Article",
    headline: `${record.case_name}${record.citation ? ` ${record.citation}` : ""}`,
    description,
    url: canonical,
    mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
    image,
    inLanguage: "en-NG",
    articleSection: "Case law",
    isPartOf: { "@type": "CollectionPage", name: "Fire Counsel Ai Case Portal", url: `${site}/cases` },
    publisher: {
      "@type": "Organization",
      name: "Fire Counsel Ai",
      url: `${site}/`,
      logo: { "@type": "ImageObject", url: `${site}/assets/fire-counsel-192.png` }
    },
    ...(record.published_at ? { datePublished: new Date(record.published_at).toISOString() } : {}),
    ...(record.updated_at ? { dateModified: new Date(record.updated_at).toISOString() } : {}),
    keywords: [...(record.keywords || []), ...(record.topics || [])].join(", "),
    about: [record.subject_area, ...(record.topics || [])].filter(Boolean).map((name) => ({ "@type": "Thing", name })),
    citation: record.citation || undefined
  }), json({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${site}/` },
      { "@type": "ListItem", position: 2, name: "Case Portal", item: `${site}/cases` },
      { "@type": "ListItem", position: 3, name: record.case_name, item: canonical }
    ]
  })];
  // Google Scholar reads these tags to link a page to the case it reports.
  const scholar = [
    `<meta name="citation_title" content="${escapeHtml(record.case_name)}">`,
    record.court ? `<meta name="citation_author" content="${escapeHtml(record.court)}">` : "",
    record.judgment_date ? `<meta name="citation_publication_date" content="${escapeHtml(String(record.judgment_date).slice(0, 10))}">` : "",
    `<meta name="citation_journal_title" content="Fire Counsel Ai Case Portal">`,
    `<meta name="citation_public_url" content="${escapeHtml(canonical)}">`,
    record.pdf_storage && record.slug ? `<meta name="citation_pdf_url" content="${escapeHtml(`${site}/case-files/${record.slug}.pdf`)}">` : ""
  ].filter(Boolean).join("\n");

  return `${head({ title, description, canonical, image, type: "article", noindex: record.indexable === false, env, jsonLd, extraMeta: scholar })}
${brandHeader()}
<main class="case-main">
  <nav class="case-crumbs" aria-label="Breadcrumb">
    <a href="/">Home</a> <span aria-hidden="true">›</span>
    <a href="/cases">Case Portal</a> <span aria-hidden="true">›</span>
    <span aria-current="page">${escapeHtml(record.case_name)}</span>
  </nav>

  <article class="case-article">
    <header class="case-article-head">
      <span class="case-eyebrow">CASE SUMMARY · FIRE COUNSEL AI CASE PORTAL</span>
      <h1>${escapeHtml(record.case_name)}</h1>
      <p class="case-citation">${escapeHtml(caseCitationLine(record))}</p>
      <div class="case-chip-row">
        ${(record.topics || []).map((topic) => `<a class="case-chip" href="/cases?topic=${encodeURIComponent(topic)}">${escapeHtml(topic)}</a>`).join("")}
        ${record.verification_status === "verified" ? '<span class="case-verified">✓ Source checked</span>' : ""}
        ${record.sample ? '<span class="case-chip case-chip-sample">Sample note</span>' : ""}
      </div>
      <div class="case-actions">
        ${record.pdf_storage && record.slug ? `<a class="case-btn case-btn-primary" href="/case-files/${escapeHtml(record.slug)}.pdf" target="_blank" rel="noopener">⤓ Read the judgment PDF</a>` : ""}
        ${record.full_judgment_url ? `<a class="case-btn" href="${escapeHtml(record.full_judgment_url)}" target="_blank" rel="noopener nofollow">Open the official judgment ↗</a>` : ""}
        <a class="case-btn" href="/ai.html?mode=case&amp;topic=${encodeURIComponent(record.case_name)}">Ask the AI Case Desk ↗</a>
      </div>
      <p class="case-free-line">This page is public — you can read it without signing in. Sign-in is only needed for the AI tools.</p>
    </header>

    <section class="case-about" aria-labelledby="case-about-title">
      <h2 id="case-about-title">About this case</h2>
      <dl>${aboutRows(record) || '<div><dt>Citation</dt><dd>Not recorded</dd></div>'}</dl>
    </section>

    ${sections.map(([label, value]) => `<section class="case-section" id="${label.toLowerCase().replace(/[^a-z]+/g, "-")}">
      <h2>${escapeHtml(label)}</h2>
      ${paragraphs(value)}
    </section>`).join("\n")}

    ${record.full_text ? `<section class="case-section case-judgment" id="judgment">
      <h2>Judgment text</h2>
      <p class="case-judgment-note">Text extracted from the uploaded judgment. It is searchable by Google and by the Fire Counsel AI.</p>
      <details${String(record.full_text).length < 6000 ? " open" : ""}>
        <summary>Read the extracted judgment (${String(record.full_text).length.toLocaleString("en-GB")} characters)</summary>
        <div class="case-judgment-body">${paragraphs(record.full_text)}</div>
      </details>
    </section>` : ""}

    ${!sections.length && !record.full_text ? `<section class="case-section"><h2>Summary pending</h2><p>The administrator is still writing the headnote for this case. The citation and file are available above.</p></section>` : ""}
  </article>

  ${related.length ? `<section class="case-related" aria-labelledby="case-related-title">
    <h2 id="case-related-title">Related cases</h2>
    <div class="case-list">${related.map(caseCard).join("\n")}</div>
  </section>` : ""}

  <section class="case-cta">
    <h2>Turn this case into an exam answer</h2>
    <p>The Fire Counsel AI Case Desk builds the master case-research format, checks every source it cites and gives you a PDF. The Case Portal stays free; the AI needs a student account.</p>
    <div class="case-actions"><a class="case-btn case-btn-primary" href="/ai.html?mode=case">Open Case Desk</a><a class="case-btn" href="/auth.html?mode=signup">Create a free account</a></div>
  </section>
</main>
${footer(env)}
</body>
</html>`;
}

export function renderCaseNotFound(env = process.env) {
  const site = publicBaseUrl(env);
  return `${head({
    title: "Case not found | Fire Counsel Ai Case Portal",
    description: "This case is not published on the Fire Counsel Ai Case Portal. Search the portal for another case.",
    canonical: `${site}/cases`, image: FALLBACK_IMAGE_URL, noindex: true, env, jsonLd: []
  })}
${brandHeader()}
<main class="case-main">
  <section class="case-empty case-empty-large">
    <h1>That case is not on the portal</h1>
    <p>The address may be old, or the case has not been published yet. Every published case is listed in the Case Portal.</p>
    <a class="case-btn case-btn-primary" href="/cases">Search the Case Portal →</a>
  </section>
</main>
${footer(env)}
</body>
</html>`;
}
