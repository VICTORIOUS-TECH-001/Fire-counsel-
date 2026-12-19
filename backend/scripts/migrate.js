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
  "013_persistent_exam_marking_jobs.sql",
  "014_legal_status.sql"
];

export const EXPECTED_TABLES = [
  "ai_settings", "ai_prompts", "ai_instructions", "ai_user_limits", "ai_usage",
  "user_presence", "ai_conversations", "ai_messages", "schema_migrations",
  "site_content", "site_content_versions", "site_images", "uploaded_files",
  "exam_formats", "exams", "exam_invitations", "exam_questions", "exam_sessions", "exam_selections",
  "exam_answers", "exam_uploads", "exam_submissions", "exam_events", "exam_results", "exam_audit_log",
  "ai_incidents", "ai_answer_cache"
];

/** Escapes special workflow command characters for GitHub Actions annotations. */
export function escapeGithubAnnotation(value) {
  return String(value ?? "")
    .replace(/%/g, "%25")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A");
}

const EXAM_BASE_MIGRATION = "007_examiner_hall.sql";
const EXAM_BASE_TABLES = [
  "exam_formats", "exams", "exam_invitations", "exam_questions", "exam_sessions",
  "exam_selections", "exam_answers", "exam_uploads", "exam_submissions", "exam_events", "exam_results"
];

// A migration record is not proof that its schema arrived. An interrupted or
// manually repaired Neon database can contain the record without the table or
// additive columns. Inspect the actual schema and re-run only the affected
// idempotent exam migrations. If a dependent table is absent, also re-run 007,
// which creates the base exam tables; subsequent files then add their columns.
const EXAM_MIGRATION_REQUIREMENTS = {
  "007_examiner_hall.sql": {
    tables: EXAM_BASE_TABLES,
    columns: { exam_results: ["processing_started_at"] }
  },
  "008_exam_upload_review.sql": {
    tables: ["exam_uploads"],
    columns: { exam_uploads: ["page_number", "ocr_text", "ocr_confidence", "ocr_status", "ocr_provider"] },
    base: EXAM_BASE_MIGRATION
  },
  "011_synchronized_exam_schedule.sql": {
    tables: ["exams"],
    columns: { exams: ["host_started_at", "writing_ends_at", "closes_at"] },
    base: EXAM_BASE_MIGRATION
  },
  "012_synchronized_exam_host_start.sql": {
    tables: ["exams", "exam_audit_log"],
    columns: { exams: ["synchronized"] },
    base: EXAM_BASE_MIGRATION
  },
  "013_persistent_exam_marking_jobs.sql": {
    tables: ["exam_results", "exam_submissions"],
    columns: { exam_results: ["job_id", "job_state", "current_stage", "attempt_count", "safe_error", "stage_updated_at", "submission_id", "rubric_version"] },
    base: EXAM_BASE_MIGRATION
  }
};

// Migration 014 can run before externally managed legal tables are present.
// If the table is added later (or its field is removed), inspect it again and
// replay the idempotent migration instead of leaving the API schema behind.
const CONDITIONAL_MIGRATION_REQUIREMENTS = {
  "014_legal_status.sql": { table: "legal_cases", columns: ["legal_status"] }
};

// Render can start more than one instance during a deploy. The transaction-scoped
// lock remains safe with Neon's transaction pooler, unlike a session-level lock.
const MIGRATION_LOCK_KEY = 742001013;

// Reviewed migration files own their transaction boundaries. The runner wraps
// the complete run in one transaction so inspection, repairs and migration
// records commit or roll back together. DO-block BEGIN keywords do not have a
// semicolon and are deliberately left untouched.
function migrationBody(sql) {
  return sql.replace(/^[ \t]*(?:BEGIN|COMMIT);[ \t]*$/gim, "");
}

async function examMigrationRepairState(client, file) {
  const requirement = EXAM_MIGRATION_REQUIREMENTS[file];
  if (!requirement) return { needed: false, missingTables: [], missingColumns: [] };
  const tables = requirement.tables || [];
  const tableResult = await client.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema='public' AND table_name=ANY($1::text[])`, [tables]
  );
  const presentTables = new Set(tableResult.rows.map(row => row.table_name));
  const missingTables = tables.filter(table => !presentTables.has(table));
  const missingColumns = [];
  for (const [table, columns] of Object.entries(requirement.columns || {})) {
    // A missing table is repaired by the base migration; querying its columns
    // now would only add noise to the repair decision.
    if (!presentTables.has(table)) continue;
    const columnResult = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema='public' AND table_name=$1 AND column_name=ANY($2::text[])`,
      [table, columns]
    );
    const presentColumns = new Set(columnResult.rows.map(row => row.column_name));
    missingColumns.push(...columns.filter(column => !presentColumns.has(column)).map(column => `${table}.${column}`));
  }
  return { needed: missingTables.length > 0 || missingColumns.length > 0, missingTables, missingColumns };
}

