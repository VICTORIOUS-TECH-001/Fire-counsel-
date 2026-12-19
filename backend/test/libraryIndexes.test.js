// Migration 010: the rewritten case search returns the same results, and the
// planner can use the new GIN indexes. Runs on PGlite (in-process PostgreSQL).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";

const MIGRATION = readFileSync(fileURLToPath(new URL("../migrations/010_library_search_indexes.sql", import.meta.url)), "utf8");

async function seeded() {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE legal_cases (id serial primary key, case_name text, citation text, material_facts text, legal_issues text, decision text, ratio_decidendi text, obiter_dicta text, verification_status text);
    CREATE TABLE past_questions (id serial primary key, question_text text);
    CREATE TABLE materials (id serial primary key, title text);
    INSERT INTO legal_cases (case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta, verification_status)
      SELECT 'Case ' || g, 'Cit ' || g, 'facts about offer and acceptance ' || g, 'consideration', 'decided', 'ratio number ' || g, 'obiter', 'verified' FROM generate_series(1, 200) g;
    INSERT INTO past_questions (question_text) SELECT 'Discuss the rule of law ' || g FROM generate_series(1, 50) g;
    INSERT INTO materials (title) SELECT 'Constitution extract ' || g FROM generate_series(1, 20) g;
  `);
  return db;
}

test("migration 010 runs on an empty database and skips indexes it cannot create", async () => {
  const db = new PGlite();
  await db.exec(MIGRATION);
  await db.exec(MIGRATION);
  const { rows } = await db.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fc_case_search_doc_full'");
  assert.equal(rows[0].n, 1);
});

test("the immutable wrapper returns exactly the tsvector the old expression computed", async () => {
  const db = await seeded();
  await db.exec(MIGRATION);
  const { rows } = await db.query(`SELECT count(*)::int AS mismatches FROM legal_cases
    WHERE fc_case_search_doc_full(case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta)
          IS DISTINCT FROM to_tsvector('english', concat_ws(' ', case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta))`);
  assert.equal(rows[0].mismatches, 0);
});

test("the rewritten query matches the same cases as the original", async () => {
  const db = await seeded();
  await db.exec(MIGRATION);
  const original = await db.query(`SELECT count(*)::int AS n FROM legal_cases WHERE to_tsvector('english', concat_ws(' ', case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta)) @@ websearch_to_tsquery('english', 'offer acceptance')`);
  const rewritten = await db.query(`SELECT count(*)::int AS n FROM legal_cases WHERE fc_case_search_doc_full(case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta) @@ websearch_to_tsquery('english', 'offer acceptance')`);
  assert.equal(rewritten.rows[0].n, original.rows[0].n);
  assert.equal(rewritten.rows[0].n, 200);
});

test("the planner uses the new GIN indexes when sequential scans are disabled", async () => {
  const db = await seeded();
  await db.exec(MIGRATION);
  await db.exec("SET enable_seqscan = off");
  const plan = await db.query(`EXPLAIN SELECT id FROM legal_cases WHERE fc_case_search_doc_full(case_name, citation, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta) @@ websearch_to_tsquery('english', 'offer acceptance')`);
  assert.match(plan.rows.map(row => row["QUERY PLAN"]).join("\n"), /legal_cases_search_full/);
});
