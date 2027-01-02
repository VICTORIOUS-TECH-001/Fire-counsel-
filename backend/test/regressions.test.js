import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

import { createApp } from "../src/app.js";
import { createShutdownHandler, migrateOnStartup, shouldAutoMigrate } from "../src/server.js";
import { validateAttachments } from "../src/services/ai/attachments.js";
import { planPaperBatches, validatePaperReply } from "../src/services/documents/paperBatches.js";
import { createAdminSiteRouter, createPublicSiteHandlers } from "../src/routes/siteContent.js";
import { APPLY, EXPECTED_TABLES, escapeGithubAnnotation, runMigrations } from "../scripts/migrate.js";

test("migrate.js applies 000-006 idempotently, tracks schema_migrations, and deduplicates pending assistant replies", async () => {
  assert.ok(APPLY.includes("001_student_profiles.sql"));
  assert.ok(APPLY.includes("006_indexes_and_constraints.sql"));
  assert.ok(EXPECTED_TABLES.includes("student_account_installations"));
  assert.ok(EXPECTED_TABLES.includes("ai_instructions"));
  assert.equal(escapeGithubAnnotation("50% done\r\nnext"), "50%25 done%0D%0Anext");

  const db = new PGlite({ extensions: { vector } });
  try {
    await db.exec("CREATE TABLE material_chunks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), content text NOT NULL DEFAULT '');");
    const pool = {
      async connect() {
        return {
          query: (sql, params) => (params?.length ? db.query(sql, params) : db.exec(sql).then((res) => res.at(-1) || { rows: [] })),
          release() {}
        };
      }
    };
    const first = await runMigrations({ pool, files: APPLY.slice(0, 6), expectedTables: ["app_users", "student_account_installations", "ai_settings", "ai_prompts", "ai_instructions", "ai_user_limits", "ai_usage", "user_presence", "ai_conversations", "ai_messages", "schema_migrations", "site_content", "site_content_versions", "site_images", "uploaded_files"] });
    assert.deepEqual(first.applied, ["000_original_tables.sql", "001_student_profiles.sql", "002_ai_studio.sql", "003_site_and_documents.sql", "004_ai_instructions.sql", "005_premium.sql"]);
    assert.deepEqual(first.missing, []);

    // Seed two stale duplicate pending assistant rows in one conversation before running 006.
    const conv = await db.query("INSERT INTO ai_conversations (firebase_uid, title, mode) VALUES ('u1', 't', 'chat') RETURNING id");
    const convId = conv.rows[0].id;
    await db.query("INSERT INTO ai_messages (conversation_id, role, content, status) VALUES ($1, 'assistant', '', 'pending'), ($1, 'assistant', '', 'pending')", [convId]);

    const second = await runMigrations({ pool, files: APPLY.slice(6, 7), expectedTables: ["ai_messages"] });
    assert.deepEqual(second.applied, ["006_indexes_and_constraints.sql"]);
    assert.equal(second.skipped.length, 0);

    const third = await runMigrations({ pool, files: APPLY.slice(7), expectedTables: EXPECTED_TABLES });
    assert.deepEqual(third.applied, ["007_examiner_hall.sql", "008_exam_upload_review.sql", "009_ai_reliability.sql", "010_library_search_indexes.sql", "011_synchronized_exam_schedule.sql", "012_synchronized_exam_host_start.sql", "013_persistent_exam_marking_jobs.sql", "014_learner_memory_and_wisdom.sql", "015_student_feedback.sql", "016_learning_intelligence.sql", "017_ai_authority_candidates.sql", "018_delete_exam_chats.sql", "019_sas_administration.sql", "020_seed_institutions.sql", "021_publications.sql", "022_seed_sample_publication.sql", "023_unpublish_sample_publication.sql", "024_student_profile_completion.sql", "025_publication_hashtags_source.sql", "026_unified_student_social_workspace.sql", "027_case_portal.sql", "028_student_profile_editing.sql", "029_social_administration_suite.sql", "029_storage_objects.sql", "030_zero_dummy_exams.sql", "031_purge_stale_exam_derived.sql", "032_exam_push_subscriptions.sql", "033_publications_r2_content.sql", "034_coach_tutor_community.sql", "035_cloud_student_accounts.sql"]);
    assert.deepEqual(third.missing, []);

    const pending = await db.query("SELECT id, status FROM ai_messages WHERE conversation_id = $1 ORDER BY id", [convId]);
    assert.equal(pending.rows.filter((r) => r.status === "pending").length, 1);
    assert.equal(pending.rows.filter((r) => r.status === "failed").length, 1);

    // The unique partial index now blocks a second concurrent pending assistant reply.
    await assert.rejects(
      () => db.query("INSERT INTO ai_messages (conversation_id, role, content, status) VALUES ($1, 'assistant', '', 'pending')", [convId]),
      (error) => error?.code === "23505"
    );

    const fourth = await runMigrations({ pool });
    assert.deepEqual(fourth.applied, []);
    assert.equal(fourth.skipped.length, APPLY.length);
  } finally {
    await db.close();
  }
});

