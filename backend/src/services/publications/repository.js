// Data access for Publications. All writes go through one pool (Neon in
// production) with transactions; slug uniqueness is enforced by the unique
// index plus a de-duplication loop inside the transaction.
import { slugify, renderMarkdown, readingMinutes, normalizeHashtags, hashtagsFromKeywords, articleHashtags, tagFromParam } from "./core.js";
import { FALLBACK_ARTICLES } from "./fallback.js";

export const SELECT_ARTICLE = `SELECT id, slug, title, excerpt, content_markdown, content_html, category,
  author_name, author_role, featured_image_url, featured_image_alt, status, featured,
  reading_minutes, views, seo_title, meta_description, primary_keyword, secondary_keywords,
  related_phrases, jurisdiction, legal_subject, search_intent, authorities, hashtags,
  source_file_name, source_format, indexable,
  created_by, published_at, created_at, updated_at FROM publications`;

const COLUMNS = ["slug", "title", "excerpt", "content_markdown", "content_html", "category", "author_name",
  "author_role", "featured_image_url", "featured_image_alt", "status", "featured", "reading_minutes",
  "seo_title", "meta_description", "primary_keyword", "secondary_keywords", "related_phrases",
  "jurisdiction", "legal_subject", "search_intent", "authorities", "hashtags", "source_file_name", "source_format", "indexable", "created_by", "published_at"];

function normalise(row) {
  if (!row) return null;
  return {
    ...row,
    secondary_keywords: Array.isArray(row.secondary_keywords) ? row.secondary_keywords : [],
    related_phrases: Array.isArray(row.related_phrases) ? row.related_phrases : [],
    authorities: Array.isArray(row.authorities) ? row.authorities : [],
    hashtags: articleHashtags(row),
    source_file_name: row.source_file_name || null,
    source_format: row.source_format || null,
    views: Number(row.views || 0)
  };
}

function listArgs(input, fallback = []) {
  return (Array.isArray(input) ? input : String(input || "").split(","))
    .map((v) => String(v).trim()).filter(Boolean).slice(0, 20);
}

export function prepareArticle(input, { existing = null } = {}) {
  const title = String(input.title || "").trim();
  if (!title) throw Object.assign(new Error("Article title is required."), { status: 400, code: "VALIDATION_ERROR" });
  const markdown = String(input.content_markdown || "");
  // Normalise case/whitespace first: a client sending "Published" must not be
  // silently downgraded to a hidden draft. Unknown values still fall back.
  const requestedStatus = String(input.status || "").trim().toLowerCase();
  const status = ["draft", "published", "archived"].includes(requestedStatus) ? requestedStatus : "draft";
  const article = {
    slug: slugify(input.slug || title),
    title: title.slice(0, 300),
    excerpt: String(input.excerpt || "").trim().slice(0, 500),
    content_markdown: markdown.slice(0, 200_000),
    content_html: renderMarkdown(markdown),
    category: String(input.category || "General").trim().slice(0, 60) || "General",
    author_name: String(input.author_name || "Fire Counsel AI").trim().slice(0, 120) || "Fire Counsel AI",
    author_role: String(input.author_role || "").trim().slice(0, 120),
    featured_image_url: input.featured_image_url ? String(input.featured_image_url).slice(0, 1000) : null,
    featured_image_alt: String(input.featured_image_alt || "").trim().slice(0, 300),
    status,
    featured: Boolean(input.featured),
    reading_minutes: readingMinutes(markdown),
    seo_title: input.seo_title ? String(input.seo_title).trim().slice(0, 200) : null,
    meta_description: input.meta_description ? String(input.meta_description).trim().slice(0, 320) : null,
    primary_keyword: String(input.primary_keyword || "").trim().slice(0, 120),
    secondary_keywords: listArgs(input.secondary_keywords),
    related_phrases: listArgs(input.related_phrases),
    jurisdiction: String(input.jurisdiction || "Nigeria").trim().slice(0, 80) || "Nigeria",
    legal_subject: String(input.legal_subject || "").trim().slice(0, 120),
    search_intent: String(input.search_intent || "").trim().slice(0, 60),
    authorities: listArgs(input.authorities),
    hashtags: [],
    source_file_name: input.source_file_name ? String(input.source_file_name).slice(0, 300) : (existing?.source_file_name || null),
    source_format: ["pdf", "docx", "text", "manual"].includes(input.source_format)
      ? input.source_format
      : (existing?.source_format || (input.source_file_name ? "manual" : null)),
    indexable: input.indexable !== false,
    published_at: status === "published" ? (existing?.published_at || new Date().toISOString()) : (existing?.published_at || null)
  };
  if (article.status !== "published") article.published_at = existing?.published_at || null;
  const typedTags = normalizeHashtags(input.hashtags ?? "");
  article.hashtags = typedTags.length ? typedTags : hashtagsFromKeywords(article);
  return article;
}

