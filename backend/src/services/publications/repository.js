// Data access for Publications. The database (Neon) keeps metadata; the
// article body lives in R2 (articles/content/<id>.md) and the featured image
// in R2 as well. Rows written before the content store existed still keep
// their body in the table's legacy columns, which are read as the fallback.
import { randomUUID } from "node:crypto";
import { slugify, renderMarkdown, readingMinutes, normalizeHashtags, hashtagsFromKeywords, articleHashtags, tagFromParam } from "./core.js";
import { FALLBACK_ARTICLES } from "./fallback.js";
import { putArticleContent, getArticleContent, deleteArticleContent } from "./storage.js";

// Metadata columns only — never content_markdown/content_html. The saved
// body can be large; list responses must not carry it around.
export const METADATA_COLUMNS = ["id", "slug", "title", "excerpt", "category", "author_name",
  "author_role", "featured_image_url", "featured_image_alt", "status", "featured", "reading_minutes",
  "views", "seo_title", "meta_description", "primary_keyword", "secondary_keywords", "related_phrases",
  "jurisdiction", "legal_subject", "search_intent", "authorities", "hashtags", "source_file_name",
  "source_format", "indexable", "created_by", "published_at", "created_at", "updated_at", "content_key"];

// Detail routes only: legacy columns are selected too so pre-R2 rows keep working.
export const SELECT_METADATA = `SELECT ${METADATA_COLUMNS.join(", ")} FROM publications`;
export const SELECT_ARTICLE = `SELECT ${[...METADATA_COLUMNS, "content_markdown", "content_html"].join(", ")} FROM publications`;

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
    views: Number(row.views || 0),
    content_key: row.content_key || null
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

/**
 * Attach the body to a metadata row. The body is read from R2 when the row
 * carries a content_key; rows written before the content store existed fall
 * back to the legacy content_markdown column.
 */
export async function withContent({ row, env = process.env, fetchImpl = fetch }) {
  if (!row) return null;
  if (row.content_key) {
    try {
      const markdown = await getArticleContent({ contentKey: row.content_key, env, fetchImpl });
      if (markdown != null) {
        return { ...row, content_markdown: markdown, content_html: renderMarkdown(markdown) };
      }
    } catch (error) {
      console.error("R2 article content read failed, falling back to legacy content:", error.message);
    }
  }
  // Legacy path: the body lives in the table's own columns.
  if (row.content_markdown != null && String(row.content_markdown).trim() !== "") {
    return { ...row, content_html: renderMarkdown(row.content_markdown) };
  }
  return { ...row, content_markdown: "", content_html: "" };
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
    // Fallback (static preview): full sample rows with their own sample body.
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
    `${SELECT_METADATA} WHERE ${where.join(" AND ")} ORDER BY featured DESC, published_at DESC NULLS LAST, created_at DESC, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, safeLimit, offset]);
  const { rows: countRows } = await poolProvider().query(`SELECT COUNT(*)::int AS total FROM publications WHERE ${where.join(" AND ")}`, params);
  return {
    articles: rows.map((row) => {
      const article = normalise(row);
      const { content_key, ...metadata } = article;
      return metadata;
    }),
    total: countRows[0]?.total || 0,
    page: safePage,
    limit: safeLimit,
    fallback: false
  };
}

export async function getPublishedBySlug({ poolProvider, configured, slug, env = process.env, fetchImpl = fetch }) {
  if (!configured()) {
    const row = FALLBACK_ARTICLES.find((a) => a.slug === slug);
    return row ? { ...row, content_html: renderMarkdown(row.content_markdown) } : null;
  }
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE slug = $1 AND status = 'published'`, [slug]);
  if (!rows.length) return null;
  return withContent({ row: normalise(rows[0]), env, fetchImpl });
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
    `${SELECT_METADATA} WHERE status = 'published' AND id <> $1 ORDER BY (category = $2) DESC, (COALESCE(hashtags, '{}'::text[]) && $5::text[]) DESC, (primary_keyword = $3 AND $3 <> '') DESC, published_at DESC NULLS LAST LIMIT $4`,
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
    `${SELECT_METADATA}${where.length ? ` WHERE ${where.join(" AND ")}` : ""} ORDER BY updated_at DESC LIMIT 100`, params);
  // The content_key stays server-side: the admin reads the body on demand.
  return rows.map((row) => {
    const article = normalise(row);
    const { content_key, ...metadata } = article;
    return metadata;
  });
}

