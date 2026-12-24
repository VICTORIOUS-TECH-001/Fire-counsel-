// The institution directory: Nigerian tertiary institutions whose students use
// FIRE COUNSEL Ai. A directory listing is NOT a partnership or endorsement — the
// UI keeps that disclaimer visible. Records are researched with sources and
// reviewed by a Super Admin; nothing here is ever invented or silently
// overwritten, and an inactive listing keeps its history.

import { isValidState, normaliseName } from "../../data/nigeriaStates.js";

const TYPES = new Set(["university", "college", "polytechnic", "other"]);
const OWNERSHIPS = new Set(["federal", "state", "private", "other", "unknown"]);
const PROGRAMME_STATUSES = new Set(["confirmed", "proposed", "suspended", "postgraduate_only", "unconfirmed"]);
const VERIFICATION_STATUSES = new Set(["verified", "pending", "rejected"]);
const CLAIMS = new Set(["name", "law_programme", "logo", "address", "website", "ownership", "location", "other"]);

export class InstitutionError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function text(value, { max = 255, required = false, field = "value" } = {}) {
  const clean = String(value ?? "").trim();
  if (!clean && required) throw new InstitutionError(400, `${field} is required.`, "VALIDATION_ERROR");
  if (clean.length > max) throw new InstitutionError(400, `${field} must be at most ${max} characters.`, "VALIDATION_ERROR");
  return clean || null;
}

function url(value, field = "url") {
  const clean = String(value ?? "").trim();
  if (!clean) return null;
  if (clean.length > 2000) throw new InstitutionError(400, `${field} is too long.`, "VALIDATION_ERROR");
  let parsed;
  try { parsed = new URL(clean); } catch { throw new InstitutionError(400, `${field} must be a valid URL.`, "VALIDATION_ERROR"); }
  if (!["https:", "http:"].includes(parsed.protocol)) throw new InstitutionError(400, `${field} must be an http(s) URL.`, "VALIDATION_ERROR");
  return clean;
}

function coordinate(value, field) {
  if (value == null || value === "") return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < -90 || number > 90) {
    throw new InstitutionError(400, `${field} must be a valid coordinate.`, "VALIDATION_ERROR");
  }
  return number;
}

function optionalEnum(value, allowed, field, fallback = null) {
  const clean = String(value ?? "").trim().toLowerCase();
  if (!clean) return fallback;
  if (!allowed.has(clean)) throw new InstitutionError(400, `${field} is not a recognised value.`, "VALIDATION_ERROR");
  return clean;
}

export function normaliseInstitutionName(name) {
  return normaliseName(name).replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
}

function parseInput(body = {}) {
  const state = text(body.state, { max: 100, field: "state" });
  if (state && !isValidState(state)) throw new InstitutionError(400, "state must be a Nigerian state or the Federal Capital Territory.", "VALIDATION_ERROR");
  return {
    official_name: text(body.official_name ?? body.name, { max: 255, required: true, field: "official_name" }),
    common_name: text(body.common_name, { max: 255, field: "common_name" }),
    abbreviation: text(body.abbreviation, { max: 50, field: "abbreviation" }),
    institution_type: optionalEnum(body.institution_type, TYPES, "institution_type", "university"),
    ownership_type: optionalEnum(body.ownership_type, OWNERSHIPS, "ownership_type", "unknown"),
    country: text(body.country, { max: 100, field: "country" }) || "Nigeria",
    state,
    city: text(body.city, { max: 100, field: "city" }),
    physical_address: text(body.physical_address, { max: 1000, field: "physical_address" }),
    latitude: coordinate(body.latitude, "latitude"),
    longitude: coordinate(body.longitude, "longitude"),
    website: url(body.website ?? body.website_url, "website"),
    law_faculty_url: url(body.law_faculty_url, "law_faculty_url"),
    logo_url: url(body.logo_url, "logo_url"),
    logo_source_url: url(body.logo_source_url, "logo_source_url"),
    law_programme_name: text(body.law_programme_name, { max: 255, field: "law_programme_name" }),
    law_programme_status: optionalEnum(body.law_programme_status, PROGRAMME_STATUSES, "law_programme_status", "confirmed"),
    verification_status: optionalEnum(body.verification_status, VERIFICATION_STATUSES, "verification_status", "pending")
  };
}

const DIRECTORY_COLUMNS = `id, name, common_name, abbreviation, slug, institution_type, ownership_type, country, state, city,
  physical_address, latitude, longitude, website, law_faculty_url, logo_url, logo_source_url,
  law_programme_name, law_programme_status, verification_status, verification_source, last_verified_at,
  is_active, created_at, updated_at`;

function slugFor(name, existing = new Set()) {
  const base = normaliseInstitutionName(name).replace(/\s+/g, "-").slice(0, 120) || "institution";
  let slug = base;
  let n = 2;
  while (existing.has(slug)) { slug = `${base}-${n}`; n += 1; }
  return slug;
}