async function conditionalMigrationRepairState(client, file) {
  const requirement = CONDITIONAL_MIGRATION_REQUIREMENTS[file];
  if (!requirement) return { needed: false, missingTables: [], missingColumns: [] };
  const relation = await client.query("SELECT to_regclass($1) AS table_name", [`public.${requirement.table}`]);
  if (!relation.rows[0]?.table_name) return { needed: false, missingTables: [], missingColumns: [] };
  const columns = await client.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema='public' AND table_name=$1 AND column_name=ANY($2::text[])`,
    [requirement.table, requirement.columns]
  );
  const presentColumns = new Set(columns.rows.map(row => row.column_name));
  const missingColumns = requirement.columns
    .filter(column => !presentColumns.has(column))
    .map(column => `${requirement.table}.${column}`);
  return { needed: missingColumns.length > 0, missingTables: [], missingColumns };
}

export async function runMigrations({ pool = getPool(), files = APPLY, expectedTables = EXPECTED_TABLES } = {}) {
  const client = await pool.connect();
  const applied = [];
  const repaired = [];
  const skipped = [];
  let migrationFiles = [...files];
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query("SELECT pg_advisory_xact_lock($1::bigint)", [MIGRATION_LOCK_KEY]);

    // Read records only after taking the lock. to_regclass avoids aborting the
    // transaction when a fresh database has no schema_migrations table yet.
    const migrationTable = await client.query("SELECT to_regclass('public.schema_migrations') AS table_name");
    const recorded = new Set();
    if (migrationTable.rows[0]?.table_name) {
      const existing = await client.query("SELECT name FROM schema_migrations");
      for (const row of existing.rows) recorded.add(row.name);
    }

    // Plan repairs while the lock is held. A missing dependent table also marks
    // its base migration, even if that base file's own column check looked fine.
    const repair = new Set();
    for (const file of [...files]) {
      const name = file.replace(/\.sql$/i, "");
      if (!recorded.has(name)) continue;
      const requirement = EXAM_MIGRATION_REQUIREMENTS[file];
      if (requirement) {
        const state = await examMigrationRepairState(client, file);
        if (!state.needed) continue;
        repair.add(file);
        if (state.missingTables.length && requirement.base) {
          // A focused files list still needs the reviewed base migration to
          // recreate a missing table before the dependent file can run.
          if (!migrationFiles.includes(requirement.base)) migrationFiles.push(requirement.base);
          repair.add(requirement.base);
        }
        continue;
      }
      if (CONDITIONAL_MIGRATION_REQUIREMENTS[file]) {
        const state = await conditionalMigrationRepairState(client, file);
        if (state.needed) repair.add(file);
      }
    }
    const migrationOrder = file => {
      const index = APPLY.indexOf(file);
      return index < 0 ? APPLY.length : index;
    };
    migrationFiles.sort((a, b) => migrationOrder(a) - migrationOrder(b));

    for (const file of migrationFiles) {
      const name = file.replace(/\.sql$/i, "");
      const wasRecorded = recorded.has(name);
      const needsRepair = wasRecorded && repair.has(file);
      if (wasRecorded && !needsRepair) {
        skipped.push(file);
        console.log(`Skipped ${file} (already recorded in schema_migrations)`);
        continue;
      }
      const sql = readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8");
      await client.query(migrationBody(sql));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING", [name]);
      recorded.add(name);
      applied.push(file);
      if (needsRepair) repaired.push(file);
      console.log(`Applied ${file}${needsRepair ? " (repaired missing schema)" : ""}`);
    }

    // Never report success while a selected exam requirement is still absent.
    // This catches an incompatible partial table instead of silently skipping it.
    for (const file of migrationFiles) {
      if (EXAM_MIGRATION_REQUIREMENTS[file]) {
        const state = await examMigrationRepairState(client, file);
        if (state.needed) {
          const details = [...state.missingTables.map(table => `table ${table}`), ...state.missingColumns].join(", ");
          throw new Error(`Exam schema repair is incomplete for ${file}: ${details}`);
        }
      } else if (CONDITIONAL_MIGRATION_REQUIREMENTS[file]) {
        const state = await conditionalMigrationRepairState(client, file);
        if (state.needed) {
          throw new Error(`Conditional schema repair is incomplete for ${file}: ${state.missingColumns.join(", ")}`);
        }
      }
    }

    const { rows } = await client.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = ANY($1::text[])
        ORDER BY table_name`,
      [expectedTables]
    );
    const tables = rows.map((r) => r.table_name);
    const missing = expectedTables.filter((name) => !tables.includes(name));
    await client.query("COMMIT");
    transactionOpen = false;
    return { applied, repaired, skipped, tables, missing };
  } catch (error) {
    if (transactionOpen) {
      try { await client.query("ROLLBACK"); } catch { /* preserve the migration error */ }
    }
    throw error;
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
    const { applied, repaired, skipped, tables, missing } = await runMigrations({ pool });
    console.log(`Tables present (${tables.length}/${EXPECTED_TABLES.length}): ${tables.join(", ")}`);
    if (process.env.GITHUB_ACTIONS === "true") {
      const summary = [
        applied.length ? `Applied ${applied.join(", ")}.` : "No new migrations to apply.",
        repaired.length ? `Repaired ${repaired.join(", ")}.` : "",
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