export async function adminGet({ poolProvider, id, env = process.env, fetchImpl = fetch }) {
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE id = $1`, [id]);
  if (!rows.length) return null;
  // The detail route loads the body from R2 (or the legacy columns).
  return withContent({ row: normalise(rows[0]), env, fetchImpl });
}

/**
 * Create an article. The body goes to R2 when R2 is configured (falling back
 * to the table's legacy columns otherwise); Neon always keeps the metadata.
 */
export async function adminCreate({ poolProvider, input, createdBy, env = process.env, fetchImpl = fetch }) {
  const prepared = prepareArticle(input);
  const id = randomUUID();
  let contentKey = null;
  let bodyInLegacyColumns = false;
  if (prepared.content_markdown) {
    try {
      const stored = await putArticleContent({ id, markdown: prepared.content_markdown, env, fetchImpl });
      if (stored) contentKey = stored.contentKey;
      else bodyInLegacyColumns = true;
    } catch (error) {
      console.error("R2 article content upload failed, falling back to the table columns:", error.message);
      contentKey = null;
      bodyInLegacyColumns = true;
    }
  } else {
    bodyInLegacyColumns = true;
  }
  const client = await poolProvider().connect();
  try {
    await client.query("BEGIN");
    const slug = await uniqueSlug(client, prepared.slug);
    const legacy = bodyInLegacyColumns ? prepared.content_markdown : "";
    const legacyHtml = bodyInLegacyColumns ? prepared.content_html : "";
    const insertColumns = ["id", "slug", "title", "excerpt", "content_markdown", "content_html", "category", "author_name",
      "author_role", "featured_image_url", "featured_image_alt", "status", "featured", "reading_minutes",
      "seo_title", "meta_description", "primary_keyword", "secondary_keywords", "related_phrases",
      "jurisdiction", "legal_subject", "search_intent", "authorities", "hashtags", "source_file_name", "source_format",
      "indexable", "created_by", "published_at", "content_key"];
    const insertValues = [id, slug, prepared.title, prepared.excerpt, legacy, legacyHtml, prepared.category,
      prepared.author_name, prepared.author_role, prepared.featured_image_url, prepared.featured_image_alt,
      prepared.status, prepared.featured, prepared.reading_minutes, prepared.seo_title, prepared.meta_description,
      prepared.primary_keyword, prepared.secondary_keywords, prepared.related_phrases, prepared.jurisdiction,
      prepared.legal_subject, prepared.search_intent, prepared.authorities, prepared.hashtags, prepared.source_file_name,
      prepared.source_format, prepared.indexable, createdBy, prepared.published_at, contentKey];
    await client.query(
      `INSERT INTO publications (${insertColumns.join(", ")}) VALUES (${insertColumns.map((_, i) => `$${i + 1}`).join(", ")})`,
      insertValues);
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    if (contentKey) await deleteArticleContent({ contentKey, env, fetchImpl });
    throw error;
  } finally { client.release(); }
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE id = $1`, [id]);
  return withContent({ row: normalise(rows[0]), env, fetchImpl });
}

