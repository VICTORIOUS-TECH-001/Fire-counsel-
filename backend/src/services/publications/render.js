// Server-side HTML for the public Publications portal. Content, titles,
// meta descriptions, Open Graph tags and JSON-LD are in the initial HTML so
// search engines and social crawlers see the real article without running JS.
import { escapeHtml, seoDefaults, publicBaseUrl, canonicalUrl, absoluteImageUrl, shareUrls, articleJsonLd, breadcrumbJsonLd, FALLBACK_IMAGE_URL, articleHashtags, tagFromParam } from "./core.js";

// Category thumbnails used when an article has no featured image of its own.
const CATEGORY_IMAGES = {
  Constitution: "/assets/images/publications/constitution-nigeria.jpg",
  Contract: "/assets/images/publications/contract.jpg",
  Criminal: "/assets/images/publications/criminal-handcuffs.jpg",
  Evidence: "/assets/images/publications/evidence-scales.jpg",
  General: "/assets/images/publications/hero-lady-justice.jpg"
};
const CATEGORY_LABELS = { Contract: "Contract Law", Criminal: "Criminal Law" };
const PRIMARY_CATEGORIES = ["", "Constitution", "Contract", "Criminal", "Evidence"];
const EXTRA_CATEGORIES = ["Torts", "Company", "Family", "Land", "Civil Procedure", "Human Rights", "General"];

export function cardImage(article, env = process.env) {
  return absoluteImageUrl(article.featured_image_url, env) || CATEGORY_IMAGES[article.category] || FALLBACK_IMAGE_URL;
}
function cardBadge(article) {
  if (article.featured) return "★ Featured";
  return CATEGORY_LABELS[article.category] || article.category || "General";
}
function formatViews(views) {
  const n = Number(views || 0);
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(n);
}
function formatDate(iso) {
  return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
}

function pageHead({ title, description, url, image, type = "website", noindex = false, env = process.env, jsonLd = [], keywords = [], hashtags = [] }) {
  const img = image || absoluteImageUrl(FALLBACK_IMAGE_URL, env);
  const verification = env.GOOGLE_SITE_VERIFICATION ? `<meta name="google-site-verification" content="${escapeHtml(env.GOOGLE_SITE_VERIFICATION)}">` : "";
  const bing = env.BING_SITE_VERIFICATION ? `<meta name="msvalidate.01" content="${escapeHtml(env.BING_SITE_VERIFICATION)}">` : "";
  // Keywords + hashtags in real meta tags: Google reads the page topic from
  // its words and links, and other search/AI bots use these tags to connect
  // this article with related searches faster.
  const keywordList = [...new Set([...keywords, ...hashtags.map((t) => `#${t}`)].map((v) => String(v || "").trim()).filter(Boolean))].slice(0, 15);
  const keywordsMeta = keywordList.length ? `<meta name="keywords" content="${escapeHtml(keywordList.join(", "))}">\n` : "";
  const tagMetas = [...new Set([...keywords, ...hashtags])].filter(Boolean).slice(0, 15)
    .map((tag) => `<meta property="article:tag" content="${escapeHtml(tag)}">`).join("\n");
  return `<!doctype html>
<html lang="en-NG">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0a0a0a">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${keywordsMeta}${tagMetas ? `${tagMetas}\n` : ""}
${noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="index, follow">'}
<link rel="canonical" href="${escapeHtml(url)}">
<meta property="og:type" content="${type}">
<meta property="og:locale" content="en_NG">
<meta property="og:site_name" content="Fire Counsel Ai">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(url)}">
<meta property="og:image" content="${escapeHtml(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(img)}">
${verification}${bing}
<link rel="icon" href="/assets/fire-counsel-192.png" type="image/png">
<link rel="apple-touch-icon" href="${escapeHtml(publicBaseUrl(env))}/assets/fire-counsel-192.png">
<link rel="stylesheet" href="/publications.css">
${jsonLd.map((ld) => `<script type="application/ld+json">${ld}</script>`).join("\n")}
</head>
<body class="pub-body">`;
}