export async function listInstitutions(db, {
  q = "", state = "", ownership = "", verificationStatus = "", active = null,
  limit = 25, offset = 0, sort = "name", all = false
} = {}) {
  const where = [];
  const values = [];
  const add = (clause, value) => { values.push(value); where.push(clause.replace("$?", `$${values.length}`)); };
  if (q) {
    values.push(`%${q}%`);
    const p = `$${values.length}`;
    where.push(`(name ILIKE ${p} OR common_name ILIKE ${p} OR abbreviation ILIKE ${p})`);
  }
  if (state) add("state = $?", state);
  if (ownership) add("ownership_type = $?", ownership);
  if (verificationStatus) add("verification_status = $?", verificationStatus);
  if (active === true || active === false) add("is_active = $?", active);
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const capped = Math.min(Math.max(Number(limit) || 25, 1), 100);
  const safeOffset = Math.max(Number(offset) || 0, 0);
  const order = sort === "created" ? "created_at DESC, name" : sort === "state" ? "state, name" : "name";
  const rows = await db.query(
    `SELECT ${DIRECTORY_COLUMNS},
            (SELECT COUNT(*) FROM institution_memberships m WHERE m.university_id = universities.id) AS student_count
       FROM universities ${whereSql} ORDER BY ${order} ${all ? "" : `LIMIT ${capped} OFFSET ${safeOffset}`}`, values
  );
  const total = await db.query(`SELECT COUNT(*) AS n FROM universities ${whereSql}`, values);
  return { institutions: rows.rows, total: Number(total.rows[0].n), limit: capped, offset: safeOffset };
}

