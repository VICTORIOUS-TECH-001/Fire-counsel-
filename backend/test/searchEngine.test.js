// The FIRE COUNSEL Ai search engine: filters, ranking, snippets, access rules and
// safe handling of hostile queries. Runs on PGlite (in-process PostgreSQL).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { createSearchRouter } from "../src/routes/search.js";
import {
  SearchError, fuseResults, makeSnippet, parseSearchFilters, searchAll, snippetTerms, suggest
} from "../src/services/search/engine.js";

const MIGRATION_002 = readFileSync(new URL("../migrations/002_ai_studio.sql", import.meta.url), "utf8");
const MIGRATION_010 = readFileSync(new URL("../migrations/010_library_search_indexes.sql", import.meta.url), "utf8");
const MIGRATION_014 = readFileSync(new URL("../migrations/014_learner_memory_and_wisdom.sql", import.meta.url), "utf8");

const COURSE = "11111111-1111-4111-8111-111111111111";
const UNIVERSITY = "22222222-2222-4222-8222-222222222222";
const ACCOUNT = "33333333-3333-4333-8333-333333333333";
const MATERIAL = "44444444-4444-4444-8444-444444444444";

async function seeded() {
  const db = new PGlite();
  await db.exec(MIGRATION_002);
  await db.exec(MIGRATION_010);
  await db.exec(MIGRATION_014);
  await db.exec(`
    CREATE TABLE universities (id uuid PRIMARY KEY, name text, short_name text, is_active boolean DEFAULT true);
    CREATE TABLE courses (id uuid PRIMARY KEY, university_id uuid, course_code text, title text, is_published boolean DEFAULT true);
    CREATE TABLE app_users (id uuid PRIMARY KEY, firebase_uid text UNIQUE, full_name text, account_status text DEFAULT 'active');
    CREATE TABLE institution_memberships (id serial primary key, user_id uuid, university_id uuid, membership_status text);
    CREATE TABLE course_enrollments (id serial primary key, user_id uuid, course_id uuid, enrollment_status text);
    CREATE TABLE materials (id uuid PRIMARY KEY, title text, course_id uuid, university_id uuid, material_type text,
      approval_status text, publication_status text, access_scope text, source_category text, uploaded_by uuid);
    CREATE TABLE material_versions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), material_id uuid, version_number int);
    CREATE TABLE material_chunks (id serial primary key, material_id uuid, version_id uuid, chunk_number int, page_number int,
      section_heading text, content text);
    CREATE TABLE legal_cases (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_name text, citation text, court text,
      jurisdiction text, year int, material_facts text, legal_issues text, decision text, ratio_decidendi text,
      obiter_dicta text, verification_status text, source_material_id uuid);
    CREATE TABLE statutes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text, short_title text, jurisdiction text,
      year int, source_url text, verification_status text, source_material_id uuid);
    CREATE TABLE statute_sections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), statute_id uuid, section_number text,
      heading text, full_text text, legal_effect text, amendment_note text);
    CREATE TABLE past_questions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), course_id uuid, university_id uuid,
      examination_year int, semester text, question_number text, question_text text, marks numeric,
      provenance text, verification_status text, source_material_id uuid);

    INSERT INTO universities (id, name, short_name) VALUES ('${UNIVERSITY}', 'Delta State University', 'DSU');
    INSERT INTO courses (id, university_id, course_code, title) VALUES ('${COURSE}', '${UNIVERSITY}', 'LAW 201', 'Law of Contract');
    INSERT INTO app_users (id, firebase_uid, full_name) VALUES ('${ACCOUNT}', 'student-a', 'Ada Nwosu');
    INSERT INTO app_users (id, firebase_uid, full_name) VALUES ('55555555-5555-4555-8555-555555555555', 'student-b', 'Bola Ade');
    INSERT INTO course_enrollments (user_id, course_id, enrollment_status) VALUES ('${ACCOUNT}', '${COURSE}', 'active');

    INSERT INTO materials (id, title, course_id, university_id, material_type, approval_status, publication_status, access_scope, source_category, uploaded_by)
      VALUES ('${MATERIAL}', 'Contract Law Lecture Notes', '${COURSE}', '${UNIVERSITY}', 'lecture_note', 'approved', 'published', 'platform', 'admin_upload', NULL);
    INSERT INTO materials (id, title, course_id, university_id, material_type, approval_status, publication_status, access_scope, source_category, uploaded_by)
      VALUES ('66666666-6666-4666-8666-666666666666', 'Unapproved Draft', '${COURSE}', '${UNIVERSITY}', 'handout', 'pending', 'published', 'platform', 'admin_upload', NULL);
    INSERT INTO material_versions (id, material_id, version_number) VALUES ('77777777-7777-4777-8777-777777777777', '${MATERIAL}', 1);
    INSERT INTO material_chunks (material_id, version_id, chunk_number, page_number, section_heading, content) VALUES
      ('${MATERIAL}', '77777777-7777-4777-8777-777777777777', 1, 12, 'Consideration', 'Consideration is the price for which the promise of another is bought. Currie v Misa is the leading authority.'),
      ('${MATERIAL}', '77777777-7777-4777-8777-777777777777', 2, 40, 'Remoteness', 'Remoteness of damage limits liability to losses that were reasonably foreseeable.');

    INSERT INTO legal_cases (case_name, citation, court, jurisdiction, year, material_facts, legal_issues, decision, ratio_decidendi, obiter_dicta, verification_status)
      VALUES ('Currie v Misa', '[1875] LR 10 Ex 153', 'Court of Exchequer', 'England', 1875, 'Cheque given for existing debt', 'Consideration', 'Decided', 'Consideration may consist of some right, interest, profit or benefit.', 'Obiter', 'verified');
    INSERT INTO legal_cases (case_name, citation, court, jurisdiction, year, material_facts, decision, ratio_decidendi, verification_status)
      VALUES ('Unverified v Nobody', '[2020] 1 NWLR 1', 'Supreme Court', 'Nigeria', 2020, 'synthetic', 'decided', 'consideration but not verified', 'pending');

    INSERT INTO statutes (id, title, jurisdiction, year, verification_status) VALUES ('88888888-8888-4888-8888-888888888888', 'Sale of Goods Act', 'Nigeria', 1893, 'verified');
    INSERT INTO statute_sections (statute_id, section_number, heading, full_text)
      VALUES ('88888888-8888-4888-8888-888888888888', '2', 'Consideration', 'Consideration means something of value given in exchange.');

    INSERT INTO past_questions (course_id, university_id, examination_year, semester, question_number, question_text, marks, provenance, verification_status)
      VALUES ('${COURSE}', '${UNIVERSITY}', 2024, 'First', '1', 'Discuss the doctrine of consideration with reference to Currie v Misa.', 20, 'verified_past_question', 'verified');
    INSERT INTO past_questions (course_id, university_id, examination_year, semester, question_number, question_text, marks, provenance, verification_status)
      VALUES ('${COURSE}', '${UNIVERSITY}', 2023, 'Second', '4', 'Explain remoteness of damage.', 15, 'verified_past_question', 'verified');

    INSERT INTO ai_wisdom (firebase_uid, topic, insight, kind, visibility, review_status)
      VALUES ('student-a', 'Consideration', 'Remember C-U-R: Currie v Misa defines consideration as a benefit or detriment.', 'mnemonic', 'private', 'pending');
    INSERT INTO ai_wisdom (firebase_uid, topic, insight, kind, visibility, review_status)
      VALUES ('student-b', 'Consideration shared', 'Approved shared note about consideration and promissory estoppel.', 'insight', 'shared', 'approved');
    INSERT INTO ai_wisdom (firebase_uid, topic, insight, kind, visibility, review_status)
      VALUES ('student-b', 'Consideration pending', 'A shared note that no administrator has approved yet.', 'insight', 'shared', 'pending');
  `);
  return db;
}