async function uniqueSlug(client, base, excludeId = null) {
  let candidate = base;
  let suffix = 2;
  for (;;) {
    const { rows } = await client.query(
      "SELECT 1 FROM publications WHERE slug = $1 AND ($2::uuid IS NULL OR id <> $2)", [candidate, excludeId]);
    if (!rows.length) return candidate;
    candidate = `${base}-${suffix++}`.slice(0, 130);
  }
}

export async function listPublished({ poolProvider, configured, q = "", category = "", tag = "", page = 1, limit = 12 }) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
  const safePage = /^[1-9]\d{0,5}$/.test(String(page)) ? Number(page) : 1;
  const offset = (safePage - 1) * safeLimit;
  const wantedTag = tagFromParam(tag);
  if (!configured()) {
    const needle = String(q || "").toLowerCase();
    const filtered = FALLBACK_ARTICLES.filter((a) =>
      (!category || a.category === category)
      && (!wantedTag || articleHashtags(a).some((t) => t.toLowerCase() === wantedTag.toLowerCase()))
      && (!needle || [a.title, a.excerpt, a.primary_keyword, ...articleHashtags(a)].join(" ").toLowerCase().includes(needle)));
    return { articles: filtered.slice(offset, offset + safeLimit), total: filtered.length, page: safePage, limit: safeLimit, fallback: true };
  }
  const params = [];
  const where = ["status = 'published'"];
  if (category) { params.push(category); where.push(`category = $${params.length}`); }
  if (wantedTag) { params.push(wantedTag); where.push(`COALESCE(hashtags, '{}'::text[]) @> ARRAY[$${params.length}]::text[]`); }
  if (q) {
    params.push(`%${q}%`);
    where.push(`(title ILIKE $${params.length} OR excerpt ILIKE $${params.length} OR primary_keyword ILIKE $${params.length} OR EXISTS (SELECT 1 FROM unnest(COALESCE(hashtags, '{}'::text[])) AS h WHERE h ILIKE $${params.length}))`);
  }
  const { rows } = await poolProvider().query(
    `${SELECT_ARTICLE} WHERE ${where.join(" AND ")} ORDER BY featured DESC, published_at DESC NULLS LAST, created_at DESC, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, safeLimit, offset]);
  const { rows: countRows } = await poolProvider().query(`SELECT COUNT(*)::int AS total FROM publications WHERE ${where.join(" AND ")}`, params);
  return { articles: rows.map(normalise), total: countRows[0]?.total || 0, page: safePage, limit: safeLimit, fallback: false };
}

export async function getPublishedBySlug({ poolProvider, configured, slug }) {
  if (!configured()) {
    const row = FALLBACK_ARTICLES.find((a) => a.slug === slug);
    return row ? { ...row, content_html: renderMarkdown(row.content_markdown) } : null;
  }
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE slug = $1 AND status = 'published'`, [slug]);
  return rows.length ? normalise(rows[0]) : null;
}

export async function findRedirect({ poolProvider, configured, slug }) {
  if (!configured()) return null;
  const { rows } = await poolProvider().query(
    "SELECT pr.article_id, p.slug FROM publication_redirects pr JOIN publications p ON p.id = pr.article_id WHERE pr.old_slug = $1 AND p.status = 'published'",
    [slug]);
  return rows.length ? { article_id: rows[0].article_id, slug: rows[0].slug } : null;
}

export async function listRelated({ poolProvider, configured, article, limit = 3 }) {
  if (!configured()) return FALLBACK_ARTICLES.filter((a) => a.slug !== article.slug).slice(0, limit);
  const { rows } = await poolProvider().query(
    `${SELECT_ARTICLE} WHERE status = 'published' AND id <> $1 ORDER BY (category = $2) DESC, (COALESCE(hashtags, '{}'::text[]) && $5::text[]) DESC, (primary_keyword = $3 AND $3 <> '') DESC, published_at DESC NULLS LAST LIMIT $4`,
    [article.id, article.category, article.primary_keyword || "", limit, articleHashtags(article)]);
  return rows.map(normalise);
}