export async function getInstitution(db, id) {
  const rows = await db.query(
    `SELECT ${DIRECTORY_COLUMNS},
            (SELECT COUNT(*) FROM institution_memberships m WHERE m.university_id = universities.id) AS student_count
       FROM universities WHERE id = $1`, [id]);
  const institution = rows.rows[0];
  if (!institution) throw new InstitutionError(404, "Institution not found.", "NOT_FOUND");
  const sources = await db.query(
    "SELECT id, claim, source_url, source_title, retrieved_at, verification_status, notes, created_at FROM institution_sources WHERE university_id = $1 ORDER BY created_at DESC", [id]);
  const trend = await db.query(
    `SELECT to_char(date_trunc('month', joined_at), 'YYYY-MM') AS month, COUNT(*) AS students
       FROM institution_memberships WHERE university_id = $1 GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, [id]);
  const faculties = await db.query(
    `SELECT f.id, f.name,
            COALESCE((SELECT json_agg(json_build_object('id', d.id, 'name', d.name) ORDER BY d.name)
                        FROM departments d WHERE d.faculty_id = f.id), '[]'::json) AS departments
       FROM faculties f WHERE f.university_id = $1 ORDER BY f.name`, [id]);
  return { institution, sources: sources.rows, registration_trend: trend.rows, faculties: faculties.rows };
}

export async function createInstitution(db, body, actor) {
  const input = parseInput(body);
  const existing = await db.query(
    "SELECT id, name FROM universities WHERE normalised_name = $1 OR slug = $2 LIMIT 1",
    [normaliseInstitutionName(input.official_name), normaliseInstitutionName(input.official_name).replace(/\s+/g, "-")]
  );
  if (existing.rows[0]) {
    throw new InstitutionError(409, `An institution with this name already exists (id ${existing.rows[0].id}). Review it instead of creating a duplicate.`, "DUPLICATE_INSTITUTION");
  }
  const slugs = new Set((await db.query("SELECT slug FROM universities")).rows.map((row) => row.slug));
  const slug = slugFor(input.official_name, slugs);
  const created = await db.query(
    `INSERT INTO universities
       (name, common_name, abbreviation, slug, institution_type, ownership_type, country, state, city, physical_address,
        latitude, longitude, website, law_faculty_url, logo_url, logo_source_url, law_programme_name, law_programme_status,
        verification_status, normalised_name, is_active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,true)
     RETURNING ${DIRECTORY_COLUMNS}`,
    [input.official_name, input.common_name, input.abbreviation, slug, input.institution_type, input.ownership_type,
      input.country, input.state, input.city, input.physical_address, input.latitude, input.longitude, input.website,
      input.law_faculty_url, input.logo_url, input.logo_source_url, input.law_programme_name, input.law_programme_status,
      input.verification_status, normaliseInstitutionName(input.official_name)]
  );
  return created.rows[0];
}

export async function updateInstitution(db, id, body, actor) {
  const current = (await db.query("SELECT * FROM universities WHERE id = $1", [id])).rows[0];
  if (!current) throw new InstitutionError(404, "Institution not found.", "NOT_FOUND");
  const input = parseInput({ ...current, ...body });
  // parseInput speaks form names (official_name, website, ownership); the
  // table speaks columns (name, website, ownership_type) — diff on columns so
  // unchanged fields are never reported as edits.
  const COLUMN_OF = {
    official_name: "name", common_name: "common_name", abbreviation: "abbreviation",
    institution_type: "institution_type", ownership_type: "ownership_type", country: "country",
    state: "state", city: "city", physical_address: "physical_address", latitude: "latitude",
    longitude: "longitude", website: "website", law_faculty_url: "law_faculty_url",
    logo_url: "logo_url", logo_source_url: "logo_source_url", law_programme_name: "law_programme_name",
    law_programme_status: "law_programme_status"
  };
  const changed = {};
  for (const [key, value] of Object.entries(input)) {
    const column = COLUMN_OF[key];
    if (!column) continue;
    const before = column === "name" ? current.name : current[column];
    if (String(before ?? "") !== String(value ?? "")) changed[key] = value;
  }
  await db.query(
    `UPDATE universities SET
       name=$1, common_name=$2, abbreviation=$3, institution_type=$4, ownership_type=$5, country=$6, state=$7, city=$8,
       physical_address=$9, latitude=$10, longitude=$11, website=$12, law_faculty_url=$13, logo_url=$14, logo_source_url=$15,
       law_programme_name=$16, law_programme_status=$17, normalised_name=$18, updated_at=NOW()
     WHERE id=$19`,
    [input.official_name, input.common_name, input.abbreviation, input.institution_type, input.ownership_type, input.country,
      input.state, input.city, input.physical_address, input.latitude, input.longitude, input.website, input.law_faculty_url,
      input.logo_url, input.logo_source_url, input.law_programme_name, input.law_programme_status,
      normaliseInstitutionName(input.official_name), id]
  );
  return { changed_fields: Object.keys(changed), before: changed };
}

export async function reviewInstitution(db, id, decision, actor) {
  const status = String(decision || "").trim();
  if (!VERIFICATION_STATUSES.has(status) || status === "pending") {
    throw new InstitutionError(400, "Decision must be 'verified' or 'rejected'.", "VALIDATION_ERROR");
  }
  const updated = await db.query(
    `UPDATE universities SET verification_status = $1, last_verified_at = NOW(), updated_at = NOW()
     WHERE id = $2 RETURNING ${DIRECTORY_COLUMNS}`, [status, id]);
  if (!updated.rows[0]) throw new InstitutionError(404, "Institution not found.", "NOT_FOUND");
  return updated.rows[0];
}

export async function setInstitutionStatus(db, id, active) {
  const updated = await db.query(
    "UPDATE universities SET is_active = $1, updated_at = NOW() WHERE id = $2 RETURNING " + DIRECTORY_COLUMNS,
    [Boolean(active), id]);
  if (!updated.rows[0]) throw new InstitutionError(404, "Institution not found.", "NOT_FOUND");
  return updated.rows[0];
}

/**
 * Bulk activate or deactivate every institution, optionally limited to one
 * verification status. Powers the SAS portal's "Enable all" action so a curator
 * who has reviewed the directory can open every reviewed institution at once
 * (or close them all) instead of toggling rows individually. Returns the rows
 * that changed so the caller can report a count.
 */
export async function bulkSetActive(db, active, { verificationStatus = null } = {}) {
  const values = [Boolean(active)];
  let where = "";
  if (verificationStatus && VERIFICATION_STATUSES.has(String(verificationStatus))) {
    values.push(String(verificationStatus).toLowerCase());
    where = `WHERE verification_status = $${values.length}`;
  }
  const updated = await db.query(
    `UPDATE universities SET is_active = $1, updated_at = NOW() ${where} RETURNING id, name, is_active, verification_status`,
    values
  );
  return updated.rows;
}

export async function addInstitutionSource(db, id, body = {}) {
  const claim = String(body.claim || "").trim();
  if (!CLAIMS.has(claim)) throw new InstitutionError(400, "claim must name the fact this source supports.", "VALIDATION_ERROR");
  const sourceUrl = url(body.source_url, "source_url");
  if (!sourceUrl) throw new InstitutionError(400, "source_url is required.", "VALIDATION_ERROR");
  const exists = (await db.query("SELECT id FROM universities WHERE id = $1", [id])).rows[0];
  if (!exists) throw new InstitutionError(404, "Institution not found.", "NOT_FOUND");
  const status = optionalEnum(body.verification_status, VERIFICATION_STATUSES, "verification_status", "pending");
  const rows = await db.query(
    `INSERT INTO institution_sources (university_id, claim, source_url, source_title, verification_status, notes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, claim, source_url, source_title, retrieved_at, verification_status, notes, created_at`,
    [id, claim, sourceUrl, text(body.source_title, { max: 255, field: "source_title" }), status, text(body.notes, { max: 1000, field: "notes" })]
  );
  return rows.rows[0];
}

export async function institutionStats(db) {
  const rows = await db.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(*) FILTER (WHERE is_active = true) AS active,
      COUNT(*) FILTER (WHERE verification_status = 'pending') AS pending,
      COUNT(*) FILTER (WHERE verification_status = 'verified') AS verified
    FROM universities`);
  const byState = await db.query(
    "SELECT state, COUNT(*) AS institutions FROM universities WHERE state IS NOT NULL GROUP BY state ORDER BY institutions DESC LIMIT 12");
  const row = rows.rows[0];
  return {
    total: Number(row.total), active: Number(row.active),
    pending: Number(row.pending), verified: Number(row.verified),
    by_state: byState.rows.map((item) => ({ state: item.state, institutions: Number(item.institutions) }))
  };
}
