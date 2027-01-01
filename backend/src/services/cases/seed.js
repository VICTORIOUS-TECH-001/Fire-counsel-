// Seeds the public Case Portal with a curated set of landmark cases.
//
// It uses the same validation as Admin Studio (prepareCaseInput), so a seeded
// case is indistinguishable from one an administrator typed in: same slug
// rules, same text limits, same publishing columns, same search document.
//
// It is idempotent. A case that already exists — matched by slug, or by case
// name and year so an older hand-made record is not duplicated — is skipped
// unless `update` is set, in which case its searchable fields are refreshed in
// place. Nothing is ever deleted, and a case that is already published keeps
// its original published_at and view count.
import { caseSlug, prepareCaseInput } from "./core.js";

function textList(value) {
  if (Array.isArray(value)) return value.find((item) => String(item || "").trim()) !== undefined;
  return String(value ?? "").trim().length > 0;
}

/**
 * One case payload from the seed file, normalised the way the admin API does.
 * A seed record is published unless it says otherwise; `--draft` overrides this.
 */
export function prepareSeedCase(input = {}) {
  const prepared = prepareCaseInput(
    { ...input, portal_status: input.portal_status || "published" },
    {}
  );
  prepared.slug = caseSlug(String(input.slug || prepared.case_name), input.citation || "");
  if (!prepared.summary && textList(input.summary)) prepared.summary = String(input.summary);
  return prepared;
}

/**
 * Insert (or refresh) every case in `cases`.
 *
 * @param {object}   options
 * @param {object}   options.pool    pg-compatible pool ({ query, connect })
 * @param {Array}    options.cases   seed records
 * @param {boolean}  [options.update]        refresh rows that already exist
 * @param {boolean}  [options.dryRun]        report the plan without writing
 * @param {string}   [options.status]        override portal_status (e.g. "draft")
 * @param {Function} [options.log]           progress callback(slug, action)
 * @returns {Promise<{inserted: string[], updated: string[], skipped: Array<{slug: string, reason: string}>}>}
 */
export async function seedPublishedCases({ pool, cases = [], update = false, dryRun = false, status = "", log = () => {} } = {}) {
  if (!pool) throw new Error("A database pool is required to seed the Case Portal.");
  const report = { inserted: [], updated: [], skipped: [] };

  for (const input of cases) {
    const prepared = prepareSeedCase(input);
    if (status) prepared.portal_status = status;
    if (prepared.portal_status === "draft") prepared.published_at = null;

    const existing = await pool.query(
      `SELECT id, slug, published_at, verification_status
         FROM legal_cases
        WHERE slug = $1
           OR (lower(case_name) = lower($2) AND COALESCE(year, 0) = COALESCE($3::int, 0))
        ORDER BY (slug = $1) DESC
        LIMIT 1`,
      [prepared.slug, prepared.case_name, prepared.year ?? null]
    );

    if (existing.rows.length) {
      const row = existing.rows[0];
      // An older hand-made record may not have an address yet; adopt the seed's.
      const address = row.slug || prepared.slug;
      const known = { slug: row.slug, published_at: row.published_at, verification_status: row.verification_status };
      if (!update) {
        report.skipped.push({ slug: address, reason: "already in the database" });
        log(address, "skipped");
        continue;
      }
      const refreshed = prepareCaseInput(input, { existing: known });
      refreshed.slug = address;
      if (status) refreshed.portal_status = status;
      const keys = Object.keys(refreshed);
      if (!dryRun) {
        await pool.query(
          `UPDATE legal_cases SET ${keys.map((key, index) => `${key} = $${index + 2}`).join(", ")} WHERE id = $1`,
          [row.id, ...keys.map((key) => refreshed[key])]
        );
      }
      report.updated.push(address);
      log(address, "updated");
      continue;
    }

    const keys = Object.keys(prepared);
    if (!dryRun) {
      await pool.query(
        `INSERT INTO legal_cases (${keys.join(", ")})
         VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")})`,
        keys.map((key) => prepared[key])
      );
    }
    report.inserted.push(prepared.slug);
    log(prepared.slug, "inserted");
  }

  return report;
}

/** Reads and validates a seed file before anything is written. */
export function readSeedCases(payload) {
  const cases = Array.isArray(payload) ? payload : payload?.cases;
  if (!Array.isArray(cases) || !cases.length) throw new Error("The seed file contains no cases.");
  return cases;
}
