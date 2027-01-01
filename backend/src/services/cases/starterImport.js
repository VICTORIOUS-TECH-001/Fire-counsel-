// The bundled landmark set, loaded into Admin Studio without a shell.
//
// Two ways in, one job: `importStarterCases` inserts every case in
// `backend/data/case-seed.json` as a draft, and the administrator reviews and
// publishes each one in Admin Studio → Cases. The `POST
// /api/v1/admin/cases/import-starter` route calls it on demand, and the server
// calls `importStarterCasesOnStartup` once per boot when
// FIRE_COUNSEL_IMPORT_STARTER_CASES is truthy.
//
// Nothing here publishes, updates or deletes: the import is idempotent, an
// existing case is reported as skipped, and publishing stays a deliberate click.
import { readFileSync } from "node:fs";
import { readSeedCases, seedPublishedCases } from "./seed.js";
import { caseSeoTitle, caseMetaDescription } from "./core.js";

let starterCases = null;

/** The bundled records, read once and kept in memory. */
export function bundledStarterCases() {
  if (!starterCases) {
    const file = new URL("../../../data/case-seed.json", import.meta.url);
    starterCases = readSeedCases(JSON.parse(readFileSync(file, "utf8")));
  }
  return starterCases;
}

/**
 * Inserts the bundled cases as drafts and reports what happened.
 *
 * @param {object}   options
 * @param {Function} options.poolProvider pool factory (same one the routes use)
 * @returns {Promise<{total: number, inserted: number, skipped: number, slugs: string[]}>}
 */
export async function importStarterCases({ poolProvider }) {
  // Fill the two fields the seed file leaves to the portal, so the review form
  // opens with a complete record instead of empty SEO boxes.
  const cases = bundledStarterCases().map((record) => ({
    ...record,
    seo_title: record.seo_title || caseSeoTitle(record),
    meta_description: record.meta_description || caseMetaDescription(record)
  }));
  const report = await seedPublishedCases({
    pool: poolProvider(),
    cases,
    status: "draft",
    update: false
  });
  return {
    total: cases.length,
    inserted: report.inserted.length,
    skipped: report.skipped.length,
    slugs: report.inserted
  };
}

/**
 * Whether a boot should import the set. Opt-in only: it writes rows to the
 * shared database, so it must never happen by surprise, and it needs a pool.
 */
export function shouldImportStarterCases(env = process.env) {
  if (!String(env.DATABASE_URL || "").trim()) return false;
  return ["1", "true", "on", "yes"].includes(String(env.FIRE_COUNSEL_IMPORT_STARTER_CASES ?? "").trim().toLowerCase());
}

/** One-shot boot import. A database hiccup is logged, never fatal. */
export async function importStarterCasesOnStartup({
  env = process.env,
  importCases = importStarterCases,
  poolProvider,
  log = console
} = {}) {
  if (!shouldImportStarterCases(env)) return { skipped: true };
  try {
    const result = await importCases({ poolProvider });
    log.log?.(
      `Starter cases checked: ${result.inserted} draft(s) added, ${result.skipped} already present. ` +
        "Review them in Admin Studio → Cases."
    );
    return { skipped: false, ...result };
  } catch (error) {
    log.warn?.(
      "Starter cases were not imported; the API starts anyway. Press “Load landmark set (drafts)” in Admin Studio → Cases instead.",
      error?.code || error?.message || error
    );
    return { skipped: false, failed: true, error };
  }
}
