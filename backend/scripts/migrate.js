// Applies the reviewed, additive migrations listed below to DATABASE_URL.
// 000_original_tables.sql creates the 27 original tables when they are missing
// and leaves existing tables and their rows untouched. 001_student_profiles.sql
// creates the browser-installation binding table for enabled student profiles:
// without student_account_installations no student can register the browser
// their profile is bound to. It is additive and idempotent (CREATE TABLE IF NOT
// EXISTS only) and needs the app_users table from 000.
// Each migration is idempotent and recorded in schema_migrations.
//
//   cd backend && npm run db:migrate
import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { getPool } from "../src/config/database.js";
import { EXPECTED_TABLES } from "../src/config/schemaTables.js";

export { EXPECTED_TABLES };

export const APPLY = [
  "000_original_tables.sql",
  "001_student_profiles.sql",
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
  "014_learner_memory_and_wisdom.sql",
  "015_student_feedback.sql",
  "016_learning_intelligence.sql",
  "017_ai_authority_candidates.sql",
  "018_delete_exam_chats.sql",
  "019_sas_administration.sql",
  "020_seed_institutions.sql",
  "021_publications.sql",
  "022_seed_sample_publication.sql",
  "023_unpublish_sample_publication.sql",
  "024_student_profile_completion.sql",
  "025_publication_hashtags_source.sql",
  "026_unified_student_social_workspace.sql",
  "027_case_portal.sql",
  "028_student_profile_editing.sql",
  "029_social_administration_suite.sql",
  "029_storage_objects.sql",
  "030_zero_dummy_exams.sql",
  "031_purge_stale_exam_derived.sql",
  "032_exam_push_subscriptions.sql",
  "033_publications_r2_content.sql",
  "034_coach_tutor_community.sql",
  "035_cloud_student_accounts.sql"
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
// idempotent migrations. If a dependent table is absent, also re-run the
// listed base migrations, which create the tables it alters; subsequent files
// then add their columns. The profile entries below cover the exact objects
// /api/v1/student/profile reads, so a database whose records claim 026/028
// ran while fc_social or the profile columns never arrived repairs itself on
// the next migration run instead of answering 503 SCHEMA_NOT_READY forever.
// Table names may be schema-qualified ("fc_social.profiles"); unqualified
// names mean the public schema.
const MIGRATION_REQUIREMENTS = {
  "001_student_profiles.sql": {
    tables: ["student_account_installations"],
    columns: {
      student_account_installations: ["user_id", "installation_hash", "policy_version", "bound_at", "last_seen_at", "last_observed_ip", "ip_source"]
    },
    bases: ["000_original_tables.sql"]
  },
  "007_examiner_hall.sql": {
    tables: EXAM_BASE_TABLES,
    columns: { exam_results: ["processing_started_at"] }
  },
  "008_exam_upload_review.sql": {
    tables: ["exam_uploads"],
    columns: { exam_uploads: ["page_number", "ocr_text", "ocr_confidence", "ocr_status", "ocr_provider"] },
    bases: [EXAM_BASE_MIGRATION]
  },
  "011_synchronized_exam_schedule.sql": {
    tables: ["exams"],
    columns: { exams: ["host_started_at", "writing_ends_at", "closes_at"] },
    bases: [EXAM_BASE_MIGRATION]
  },
  "012_synchronized_exam_host_start.sql": {
    tables: ["exams", "exam_audit_log"],
    columns: { exams: ["synchronized"] },
    bases: [EXAM_BASE_MIGRATION]
  },
  "013_persistent_exam_marking_jobs.sql": {
    tables: ["exam_results", "exam_submissions"],
    columns: { exam_results: ["job_id", "job_state", "current_stage", "attempt_count", "safe_error", "stage_updated_at", "submission_id", "rubric_version"] },
    bases: [EXAM_BASE_MIGRATION]
  },
  "019_sas_administration.sql": {
    tables: ["app_users", "universities", "institution_memberships", "ai_user_limits", "institution_sources", "premium_admin_actions", "sas_audit_logs", "sas_settings"],
    columns: {
      app_users: ["username", "normalised_username", "state_of_origin", "local_government_area", "lga_request", "institution_request", "academic_level", "profile_completed", "profile_completed_at"],
      universities: ["common_name", "abbreviation", "institution_type", "ownership_type", "state", "city", "verification_status", "normalised_name"],
      ai_user_limits: ["premium_until", "premium_source", "premium_granted_by"]
    },
    bases: ["000_original_tables.sql", "002_ai_studio.sql"]
  },
  "024_student_profile_completion.sql": {
    tables: ["app_users"],
    columns: {
      app_users: ["preferred_name", "gender", "faculty", "department", "programme", "academic_session", "matric_number", "state_of_residence", "learning_purpose", "preferred_learning_mode", "terms_consent_at", "fire_counsel_student_id"]
    },
    // 024's level check names academic_level, which arrives with 019.
    bases: ["000_original_tables.sql", "002_ai_studio.sql", "019_sas_administration.sql"]
  },
  "026_unified_student_social_workspace.sql": {
    tables: [
      "app_users", "student_flashcard_decks", "student_flashcards",
      "student_workspace.subjects", "student_workspace.knowledge_sources", "student_workspace.shared_materials_direct",
      "student_workspace.exams", "student_workspace.exam_source_selections", "student_workspace.exam_questions",
      "student_workspace.exam_rubrics", "student_workspace.exam_attempts", "student_workspace.exam_answers",
      "student_workspace.exam_answer_files", "student_workspace.exam_grading_jobs", "student_workspace.exam_grading_results",
      "student_workspace.reading_groups", "student_workspace.reading_group_members", "student_workspace.reading_group_invitations",
      "student_workspace.reading_group_join_requests", "student_workspace.reading_group_posts", "student_workspace.reading_group_post_replies",
      "student_workspace.reading_group_chat_files", "student_workspace.reading_group_messages", "student_workspace.reading_group_shared_materials",
      "student_workspace.reading_group_topics", "student_workspace.reading_group_events", "student_workspace.reading_group_reports",
      "student_workspace.notifications", "student_workspace.notification_preferences", "student_workspace.study_tasks",
      "student_workspace.legal_author_drafts", "student_workspace.workspace_config",
      "fc_social.profiles", "fc_social.posts", "fc_social.groups"
    ],
    columns: {
      app_users: ["username", "headline", "bio", "avatar_url", "interests", "social_profile", "workspace_profile"],
      "fc_social.profiles": ["firebase_uid", "username", "display_name", "headline", "bio", "institution", "academic_level", "avatar_url", "role", "interests"]
    },
    bases: ["000_original_tables.sql"]
  },
  "028_student_profile_editing.sql": {
    tables: ["student_avatars", "fc_social.profiles"],
    columns: {
      "fc_social.profiles": ["faculty", "role_label", "website", "skills", "achievements", "privacy"]
    },
    bases: ["000_original_tables.sql", "026_unified_student_social_workspace.sql"]
  }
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

function splitQualifiedName(name) {
  const separator = name.indexOf(".");
  if (separator < 0) return { schema: "public", table: name };
  return { schema: name.slice(0, separator), table: name.slice(separator + 1) };
}

async function migrationRepairState(client, file) {
  const requirement = MIGRATION_REQUIREMENTS[file];
  if (!requirement) return { needed: false, missingTables: [], missingColumns: [] };
  const tables = requirement.tables || [];
  const presentTables = new Set();
  for (const qualified of tables) {
    const { schema, table } = splitQualifiedName(qualified);
    // to_regclass returns null (rather than erroring) when the schema or table
    // is absent, which is exactly the not-yet-migrated state being detected.
    const { rows } = await client.query("SELECT to_regclass($1) AS present", [`"${schema}"."${table}"`]);
    if (rows[0]?.present) presentTables.add(qualified);
  }
  const missingTables = tables.filter(table => !presentTables.has(table));
  const missingColumns = [];
  for (const [qualified, columns] of Object.entries(requirement.columns || {})) {
    // A missing table is repaired by the base migration; querying its columns
    // now would only add noise to the repair decision.
    if (!presentTables.has(qualified)) continue;
    const { schema, table } = splitQualifiedName(qualified);
    const columnResult = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema=$1 AND table_name=$2 AND column_name=ANY($3::text[])`,
      [schema, table, columns]
    );
    const presentColumns = new Set(columnResult.rows.map(row => row.column_name));
    missingColumns.push(...columns.filter(column => !presentColumns.has(column)).map(column => `${qualified}.${column}`));
  }
  return { needed: missingTables.length > 0 || missingColumns.length > 0, missingTables, missingColumns };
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
      const requirement = MIGRATION_REQUIREMENTS[file];
      if (!recorded.has(name) || !requirement) continue;
      const state = await migrationRepairState(client, file);
      if (!state.needed) continue;
      repair.add(file);
      if (state.missingTables.length) {
        // A focused files list still needs the reviewed base migrations to
        // recreate missing tables before the dependent file can run.
        const bases = [...(requirement.bases || []), ...(requirement.base ? [requirement.base] : [])];
        for (const base of bases) {
          if (!migrationFiles.includes(base)) migrationFiles.push(base);
          repair.add(base);
        }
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

    // Never report success while a selected requirement is still absent.
    // This catches an incompatible partial table instead of silently skipping it.
    for (const file of migrationFiles) {
      if (!MIGRATION_REQUIREMENTS[file]) continue;
      const state = await migrationRepairState(client, file);
      if (state.needed) {
        const details = [...state.missingTables.map(table => `table ${table}`), ...state.missingColumns].join(", ");
        throw new Error(`Schema repair is incomplete for ${file}: ${details}`);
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
        `Tables present (${tables.length}/${EXPECTED_TABLES.length})${missing.length ? `; missing: ${missing.join(", ")}` : ", all ready"}.`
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
