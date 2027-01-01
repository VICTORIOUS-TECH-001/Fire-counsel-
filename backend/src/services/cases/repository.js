// Data access for the Case Portal (legal_cases + case_portal_files).
//
// Reading: only rows with portal_status = 'published' and a slug are exposed
// publicly. Writing: only through the admin routes, in a transaction, with the
// slug de-duplicated inside that transaction (the partial unique index is the
// final guard).

import { prepareCaseInput, normaliseCaseRow, SAMPLE_CASES, CaseError, caseSlug } from "./core.js";

export const PUBLIC_COLUMNS = `id, slug, case_name, citation, court, jurisdiction, year, subject_area,
  summary, topics, keywords, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta,
  bench, counsel, judgment_date, full_judgment_url, verification_status, indexable,
  pdf_file_name, pdf_mime_type, pdf_size_bytes, pdf_pages, pdf_storage, pdf_url, views,
  portal_status, published_at, created_at, updated_at`;

// The public detail and the explicitly requested offline sync share this
// projection. Keep it separate from the administrator-only column list so a
// future admin field can never accidentally become public through the list API.
export const PUBLIC_FULL_TEXT_COLUMNS = `${PUBLIC_COLUMNS}, full_text`;
export const ADMIN_COLUMNS = PUBLIC_FULL_TEXT_COLUMNS;

// Deterministic SQL expressions, reused by the list, its count and the rank.
const SEARCH_DOC = `fc_case_portal_doc(case_name, citation, summary, material_facts, legal_issues,
  decision, ratio_decidendi, obiter_dicta, full_text)`;

/** Strips the heavy columns a card does not need. */
export function publicCard(record) {
  if (!record) return null;
  const { full_text: _fullText, ...rest } = record;
  return rest;
}

/** The one public shape, used by the JSON API and by the server-rendered pages. */
export function publicCase(record) {
  if (!record) return null;
  return {
    ...record,
    // Keep the original public URL for existing readers and SEO. The portal
    // alias is inside the Case Portal service-worker scope, so its PDF can also
    // be downloaded for offline use without taking over the site's root worker.
    file_path: record.pdf_storage && record.slug ? `/case-files/${record.slug}.pdf` : null,
    offline_pdf_url: record.pdf_storage && record.slug ? `/cases/files/${record.slug}.pdf` : null
  };
}

function fallbackList(filters) {
  const needle = filters.q.toLowerCase();
  const rows = SAMPLE_CASES.filter((item) => {
    if (filters.court && !String(item.court || "").toLowerCase().includes(filters.court.toLowerCase())) return false;
    if (filters.jurisdiction && !String(item.jurisdiction || "").toLowerCase().includes(filters.jurisdiction.toLowerCase())) return false;
    if (filters.topic && !(item.topics || []).some((topic) => topic.toLowerCase().includes(filters.topic.toLowerCase()))) return false;
    if (filters.yearFrom != null && Number(item.year || 0) < filters.yearFrom) return false;
    if (filters.yearTo != null && Number(item.year || 0) > filters.yearTo) return false;
    if (!needle) return true;
    const haystack = [item.case_name, item.citation, item.summary, item.subject_area, ...(item.topics || [])].join(" ").toLowerCase();
    return haystack.includes(needle);
  });
  return rows;
}