test("filters are validated; nothing unlisted ever reaches SQL", () => {
  const filters = parseSearchFilters({ q: "  consideration   in contract ", type: "cases,wisdom", sort: "newest", page: "2", per_page: "5", year_from: "1900", year_to: "2024" });
  assert.equal(filters.query, "consideration in contract");
  assert.deepEqual(filters.types, ["cases", "wisdom"]);
  assert.equal(filters.sort, "newest");
  assert.equal(filters.page, 2);
  assert.equal(filters.offset, 5);
  assert.equal(filters.perPage, 5);

  assert.throws(() => parseSearchFilters({ q: "a" }), SearchError);
  assert.throws(() => parseSearchFilters({ q: "law", course_id: "not-a-uuid" }), /valid record IDs/);
  assert.throws(() => parseSearchFilters({ q: "law", year_from: "2030", year_to: "2000" }), /start year/);
  assert.throws(() => parseSearchFilters({ q: "law", type: "passwords" }), /source type/);
  assert.throws(() => parseSearchFilters({ q: "law", per_page: "500" }), /Results per source/);
});

test("snippets are plain text with a safe highlight offset", () => {
  assert.deepEqual(snippetTerms("Explain consideration in contract law"), ["consideration", "contract", "law"]);
  const snippet = makeSnippet("The doctrine of consideration is the price of a promise.", "consideration", { length: 60 });
  assert.equal(snippet.text.includes("consideration"), true);
  const [start, end] = snippet.highlight;
  assert.equal(snippet.text.slice(start, end), "consideration");
  assert.equal(makeSnippet("nothing here", "consideration").highlight, null);
  assert.equal(makeSnippet("", "law").text, "");
});

