// A fresh database (no library tables yet) must run every migration that the
// runner applies. Migration 003 used to fail here with material_chunks missing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";

import { ADMIN_DATABASE_CATALOG } from "../src/config/databaseCatalog.js";

const DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

test("migration 003 runs on a database without the library tables", async () => {
  const db = new PGlite();
  await db.exec(readFileSync(`${DIR}002_ai_studio.sql`, "utf8")); // creates schema_migrations, as on a real install
  await db.exec(readFileSync(`${DIR}003_site_and_documents.sql`, "utf8"));
  const { rows } = await db.query("SELECT to_regclass('public.material_chunks') IS NULL AS missing");
  assert.equal(rows[0].missing, true, "the library table is still absent; nothing was invented");
});

test("migration 003 still creates the index when material_chunks exists", async () => {
  const db = new PGlite();
  await db.exec(readFileSync(`${DIR}002_ai_studio.sql`, "utf8"));
  await db.exec("CREATE TABLE material_chunks (id serial primary key, content text);");
  await db.exec(readFileSync(`${DIR}003_site_and_documents.sql`, "utf8"));
  const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'material_chunks_fts'");
  assert.equal(rows[0].n, 1);
});

test("every migration in the directory runs in order on a fresh database", async () => {
  const db = new PGlite({ extensions: { vector } });
  const files = readdirSync(DIR).filter(name => /^\d{3}_.*\.sql$/.test(name)).sort();
  for (const file of files) {
    await db.exec(readFileSync(`${DIR}${file}`, "utf8"));
  }
  assert.ok(files.length >= 26);
  const installTable = await db.query("SELECT to_regclass('public.student_account_installations') IS NOT NULL AS present");
  assert.equal(installTable.rows[0].present, true, "001_student_profiles.sql creates student_account_installations on a fresh database");

  // The administrator's content editor reads these columns by name.
  for (const { table, fields, orderBy } of Object.values(ADMIN_DATABASE_CATALOG)) {
    const columns = fields.filter(field => !field.virtual).map(field => field.name);
    await db.query(`SELECT id, ${columns.join(", ")} FROM ${table} ORDER BY ${orderBy}`);
  }
});

test("migration 000 leaves tables that already exist, and their rows, as they are", async () => {
  const db = new PGlite({ extensions: { vector } });
  await db.exec("CREATE TABLE universities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text); INSERT INTO universities (name) VALUES ('UNN');");
  await db.exec(readFileSync(`${DIR}000_original_tables.sql`, "utf8"));
  await db.exec(readFileSync(`${DIR}000_original_tables.sql`, "utf8"));
  const { rows, fields } = await db.query("SELECT * FROM universities");
  assert.deepEqual([rows.map(row => row.name), fields.map(field => field.name)], [["UNN"], ["id", "name"]]);
  await db.exec("INSERT INTO faculties (university_id, name) SELECT id, 'Law' FROM universities");
});
