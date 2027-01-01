// Admin Studio → Cases → “Load landmark set (drafts)”.
//
// The bundled landmark cases arrive in the panel as drafts, complete enough to
// review, and stay invisible to the public until an administrator publishes
// one. Publishing is a plain PUT of the saved record with portal_status set, so
// this file also proves the review-then-publish path end to end.
// Runs on PGlite (in-process PostgreSQL) — no Neon, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createCasesRouter, createAdminCasesRouter } from "../src/routes/cases.js";
import {
  bundledStarterCases, importStarterCases, shouldImportStarterCases, importStarterCasesOnStartup
} from "../src/services/cases/starterImport.js";

const migration = readFileSync(new URL("../migrations/027_case_portal.sql", import.meta.url), "utf8");
const seedFile = JSON.parse(readFileSync(new URL("../data/case-seed.json", import.meta.url), "utf8"));
const ENV = { PUBLIC_BASE_URL: "https://example.test" };

const BASE_LEGAL_CASES = `
  CREATE TABLE legal_cases (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    case_name varchar(500) NOT NULL,
    citation text,
    court varchar(255),
    jurisdiction varchar(150) DEFAULT 'Nigeria',
    year integer,
    subject_area varchar(150),
    material_facts text,
    legal_issues text,
    decision text,
    ratio_decidendi text,
    obiter_dicta text,
    full_judgment_url text,
    source_material_id uuid,
    verification_status varchar(30) DEFAULT 'unverified',
    verified_by uuid,
    verified_at timestamptz,
    created_at timestamptz DEFAULT NOW(),
    updated_at timestamptz DEFAULT NOW()
  );`;

let db;
let pool;
let server;
let base;

const verify = (req, res, next) => {
  const token = req.get("Authorization")?.replace("Bearer ", "");
  if (token === "admin") {
    req.user = { uid: "admin-1", email: "admin@example.invalid", admin: true };
    return next();
  }
  return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });
};

const admin = (path, options = {}) => fetch(`${base}${path}`, {
  ...options,
  headers: { Authorization: "Bearer admin", "Content-Type": "application/json", ...(options.headers || {}) }
});
const publicCases = (path = "") => fetch(`${base}/api/v1/public/cases${path}`);

before(async () => {
  db = new PGlite();
  await db.exec(BASE_LEGAL_CASES);
  await db.exec(migration);
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  async function query(text, values = []) { return db.query(text, values); }
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };

  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api/v1/public/cases", createCasesRouter({ poolProvider: () => pool, configured: () => true, env: ENV }));
  app.use("/api/v1/admin/cases", createAdminCasesRouter({
    poolProvider: () => pool, verifyToken: verify, requestGate: (_req, _res, next) => next(),
    configured: () => true, env: ENV
  }));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db?.close();
});

test("the landmark import needs an administrator", async () => {
  const response = await fetch(`${base}/api/v1/admin/cases/import-starter`, { method: "POST" });
  assert.equal(response.status, 401);
  const counted = await db.query("SELECT COUNT(*)::int AS total FROM legal_cases");
  assert.equal(counted.rows[0].total, 0, "nothing is written without an administrator");
});

test("the import loads drafts, never published cases", async () => {
  const response = await admin("/api/v1/admin/cases/import-starter", { method: "POST" });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.total, seedFile.cases.length);
  assert.equal(data.inserted, seedFile.cases.length);
  assert.equal(data.skipped, 0);

  const rows = await db.query("SELECT portal_status, published_at, slug, summary, ratio_decidendi FROM legal_cases");
  assert.equal(rows.rows.length, seedFile.cases.length);
  for (const row of rows.rows) {
    assert.equal(row.portal_status, "draft");
    assert.equal(row.published_at, null, "a draft has no publication date");
    assert.ok(row.slug, "every draft already has its public address");
    assert.ok(row.summary && row.ratio_decidendi, "every draft carries its written sections");
  }

  const listed = await publicCases();
  const body = await listed.json();
  assert.equal(body.data.total ?? body.data.cases.length, 0, "no draft is visible to readers");
});

test("every imported draft is complete enough to review", async () => {
  const { rows } = await db.query("SELECT * FROM legal_cases ORDER BY case_name");
  for (const row of rows) {
    for (const field of ["case_name", "citation", "court", "year", "subject_area", "summary", "material_facts", "legal_issues", "decision", "ratio_decidendi", "bench", "seo_title", "meta_description"]) {
      assert.ok(row[field], `${row.case_name} has ${field}`);
    }
    assert.ok(row.topics.length, `${row.case_name} has topics`);
    assert.ok(row.keywords.length, `${row.case_name} has keywords`);
    assert.equal(row.indexable, true);
  }
});

