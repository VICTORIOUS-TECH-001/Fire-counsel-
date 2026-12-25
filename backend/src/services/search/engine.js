// FIRE COUNSEL Ai search engine.
//
// One ranked, filterable search across everything a student may read:
//   1. approved course-library passages (material_chunks)
//   2. verified cases (legal_cases)
//   3. verified statutes and sections
//   4. verified past questions
//   5. saved wisdom (own notes plus administrator-approved shared notes)
//
// Why it is fast:
//   * every group is ONE SQL statement (no per-term round trips, no N+1), and
//     the groups run in parallel;
//   * PostgreSQL full-text ranking (ts_rank_cd over weighted vectors) uses the
//     GIN indexes created by migrations 010 and 014;
//   * one bounded page per group (default 6) plus reciprocal-rank fusion keeps
//     the cross-source ordering stable without loading extra rows;
//   * the same access rules as the rest of the app are applied in SQL, so a
//     private or unapproved material can never leak into results.
//
// The pure helpers (parseSearchFilters, makeSnippet, fuseResults) are exported
// so they can be unit-tested without a database.

import { materialAccessSql } from "../materialAccess.js";
import { portalColumnsReady } from "../cases/columns.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MATERIAL_ACCESS = materialAccessSql("m", "account");

export const SOURCE_TYPES = Object.freeze(["materials", "cases", "statutes", "past_questions", "wisdom"]);

export const MATERIAL_TYPES = Object.freeze([
  "lecture_note", "textbook", "handout", "case_material", "statute",
  "past_question", "marking_scheme", "course_outline", "model_answer", "other"
]);

export class SearchError extends Error {
  constructor(message, code = "VALIDATION_ERROR") {
    super(message);
    this.status = 400;
    this.code = code;
  }
}

function single(value) {
  return Array.isArray(value) ? value[0] : value;
}

function csv(value) {
  const raw = single(value);
  if (raw == null || raw === "") return [];
  const list = Array.isArray(raw) ? raw : String(raw).split(",");
  return [...new Set(list.map((item) => String(item).trim().toLowerCase()).filter(Boolean))];
}

function intOrNull(value, label, min, max) {
  const raw = single(value);
  if (raw == null || raw === "") return null;
  const number = Number(raw);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new SearchError(`${label} must be a whole number between ${min} and ${max}.`);
  }
  return number;
}

/**
 * Validates a search request (query string or JSON body) into a stable shape.
 * Unknown parameters are ignored; every accepted parameter is checked here so
 * no request value ever reaches SQL as an identifier.
 */