// Header matches the design: hamburger, Fire Counsel logo, bell and avatar.
// No admin link here — the admin studio lives on its own separate address.
function header() {
  return `<header class="pub-header">
  <button type="button" class="pub-menu-btn" data-menu-toggle aria-expanded="false" aria-controls="pub-menu" aria-label="Open menu"><span></span><span></span><span></span></button>
  <a class="pub-brand" href="/" aria-label="Fire Counsel AI home">
    <img src="/assets/images/fire-counsel-flame.png" alt="" width="40" height="40">
    <span class="pub-brand-text"><strong>Fire Counsel <em>AI</em></strong><small>Study Smart. Build Your Legal Future.</small></span>
  </a>
  <button type="button" class="pub-bell" aria-label="Notifications" data-menu-toggle><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22a2.2 2.2 0 0 0 2.2-2.2H9.8A2.2 2.2 0 0 0 12 22Zm7.5-6.2v.7H4.5v-.7l1.6-1.6v-4.6a6.4 6.4 0 0 1 4.3-6.1V2a1.7 1.7 0 0 1 3.4 0v1.8a6.4 6.4 0 0 1 4.3 6.1v4.6l1.4 1.6Z"/></svg></button>
  <a class="pub-avatar" href="/study.html" aria-label="My account">M</a>
</header>
<nav class="pub-menu" id="pub-menu" aria-label="Publications menu" hidden>
  <a href="/">Home</a>
  <a class="is-active" href="/publications">Publications</a>
  <a href="https://student.fire-counsel-student-workspace.workers.dev/">My Academics</a>
  <a href="/study.html">Study Center</a>
  <a href="/study.html">Community</a>
  <a href="/">More</a>
</nav>`;
}

function bottomNav(active = "publications") {
  const item = (key, label, href, icon) => `<a class="${active === key ? "is-active" : ""}" href="${href}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg><span>${label}</span></a>`;
  return `<nav class="pub-bottom-nav" aria-label="Publications">
  ${item("publications", "Publications", "/publications", '<path d="M12 6.5C10.2 5.2 7.6 4.8 4.5 5v13c3.1-.2 5.7.2 7.5 1.5 1.8-1.3 4.4-1.7 7.5-1.5V5c-3.1-.2-5.7.2-7.5 1.5ZM12 7.2v12c-1.6-1-3.8-1.3-6.5-1.2V6.3c2.7-.1 4.9.2 6.5 1.1Z"/>')}
  ${item("study", "Study Center", "/study.html", '<path d="M12 3 2 8.5 12 14l8.5-4.8L22 8.5 12 3Zm-8 10.2V17c0 1.7 3.6 3 8 3s8-1.3 8-3v-3.8l-8 4.5-8-4.5Z"/>')}
  ${item("community", "Community", "/study.html", '<path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm8 2c-2.7 0-6 1.3-6 3.2V20h12v-3.8c0-1.9-3.3-3.2-6-3.2Zm-8 1.2c-1.9.4-3 1.2-3 2.1V20h3.4v-3.4c0-.5-.1-.9-.4-1.2Zm16 .9v3.2h-3.4v-3.4c0-.5-.1-.9-.4-1.2 1.6.3 3 .8 3.8 1.4Z"/>')}
  ${item("more", "More", "/", '<path d="M4 4h7v7H4Zm9 0h7v7h-7ZM4 13h7v7H4Zm9 0h7v7h-7Z"/>')}
</nav>`;
}

function hashtagChips(article, limit = 12) {
  const tags = articleHashtags(article).slice(0, limit);
  if (!tags.length) return "";
  return tags.map((tag) => `<a class="pub-hashtag" href="/publications?tag=${encodeURIComponent(tag)}">#${escapeHtml(tag)}</a>`).join(" ");
}