test("importing twice adds nothing and duplicates nothing", async () => {
  const before = await db.query("SELECT COUNT(*)::int AS total FROM legal_cases");
  const response = await admin("/api/v1/admin/cases/import-starter", { method: "POST" });
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.inserted, 0);
  assert.equal(data.skipped, seedFile.cases.length);
  const after = await db.query("SELECT COUNT(*)::int AS total FROM legal_cases");
  assert.equal(after.rows[0].total, before.rows[0].total);
});

test("the drafts are findable in the panel's draft filter", async () => {
  const response = await admin(`/api/v1/admin/cases?status=draft`);
  const { data } = await response.json();
  assert.equal(data.cases.length, seedFile.cases.length);
  const published = await admin(`/api/v1/admin/cases?status=published`);
  assert.equal((await published.json()).data.cases.length, 0);
});

test("publishing a reviewed draft moves it to the public portal", async () => {
  const list = await admin(`/api/v1/admin/cases?q=${encodeURIComponent(seedFile.cases[0].case_name)}`);
  const target = (await list.json()).data.cases.find((row) => row.case_name === seedFile.cases[0].case_name);
  assert.ok(target, "the case is in the list");

  const record = (await (await admin(`/api/v1/admin/cases/${target.id}`)).json()).data;
  const published = await admin(`/api/v1/admin/cases/${target.id}`, {
    method: "PUT",
    body: JSON.stringify({ ...record, portal_status: "published" })
  });
  assert.equal(published.status, 200);
  const saved = (await published.json()).data;
  assert.equal(saved.portal_status, "published");
  assert.ok(saved.published_at, "publishing stamps the publication date");

  const row = await db.query("SELECT slug FROM legal_cases WHERE id = $1", [target.id]);
  assert.equal(row.rows[0].slug, saved.slug);

  const page = await fetch(`${base}/api/v1/public/cases`);
  const body = await page.json();
  assert.equal(body.data.total ?? body.data.cases.length, 1, "only the published case is public");
  assert.equal(body.data.cases[0].slug, saved.slug);
  assert.match(saved.slug, /^[a-z0-9-]+$/);
});

// -------------------------------------------------- optional boot-time import
test("the bundled set is read once and keeps every case", () => {
  const first = bundledStarterCases();
  assert.equal(first.length, seedFile.cases.length);
  assert.equal(bundledStarterCases(), first, "the file is read once");
  for (const record of first) {
    assert.ok(record.case_name && record.citation, `${record.case_name} is identifiable`);
  }
});

test("the boot import stays off unless it is asked for", async () => {
  assert.equal(shouldImportStarterCases({ DATABASE_URL: "postgres://neon" }), false);
  assert.equal(shouldImportStarterCases({ DATABASE_URL: "postgres://neon", FIRE_COUNSEL_IMPORT_STARTER_CASES: "false" }), false);
  assert.equal(shouldImportStarterCases({ FIRE_COUNSEL_IMPORT_STARTER_CASES: "true" }), false, "a database is still required");
  assert.equal(shouldImportStarterCases({ DATABASE_URL: "postgres://neon", FIRE_COUNSEL_IMPORT_STARTER_CASES: "true" }), true);

  let called = 0;
  const result = await importStarterCasesOnStartup({
    env: { DATABASE_URL: "postgres://neon" },
    importCases: async () => { called += 1; return { inserted: 1, skipped: 0 }; },
    poolProvider: () => pool,
    log: { log() {}, warn() {} }
  });
  assert.deepEqual(result, { skipped: true });
  assert.equal(called, 0, "nothing touches the database when the flag is off");
});

test("the boot import only ever adds drafts and never stops the server", async () => {
  const seen = [];
  await importStarterCasesOnStartup({
    env: { DATABASE_URL: "postgres://neon", FIRE_COUNSEL_IMPORT_STARTER_CASES: "on" },
    importCases: async (options) => { seen.push(options); return { inserted: 3, skipped: 2 }; },
    poolProvider: () => pool,
    log: { log() {}, warn() {} }
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].poolProvider(), pool);

  const failed = await importStarterCasesOnStartup({
    env: { DATABASE_URL: "postgres://neon", FIRE_COUNSEL_IMPORT_STARTER_CASES: "on" },
    importCases: async () => { throw new Error("Neon is asleep"); },
    poolProvider: () => pool,
    log: { log() {}, warn() {} }
  });
  assert.equal(failed.failed, true, "a database hiccup does not block the boot");
});
