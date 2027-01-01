// The Case Portal seeder: the starter set lands as published cases with stable
// addresses, a second run changes nothing, --update refreshes in place, and
// --dry-run writes nothing. Runs on PGlite (in-process PostgreSQL).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { prepareSeedCase, readSeedCases, seedPublishedCases } from "../src/services/cases/seed.js";

const seedPayload = JSON.parse(readFileSync(new URL("../data/case-seed.json", import.meta.url), "utf8"));
const migration = readFileSync(new URL("../migrations/027_case_portal.sql", import.meta.url), "utf8");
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

async function freshDatabase() {
  const db = new PGlite();
  await db.exec(BASE_LEGAL_CASES);
  await db.exec(migration);
  return { db, pool: { async query(text, values) { return db.query(text, values); } } };
}

test("the starter set seeds as published cases with one address each", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const cases = readSeedCases(seedPayload);
    assert.ok(cases.length >= 25, "the starter set is substantial");

    const report = await seedPublishedCases({ pool, cases });
    assert.equal(report.inserted.length, cases.length);
    assert.equal(report.updated.length, 0);
    assert.equal(report.skipped.length, 0);

    const { rows } = await db.query(
      "SELECT slug, portal_status, verification_status, summary, ratio_decidendi, published_at FROM legal_cases ORDER BY slug"
    );
    assert.equal(rows.length, cases.length);
    for (const row of rows) {
      assert.equal(row.portal_status, "published", `${row.slug} is published`);
      assert.equal(row.verification_status, "unverified", `${row.slug} waits for an administrator to verify it`);
      assert.ok(String(row.summary || "").length > 20, `${row.slug} has a headnote`);
      assert.ok(String(row.ratio_decidendi || "").length > 20, `${row.slug} has a ratio`);
      assert.ok(row.published_at, `${row.slug} has a publishing date`);
      assert.match(row.slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${row.slug} is a clean /cases/<slug> address`);
    }
    assert.equal(new Set(rows.map((row) => row.slug)).size, rows.length, "no two cases share an address");
    assert.ok(rows.some((row) => row.slug === "donoghue-v-stevenson-1932"), "the conventional address is derived from name + year");
  } finally {
    await db.close();
  }
});

test("seeding twice changes nothing and never duplicates a case", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const cases = readSeedCases(seedPayload);
    await seedPublishedCases({ pool, cases });
    const second = await seedPublishedCases({ pool, cases });
    assert.equal(second.inserted.length, 0);
    assert.equal(second.updated.length, 0);
    assert.equal(second.skipped.length, cases.length);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM legal_cases");
    assert.equal(rows[0].n, cases.length);
  } finally {
    await db.close();
  }
});

test("a hand-made record with the same name and year is not duplicated", async () => {
  const { db, pool } = await freshDatabase();
  try {
    await db.query(
      "INSERT INTO legal_cases (case_name, citation, year, summary) VALUES ('Donoghue v Stevenson', '[1932] AC 562', 1932, 'Typed in by the administrator.')"
    );
    const report = await seedPublishedCases({ pool, cases: readSeedCases(seedPayload) });
    const { rows } = await db.query("SELECT count(*)::int AS n FROM legal_cases WHERE lower(case_name) = 'donoghue v stevenson'");
    assert.equal(rows[0].n, 1, "the existing record is kept, not duplicated");
    assert.ok(report.skipped.some((entry) => entry.slug.startsWith("donoghue")), "it is reported as skipped");
  } finally {
    await db.close();
  }
});

test("--update refreshes an existing case in place", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const cases = readSeedCases(seedPayload);
    await seedPublishedCases({ pool, cases });
    const target = prepareSeedCase(cases[0]);
    const refresh = await seedPublishedCases({
      pool,
      cases: [{ ...cases[0], summary: "A refreshed headnote written by the administrator." }],
      update: true
    });
    assert.deepEqual(refresh.updated, [target.slug]);
    const { rows } = await db.query("SELECT summary, published_at FROM legal_cases WHERE slug = $1", [target.slug]);
    assert.equal(rows[0].summary, "A refreshed headnote written by the administrator.");
    assert.ok(rows[0].published_at, "publishing date is preserved");
  } finally {
    await db.close();
  }
});

test("--dry-run and --draft report the plan without publishing", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const plan = await seedPublishedCases({ pool, cases: readSeedCases(seedPayload), dryRun: true });
    assert.equal(plan.inserted.length, readSeedCases(seedPayload).length);
    const empty = await db.query("SELECT count(*)::int AS n FROM legal_cases");
    assert.equal(empty.rows[0].n, 0, "a dry run writes nothing");

    await seedPublishedCases({ pool, cases: readSeedCases(seedPayload), status: "draft" });
    const drafts = await db.query("SELECT count(*)::int AS n FROM legal_cases WHERE portal_status = 'draft' AND published_at IS NULL");
    assert.equal(drafts.rows[0].n, readSeedCases(seedPayload).length, "imported drafts are not public yet");
  } finally {
    await db.close();
  }
});