export async function listPublished({ poolProvider, configured, filters }) {
  const limit = filters.limit;
  const offset = (filters.page - 1) * limit;
  if (!configured()) {
    const rows = fallbackList(filters).map((row) => normaliseCaseRow({ ...row, portal_status: "published", views: 0 }));
    return {
      cases: rows.slice(offset, offset + limit).map(publicCard),
      total: rows.length,
      page: filters.page,
      limit,
      sample: true,
      facets: { courts: [], topics: [], years: [] }
    };
  }

  const params = [];
  const where = ["portal_status = 'published'", "slug IS NOT NULL"];
  if (filters.q) {
    params.push(filters.q);
    const n = `$${params.length}`;
    if (filters.field === "citation") {
      // "Search by citation": the report citation and the case name only.
      where.push(`(COALESCE(citation, '') ILIKE '%' || ${n} || '%' OR case_name ILIKE '%' || ${n} || '%')`);
    } else if (filters.field === "topic") {
      // "Search by topic": subject area and the topic tags.
      where.push(`(COALESCE(subject_area, '') ILIKE '%' || ${n} || '%'
        OR EXISTS (SELECT 1 FROM unnest(COALESCE(topics, '{}'::text[])) AS topic WHERE topic ILIKE '%' || ${n} || '%'))`);
    } else {
      where.push(`(${SEARCH_DOC} @@ websearch_to_tsquery('english', ${n})
        OR case_name ILIKE '%' || ${n} || '%'
        OR COALESCE(citation, '') ILIKE '%' || ${n} || '%'
        OR COALESCE(summary, '') ILIKE '%' || ${n} || '%'
        OR COALESCE(subject_area, '') ILIKE '%' || ${n} || '%')`);
    }
  }
  if (filters.court) {
    params.push(filters.court);
    where.push(`COALESCE(court, '') ILIKE '%' || $${params.length} || '%'`);
  }
  if (filters.jurisdiction) {
    params.push(filters.jurisdiction);
    where.push(`COALESCE(jurisdiction, '') ILIKE '%' || $${params.length} || '%'`);
  }
  if (filters.topic) {
    params.push(filters.topic);
    where.push(`EXISTS (SELECT 1 FROM unnest(COALESCE(topics, '{}'::text[])) AS topic WHERE topic ILIKE '%' || $${params.length} || '%')`);
  }
  if (filters.yearFrom != null) {
    params.push(filters.yearFrom);
    where.push(`year >= $${params.length}`);
  }
  if (filters.yearTo != null) {
    params.push(filters.yearTo);
    where.push(`year <= $${params.length}`);
  }
  const clause = where.join(" AND ");
  const order = filters.sort === "newest" ? "published_at DESC NULLS LAST, case_name"
    : filters.sort === "oldest" ? "year ASC NULLS LAST, case_name"
      : filters.sort === "name" ? "case_name ASC"
        : filters.q
          ? `ts_rank_cd(${SEARCH_DOC}, websearch_to_tsquery('english', $1)) DESC, views DESC, published_at DESC NULLS LAST`
          : "views DESC, published_at DESC NULLS LAST";

  const db = poolProvider();
  const { rows } = await db.query(
    `SELECT ${filters.includeFullText ? PUBLIC_FULL_TEXT_COLUMNS : PUBLIC_COLUMNS} FROM legal_cases WHERE ${clause} ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset]);
  const counted = await db.query(`SELECT count(*)::int AS total FROM legal_cases WHERE ${clause}`, params);
  return {
    cases: rows.map((row) => {
      const record = normaliseCaseRow(row);
      return filters.includeFullText ? publicCase(record) : publicCard(record);
    }),
    total: counted.rows[0]?.total || 0,
    page: filters.page,
    limit,
    sample: false,
    facets: await listFacets({ poolProvider })
  };
}

/** The filter choices that actually have published cases behind them. */
export async function listFacets({ poolProvider, configured = () => true }) {
  if (!configured()) return { courts: [], topics: [], years: [] };
  const db = poolProvider();
  const [courts, topics, years] = await Promise.all([
    db.query(`SELECT court AS value, count(*)::int AS count FROM legal_cases
      WHERE portal_status = 'published' AND court IS NOT NULL AND court <> ''
      GROUP BY court ORDER BY count DESC, court LIMIT 24`).catch(() => ({ rows: [] })),
    db.query(`SELECT topic AS value, count(*)::int AS count FROM legal_cases, unnest(COALESCE(topics, '{}'::text[])) AS topic
      WHERE portal_status = 'published' GROUP BY topic ORDER BY count DESC, topic LIMIT 36`).catch(() => ({ rows: [] })),
    db.query(`SELECT year AS value, count(*)::int AS count FROM legal_cases
      WHERE portal_status = 'published' AND year IS NOT NULL GROUP BY year ORDER BY year DESC LIMIT 60`).catch(() => ({ rows: [] }))
  ]);
  return {
    courts: courts.rows.map((row) => ({ value: row.value, count: Number(row.count) })),
    topics: topics.rows.map((row) => ({ value: row.value, count: Number(row.count) })),
    years: years.rows.map((row) => ({ value: Number(row.value), count: Number(row.count) }))
  };
}

export async function getPublishedBySlug({ poolProvider, configured, slug }) {
  if (!configured()) {
    const row = SAMPLE_CASES.find((item) => item.slug === slug);
    return row ? normaliseCaseRow({ ...row, portal_status: "published", views: 0, sample: true }) : null;
  }
  const { rows } = await poolProvider().query(
    `SELECT ${PUBLIC_FULL_TEXT_COLUMNS} FROM legal_cases WHERE slug = $1 AND portal_status = 'published'`, [slug]);
  return rows.length ? normaliseCaseRow(rows[0]) : null;
}

export async function listRelated({ poolProvider, configured, record, limit = 4 }) {
  if (!configured() || !record) return SAMPLE_CASES.filter((item) => item.slug !== record?.slug).slice(0, limit);
  const { rows } = await poolProvider().query(
    `SELECT ${PUBLIC_COLUMNS} FROM legal_cases
      WHERE portal_status = 'published' AND slug IS NOT NULL AND id <> $1
      ORDER BY (subject_area IS NOT NULL AND subject_area = $2) DESC,
               (COALESCE(topics, '{}'::text[]) && $3::text[]) DESC,
               published_at DESC NULLS LAST
      LIMIT $4`,
    [record.id, record.subject_area || null, record.topics || [], limit]);
  return rows.map((row) => publicCard(normaliseCaseRow(row)));
}

/** One view per served page. Never awaited by the page handler. */
export async function recordView({ poolProvider, configured, slug }) {
  if (!configured()) return;
  await poolProvider().query(
    "UPDATE legal_cases SET views = COALESCE(views, 0) + 1 WHERE slug = $1 AND portal_status = 'published'", [slug]);
}

export function sampleSitemapCases(samples = SAMPLE_CASES) {
  // The bundled samples are readable in the unconfigured preview too, but a
  // sample explicitly marked noindex must stay out of the sitemap just as it
  // does in Neon. Missing slugs cannot form a canonical case URL.
  return samples
    .filter((item) => item.slug && item.indexable !== false)
    .map((item) => ({ slug: item.slug, updated_at: null, published_at: null }));
}

export async function sitemapCases({ poolProvider, configured }) {
  if (!configured()) return sampleSitemapCases();
  const { rows } = await poolProvider().query(
    `SELECT slug, updated_at, published_at FROM legal_cases
      WHERE portal_status = 'published' AND slug IS NOT NULL AND indexable
      ORDER BY published_at DESC NULLS LAST LIMIT 5000`);
  return rows;
}

// ------------------------------------------------------------------ admin

export async function adminList({ poolProvider, q = "", status = "" }) {
  const params = [];
  const where = ["TRUE"];
  if (q) {
    params.push(`%${q}%`);
    where.push(`(case_name ILIKE $${params.length} OR COALESCE(citation, '') ILIKE $${params.length} OR COALESCE(slug, '') ILIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    where.push(`portal_status = $${params.length}`);
  }
  const { rows } = await poolProvider().query(
    `SELECT id, slug, case_name, citation, court, jurisdiction, year, subject_area, topics,
            portal_status, indexable, verification_status, views, pdf_storage, pdf_file_name,
            pdf_size_bytes, published_at, created_at, updated_at
       FROM legal_cases WHERE ${where.join(" AND ")}
      ORDER BY updated_at DESC NULLS LAST, case_name LIMIT 200`, params);
  return rows.map((row) => normaliseCaseRow(row));
}

export async function adminGet({ poolProvider, id }) {
  const { rows } = await poolProvider().query(`SELECT ${ADMIN_COLUMNS} FROM legal_cases WHERE id = $1`, [id]);
  return rows.length ? normaliseCaseRow(rows[0]) : null;
}

async function uniqueSlug(client, base, excludeId = null) {
  let candidate = base;
  let suffix = 2;
  for (;;) {
    const { rows } = await client.query(
      "SELECT 1 FROM legal_cases WHERE slug = $1 AND ($2::uuid IS NULL OR id <> $2)", [candidate, excludeId]);
    if (!rows.length) return candidate;
    candidate = `${base}-${suffix++}`.slice(0, 130);
  }
}

/** Runs `work` inside one transaction on a checked-out client. */
async function withTransaction(pool, work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function adminCreate({ poolProvider, input, actor = "admin" }) {
  const prepared = prepareCaseInput(input, {});
  return withTransaction(poolProvider(), async (client) => {
    prepared.slug = await uniqueSlug(client, prepared.slug || caseSlug(prepared.case_name, prepared.citation));
    const keys = Object.keys(prepared);
    const { rows } = await client.query(
      `INSERT INTO legal_cases (${keys.join(", ")})
       VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")})
       RETURNING ${ADMIN_COLUMNS}`,
      keys.map((key) => prepared[key]));
    return normaliseCaseRow(rows[0]);
  });
}

export async function adminUpdate({ poolProvider, id, input, existing }) {
  const prepared = prepareCaseInput(input, { existing });
  return withTransaction(poolProvider(), async (client) => {
    if (prepared.slug !== existing.slug) prepared.slug = await uniqueSlug(client, prepared.slug, id);
    const keys = Object.keys(prepared);
    const { rows } = await client.query(
      `UPDATE legal_cases SET ${keys.map((key, index) => `${key} = $${index + 2}`).join(", ")}
       WHERE id = $1 RETURNING ${ADMIN_COLUMNS}`,
      [id, ...keys.map((key) => prepared[key])]);
    if (!rows.length) throw new CaseError("That case no longer exists.", "NOT_FOUND", 404);
    return normaliseCaseRow(rows[0]);
  });
}

export async function adminDelete({ poolProvider, id }) {
  const { rowCount } = await poolProvider().query("DELETE FROM legal_cases WHERE id = $1", [id]);
  return rowCount > 0;
}

/** Stores the file metadata after the bytes were saved (Supabase or Neon). */
export async function saveFileMetadata({ poolProvider, id, file }) {
  const { rows } = await poolProvider().query(
    `UPDATE legal_cases SET pdf_file_name = $2, pdf_mime_type = $3, pdf_size_bytes = $4,
            pdf_pages = $5, pdf_storage = $6, pdf_url = $7, updated_at = NOW()
      WHERE id = $1 RETURNING ${ADMIN_COLUMNS}`,
    [id, file.file_name, file.mime_type, file.size_bytes, file.page_count, file.storage, file.url || null]);
  if (!rows.length) throw new CaseError("That case no longer exists.", "NOT_FOUND", 404);
  return normaliseCaseRow(rows[0]);
}

/** Replaces the searchable judgment text with what the newly uploaded file says. */
export async function saveExtractedText({ poolProvider, id, fullText, pages }) {
  await poolProvider().query(
    `UPDATE legal_cases
        SET full_text = CASE WHEN $2::text IS NULL OR $2::text = '' THEN full_text ELSE $2::text END,
            updated_at = NOW()
      WHERE id = $1`, [id, fullText || null]);
  if (pages) await poolProvider().query("UPDATE legal_cases SET pdf_pages = COALESCE($2, pdf_pages) WHERE id = $1", [id, pages]);
}
