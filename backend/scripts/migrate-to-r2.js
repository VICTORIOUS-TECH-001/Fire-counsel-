#!/usr/bin/env node
// Resumable, idempotent, batch-based migration script from Neon PostgreSQL bytea
// tables into Cloudflare R2, recording verified metadata in storage_objects.
//
// Usage:
//   node backend/scripts/migrate-to-r2.js --dry-run
//   node backend/scripts/migrate-to-r2.js --source=site_images --batch-size=25
//   node backend/scripts/migrate-to-r2.js --source=all --batch-size=25

import "dotenv/config";
import { getPool } from "../src/config/database.js";
import { createStorageService } from "../src/services/storage/index.js";
import { runR2Migration } from "../src/services/storage/migrate.js";

function parseArgs(argv) {
  const args = { dryRun: false, source: "all", batchSize: 25 };
  for (const token of argv) {
    if (token === "--dry-run") args.dryRun = true;
    else if (token.startsWith("--source=")) args.source = token.slice(9).trim();
    else if (token.startsWith("--batch-size=")) args.batchSize = Math.max(1, Math.min(200, Number(token.slice(13)) || 25));
  }
  return args;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const pool = getPool();
  const storage = createStorageService(process.env);
  const summary = await runR2Migration({
    pool,
    storage,
    source: args.source,
    batchSize: args.batchSize,
    dryRun: args.dryRun
  });
  console.log("\nMigration Summary:", JSON.stringify(summary, null, 2));
  await pool.end?.();
}

run().catch((error) => {
  console.error("Migration script failed:", error.message);
  process.exit(1);
});
