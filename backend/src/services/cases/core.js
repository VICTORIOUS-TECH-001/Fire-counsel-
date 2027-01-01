// Pure helpers for the public Case Portal.
//
// Nothing in this file touches the database, so every rule (slugs, validation
// limits, SEO text, filter parsing) is unit-tested without Neon. The portal
// reads real rows from legal_cases; the SAMPLE_CASES below are only shown when
// the API is unreachable (for example on the static preview), and are labelled
// as samples everywhere they appear.

import { escapeHtml, slugify, truncateText, publicBaseUrl } from "../publications/core.js";

export { escapeHtml, slugify, truncateText, publicBaseUrl };

export const CASE_STATUSES = Object.freeze(["draft", "published", "archived"]);
export const CASE_VERIFICATION = Object.freeze(["unverified", "verified", "disputed"]);
export const CASE_SORTS = Object.freeze(["relevance", "newest", "oldest", "name"]);
export const CASE_PAGE_SIZE = 12;
export const CASE_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const CASE_FILE_MIME = "application/pdf";

export class CaseError extends Error {
  constructor(message, code = "VALIDATION_ERROR", status = 400) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const casePath = (slug) => `/cases/${slug}`;
export const caseCanonical = (slug, env = process.env) => `${publicBaseUrl(env)}${casePath(slug)}`;
export const caseFilePath = (slug) => `/case-files/${slug}.pdf`;
export const caseFileUrl = (slug, env = process.env) => `${publicBaseUrl(env)}${caseFilePath(slug)}`;

const SEARCH_ARTICLES = /^(?:the|a|an)\s+/i;

/** A readable, permanent address: "Donoghue v Stevenson [1932] AC 562" -> "donoghue-v-stevenson-1932-ac-562". */
export function caseSlug(caseName, citation = "") {
  const name = String(caseName || "").replace(SEARCH_ARTICLES, "");
  const year = /(1[6-9]\d{2}|20\d{2})/.exec(String(citation || ""))?.[1] || "";
  const base = slugify([name, year].filter(Boolean).join(" "));
  return base.slice(0, 120).replace(/-+$/, "") || "case";
}

function text(value, max) {
  return String(value ?? "").replace(/\u0000/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

function longText(value, max) {
  return String(value ?? "").replace(/\u0000/g, "").replace(/\r\n?/g, "\n").trim().slice(0, max);
}

/** Accepts an array or a comma/newline separated string; trims, de-duplicates, caps. */
export function listValue(value, { max = 12, length = 80 } = {}) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(/[,\n;]/);
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const clean = text(item, length);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

function optionalUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new CaseError("A link must be a complete http:// or https:// address.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new CaseError("Only http:// or https:// links are allowed.");
  return url.toString().slice(0, 2000);
}

function optionalDate(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new CaseError("The judgment date must be written as YYYY-MM-DD.");
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) throw new CaseError("That judgment date is not a real date.");
  return raw;
}

function optionalYear(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 1000 || year > 3000) throw new CaseError("The year must be a whole number between 1000 and 3000.");
  return year;
}

/**
 * Validates and normalises everything an administrator can enter about a case.
 * The same object is written by create and update; unknown fields are ignored.
 */
export function prepareCaseInput(input = {}, { existing = null } = {}) {
  const caseName = text(input.case_name, 500);
  if (!caseName) throw new CaseError("A case name is required before this case can be saved.");
  const citation = text(input.citation, 4000);
  const portalStatus = CASE_STATUSES.includes(String(input.portal_status)) ? String(input.portal_status) : "draft";
  const verification = CASE_VERIFICATION.includes(String(input.verification_status))
    ? String(input.verification_status)
    : (existing?.verification_status || "unverified");
  const record = {
    case_name: caseName,
    slug: caseSlug(text(input.slug, 160) || caseName, citation),
    citation: citation || null,
    court: text(input.court, 255) || null,
    jurisdiction: text(input.jurisdiction, 150) || "Nigeria",
    year: optionalYear(input.year),
    subject_area: text(input.subject_area, 150) || null,
    summary: longText(input.summary, 8000) || null,
    topics: listValue(input.topics, { max: 12, length: 60 }),
    keywords: listValue(input.keywords, { max: 20, length: 80 }),
    material_facts: longText(input.material_facts, 40000) || null,
    legal_issues: longText(input.legal_issues, 40000) || null,
    decision: longText(input.decision, 40000) || null,
    ratio_decidendi: longText(input.ratio_decidendi, 40000) || null,
    obiter_dicta: longText(input.obiter_dicta, 40000) || null,
    full_judgment_url: optionalUrl(input.full_judgment_url),
    judgment_date: optionalDate(input.judgment_date),
    bench: text(input.bench, 500) || null,
    counsel: text(input.counsel, 500) || null,
    portal_status: portalStatus,
    indexable: input.indexable === undefined ? true : Boolean(input.indexable),
    verification_status: verification,
    seo_title: text(input.seo_title, 200) || null,
    meta_description: text(input.meta_description, 320) || null,
    updated_at: new Date().toISOString()
  };
  record.published_at = portalStatus === "published"
    ? (existing?.published_at || new Date().toISOString())
    : (existing?.published_at || null);
  // The verification stamp follows the verification state.
  if (verification === "verified" && existing?.verification_status !== "verified") record.verified_at = new Date().toISOString();
  return record;
}

/** The human title search engines show for one case. */
export function caseSeoTitle(record) {
  if (record?.seo_title) return record.seo_title;
  const citation = record?.citation ? ` ${record.citation}` : "";
  return `${record?.case_name || "Case"}${citation} — Case Summary, Facts and Ratio | Fire Counsel Ai`;
}

/** The meta description: the administrator's, else the headnote, else the decision. */
export function caseMetaDescription(record) {
  if (record?.meta_description) return record.meta_description;
  const source = record?.summary || record?.decision || record?.ratio_decidendi || record?.material_facts || "";
  const clean = String(source).replace(/[#>*_`]/g, " ").replace(/\s+/g, " ").trim();
  if (clean) return truncateText(clean, 158);
  return `${record?.case_name || "This case"}${record?.citation ? ` (${record.citation})` : ""} — facts, legal issues, decision and ratio decidendi on the Fire Counsel Ai Case Portal.`;
}

/** Cards and the AI both use this short form. */
export function caseCardSummary(record) {
  const source = record?.summary || record?.decision || record?.ratio_decidendi || record?.material_facts || "";
  return truncateText(String(source).replace(/[#>*_`]/g, " ").replace(/\s+/g, " ").trim(), 240);
}

export function caseCitationLine(record) {
  return [record?.citation, record?.court, record?.year].filter(Boolean).join(" · ");
}

export function normaliseCaseRow(row) {
  if (!row) return null;
  return {
    ...row,
    views: Number(row.views || 0),
    topics: Array.isArray(row.topics) ? row.topics : [],
    keywords: Array.isArray(row.keywords) ? row.keywords : [],
    year: row.year == null ? null : Number(row.year),
    pdf_size_bytes: row.pdf_size_bytes == null ? null : Number(row.pdf_size_bytes),
    pdf_pages: row.pdf_pages == null ? null : Number(row.pdf_pages),
    has_file: Boolean(row.pdf_storage)
  };
}

/**
 * Reads the search string from a URL or JSON body. An empty query is valid:
 * the portal then lists the newest published cases.
 */
export function parseCaseFilters(query = {}) {
  const raw = query && typeof query === "object" ? query : {};
  const single = (value) => (Array.isArray(value) ? value[0] : value);
  const q = String(single(raw.q) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  const yearFrom = raw.year_from == null || raw.year_from === "" ? null : Number(raw.year_from);
  const yearTo = raw.year_to == null || raw.year_to === "" ? null : Number(raw.year_to);
  for (const year of [yearFrom, yearTo]) {
    if (year != null && (!Number.isInteger(year) || year < 1000 || year > 3000)) {
      throw new CaseError("Years must be whole numbers between 1000 and 3000.");
    }
  }
  if (yearFrom != null && yearTo != null && yearFrom > yearTo) throw new CaseError("The first year must not be after the second year.");
  const page = Number(raw.page);
  const limit = Number(raw.limit);
  const field = ["case", "citation", "topic", "advanced"].includes(String(single(raw.field)))
    ? String(single(raw.field))
    : "case";
  return {
    q,
    field,
    court: text(single(raw.court), 120),
    topic: text(single(raw.topic), 80),
    jurisdiction: text(single(raw.jurisdiction), 80),
    yearFrom,
    yearTo,
    sort: CASE_SORTS.includes(String(single(raw.sort))) ? String(single(raw.sort)) : "relevance",
    // The ordinary card response stays small. The portal's offline synchroniser
    // explicitly asks for full text; the public detail endpoint already exposes
    // the same text, so this does not broaden access to private data.
    includeFullText: String(single(raw.include_full_text) ?? "") === "1",
    page: Number.isInteger(page) && page >= 1 && page <= 200 ? page : 1,
    limit: Number.isInteger(limit) && limit >= 1 ? Math.min(48, limit) : CASE_PAGE_SIZE
  };
}

/** A short label for the reader: "Supreme Court · 2005". */
export function caseMetaLine(record) {
  return [record?.court, record?.year].filter(Boolean).join(" · ");
}

/** Text for one section of the judgment; blank sections disappear. */
export function caseSections(record) {
  return [
    ["Headnote", record?.summary],
    ["Material facts", record?.material_facts],
    ["Legal issues", record?.legal_issues],
    ["Decision / holding", record?.decision],
    ["Ratio decidendi", record?.ratio_decidendi],
    ["Obiter dicta", record?.obiter_dicta]
  ].filter(([, value]) => String(value || "").trim());
}

// ---------------------------------------------------------------------------
// Sample notes shown only when the database is unreachable (for example on the
// static preview). They live in data/case-samples.json so the browser portal
// and this server share one copy, and every surface that shows them says
// "sample". The live portal reads Neon; it never needs these.
// ---------------------------------------------------------------------------
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SAMPLE_FILE = fileURLToPath(new URL("../../../../data/case-samples.json", import.meta.url));

function loadSamples() {
  try {
    const rows = JSON.parse(readFileSync(SAMPLE_FILE, "utf8"));
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

export const SAMPLE_CASES = Object.freeze(loadSamples());

export function sampleCaseBySlug(slug) {
  return SAMPLE_CASES.find((item) => item.slug === slug) || null;
}