export async function adminUpdate({ poolProvider, id, input, existing, env = process.env, fetchImpl = fetch }) {
  const prepared = prepareArticle(input, { existing });
  let contentKey = existing?.content_key || null;
  let bodyInLegacyColumns = false;
  if (prepared.content_markdown) {
    try {
      const stored = await putArticleContent({ id, markdown: prepared.content_markdown, env, fetchImpl });
      if (stored) contentKey = stored.contentKey;
      else bodyInLegacyColumns = true;
    } catch (error) {
      console.error("R2 article content upload failed, falling back to the table columns:", error.message);
      contentKey = null;
      bodyInLegacyColumns = true;
    }
  } else {
    bodyInLegacyColumns = true;
  }
  const client = await poolProvider().connect();
  try {
    await client.query("BEGIN");
    const slug = prepared.slug === existing.slug ? existing.slug : await uniqueSlug(client, prepared.slug, id);
    const updateColumns = ["slug", "title", "excerpt", "content_markdown", "content_html", "category", "author_name",
      "author_role", "featured_image_url", "featured_image_alt", "status", "featured", "reading_minutes",
      "seo_title", "meta_description", "primary_keyword", "secondary_keywords", "related_phrases",
      "jurisdiction", "legal_subject", "search_intent", "authorities", "hashtags", "source_file_name", "source_format",
      "indexable", "published_at", "content_key"];
    const legacy = bodyInLegacyColumns ? prepared.content_markdown : "";
    const legacyHtml = bodyInLegacyColumns ? prepared.content_html : "";
    const updateValues = [slug, prepared.title, prepared.excerpt, legacy, legacyHtml, prepared.category,
      prepared.author_name, prepared.author_role, prepared.featured_image_url, prepared.featured_image_alt,
      prepared.status, prepared.featured, prepared.reading_minutes, prepared.seo_title, prepared.meta_description,
      prepared.primary_keyword, prepared.secondary_keywords, prepared.related_phrases, prepared.jurisdiction,
      prepared.legal_subject, prepared.search_intent, prepared.authorities, prepared.hashtags, prepared.source_file_name,
      prepared.source_format, prepared.indexable, prepared.published_at, contentKey];
    await client.query(
      `UPDATE publications SET ${updateColumns.map((c, i) => `${c} = $${i + 1}`).join(", ")}, updated_at = NOW() WHERE id = $${updateColumns.length + 1}`,
      [...updateValues, id]);
    if (slug !== existing.slug) {
      await client.query("INSERT INTO publication_redirects (old_slug, article_id) VALUES ($1,$2) ON CONFLICT (old_slug) DO UPDATE SET article_id = EXCLUDED.article_id", [existing.slug, id]);
    }
    await client.query("COMMIT");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally { client.release(); }
  const { rows } = await poolProvider().query(`${SELECT_ARTICLE} WHERE id = $1`, [id]);
  return withContent({ row: normalise(rows[0]), env, fetchImpl });
}

export async function adminDelete({ poolProvider, id, env = process.env, fetchImpl = fetch }) {
  const { rows } = await poolProvider().query("SELECT content_key FROM publications WHERE id = $1", [id]);
  const contentKey = rows[0]?.content_key;
  const { rows: deleted } = await poolProvider().query("DELETE FROM publications WHERE id = $1 RETURNING id", [id]);
  if (!deleted.length) return false;
  if (contentKey) await deleteArticleContent({ contentKey, env, fetchImpl });
  return true;
}

export async function analytics({ poolProvider }) {
  const [totals, byPlatform, top] = await Promise.all([
    poolProvider().query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status='published')::int AS published, COALESCE(SUM(views),0)::bigint AS views FROM publications"),
    poolProvider().query("SELECT platform, kind, COUNT(*)::int AS count FROM publication_events WHERE created_at > NOW() - INTERVAL '30 days' GROUP BY platform, kind ORDER BY count DESC LIMIT 20"),
    poolProvider().query(`${SELECT_METADATA} ORDER BY views DESC LIMIT 5`)
  ]);
  return { totals: { ...totals.rows[0], views: Number(totals.rows[0].views) }, by_platform: byPlatform.rows, top_articles: top.rows.map(normalise) };
}