function articleCard(a, env) {
  const { excerpt } = seoDefaults(a);
  const cardTags = hashtagChips(a, 3);
  return `<article class="pub-card">
  <a class="pub-card-thumb" href="/publications/${escapeHtml(a.slug)}">
    <img src="${escapeHtml(cardImage(a, env))}" alt="${escapeHtml(a.featured_image_alt || a.title)}" loading="lazy">
    <span class="pub-badge">${escapeHtml(cardBadge(a))}</span>
  </a>
  <div class="pub-card-body">
    <p class="pub-read-time">◷ ${Number(a.reading_minutes || 1)} min read</p>
    <h2><a href="/publications/${escapeHtml(a.slug)}">${escapeHtml(a.title)}</a></h2>
    <p class="pub-card-excerpt">${escapeHtml(excerpt)}</p>
    ${cardTags ? `<p class="pub-card-tags">${cardTags}</p>` : ""}
    <div class="pub-card-foot">
      <span class="pub-card-date">▦ ${escapeHtml(formatDate(a.published_at))}</span>
      <span class="pub-card-views">👁 ${formatViews(a.views)} views</span>
      <a class="pub-read" href="/publications/${escapeHtml(a.slug)}">Read More →</a>
    </div>
  </div>
</article>`;
}

/** Address of one page of the listing, keeping the category and search. */
function listingPath({ category = "", q = "", tag = "", page = 1 }) {
  const query = new URLSearchParams();
  if (category) query.set("category", category);
  if (tag) query.set("tag", tag);
  if (q) query.set("q", q);
  if (page > 1) query.set("page", String(page));
  return `/publications${query.size ? `?${query}` : ""}`;
}

function pager({ category, q, tag, page, pages }) {
  if (pages < 2) return "";
  const link = (target, label, rel) => `<a rel="${rel}" href="${escapeHtml(listingPath({ category, q, tag, page: target }))}">${label}</a>`;
  return `<nav class="pub-pager" aria-label="More articles">
    ${page > 1 ? link(page - 1, "← Newer", "prev") : "<span></span>"}
    <span>Page ${page} of ${pages}</span>
    ${page < pages ? link(page + 1, "Older →", "next") : "<span></span>"}
  </nav>`;
}

