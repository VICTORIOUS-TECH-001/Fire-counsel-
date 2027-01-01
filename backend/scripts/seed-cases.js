#!/usr/bin/env node
// Feed the public Case Portal with the starter set of landmark cases.
//
//   npm --prefix backend run db:seed-cases                # insert missing cases
//   npm --prefix backend run db:seed-cases -- --dry-run    # show the plan only
//   npm --prefix backend run db:seed-cases -- --update     # refresh existing rows
//   npm --prefix backend run db:seed-cases -- --draft      # import as drafts
//   npm --prefix backend run db:seed-cases -- --file ./my-cases.json
//
// Needs DATABASE_URL (the same Neon URL the API uses). Nothing is deleted: a
// case that already exists is skipped, unless --update is passed.
import { readFileSync } from "node:fs";
import path from "node:path";
import { closePool, getPool } from "../src/config/database.js";
import { readSeedCases, seedPublishedCases } from "../src/services/cases/seed.js";

function parseArgs(argv) {
  const options = { file: path.resolve(import.meta.dirname, "../data/case-seed.json"), update: false, dryRun: false, draft: false, limit: 0 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--file") options.file = path.resolve(String(argv[++index] || ""));
    else if (arg === "--update") options.update = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--draft") options.draft = true;
    else if (arg === "--limit") options.limit = Number(argv[++index]) || 0;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown option: ${arg}`);
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: node scripts/seed-cases.js [--file path] [--update] [--dry-run] [--draft] [--limit n]");
    return;
  }

  const payload = JSON.parse(readFileSync(options.file, "utf8"));
  let cases = readSeedCases(payload);
  if (options.limit > 0) cases = cases.slice(0, options.limit);

  console.log(`${options.dryRun ? "Planning" : "Seeding"} ${cases.length} case(s) from ${path.relative(process.cwd(), options.file) || options.file}`);
  if (payload?.note) console.log(`Note: ${payload.note}`);

  let pool;
  try {
    pool = getPool();
  } catch (error) {
    console.error(`\n${error.message}\nSet DATABASE_URL to the Neon connection string the API uses, then run this again.`);
    process.exitCode = 1;
    return;
  }

  try {
    const report = await seedPublishedCases({
      pool,
      cases,
      update: options.update,
      dryRun: options.dryRun,
      status: options.draft ? "draft" : "",
      log: (slug, action) => console.log(`  ${action.padEnd(8)} ${slug}`)
    });

    console.log(`\n${options.dryRun ? "Would insert" : "Inserted"}: ${report.inserted.length}`);
    console.log(`${options.dryRun ? "Would update" : "Updated"}: ${report.updated.length}`);
    console.log(`Skipped: ${report.skipped.length}${report.skipped.length ? " (already present; use --update to refresh)" : ""}`);
    if (report.inserted.length || report.updated.length) {
      console.log("\nPortal: /cases/ — every seeded case is marked verification_status 'unverified'.");
      console.log("Verify each citation and holding in Admin Studio → Database cases before students rely on it.");
    }
  } finally {
    await closePool();
  }
}

main().catch((error) => {
  console.error(`Seeding failed: ${error.message}`);
  process.exitCode = 1;
});
