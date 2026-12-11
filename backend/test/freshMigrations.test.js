// A fresh database (no library tables yet) must run every migration that the
// runner applies. Migration 003 used to fail here with material_chunks missing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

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
  const db = new PGlite();
  const files = readdirSync(DIR).filter(name => /^\d{3}_.*\.sql$/.test(name)).sort();
  for (const file of files) {
    if (file.startsWith("001_")) continue; // 001 is applied separately; see migrate.js
    await db.exec(readFileSync(`${DIR}${file}`, "utf8"));
  }
  assert.ok(files.length >= 10);
});