export function renderPublicationsPage({ articles, total, category, q, tag = "", page = 1, limit = 24, env = process.env }) {
  const site = publicBaseUrl(env);
  const cleanTag = tagFromParam(tag);
  // Search results are the same articles again, so they point at the full list.
  const url = `${site}${listingPath({ category, tag: cleanTag, page: q ? 1 : page })}`;
  const description = "Read insightful Nigerian law articles, legal updates and study tips from Fire Counsel Ai Publications, built by Victorious Tech Institute.";
  const jsonLd = [{
    "@context": "https://schema.org", "@type": "WebSite",
    name: "FIRE COUNSEL Ai",
    alternateName: ["Fire Counsel", "Fire Counsel Ai", "Fire Counsel AI"],
    url: `${site}/`,
    inLanguage: "en-NG",
    description
  }, {
    "@context": "https://schema.org", "@type": "Organization",
    name: "Fire Counsel Ai",
    alternateName: ["Fire Counsel", "Fire Counsel Ai", "Fire Counsel AI"],
    url: `${site}/`,
    logo: `${site}/assets/fire-counsel-192.png`,
    disambiguatingDescription: "Fire Counsel Ai is an educational AI legal study platform built by Victorious Tech Institute for Nigerian and Commonwealth law students, independent of law firms and the Foundation for Individual Rights and Expression (FIRE).",
    parentOrganization: { "@type": "Organization", name: "Victorious Tech Institute" }
  }].map((d) => JSON.stringify(d).replace(/</g, "\\u003c"));
  const chip = (c) => `<a class="${category === c || (!category && c === "") ? "is-active" : ""}${EXTRA_CATEGORIES.includes(c) ? " pub-cat-extra" : ""}" href="${c ? `/publications?category=${encodeURIComponent(c)}` : "/publications"}">${c || "All"}</a>`;
  const popular = [...articles].sort((x, y) => Number(y.views || 0) - Number(x.views || 0)).slice(0, 3);
  const emptyMessage = q || category || cleanTag
    ? `No articles match${cleanTag ? ` #${escapeHtml(cleanTag)}` : ""}. Try another word${category ? ", category" : ""}${cleanTag ? " or hashtag" : ""}.`
    : 'New Nigerian law articles from Fire Counsel Ai will appear here soon. In the meantime, <a href="/about.html">learn about Fire Counsel Ai</a>, <a href="/features.html">explore all legal study features</a>, or <a href="/">return home</a>.';
  const pageKeywords = [category, cleanTag ? `#${cleanTag}` : "", "Nigerian law", "Fire Counsel AI Publications"].filter(Boolean);
  return `${pageHead({ title: cleanTag ? `#${cleanTag} — Fire Counsel Ai Publications` : "Fire Counsel Ai Publications | Nigerian Law Articles", description, url, noindex: total === 0, env, jsonLd, keywords: pageKeywords, hashtags: cleanTag ? [cleanTag] : [] })}
${header()}
<main class="pub-main">
  <section class="pub-hero">
    <img class="pub-hero-img" src="/assets/images/publications/hero-lady-justice.jpg" alt="" fetchpriority="high">
    <div class="pub-hero-shade" aria-hidden="true"></div>
    <div class="pub-hero-content">
      <span class="pub-pill">Publications</span>
      <h1>Fire Counsel <span>Publications</span></h1>
      <p>Read insightful articles, legal updates and study tips to stay ahead.</p>
      <a class="pub-explore" href="#articles">Explore Articles →</a>
    </div>
  </section>
  <form class="pub-search-row" action="/publications" method="get" role="search">
    <label class="pub-search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 3a7.5 7.5 0 1 0 4.6 13.4l4.4 4.4 1.4-1.4-4.4-4.4A7.5 7.5 0 0 0 10.5 3Zm0 2.4a5.1 5.1 0 1 1 0 10.2 5.1 5.1 0 0 1 0-10.2Z"/></svg>
      <input type="search" name="q" value="${escapeHtml(q || "")}" placeholder="Search articles..." aria-label="Search articles">
    </label>
    <button type="button" class="pub-filter" aria-label="Show more categories" data-cats-toggle><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h18l-7 8v5l-4 2v-7L3 5Z"/></svg></button>
  </form>
  <nav class="pub-cats" aria-label="Article categories">${PRIMARY_CATEGORIES.map(chip).join("")}
    <button type="button" class="pub-more" data-cats-toggle aria-expanded="false">More ▾</button>
    ${EXTRA_CATEGORIES.map(chip).join("")}
  </nav>
  ${cleanTag ? `<p class="pub-count"><span class="pub-hashtag">#${escapeHtml(cleanTag)}</span> · ${total} article${total === 1 ? "" : "s"} · <a href="/publications">show all</a></p>` : total ? `<p class="pub-count">${total} article${total === 1 ? "" : "s"}</p>` : ""}
  <div class="pub-grid" id="articles">${articles.map((a) => articleCard(a, env)).join("") || `<p class="pub-empty">${emptyMessage}</p>`}</div>
  ${pager({ category, q, tag: cleanTag, page, pages: Math.ceil(total / limit) })}
  ${popular.length ? `<section class="pub-popular" aria-labelledby="popular-title">
    <div class="pub-popular-head"><h2 id="popular-title"><span aria-hidden="true">🔥</span> Popular Articles</h2><a href="/publications">See All →</a></div>
    ${popular.map((a) => `<a class="pub-popular-row" href="/publications/${escapeHtml(a.slug)}">
      <img src="${escapeHtml(cardImage(a, env))}" alt="" loading="lazy">
      <span class="pub-popular-text"><strong>${escapeHtml(a.title)}</strong><small>${formatViews(a.views)} views • ${Number(a.reading_minutes || 1)} min read</small></span>
      <span class="pub-popular-chevron" aria-hidden="true">›</span>
    </a>`).join("")}
  </section>` : ""}
</main>
${bottomNav("publications")}
<script type="module" src="/publications.mjs"></script>
</body></html>`;
}

export function renderArticlePage({ article, related, env = process.env }) {
  const { seoTitle, metaDescription } = seoDefaults(article);
  const url = canonicalUrl(article.slug, env);
  const image = absoluteImageUrl(article.featured_image_url, env);
  const shares = shareUrls({ title: article.title, excerpt: metaDescription, url, imageUrl: image });
  const tags = articleHashtags(article);
  const articleKeywords = [article.primary_keyword, ...(article.secondary_keywords || []), article.legal_subject, article.category].filter(Boolean);
  const hashtagHtml = tags.length
    ? `<p class="pub-hashtags" aria-label="Article hashtags"><span class="pub-hashtags-label">Topics:</span> ${hashtagChips(article)}</p>`
    : "";
  const jsonLd = [articleJsonLd(article, related, env), breadcrumbJsonLd({ category: article.category, title: article.title, slug: article.slug }, env)];
  const relatedHtml = related.length ? `<section class="pub-related"><h2>Related Articles</h2>${related.map((r) => articleCard(r, env)).join("")}</section>` : "";
  return `${pageHead({ title: seoTitle, description: metaDescription, url, image, type: "article", noindex: article.indexable === false, env, jsonLd, keywords: articleKeywords, hashtags: tags })}
${header()}
<main class="pub-main pub-article">
  <nav class="pub-crumbs" aria-label="Breadcrumb"><a href="/">Home</a> → <a href="/publications">Publications</a>${article.category ? ` → <a href="/publications?category=${encodeURIComponent(article.category)}">${escapeHtml(article.category)}</a>` : ""} → <span aria-current="page">${escapeHtml(article.title)}</span></nav>
  <span class="pub-badge pub-badge-inline">${escapeHtml(cardBadge(article))}</span>
  <h1>${escapeHtml(article.title)}</h1>
  <p class="pub-article-meta">By ${escapeHtml(article.author_name || "Fire Counsel AI")}${article.author_role ? ` · ${escapeHtml(article.author_role)}` : ""} · ${escapeHtml(formatDate(article.published_at))} · ${Number(article.reading_minutes || 1)} min read · ${formatViews(article.views)} views</p>
  <img class="pub-article-img" src="${escapeHtml(cardImage(article, env))}" alt="${escapeHtml(article.featured_image_alt || article.title)}" fetchpriority="high">
  <div class="pub-share-bar">
    <button type="button" class="pub-share-btn" data-share data-slug="${escapeHtml(article.slug)}">Share</button>
    <button type="button" class="pub-copy-btn" data-copy data-slug="${escapeHtml(article.slug)}" data-url="${escapeHtml(url)}">Copy Link</button>
    <div class="pub-share-panel" data-share-panel hidden>
      <p>Share this article</p>
      <div class="pub-share-links">
        <a href="${escapeHtml(shares.whatsapp)}" target="_blank" rel="noopener" data-platform="whatsapp">WhatsApp</a>
        <a href="${escapeHtml(shares.facebook)}" target="_blank" rel="noopener" data-platform="facebook">Facebook</a>
        <a href="${escapeHtml(shares.x)}" target="_blank" rel="noopener" data-platform="x">X</a>
        <a href="${escapeHtml(shares.linkedin)}" target="_blank" rel="noopener" data-platform="linkedin">LinkedIn</a>
        <a href="${escapeHtml(shares.telegram)}" target="_blank" rel="noopener" data-platform="telegram">Telegram</a>
        <a href="${escapeHtml(shares.reddit)}" target="_blank" rel="noopener" data-platform="reddit">Reddit</a>
        <a href="${escapeHtml(shares.pinterest)}" target="_blank" rel="noopener" data-platform="pinterest">Pinterest</a>
        <a href="${escapeHtml(shares.email)}" data-platform="email">Email</a>
        <button type="button" data-instagram>Instagram</button>
      </div>
      <small>Instagram has no web share link — use Copy Link, then paste it into your post, story or message.</small>
    </div>
  </div>
  <div class="pub-content">${article.content_html || ""}</div>
  ${hashtagHtml}
  ${relatedHtml}
  <p class="pub-article-foot"><a href="/publications">← Back to Publications</a> · <a href="/">Fire Counsel AI home</a></p>
</main>
${bottomNav("publications")}
<script type="module" src="/publications.mjs"></script>
</body></html>`;
}

export function renderNotFoundPage(env = process.env) {
  return `${pageHead({ title: "Article not found | Fire Counsel AI Publications", description: "The article you are looking for does not exist or has been unpublished.", url: `${publicBaseUrl(env)}/publications`, noindex: true, env })}
${header()}
<main class="pub-main"><h1>Article not found</h1><p>This article may have been unpublished or the link may be wrong.</p><p><a class="pub-read" href="/publications">Browse all publications →</a></p></main>
${bottomNav("publications")}
</body></html>`;
}