export async function recordEvent({ poolProvider, configured, articleId, kind, platform = "", referrerHost = "", utmSource = "", utmMedium = "" }) {
  if (!configured() || !articleId) return;
  try {
    await poolProvider().query(
      "INSERT INTO publication_events (article_id, kind, platform, referrer_host, utm_source, utm_medium) VALUES ($1,$2,$3,$4,$5,$6)",
      [articleId, kind, platform.slice(0, 40), referrerHost.slice(0, 200), utmSource.slice(0, 80), utmMedium.slice(0, 80)]);
    if (kind === "view") await poolProvider().query("UPDATE publications SET views = views + 1 WHERE id = $1", [articleId]);
  } catch { /* analytics must never break reading */ }
}

export async function adminList({ poolProvider, q = "", status = "" }) {
  const params = [];
  const where = [];
  if (status) { params.push(status); where.push(`status = $${params.length}`); }
  if (q) { params.push(`%${q}%`); where.push(`(title ILIKE $${params.length} OR slug ILIKE $${params.length} OR author_name ILIKE $${params.length})`); }
  const { rows } = await poolProvider().query(
    `${SELECT_ARTICLE}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY updated_at DESC LIMIT 100`, params);
  return rows.map(normalise);
}

export async function adminGet({ poolProvider, id }) {
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE id = $1`, [id]);
  return rows.length ? normalise(rows[0]) : null;
}

export async function adminCreate({ poolProvider, input, createdBy }) {
  const prepared = prepareArticle(input);
  const client = await poolProvider().connect();
  try {
    await client.query("BEGIN");
    const slug = await uniqueSlug(client, prepared.slug);
    const values = COLUMNS.map((col) => ({ ...prepared, slug, created_by: createdBy })[col]);
    const { rows } = await client.query(
      `INSERT INTO publications (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
      values);
    await client.query("COMMIT");
    return normalise(rows[0]);
  } catch (error) { try { await client.query("ROLLBACK"); } catch {} throw error; } finally { client.release(); }
}

export async function adminUpdate({ poolProvider, id, input, existing }) {
  const prepared = prepareArticle(input, { existing });
  const client = await poolProvider().connect();
  try {
    await client.query("BEGIN");
    const slug = prepared.slug === existing.slug ? existing.slug : await uniqueSlug(client, prepared.slug, id);
    const updateColumns = COLUMNS.filter((c) => c !== "created_by");
    const { rows } = await client.query(
      `UPDATE publications SET ${updateColumns.map((c, i) => `${c} = $${i + 1}`).join(", ")}, updated_at = NOW() WHERE id = $${updateColumns.length + 1} RETURNING *`,
      [...updateColumns.map((c) => (c === "slug" ? slug : prepared[c])), id]);
    if (slug !== existing.slug) {
      await client.query("INSERT INTO publication_redirects (old_slug, article_id) VALUES ($1,$2) ON CONFLICT (old_slug) DO UPDATE SET article_id = EXCLUDED.article_id", [existing.slug, id]);
    }
    await client.query("COMMIT");
    return normalise(rows[0]);
  } catch (error) { try { await client.query("ROLLBACK"); } catch {} throw error; } finally { client.release(); }
}

export async function adminDelete({ poolProvider, id }) {
  const { rows } = await poolProvider().query("DELETE FROM publications WHERE id = $1 RETURNING id", [id]);
  return rows.length > 0;
}

export async function analytics({ poolProvider }) {
  const [totals, byPlatform, top] = await Promise.all([
    poolProvider().query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='published')::int AS published, COALESCE(SUM(views),0)::bigint AS views FROM publications"),
    poolProvider().query("SELECT platform, kind, COUNT(*)::int AS count FROM publication_events WHERE created_at > NOW() - INTERVAL '30 days' GROUP BY platform, kind ORDER BY count DESC LIMIT 20"),
    poolProvider().query(`${SELECT_ARTICLE} ORDER BY views DESC LIMIT 5`)
  ]);
  return { totals: { ...totals.rows[0], views: Number(totals.rows[0].views) }, by_platform: byPlatform.rows, top_articles: top.rows.map(normalise) };
}
