// Applies the reviewed, additive migrations listed below to DATABASE_URL.
// Only files in APPLY are run (001_student_profiles.sql still needs separate
// review). Each migration is idempotent and recorded in schema_migrations.
//
//   cd backend && npm run db:migrate
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getPool } from "../src/config/database.js";

export const APPLY = [
  "002_ai_studio.sql",
  "003_site_and_documents.sql",
  "004_ai_instructions.sql",
  "005_premium.sql",
  "006_indexes_and_constraints.sql",
  "007_examiner_hall.sql",
  "008_exam_upload_review.sql",
  "009_ai_reliability.sql",
  "010_library_search_indexes.sql",
  "011_synchronized_exam_schedule.sql",
  "012_synchronized_exam_host_start.sql",
  "013_persistent_exam_marking_jobs.sql"
];

export const EXPECTED_TABLES = [
  "ai_settings", "ai_prompts", "ai_instructions", "ai_user_limits", "ai_usage",
  "user_presence", "ai_conversations", "ai_messages", "schema_migrations",
  "site_content", "site_content_versions", "site_images", "uploaded_files",
  "exam_formats", "exams", "exam_invitations", "exam_questions", "exam_sessions", "exam_selections",
  "exam_answers", "exam_uploads", "exam_submissions", "exam_events", "exam_results",
  "ai_incidents", "ai_answer_cache"
];

/** Escapes special workflow command characters for GitHub Actions annotations. */
export function escapeGithubAnnotation(value) {
  return String(value ?? "")
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

export async function runMigrations({ pool = getPool(), files = APPLY, expectedTables = EXPECTED_TABLES } = {}) {
  const client = await pool.connect();
  const applied = [];
  const skipped = [];
  try {
    let recorded = new Set();
    try {
      const existing = await client.query("SELECT name FROM schema_migrations");
      recorded = new Set(existing.rows.map((row) => row.name));
    } catch (error) {
      if (error?.code !== "42P01") throw error;
    }

    for (const file of files) {
      const name = file.replace(/\.sql$/i, "");
      if (recorded.has(name)) {
        skipped.push(file);
        console.log(`Skipped ${file} (already recorded in schema_migrations)`);
        continue;
      }
      const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
      applied.push(file);
      console.log(`Applied ${file}`);
    }

    const { rows } = await client.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])
        ORDER BY table_name`,
      [expectedTables]
    );
    const tables = rows.map((r) => r.table_name);
    const missing = expectedTables.filter((name) => !tables.includes(name));
    return { applied, skipped, tables, missing };
  } finally {
    client.release();
  }
}

async function main() {
  if (!String(process.env.DATABASE_URL || "").trim()) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }
  const pool = getPool();
  try {
    const { applied, skipped, tables, missing } = await runMigrations({ pool });
    console.log(`Tables present (${tables.length}/${EXPECTED_TABLES.length}): ${tables.join(", ")}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      const summary = [
        applied.length ? `Applied ${applied.join(", ")}.` : "No new migrations to apply.",
        skipped.length ? `Skipped ${skipped.length} already-applied.` : "",
        `Tables present (${tables.length}/${EXPECTED_TABLES.length})${missing.length ? `; missing: ${missing.join(", ")}` : " — all ready"}.`
      ].filter(Boolean).join(" ");
      console.log(`::notice title=Database migration::${escapeGithubAnnotation(summary)}`);
    }
    if (missing.length) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

const isEntrypoint = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().catch((error) => {
    console.error(`Migration failed: ${error.message}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      console.log(`::error title=Database migration failed::${escapeGithubAnnotation(error.message)}`);
    }
    process.exit(1);
  });
}