export function parseSearchFilters(input = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const query = String(single(raw.q) ?? single(raw.query) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
  if (query.length < 2) throw new SearchError("Type at least two characters to search.");

  const courseRaw = single(raw.course_id) ?? single(raw.courseId);
  const universityRaw = single(raw.university_id) ?? single(raw.universityId);
  for (const value of [courseRaw, universityRaw]) {
    if (value != null && value !== "" && (typeof value !== "string" || !UUID_RE.test(value))) {
      throw new SearchError("Course and university filters must be valid record IDs.");
    }
  }

  const requestedTypes = csv(raw.type ?? raw.types);
  const types = requestedTypes.length
    ? requestedTypes.filter((type) => SOURCE_TYPES.includes(type))
    : [...SOURCE_TYPES];
  if (!types.length) throw new SearchError(`Choose at least one source type: ${SOURCE_TYPES.join(", ")}.`);

  const requestedMaterialTypes = csv(raw.material_type ?? raw.materialTypes);
  const materialTypes = requestedMaterialTypes.filter((type) => MATERIAL_TYPES.includes(type));

  const yearFrom = intOrNull(raw.year_from ?? raw.yearFrom, "Start year", 1900, 2100);
  const yearTo = intOrNull(raw.year_to ?? raw.yearTo, "End year", 1900, 2100);
  if (yearFrom != null && yearTo != null && yearFrom > yearTo) throw new SearchError("The start year must not be after the end year.");

  const jurisdiction = String(single(raw.jurisdiction) ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const court = String(single(raw.court) ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const sort = ["relevance", "newest"].includes(String(single(raw.sort) ?? "")) ? String(single(raw.sort)) : "relevance";
  const page = intOrNull(raw.page, "Page", 1, 50) ?? 1;
  const perPage = intOrNull(raw.per_page ?? raw.perPage, "Results per source", 1, 25) ?? 6;
  const facets = ["1", "true", "yes"].includes(String(single(raw.facets) ?? "").toLowerCase());

  return {
    query,
    types,
    courseId: courseRaw || null,
    universityId: universityRaw || null,
    materialTypes,
    yearFrom,
    yearTo,
    jurisdiction: jurisdiction || null,
    court: court || null,
    sort,
    page,
    perPage,
    facets,
    offset: (page - 1) * perPage
  };
}

const STOP_WORDS = new Set("about above after again against also among another because been before being below between both cannot could does doing down during each explain from further have having here hers herself himself into itself just more most myself near once only other ought ourselves over same should some such than that their theirs them themselves then there these they this those through under until upon very what when where which while whom whose with within without would your yours yourself discuss answer question please tell give write case cases make note notes".split(" "));

/** Search terms used for snippet highlighting (mirrors the SQL tokenizer). */
export function snippetTerms(query = "", max = 8) {
  return String(query).toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word))
    .filter((word, index, all) => all.indexOf(word) === index)
    .slice(0, max);
}

/**
 * A short, safe excerpt around the first matching term. Returns plain text plus
 * the [start, end) offset of the match, so the page can highlight it with a
 * <mark> element without ever injecting HTML.
 */
export function makeSnippet(content = "", query = "", { length = 240 } = {}) {
  const text = String(content ?? "").replace(/\s+/g, " ").trim();
  if (!text) return { text: "", highlight: null };
  const terms = snippetTerms(query);
  const lower = text.toLowerCase();
  let at = -1;
  let matchLength = 0;
  for (const term of terms) {
    const found = lower.indexOf(term);
    if (found >= 0 && (at === -1 || found < at)) { at = found; matchLength = term.length; }
  }
  if (at === -1) {
    return { text: text.slice(0, length) + (text.length > length ? "…" : ""), highlight: null };
  }
  const start = Math.max(0, at - Math.floor(length / 3));
  const end = Math.min(text.length, start + length);
  const prefix = start > 0 ? "…" : "";
  const body = text.slice(start, end).trimEnd();
  const suffix = end < text.length ? "…" : "";
  const offset = prefix.length + (at - start);
  return { text: `${prefix}${body}${suffix}`, highlight: [offset, offset + matchLength] };
}

/** Reciprocal-rank fusion across source groups, for a stable mixed ordering. */
export function fuseResults(groups = {}, { k = 60 } = {}) {
  const flat = [];
  for (const [type, items] of Object.entries(groups)) {
    (items || []).forEach((item, index) => {
      flat.push({
        ...item,
        type,
        rrf: Number((1 / (k + index + 1)).toFixed(6))
      });
    });
  }
  // Group by the same record appearing twice is impossible across types, but a
  // duplicate within a type (same material+page) is removed in SQL.
  return flat.sort((a, b) => b.rrf - a.rrf || String(a.title || "").localeCompare(String(b.title || "")));
}

function escapeTerm(term) {
  return String(term).replace(/[&|!():*<>]/g, " ");
}

function safeQuery(db, text, values) {
  return Promise.resolve()
    .then(() => db.query(text, values))
    .then((result) => result?.rows || [])
    .catch((error) => {
      // A missing table (older database) or an absent optional column simply
      // removes that source from the result page.
      if (!["42P01", "42703", "42883"].includes(String(error?.code || ""))) {
        console.warn("[search] source unavailable:", error?.code || error?.name);
      }
      return [];
    });
}

function likePrefix(value) {
  return `${String(value).replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Runs the search. `sqlQuery` is injected for tests; production uses db.query.
 * Returns { groups, results, facets, took_ms, query, page, per_page, has_more }.
 */
export async function searchAll(db, { uid, filters, query: rawQuery } = {}) {
  const started = Date.now();
  const f = filters || parseSearchFilters({ q: rawQuery });
  const terms = snippetTerms(f.query);
  if (!terms.length) throw new SearchError("Use at least one word with three or more letters.");
  const tsquery = terms.map(escapeTerm).join(" | ");

  const wants = (type) => f.types.includes(type);
  const jobs = [];
  // Published cases from the Case Portal are part of what a student may read.
  // Their headnote and extracted judgment are searched too. On a database
  // without migration 026 the original verified-only query runs unchanged.
  const portal = wants("cases") ? await portalColumnsReady(db) : false;

  if (wants("materials")) {
    jobs.push(["materials", safeQuery(db,
      `SELECT * FROM (
         SELECT DISTINCT ON (chunk.material_id, chunk.page_number)
                m.id AS material_id, m.title, m.material_type, m.course_id,
                course.title AS course_title, chunk.page_number, chunk.section_heading, chunk.content,
                ts_rank_cd(
                  setweight(to_tsvector('english', COALESCE(m.title, '')), 'A') ||
                  setweight(to_tsvector('english', COALESCE(chunk.section_heading, '')), 'B') ||
                  setweight(to_tsvector('english', chunk.content), 'C'),
                  to_tsquery('english', $2)
                ) AS score
           FROM materials m
           JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
           JOIN material_chunks chunk ON chunk.material_id = m.id
           LEFT JOIN courses course ON course.id = m.course_id
          WHERE ${MATERIAL_ACCESS}
            AND chunk.version_id = (
              SELECT v.id FROM material_versions v
               WHERE v.material_id = m.id ORDER BY v.version_number DESC LIMIT 1
            )
            AND to_tsvector('english', COALESCE(m.title, '') || ' ' || COALESCE(chunk.section_heading, '') || ' ' || chunk.content)
                @@ to_tsquery('english', $2)
            AND ($3::uuid IS NULL OR m.course_id = $3)
            AND ($4::uuid IS NULL OR m.university_id = $4)
            AND (COALESCE(cardinality($5::text[]), 0) = 0 OR m.material_type = ANY($5::text[]))
          ORDER BY chunk.material_id, chunk.page_number, score DESC
       ) ranked
       ORDER BY ranked.score DESC, ranked.title
       LIMIT $6 OFFSET $7`,
      [uid, tsquery, f.courseId, f.universityId, f.materialTypes, f.perPage + 1, f.offset])]);
  }

  if (wants("cases")) {
    const caseExtras = portal
      ? `case_record.slug, case_record.summary,
              ts_rank_cd(
                fc_case_search_doc_full(case_record.case_name, case_record.citation, case_record.material_facts,
                  case_record.legal_issues, case_record.decision, case_record.ratio_decidendi, case_record.obiter_dicta),
                to_tsquery('english', $2)
              ) + ts_rank_cd(
                fc_case_portal_doc(case_record.case_name, case_record.citation, case_record.summary,
                  case_record.material_facts, case_record.legal_issues, case_record.decision,
                  case_record.ratio_decidendi, case_record.obiter_dicta, case_record.full_text),
                to_tsquery('english', $2)
              ) AS score`
      : `NULL::text AS slug, NULL::text AS summary,
              ts_rank_cd(
                fc_case_search_doc_full(case_record.case_name, case_record.citation, case_record.material_facts,
                  case_record.legal_issues, case_record.decision, case_record.ratio_decidendi, case_record.obiter_dicta),
                to_tsquery('english', $2)
              ) AS score`;
    const caseScope = portal
      ? `(case_record.verification_status = 'verified' OR case_record.portal_status = 'published')`
      : `case_record.verification_status = 'verified'`;
    const caseMatch = portal
      ? `(fc_case_search_doc_full(case_record.case_name, case_record.citation, case_record.material_facts,
                case_record.legal_issues, case_record.decision, case_record.ratio_decidendi, case_record.obiter_dicta)
              @@ to_tsquery('english', $2)
            OR fc_case_portal_doc(case_record.case_name, case_record.citation, case_record.summary,
                case_record.material_facts, case_record.legal_issues, case_record.decision,
                case_record.ratio_decidendi, case_record.obiter_dicta, case_record.full_text)
              @@ to_tsquery('english', $2))`
      : `fc_case_search_doc_full(case_record.case_name, case_record.citation, case_record.material_facts,
                case_record.legal_issues, case_record.decision, case_record.ratio_decidendi, case_record.obiter_dicta)
              @@ to_tsquery('english', $2)`;
    jobs.push(["cases", safeQuery(db,
      `SELECT case_record.id, case_record.case_name, case_record.citation, case_record.court,
              case_record.jurisdiction, case_record.year, case_record.ratio_decidendi,
              case_record.material_facts, case_record.decision, ${caseExtras}
         FROM legal_cases case_record
         JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
        WHERE ${caseScope}
          AND ${caseMatch}
          AND ($3::uuid IS NULL OR EXISTS (
                SELECT 1 FROM materials m WHERE m.id = case_record.source_material_id AND ${MATERIAL_ACCESS}
                  AND (m.course_id IS NULL OR m.course_id = $3)))
          AND ($4::int IS NULL OR case_record.year >= $4)
          AND ($5::int IS NULL OR case_record.year <= $5)
          AND ($6::text IS NULL OR case_record.jurisdiction ILIKE '%' || $6 || '%')
          AND ($7::text IS NULL OR case_record.court ILIKE '%' || $7 || '%')
        ORDER BY ${f.sort === "newest" ? "case_record.year DESC NULLS LAST" : "score DESC"}, case_record.case_name
        LIMIT $8 OFFSET $9`,
      [uid, tsquery, f.courseId, f.yearFrom, f.yearTo, f.jurisdiction, f.court, f.perPage + 1, f.offset])]);
  }

  if (wants("statutes")) {
    jobs.push(["statutes", safeQuery(db,
      `SELECT statute.id AS statute_id, statute.title, statute.jurisdiction, statute.year,
              section.id AS section_id, section.section_number, section.heading, section.full_text,
              ts_rank_cd(
                setweight(to_tsvector('english', COALESCE(statute.title, '')), 'A') ||
                setweight(to_tsvector('english', COALESCE(section.heading, '')), 'B') ||
                setweight(to_tsvector('english', section.full_text), 'C'),
                to_tsquery('english', $2)
              ) AS score
         FROM statutes statute
         JOIN statute_sections section ON section.statute_id = statute.id
         JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
        WHERE statute.verification_status = 'verified'
          AND to_tsvector('english', COALESCE(statute.title, '') || ' ' || COALESCE(section.heading, '') || ' ' || section.full_text)
              @@ to_tsquery('english', $2)
          AND ($3::int IS NULL OR statute.year >= $3)
          AND ($4::int IS NULL OR statute.year <= $4)
          AND ($5::text IS NULL OR statute.jurisdiction ILIKE '%' || $5 || '%')
          AND ($6::uuid IS NULL OR EXISTS (
                SELECT 1 FROM materials m WHERE m.id = statute.source_material_id AND ${MATERIAL_ACCESS}
                  AND (m.course_id IS NULL OR m.course_id = $6)))
        ORDER BY ${f.sort === "newest" ? "statute.year DESC NULLS LAST" : "score DESC"}, statute.title, section.section_number
        LIMIT $7 OFFSET $8`,
      [uid, tsquery, f.yearFrom, f.yearTo, f.jurisdiction, f.courseId, f.perPage + 1, f.offset])]);
  }

  if (wants("past_questions")) {
    jobs.push(["past_questions", safeQuery(db,
      `SELECT question.id, question.question_number, question.examination_year, question.semester,
              question.question_text, question.marks, question.course_id, course.title AS course_title,
              ts_rank_cd(to_tsvector('english', question.question_text), to_tsquery('english', $2)) AS score
         FROM past_questions question
         JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
         LEFT JOIN courses course ON course.id = question.course_id
        WHERE question.verification_status = 'verified'
          AND question.provenance = 'verified_past_question'
          AND to_tsvector('english', question.question_text) @@ to_tsquery('english', $2)
          AND ($3::uuid IS NULL OR question.course_id = $3)
          AND ($4::int IS NULL OR question.examination_year >= $4)
          AND ($5::int IS NULL OR question.examination_year <= $5)
          AND (question.course_id IS NULL OR question.university_id IS NULL OR EXISTS (
                SELECT 1 FROM course_enrollments enrollment
                 WHERE enrollment.user_id = account.id AND enrollment.course_id = question.course_id
                   AND enrollment.enrollment_status IN ('active', 'completed')))
          AND (question.source_material_id IS NULL OR EXISTS (
                SELECT 1 FROM materials m WHERE m.id = question.source_material_id AND ${MATERIAL_ACCESS}))
        ORDER BY ${f.sort === "newest" ? "question.examination_year DESC NULLS LAST" : "score DESC"}, question.question_number
        LIMIT $6 OFFSET $7`,
      [uid, tsquery, f.courseId, f.yearFrom, f.yearTo, f.perPage + 1, f.offset])]);
  }

  if (wants("wisdom")) {
    jobs.push(["wisdom", safeQuery(db,
      `SELECT wisdom.id, wisdom.topic, wisdom.insight, wisdom.kind, wisdom.times_used,
              wisdom.visibility, wisdom.review_status,
              ts_rank_cd(to_tsvector('english', wisdom.topic || ' ' || wisdom.insight), to_tsquery('english', $2))
                + LEAST(wisdom.times_used, 20) * 0.02 AS score
         FROM ai_wisdom wisdom
        WHERE ((wisdom.firebase_uid = $1 AND wisdom.visibility = 'private')
               OR (wisdom.visibility = 'shared' AND wisdom.review_status = 'approved'))
          AND to_tsvector('english', wisdom.topic || ' ' || wisdom.insight) @@ to_tsquery('english', $2)
          AND ($3::uuid IS NULL OR wisdom.course_id = $3)
        ORDER BY score DESC, wisdom.created_at DESC
        LIMIT $4 OFFSET $5`,
      [uid, tsquery, f.courseId, f.perPage + 1, f.offset])]);
  }

  const settled = await Promise.all(jobs.map(async ([type, promise]) => [type, await promise]));
  const rawByType = Object.fromEntries(settled);

  let facets = null;
  if (f.facets) {
    const [courseFacet, materialTypeFacet, yearFacet] = await Promise.all([
      safeQuery(db,
        `SELECT course.id, course.course_code, course.title, COUNT(chunk.id)::int AS passages
           FROM materials m
           JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
           JOIN material_chunks chunk ON chunk.material_id = m.id
           JOIN courses course ON course.id = m.course_id
          WHERE ${MATERIAL_ACCESS}
          GROUP BY course.id, course.course_code, course.title
          ORDER BY course.title LIMIT 40`, [uid]),
      safeQuery(db,
        `SELECT m.material_type, COUNT(*)::int AS materials
           FROM materials m
           JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
          WHERE ${MATERIAL_ACCESS} AND m.material_type IS NOT NULL
          GROUP BY m.material_type ORDER BY materials DESC LIMIT 20`, [uid]),
      safeQuery(db,
        `SELECT examination_year AS year, COUNT(*)::int AS questions
           FROM past_questions WHERE verification_status = 'verified' AND examination_year IS NOT NULL
          GROUP BY examination_year ORDER BY examination_year DESC LIMIT 12`)
    ]);
    facets = {
      courses: courseFacet,
      material_types: materialTypeFacet,
      exam_years: yearFacet
    };
  }

  const hasMore = Object.values(rawByType).some((rows) => rows.length > f.perPage);
  const groups = {
    materials: (rawByType.materials || []).slice(0, f.perPage).map((row) => ({
      id: `${row.material_id}:${row.page_number ?? 0}`,
      title: row.title || "Course material",
      subtitle: [row.course_title, row.section_heading, row.page_number ? `Page ${row.page_number}` : ""].filter(Boolean).join(" · "),
      snippet: makeSnippet(row.content, f.query),
      material_id: row.material_id,
      page_number: row.page_number,
      material_type: row.material_type
    })),
    cases: (rawByType.cases || []).slice(0, f.perPage).map((row) => ({
      id: row.id,
      title: row.case_name || "Case",
      subtitle: [row.citation, row.court, row.jurisdiction, row.year].filter(Boolean).join(" · "),
      snippet: makeSnippet(row.summary || row.ratio_decidendi || row.decision || row.material_facts, f.query),
      citation: row.citation,
      year: row.year,
      slug: row.slug || null,
      url: row.slug ? `/cases/${row.slug}` : null
    })),
    statutes: (rawByType.statutes || []).slice(0, f.perPage).map((row) => ({
      id: `${row.statute_id}:${row.section_id}`,
      title: `${row.title || "Statute"}${row.section_number ? ` · s ${row.section_number}` : ""}`,
      subtitle: [row.jurisdiction, row.year, row.heading].filter(Boolean).join(" · "),
      snippet: makeSnippet(row.full_text, f.query),
      statute_id: row.statute_id,
      section_id: row.section_id
    })),
    past_questions: (rawByType.past_questions || []).slice(0, f.perPage).map((row) => ({
      id: row.id,
      title: [row.question_number, row.examination_year, row.semester].filter(Boolean).join(" · ") || "Past question",
      subtitle: [row.course_title, row.marks != null ? `${row.marks} marks` : ""].filter(Boolean).join(" · "),
      snippet: makeSnippet(row.question_text, f.query),
      question_text: row.question_text
    })),
    wisdom: (rawByType.wisdom || []).slice(0, f.perPage).map((row) => ({
      id: row.id,
      title: row.topic || "Saved note",
      subtitle: [row.kind, row.visibility === "shared" ? "shared" : "private", row.times_used ? `helped ${row.times_used}×` : ""].filter(Boolean).join(" · "),
      snippet: makeSnippet(row.insight, f.query),
      insight: row.insight
    }))
  };

  return {
    query: f.query,
    page: f.page,
    per_page: f.perPage,
    sort: f.sort,
    groups,
    results: fuseResults(groups),
    facets,
    has_more: hasMore,
    took_ms: Date.now() - started
  };
}

/**
 * Type-ahead suggestions from titles students can already read. Cheap by
 * design: three indexed prefix lookups with a hard LIMIT each, merged.
 */
export async function suggest(db, uid, { q = "", limit = 8 } = {}) {
  const query = String(q || "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (query.length < 2) return [];
  const prefix = likePrefix(query);
  const portal = await portalColumnsReady(db);
  const caseScope = portal ? "(verification_status = 'verified' OR portal_status = 'published')" : "verification_status = 'verified'";
  const [materials, cases, questions, courses] = await Promise.all([
    safeQuery(db,
      `SELECT m.title FROM materials m
         JOIN app_users account ON account.firebase_uid = $1 AND account.account_status = 'active'
        WHERE ${MATERIAL_ACCESS} AND m.title ILIKE $2 ESCAPE '\\'
        GROUP BY m.title ORDER BY m.title LIMIT 4`, [uid, prefix]),
    safeQuery(db,
      `SELECT case_name FROM legal_cases
        WHERE ${caseScope}
          AND case_name ILIKE $1 ESCAPE '\\'
        ORDER BY case_name LIMIT 4`, [prefix]),
    safeQuery(db,
      `SELECT DISTINCT course.title
         FROM past_questions question
         JOIN courses course ON course.id = question.course_id
        WHERE question.verification_status = 'verified' AND course.title ILIKE $1 ESCAPE '\\'
        ORDER BY course.title LIMIT 3`, [prefix]),
    safeQuery(db,
      `SELECT course_code, title FROM courses
        WHERE is_published = true AND (course_code ILIKE $1 ESCAPE '\\' OR title ILIKE $1 ESCAPE '\\')
        ORDER BY title LIMIT 4`, [prefix])
  ]);
  const values = [
    ...materials.map((row) => row.title),
    ...cases.map((row) => row.case_name),
    ...questions.map((row) => row.title),
    ...courses.map((row) => [row.course_code, row.title].filter(Boolean).join(" — "))
  ].map((value) => String(value || "").trim()).filter(Boolean);
  return [...new Set(values)].slice(0, Math.min(Math.max(Number(limit) || 8, 1), 12));
}