test("recorded exam migrations repair missing base tables in dependency order", async () => {
  const db = new PGlite();
  const files = [
    "007_examiner_hall.sql", "008_exam_upload_review.sql",
    "011_synchronized_exam_schedule.sql", "012_synchronized_exam_host_start.sql",
    "013_persistent_exam_marking_jobs.sql"
  ];
  try {
    await db.exec(`
      CREATE TABLE ai_conversations (id uuid PRIMARY KEY, mode text, course_id uuid, firebase_uid text);
      CREATE TABLE ai_messages (id bigserial PRIMARY KEY, conversation_id uuid, role text, status text, content text, meta jsonb);
    `);
    for (const file of files) await db.exec(await readFile(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
    // Simulate records left behind by an incomplete manual Neon setup. The
    // runner must recreate base tables before applying dependent columns.
    await db.query("DROP TABLE exam_results");
    await db.query("DROP TABLE exam_uploads");
    await db.query("DROP TABLE exam_audit_log");
    await db.query(`INSERT INTO schema_migrations (name) VALUES
      ('011_synchronized_exam_schedule'), ('012_synchronized_exam_host_start')
      ON CONFLICT (name) DO NOTHING`);
    const pool = {
      async connect() {
        return {
          query: (sql, params = []) => params.length
            ? db.query(sql, params)
            : db.exec(sql).then(results => results.at(-1) || { rows: [] }),
          release() {}
        };
      }
    };
    const repaired = await runMigrations({ pool, files, expectedTables: [] });
    assert.deepEqual(repaired.applied, ["007_examiner_hall.sql", "008_exam_upload_review.sql", "012_synchronized_exam_host_start.sql", "013_persistent_exam_marking_jobs.sql"]);
    assert.deepEqual(repaired.repaired, repaired.applied);
    const columns = await db.query(`SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema='public' AND ((table_name='exam_results' AND column_name IN ('processing_started_at','job_state','submission_id'))
      OR (table_name='exam_uploads' AND column_name IN ('page_number','ocr_text','ocr_status')))`);
    assert.equal(columns.rows.length, 6);
    assert.equal((await db.query("SELECT to_regclass('public.exam_audit_log') AS table_name")).rows[0].table_name, "exam_audit_log");
    const second = await runMigrations({ pool, files, expectedTables: [] });
    assert.deepEqual(second.applied, []);
    assert.equal(second.skipped.length, files.length);

    // A dependent-only caller also gets the required base repair automatically.
    await db.query("DROP TABLE exam_results");
    const focused = await runMigrations({ pool, files: ["013_persistent_exam_marking_jobs.sql"], expectedTables: [] });
    assert.deepEqual(focused.applied, ["007_examiner_hall.sql", "013_persistent_exam_marking_jobs.sql"]);
    assert.deepEqual(focused.repaired, focused.applied);
    assert.equal((await db.query("SELECT to_regclass('public.exam_results') AS table_name")).rows[0].table_name, "exam_results");
  } finally {
    await db.close();
  }
});

test("recorded profile migrations repair a missing unified schema", async () => {
  const db = new PGlite({ extensions: { vector } });
  const pool = {
    async connect() {
      return {
        query: (sql, params = []) => params.length
          ? db.query(sql, params)
          : db.exec(sql).then(results => results.at(-1) || { rows: [] }),
        release() {}
      };
    }
  };
  try {
    await runMigrations({ pool, expectedTables: [] });
    await db.query(
      "INSERT INTO app_users (firebase_uid, email, full_name) VALUES ('u1', 'u1@example.com', 'Hillary')"
    );
    // Simulate the failure behind the dashboard's SCHEMA_NOT_READY banner:
    // schema_migrations still claims every migration ran, while the unified
    // profile schema itself is absent.
    await db.exec(`
      DROP SCHEMA fc_social CASCADE;
      DROP TABLE student_avatars;
      DROP TABLE student_account_installations;
      ALTER TABLE app_users DROP COLUMN preferred_name;
      ALTER TABLE app_users DROP COLUMN state_of_origin;
      ALTER TABLE app_users DROP COLUMN fire_counsel_student_id;
      ALTER TABLE app_users DROP COLUMN headline;
    `);

    const repairedRun = await runMigrations({ pool, expectedTables: [] });
    for (const file of [
      "001_student_profiles.sql", "019_sas_administration.sql", "024_student_profile_completion.sql",
      "026_unified_student_social_workspace.sql", "028_student_profile_editing.sql"
    ]) {
      assert.ok(repairedRun.repaired.includes(file), `${file} should be repaired`);
    }

    const user = await db.query(
      "SELECT preferred_name, state_of_origin, fire_counsel_student_id, headline, full_name FROM app_users WHERE firebase_uid = 'u1'"
    );
    assert.equal(user.rows[0].full_name, "Hillary", "repair must not lose the existing profile row");
    assert.equal(user.rows[0].preferred_name, null);
    await db.query("SELECT faculty, role_label, skills, achievements, privacy FROM fc_social.profiles");
    for (const relation of ["public.student_account_installations", "public.student_avatars", "fc_social.profiles"]) {
      const { rows } = await db.query("SELECT to_regclass($1) AS present", [relation]);
      assert.ok(rows[0].present, `${relation} should exist again`);
    }

    const second = await runMigrations({ pool, expectedTables: [] });
    assert.deepEqual(second.applied, [], "a repaired database needs no further migrations");
  } finally {
    await db.close();
  }
});

test("the server migrates itself on startup except on previews or when disabled", async () => {
  assert.equal(shouldAutoMigrate({ DATABASE_URL: "postgres://example.test/db" }), true);
  assert.equal(shouldAutoMigrate({ DATABASE_URL: "postgres://example.test/db", RENDER_GIT_BRANCH: "main" }), true);
  assert.equal(shouldAutoMigrate({ DATABASE_URL: "postgres://example.test/db", RENDER_GIT_BRANCH: "arena/preview" }), false);
  assert.equal(shouldAutoMigrate({ DATABASE_URL: "postgres://example.test/db", RENDER_GIT_BRANCH: "arena/preview", FIRE_COUNSEL_AUTO_MIGRATE: "true" }), true);
  assert.equal(shouldAutoMigrate({ DATABASE_URL: "postgres://example.test/db", FIRE_COUNSEL_AUTO_MIGRATE: "false" }), false);
  assert.equal(shouldAutoMigrate({}), false);

  const silent = { log() {}, warn() {}, error() {} };
  let calls = 0;
  const retried = await migrateOnStartup({
    env: { DATABASE_URL: "postgres://example.test/db" },
    poolProvider: () => ({}),
    migrate: async ({ pool }) => {
      calls += 1;
      assert.ok(pool);
      if (calls === 1) throw Object.assign(new Error("connection refused"), { code: "ECONNREFUSED" });
      return { applied: ["026_unified_student_social_workspace.sql"], repaired: [], missing: [] };
    },
    delays: [0],
    wait: async () => {},
    log: silent
  });
  assert.equal(calls, 2, "a cold database wake is retried instead of failing the boot");
  assert.equal(retried.skipped, false);
  assert.deepEqual(retried.applied, ["026_unified_student_social_workspace.sql"]);

  let failedCalls = 0;
  const failed = await migrateOnStartup({
    env: { DATABASE_URL: "postgres://example.test/db" },
    poolProvider: () => ({}),
    migrate: async () => { failedCalls += 1; throw new Error("still down"); },
    delays: [0],
    wait: async () => {},
    log: silent
  });
  assert.equal(failedCalls, 2);
  assert.equal(failed.failed, true, "the API still starts if migrations cannot complete");

  let skippedCalls = 0;
  const skipped = await migrateOnStartup({
    env: {},
    migrate: async () => { skippedCalls += 1; },
    delays: [0],
    wait: async () => {},
    log: silent
  });
  assert.equal(skippedCalls, 0);
  assert.equal(skipped.skipped, true);
});

test("Render migrates before main starts but preview deploys keep the database unchanged", async () => {
  const blueprint = await readFile(new URL("../../render.yaml", import.meta.url), "utf8");
  assert.match(blueprint, /set -e/);
  assert.match(blueprint, /\$RENDER_GIT_BRANCH" = "main"/);
  assert.match(blueprint, /npm --prefix backend run db:migrate/);
  assert.match(blueprint, /npm --prefix backend start/);
});

test("validateAttachments enforces magic bytes and rejects huge/malformed base64 without stack overflow", () => {
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]).toString("base64");
  assert.throws(
    () => validateAttachments([{ name: "spoof.jpg", mimeType: "image/jpeg", data: pngBytes }]),
    { code: "UNSUPPORTED_FILE" }
  );
  assert.throws(
    () => validateAttachments([{ name: "fake.pdf", mimeType: "application/pdf", data: Buffer.from("not a pdf").toString("base64") }]),
    { code: "UNSUPPORTED_FILE" }
  );
  assert.throws(
    () => validateAttachments([{ name: "bin.txt", mimeType: "text/plain", data: Buffer.from([0x41, 0x00, 0x42]).toString("base64") }]),
    { code: "UNSUPPORTED_FILE" }
  );
  assert.throws(
    () => validateAttachments([{ name: "huge.jpg", mimeType: "image/jpeg", data: "A".repeat(14_000_000) }]),
    { code: "FILE_TOO_LARGE" }
  );
  assert.throws(
    () => validateAttachments([{ name: "bad.txt", mimeType: "text/plain", data: "abc" }]),
    { code: "VALIDATION_ERROR" }
  );
});

test("website static server enforces strict CSP and hides manifest and example config", async (t) => {
  const server = createApp({ env: { SERVE_WEBSITE: "true" } }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  const home = await fetch(`${base}/`);
  assert.equal(home.status, 200);
  const csp = home.headers.get("content-security-policy") || "";
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src-attr 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'self'/);

  assert.equal((await fetch(`${base}/public-files.json`)).status, 404);
  assert.equal((await fetch(`${base}/firebase/firebase-config.example.mjs`)).status, 404);
});

test("createShutdownHandler runs server close and pool drain once", async () => {
  let closes = 0;
  let dbCloses = 0;
  const exits = [];
  const fakeServer = { close(cb) { closes += 1; setImmediate(() => cb(null)); } };
  const shutdown = createShutdownHandler(fakeServer, {
    closeDb: async () => { dbCloses += 1; },
    exit: (code) => exits.push(code),
    timeoutMs: 5_000
  });
  shutdown("SIGTERM", 0);
  shutdown("SIGINT", 0);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(closes, 1);
  assert.equal(dbCloses, 1);
  assert.deepEqual(exits, [0]);
});

test("planPaperBatches strips Nigerian university/NLS rubric headers while keeping real questions", () => {
  const source = [
    "COUNCIL OF LEGAL EDUCATION",
    "NIGERIAN LAW SCHOOL",
    "BAR PART II FINAL EXAMINATIONS",
    "HARMATTAN SEMESTER 2024/2025",
    "PUL 301 - CONSTITUTIONAL LAW",
    "ANSWER FOUR QUESTIONS IN ALL. TIME ALLOWED: 3 HOURS.",
    "--------------------------------------------------",
    "1. Discuss the doctrine of separation of powers under the 1999 Constitution. (20 marks)",
    "2. Advise Chief Okafor on locus standi in public interest litigation. (20 marks)"
  ].join("\n");
  const plan = planPaperBatches(source);
  assert.ok(plan.batches.length >= 1);
  const units = plan.batches.flatMap((b) => b.units);
  assert.deepEqual(units.map((u) => u.number), ["1", "2"]);
  assert.match(units[0].prefix, /COUNCIL OF LEGAL EDUCATION/);
  assert.doesNotMatch(units[0].body, /COUNCIL OF LEGAL EDUCATION|NIGERIAN LAW SCHOOL/);
  assert.equal(validatePaperReply({
    text: JSON.stringify({
      instructions: units[0].prefix.trim(),
      questions: [
        { question_number: "1", question_text: "Discuss the doctrine of separation of powers under the 1999 Constitution. (20 marks)", marks: 20 },
        { question_number: "2", question_text: "Advise Chief Okafor on locus standi in public interest litigation. (20 marks)", marks: 20 }
      ]
    })
  }, plan.batches[0]), true, "expanded NLS/CLE/Harmattan rubric headers pass validatePaperReply without flagging missing text");
});

test("siteContent GET /media rejects extension/MIME mismatches and DELETE /images/:id removes uploads", async (t) => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const rows = new Map([[id, { id, mime_type: "image/png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }]]);
  const pool = {
    async query(sql, values = []) {
      if (sql.startsWith("DELETE FROM site_images WHERE id = $1")) {
        const existed = rows.delete(values[0]);
        return { rows: existed ? [{ id: values[0] }] : [], rowCount: existed ? 1 : 0 };
      }
      if (sql.includes("SELECT mime_type, data FROM site_images WHERE id = $1")) {
        const row = rows.get(values[0]);
        return { rows: row ? [row] : [] };
      }
      return { rows: [] };
    }
  };
  const app = express();
  const pub = createPublicSiteHandlers({ poolProvider: () => pool, configured: () => true });
  app.get("/media/:file", pub.media);
  app.use("/api/v1/admin/site", createAdminSiteRouter({
    poolProvider: () => pool,
    configured: () => true,
    verifyToken: (req, _res, next) => { req.user = { uid: "a1", email: "a@example.invalid", admin: true }; next(); }
  }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;

  assert.equal((await fetch(`${base}/media/${id}.jpg`)).status, 404, "mismatched extension rejected");
  assert.equal((await fetch(`${base}/media/${id}.png`)).status, 200, "matching extension served");
  assert.equal((await fetch(`${base}/api/v1/admin/site/images/not-a-uuid`, { method: "DELETE" })).status, 404);
  assert.equal((await fetch(`${base}/api/v1/admin/site/images/${id}`, { method: "DELETE" })).status, 204);
  assert.equal((await fetch(`${base}/api/v1/admin/site/images/${id}`, { method: "DELETE" })).status, 404);
});