test("reciprocal-rank fusion orders sources without letting one dominate", () => {
  const fused = fuseResults({ materials: [{ id: "m1", title: "A" }, { id: "m2", title: "B" }], cases: [{ id: "c1", title: "C" }] });
  assert.deepEqual(fused.map((row) => row.id), ["m1", "c1", "m2"]);
  assert.ok(fused.every((row) => row.rrf > 0));
});

test("search returns access-checked, ranked results from every source", async () => {
  const db = await seeded();
  const data = await searchAll(db, { uid: "student-a", filters: parseSearchFilters({ q: "consideration", facets: "true" }) });
  assert.ok(data.took_ms >= 0);
  assert.equal(data.groups.materials.length, 1);
  assert.equal(data.groups.materials[0].title, "Contract Law Lecture Notes");
  assert.equal(data.groups.materials[0].page_number, 12);
  assert.equal(data.groups.materials[0].snippet.text.toLowerCase().includes("consideration"), true);
  assert.equal(data.groups.cases[0].title, "Currie v Misa", "unverified cases never appear");
  assert.equal(data.groups.cases.length, 1);
  assert.match(data.groups.statutes[0].title, /s 2/);
  assert.equal(data.groups.past_questions[0].id != null, true);
  assert.deepEqual(data.groups.wisdom.map((row) => row.title).sort(), ["Consideration", "Consideration shared"].sort(), "own private + approved shared, never pending shared");
  assert.ok(data.results.length >= 5);
  assert.ok(data.facets.courses.some((course) => course.course_code === "LAW 201"));
  assert.ok(data.facets.exam_years.some((year) => year.year === 2024));
  await db.close();
});

test("filters narrow results without leaking another student's notes", async () => {
  const db = await seeded();
  const casesOnly = await searchAll(db, { uid: "student-a", filters: parseSearchFilters({ q: "consideration", type: "cases" }) });
  assert.deepEqual(Object.entries(casesOnly.groups).filter(([, rows]) => rows.length).map(([type]) => type), ["cases"]);

  const oldCases = await searchAll(db, { uid: "student-a", filters: parseSearchFilters({ q: "consideration", type: "cases", year_from: "1990" }) });
  assert.equal(oldCases.groups.cases.length, 0, "year filter is applied");

  const other = await searchAll(db, { uid: "student-b", filters: parseSearchFilters({ q: "consideration", type: "wisdom" }) });
  const titles = other.groups.wisdom.map((row) => row.title);
  assert.ok(titles.includes("Consideration shared"));
  assert.equal(titles.includes("Consideration"), false, "another student's private note is never returned");
  assert.equal(titles.includes("Consideration pending"), false, "unapproved shared notes stay hidden");

  const noMaterials = await searchAll(db, { uid: "student-a", filters: parseSearchFilters({ q: "consideration", type: "materials", material_type: "textbook" }) });
  assert.equal(noMaterials.groups.materials.length, 0, "material type filter is applied");
  await db.close();
});

test("hostile query text is treated as text, never as SQL", async () => {
  const db = await seeded();
  for (const query of ["'; DROP TABLE materials; --", "consideration & | ! ( )", "<script>alert(1)</script>"]) {
    const data = await searchAll(db, { uid: "student-a", filters: parseSearchFilters({ q: query, type: "materials,cases" }) });
    assert.ok(Array.isArray(data.results));
  }
  const { rows } = await db.query("SELECT count(*)::int AS n FROM materials");
  assert.equal(rows[0].n, 2, "tables are untouched");
  await db.close();
});

test("search suggests real titles only for what this student may read", async () => {
  const db = await seeded();
  const suggestions = await suggest(db, "student-a", { q: "Contract" });
  assert.ok(suggestions.includes("Contract Law Lecture Notes"));
  assert.deepEqual(await suggest(db, "student-a", { q: "Cur" }), ["Currie v Misa"]);
  assert.deepEqual(await suggest(db, "student-a", { q: "C" }), [], "very short prefixes are not searched");
  await db.close();
});

test("the search route authenticates, validates and returns the engine payload", async (t) => {
  const app = (await import("express")).default();
  const router = createSearchRouter({
    configured: () => true,
    installationGate: (_req, _res, next) => next(),
    poolProvider: () => ({ query: async () => ({ rows: [] }) }),
    verifyToken(req, _res, next) { req.user = { uid: "student-a" }; next(); }
  });
  app.use("/search", router);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/search`;

  const ok = await fetch(`${base}?q=consideration`);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.pipeline.aiGeneration, false);
  assert.equal(body.data.groups.materials.length, 0);

  const bad = await fetch(`${base}?q=a`);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).code, "VALIDATION_ERROR");

  const suggestions = await fetch(`${base}/suggest?q=contract`);
  assert.deepEqual((await suggestions.json()).data, []);
});
