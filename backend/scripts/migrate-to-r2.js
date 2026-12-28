#!/usr/bin/env node
// Resumable, idempotent, batch-based migration script from Neon PostgreSQL bytea
// tables into Cloudflare R2, recording verified metadata in storage_objects.
//
// Legacy bytea rows are NEVER deleted by this script so rollback remains safe.
//
// Usage:
//   node backend/scripts/migrate-to-r2.js --dry-run
//   node backend/scripts/migrate-to-r2.js --source=site_images --batch-size=25
//   node backend/scripts/migrate-to-r2.js --source=all --batch-size=25

import "dotenv/config";
import crypto from "node:crypto";
import { getPool } from "../src/config/database.js";
import { createStorageService, buildObjectKey, computeSha256, sanitizeOriginalFilename } from "../src/services/storage/index.js";

const SOURCES = {
  site_images: {
    table: "site_images",
    category: "article_cover",
    visibility: "public",
    query: (limit) => `
      SELECT id::text AS id, file_name AS filename, mime_type, size_bytes, data, uploaded_by AS owner_user_id
        FROM site_images s
       WHERE data IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM storage_objects o
            WHERE o.legacy_provider = 'neon'
              AND o.legacy_table = 'site_images'
              AND o.legacy_record_id = s.id::text
              AND o.upload_status = 'verified'
         )
       ORDER BY id ASC
       LIMIT ${limit}`
  },
  uploaded_files: {
    table: "uploaded_files",
    category: "library_textbook",
    visibility: "private",
    query: (limit) => `
      SELECT id::text AS id, COALESCE(file_name, 'document') AS filename, COALESCE(mime_type, 'application/pdf') AS mime_type, size_bytes, data, NULL::text AS owner_user_id
        FROM uploaded_files u
       WHERE data IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM storage_objects o
            WHERE o.legacy_provider = 'neon'
              AND o.legacy_table = 'uploaded_files'
              AND o.legacy_record_id = u.id::text
              AND o.upload_status = 'verified'
         )
       ORDER BY id ASC
       LIMIT ${limit}`
  },
  exam_uploads: {
    table: "exam_uploads",
    category: "exam_submission",
    visibility: "private",
    query: (limit) => `
      SELECT id::text AS id, COALESCE(file_name, 'exam-upload') AS filename, COALESCE(mime_type, 'application/pdf') AS mime_type, size_bytes, data, NULL::text AS owner_user_id
        FROM exam_uploads e
       WHERE data IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM storage_objects o
            WHERE o.legacy_provider = 'neon'
              AND o.legacy_table = 'exam_uploads'
              AND o.legacy_record_id = e.id::text
              AND o.upload_status = 'verified'
         )
       ORDER BY id ASC
       LIMIT ${limit}`
  },
  chat_files: {
    table: "student_workspace.reading_group_chat_files",
    category: "messaging_document",
    visibility: "private",
    query: (limit) => `
      SELECT id::text AS id, filename, mime_type, size_bytes, file_data AS data, uploaded_by AS owner_user_id
        FROM student_workspace.reading_group_chat_files c
       WHERE file_data IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM storage_objects o
            WHERE o.legacy_provider = 'neon'
              AND o.legacy_table = 'student_workspace.reading_group_chat_files'
              AND o.legacy_record_id = c.id::text
              AND o.upload_status = 'verified'
         )
       ORDER BY created_at ASC
       LIMIT ${limit}`
  },
  case_portal_files: {
    table: "case_portal_files",
    category: "library_case",
    visibility: "public",
    query: (limit) => `
      SELECT id::text AS id, file_name AS filename, mime_type, size_bytes, data, created_by AS owner_user_id
        FROM case_portal_files c
       WHERE data IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM storage_objects o
            WHERE o.legacy_provider = 'neon'
              AND o.legacy_table = 'case_portal_files'
              AND o.legacy_record_id = c.id::text
              AND o.upload_status = 'verified'
         )
       ORDER BY id ASC
       LIMIT ${limit}`
  }
};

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
  const selected = args.source === "all" ? Object.keys(SOURCES) : [args.source];
  for (const name of selected) {
    if (!SOURCES[name]) throw new Error(`Unknown source "${name}". Choose one of: all, ${Object.keys(SOURCES).join(", ")}`);
  }

  const storage = createStorageService(process.env);
  if (!args.dryRun && !storage.isConfigured()) {
    throw new Error("R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.");
  }

  const pool = getPool();
  const summary = {
    dryRun: args.dryRun,
    discovered: 0,
    migrated: 0,
    failed: 0,
    totalBytes: 0,
    errors: []
  };

  for (const name of selected) {
    const spec = SOURCES[name];
    const check = await pool.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [spec.table]);
    if (!check.rows[0]?.exists) {
      console.log(`[skip] Table ${spec.table} does not exist yet.`);
      continue;
    }

    const { rows } = await pool.query(spec.query(args.batchSize));
    summary.discovered += rows.length;
    console.log(`[source:${name}] Found ${rows.length} pending record(s) (batch limit ${args.batchSize}).`);

    for (const row of rows) {
      const buffer = Buffer.from(row.data);
      const checksum = computeSha256(buffer);
      const objectId = crypto.randomUUID();
      const objectKey = buildObjectKey(spec.category, row.mime_type, objectId);
      const safeName = sanitizeOriginalFilename(row.filename);

      if (args.dryRun) {
        console.log(`  [dry-run] ${spec.table}#${row.id} -> ${objectKey} (${buffer.length} bytes)`);
        summary.totalBytes += buffer.length;
        continue;
      }

      try {
        await storage.putObject({ objectKey, body: buffer, mimeType: row.mime_type });
        const head = await storage.headObject(objectKey);
        if (!head || head.sizeBytes !== buffer.length) {
          throw new Error(`Size verification failed (expected ${buffer.length}, got ${head?.sizeBytes ?? "missing"})`);
        }

        await pool.query(
          `INSERT INTO storage_objects (
            id, object_key, bucket_name, owner_user_id, original_filename,
            mime_type, size_bytes, checksum_sha256, storage_category, visibility,
            upload_status, legacy_provider, legacy_table, legacy_record_id, migrated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'verified', 'neon', $11, $12, now())
          ON CONFLICT (legacy_provider, legacy_table, legacy_record_id)
          WHERE legacy_provider IS NOT NULL AND legacy_table IS NOT NULL AND legacy_record_id IS NOT NULL
          DO UPDATE SET
            object_key = EXCLUDED.object_key,
            size_bytes = EXCLUDED.size_bytes,
            checksum_sha256 = EXCLUDED.checksum_sha256,
            upload_status = 'verified',
            migrated_at = now(),
            updated_at = now()`,
          [
            objectId,
            objectKey,
            storage.config.bucketName,
            row.owner_user_id || null,
            safeName,
            row.mime_type,
            buffer.length,
            checksum,
            spec.category,
            spec.visibility,
            spec.table,
            row.id
          ]
        );

        summary.migrated += 1;
        summary.totalBytes += buffer.length;
        console.log(`  [ok] ${spec.table}#${row.id} -> ${objectKey} (${buffer.length} bytes)`);
      } catch (error) {
        summary.failed += 1;
        summary.errors.push({ source: name, id: row.id, error: error.message });
        console.error(`  [fail] ${spec.table}#${row.id}: ${error.message}`);
      }
    }
  }

  console.log("\nMigration Summary:", JSON.stringify(summary, null, 2));
  await pool.end?.();
}

run().catch((error) => {
  console.error("Migration script failed:", error.message);
  process.exit(1);
});
