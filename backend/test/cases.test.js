// The public Case Portal: migration, validation, repository, public API,
// administrator API, judgment-file storage and the portal pages. `/cases/<slug>`
// is the React portal itself, headed for the case it names.
// Runs on PGlite (in-process PostgreSQL), no Neon, no network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createCasesRouter, createAdminCasesRouter, createCasePageHandlers } from "../src/routes/cases.js";
import {
  prepareCaseInput, parseCaseFilters, caseSlug, caseSeoTitle, caseMetaDescription,
  SAMPLE_CASES, CaseError
} from "../src/services/cases/core.js";
import { renderCasePage, renderCaseNotFound } from "../src/services/cases/portalPage.js";
import { saveCaseFile, readCaseFile, isPdfBuffer, safeFileName } from "../src/services/cases/storage.js";
import { portalColumnsReady } from "../src/services/cases/columns.js";
import { sampleSitemapCases, sitemapCases } from "../src/services/cases/repository.js";

const migration = readFileSync(new URL("../migrations/027_case_portal.sql", import.meta.url), "utf8");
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

  // One app for the whole file: the routes under test are stateless.
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api/v1/public/cases", createCasesRouter({ poolProvider: () => pool, configured: () => true, env: ENV }));
  app.use("/api/v1/admin/cases", createAdminCasesRouter({
    poolProvider: () => pool, verifyToken: verify, requestGate: (_req, _res, next) => next(),
    configured: () => true, env: ENV
  }));
  const pages = createCasePageHandlers({ poolProvider: () => pool, configured: () => true, env: ENV });
  app.get("/cases/:slug", pages.detail);
  app.get("/case-files/:file", pages.file);
  app.get("/cases/files/:file", pages.file);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await db?.close();
});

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
const DONOGHUE = {
  case_name: "Donoghue v Stevenson",
  citation: "[1932] AC 562",
  court: "House of Lords",
  jurisdiction: "United Kingdom",
  year: "1932",
  subject_area: "Torts",
  topics: "Negligence, Duty of care, Product liability, negligence",
  keywords: "neighbour principle, snail in ginger beer",
  summary: "A manufacturer owes a duty of care to the ultimate consumer even without a contract.",
  material_facts: "Mrs Donoghue drank ginger beer bought for her by a friend and found a decomposed snail.",
  legal_issues: "Does a manufacturer owe a duty of care without a contract?",
  decision: "Yes. The appeal was allowed and the duty of care recognised.",
  ratio_decidendi: "The neighbour principle: reasonable care to avoid foreseeable injury to those closely affected.",
  seo_title: "",
  meta_description: "",
  portal_status: "published",
  verification_status: "verified"
};

test("case sitemap fallbacks exclude noindex rows and rows without a canonical slug", () => {
  const rows = sampleSitemapCases([
    { slug: "visible-case", indexable: true },
    { slug: "hidden-case", indexable: false },
    { slug: null, indexable: true },
    { slug: "default-visible-case" }
  ]);
  assert.deepEqual(rows.map(row => row.slug), ["visible-case", "default-visible-case"]);
});

test("the database case sitemap selects only published, indexable rows with slugs", async () => {
  let statement = "";
  const expected = [{ slug: "published-case", updated_at: null, published_at: null }];
  const rows = await sitemapCases({
    configured: () => true,
    poolProvider: () => ({ query: async text => { statement = text; return { rows: expected }; } })
  });
  assert.match(statement, /portal_status = 'published' AND slug IS NOT NULL AND indexable/);
  assert.deepEqual(rows, expected);
});

// ------------------------------------------------------------------ migration
test("migration 026 is additive, idempotent and creates the portal schema", async () => {
  await db.exec(migration); // second run must not fail
  const columns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'legal_cases'");
  const names = columns.rows.map((row) => row.column_name);
  for (const column of ["slug", "portal_status", "summary", "topics", "full_text", "pdf_storage", "views"]) {
    assert.ok(names.includes(column), `legal_cases gains ${column}`);
  }
  const fn = await db.query("SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'fc_case_portal_doc'");
  assert.equal(fn.rows[0].n, 1);
  const files = await db.query("SELECT to_regclass('public.case_portal_files') AS t");
  assert.ok(files.rows[0].t, "the Neon file fallback table exists");
  const index = await db.query("SELECT count(*)::int AS n FROM pg_indexes WHERE indexname = 'legal_cases_slug_unique'");
  assert.equal(index.rows[0].n, 1);
  assert.equal(await portalColumnsReady(pool), true);
});

// ----------------------------------------------------------------- validation
test("a case name is required and limits are enforced", () => {
  assert.throws(() => prepareCaseInput({}), (error) => error instanceof CaseError && /case name/i.test(error.message));
  assert.throws(() => prepareCaseInput({ case_name: "X", judgment_date: "12/05/2020" }), /YYYY-MM-DD/);
  assert.throws(() => prepareCaseInput({ case_name: "X", year: "99" }), /between 1000 and 3000/);
  assert.throws(() => prepareCaseInput({ case_name: "X", full_judgment_url: "javascript:alert(1)" }), /http/);
});

test("the slug, topics and publishing state are prepared consistently", () => {
  const prepared = prepareCaseInput(DONOGHUE);
  assert.equal(prepared.slug, "donoghue-v-stevenson-1932");
  assert.deepEqual(prepared.topics, ["Negligence", "Duty of care", "Product liability"]);
  assert.deepEqual(prepared.keywords, ["neighbour principle", "snail in ginger beer"]);
  assert.equal(prepared.portal_status, "published");
  assert.ok(prepared.published_at, "a published case records when it went live");
  assert.ok(prepared.verified_at, "verifying stamps the check");
  const draft = prepareCaseInput({ case_name: "Draft case", portal_status: "draft" });
  assert.equal(draft.published_at, null, "a draft has no publication date");
  assert.equal(caseSlug("Carlill v Carbolic Smoke Ball Co", "[1893] 1 QB 256"), "carlill-v-carbolic-smoke-ball-co-1893");
});

test("search filters are parsed, never trusted", () => {
  assert.equal(parseCaseFilters({}).field, "case");
  assert.equal(parseCaseFilters({ field: "citation", q: "  [1932] AC 562 " }).q, "[1932] AC 562");
  assert.throws(() => parseCaseFilters({ year_from: "1932", year_to: "1900" }), /first year/);
  assert.throws(() => parseCaseFilters({ year_from: "abc" }), /whole numbers/);
  assert.equal(parseCaseFilters({ page: "9", limit: "500" }).limit, 48);
  assert.equal(parseCaseFilters({ sort: "hack", page: "-3" }).sort, "relevance");
});

test("SEO text falls back to the headnote, never to an empty description", () => {
  const record = { case_name: "Donoghue v Stevenson", citation: "[1932] AC 562", summary: "A snail in a bottle." };
  assert.match(caseSeoTitle(record), /Donoghue v Stevenson \[1932\] AC 562/);
  assert.equal(caseMetaDescription(record), "A snail in a bottle.");
  assert.match(caseMetaDescription({ case_name: "Bare case" }), /facts, legal issues, decision and ratio/);
});

// ------------------------------------------------------------ admin + public
test("an administrator posts a case, and only a published case reaches the public", async () => {
  const created = await admin("/api/v1/admin/cases", { method: "POST", body: JSON.stringify({ ...DONOGHUE, portal_status: "draft" }) });
  assert.equal(created.status, 201);
  const draft = (await created.json()).data;
  assert.equal(draft.portal_status, "draft");
  assert.equal(draft.slug, "donoghue-v-stevenson-1932");

  const hidden = await fetch(`${base}/api/v1/public/cases/${draft.slug}`);
  assert.equal(hidden.status, 404, "a draft is not readable by the public");

  const published = await admin(`/api/v1/admin/cases/${draft.id}`, { method: "PUT", body: JSON.stringify({ ...DONOGHUE, portal_status: "published" }) });
  assert.equal(published.status, 200);
  const body = await published.json();
  assert.equal(body.canonical_url, "https://example.test/cases/donoghue-v-stevenson-1932");

  const list = await (await fetch(`${base}/api/v1/public/cases?q=snail`)).json();
  assert.equal(list.data.total, 1);
  assert.equal(list.data.cases[0].slug, draft.slug);
  assert.equal(list.data.cases[0].full_text, undefined, "the card payload stays small");
  await db.query("UPDATE legal_cases SET full_text = $1 WHERE id = $2", ["Full judgment text for offline search", draft.id]);
  const offlineList = await (await fetch(`${base}/api/v1/public/cases?q=snail&include_full_text=1`)).json();
  assert.equal(offlineList.data.cases[0].full_text, "Full judgment text for offline search");
  assert.equal(offlineList.data.cases[0].offline_pdf_url, null);

  const byCitation = await (await fetch(`${base}/api/v1/public/cases?field=citation&q=AC%20562`)).json();
  assert.equal(byCitation.data.total, 1);
  const byTopic = await (await fetch(`${base}/api/v1/public/cases?field=topic&q=negligence`)).json();
  assert.equal(byTopic.data.total, 1);
  const noMatch = await (await fetch(`${base}/api/v1/public/cases?field=citation&q=snail`)).json();
  assert.equal(noMatch.data.total, 0, "citation search does not read the facts");

  const detail = await (await fetch(`${base}/api/v1/public/cases/${draft.slug}`)).json();
  assert.equal(detail.data.case.case_name, "Donoghue v Stevenson");
  assert.equal(detail.data.canonical_url, "https://example.test/cases/donoghue-v-stevenson-1932");
});

test("the administrator API refuses anonymous callers and bad identifiers", async () => {
  assert.equal((await fetch(`${base}/api/v1/admin/cases`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/public/cases/not-a-case`)).status, 404);
  assert.equal((await admin("/api/v1/admin/cases/not-a-uuid")).status, 404);
  assert.equal((await admin("/api/v1/admin/cases", { method: "POST", body: "{}" })).status, 400);
});

test("the full-text list option never exposes draft or archived judgments", async () => {
  for (const portalStatus of ["draft", "archived"]) {
    const created = await admin("/api/v1/admin/cases", {
      method: "POST",
      body: JSON.stringify({ ...DONOGHUE, case_name: `Private ${portalStatus} judgment`, portal_status: portalStatus }),
    });
    assert.equal(created.status, 201);
    const record = (await created.json()).data;
    await db.query("UPDATE legal_cases SET full_text = $1 WHERE id = $2", [`Private ${portalStatus} text`, record.id]);
  }
  const response = await fetch(`${base}/api/v1/public/cases?include_full_text=1&limit=48`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.data.cases.every(record => record.portal_status === "published"));
  assert.ok(body.data.cases.every(record => !String(record.case_name).startsWith("Private ")));
  assert.ok(body.data.cases.every(record => !String(record.full_text || "").startsWith("Private ")));
});

test("duplicate case names get distinct permanent addresses", async () => {
  const created = await admin("/api/v1/admin/cases", {
    method: "POST",
    body: JSON.stringify({ case_name: "Donoghue v Stevenson", citation: "[1932] AC 562", portal_status: "draft" })
  });
  assert.equal(created.status, 201);
  const record = (await created.json()).data;
  assert.equal(record.slug, "donoghue-v-stevenson-1932-2");
});

// ---------------------------------------------------------------- file storage
test("a judgment PDF is stored, served and labelled", async () => {
  const list = await (await fetch(`${base}/api/v1/public/cases?q=donoghue`)).json();
  const record = list.data.cases[0];
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");

  const uploaded = await admin(`/api/v1/admin/cases/${record.id}/pdf`, {
    method: "POST", headers: { "Content-Type": "application/pdf", "X-File-Name": "donoghue.pdf" }, body: pdf
  });
  assert.equal(uploaded.status, 201);
  const body = await uploaded.json();
  assert.equal(body.file.storage, "neon", "without Supabase the bytes fall back to Neon");
  assert.equal(body.data.pdf_file_name, "donoghue.pdf");
  assert.ok(body.warning, "a PDF whose text cannot be read is reported, not hidden");

  for (const path of [`/case-files/${record.slug}.pdf`, `/cases/files/${record.slug}.pdf`]) {
    const file = await fetch(`${base}${path}`);
    assert.equal(file.status, 200, path);
    assert.equal(file.headers.get("content-type"), "application/pdf");
    assert.equal(file.headers.get("cache-control"), "no-cache");
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-");
  }
  const offlineRecord = (await (await fetch(`${base}/api/v1/public/cases/${record.slug}`)).json()).data.case;
  assert.equal(offlineRecord.file_path, `/case-files/${record.slug}.pdf`);
  assert.equal(offlineRecord.offline_pdf_url, `/cases/files/${record.slug}.pdf`);

  const notPdf = await admin(`/api/v1/admin/cases/${record.id}/pdf`, {
    method: "POST", headers: { "Content-Type": "application/pdf" }, body: Buffer.from("this is not a pdf")
  });
  assert.equal(notPdf.status, 415);

  assert.equal(isPdfBuffer(pdf), true);
  assert.equal(isPdfBuffer(Buffer.from("nope")), false);
  assert.equal(safeFileName("../../etc/passwd"), "etcpasswd.pdf");
});

test("the file helpers read back what they stored", async () => {
  const { rows } = await db.query("SELECT id, slug FROM legal_cases WHERE slug = 'donoghue-v-stevenson-1932' LIMIT 1");
  const record = rows[0];
  const stored = await saveCaseFile(Buffer.from("%PDF-1.5\n%%EOF\n"), {
    poolProvider: () => pool, caseId: record.id, fileName: "judgment", pageCount: 3, env: {}
  });
  assert.equal(stored.storage, "neon");
  assert.equal(stored.file_name, "judgment.pdf");
  const read = await readCaseFile({ poolProvider: () => pool, configured: () => true, record: { ...record, pdf_storage: "neon" } });
  assert.ok(read.buffer.length > 0);
  assert.equal(read.file_name, "judgment.pdf");
});

// ------------------------------------------------------------------ pages
const PORTAL_SHELL = { shellPath: new URL("../../cases/index.html", import.meta.url).pathname };

test("a case page serves the React portal with the case in its head", async () => {
  const response = await fetch(`${base}/cases/donoghue-v-stevenson-1932`);
  assert.equal(response.status, 200);
  const html = await response.text();
  // The one and only portal, not an older server-rendered page.
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /\/cases\/assets\/case-portal\.js/);
  assert.doesNotMatch(html, /cases-detail\.css/, "the retired case page stylesheet is gone");
  // ...with the case's own metadata in the first response.
  assert.match(html, /<title>Donoghue v Stevenson \[1932\] AC 562 - Case Summary, Facts and Ratio/);
  assert.match(html, /<meta name="citation_title" content="Donoghue v Stevenson">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/example\.test\/cases\/donoghue-v-stevenson-1932">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/example\.test\/cases\/donoghue-v-stevenson-1932">/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /\/case-files\/donoghue-v-stevenson-1932\.pdf/);

  const missing = await fetch(`${base}/cases/no-such-case`);
  assert.equal(missing.status, 404);
  const missingHtml = await missing.text();
  assert.match(missingHtml, /<div id="root"><\/div>/, "an unpublished case still lands on the portal");
  assert.match(missingHtml, /<meta name="robots" content="noindex, follow">/);
});

test("a case the administrator marked noindex is readable but not indexed", () => {
  const html = renderCasePage({
    record: { ...SAMPLE_CASES[0], slug: "sample", indexable: false },
    env: ENV,
    ...PORTAL_SHELL
  });
  assert.match(html, /noindex, follow/);
  assert.doesNotMatch(html, /index, follow, max-image-preview/);
  assert.match(html, /<div id="root"><\/div>/, "the portal still opens the case");
});

test("every case value written into the head is escaped", () => {
  const html = renderCasePage({
    record: {
      case_name: "<script>alert(1)</script>", citation: "\"><img src=x onerror=alert(1)>",
      summary: "<b>bold</b>", slug: "escaped-case", topics: ["<i>x</i>"], indexable: true
    },
    env: ENV,
    ...PORTAL_SHELL
  });
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<img src=x onerror/);
});

test("an unknown case keeps the reader inside the portal, unindexed", () => {
  const html = renderCaseNotFound({ env: ENV, ...PORTAL_SHELL });
  assert.match(html, /<title>Case not found \| Fire Counsel Ai Case Portal<\/title>/);
  assert.match(html, /<meta name="robots" content="noindex, follow">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/example\.test\/cases\/">/);
  assert.match(html, /<div id="root"><\/div>/, "the reader lands on the portal, not an old page");
});

test("an unreachable database still serves bundled sample detail pages", async () => {
  const app = express();
  const pages = createCasePageHandlers({ poolProvider: () => pool, configured: () => false, env: ENV });
  app.get("/cases/:slug", pages.detail);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const local = `http://127.0.0.1:${server.address().port}`;
  try {
    const detail = await fetch(`${local}/cases/${SAMPLE_CASES[0].slug}`);
    assert.equal(detail.status, 200, "a sample case page opens");
    const html = await detail.text();
    assert.match(html, /Donoghue v Stevenson/, "a sample case still reaches the portal with its title");
    assert.match(html, /<div id="root"><\/div>/, "and it is the one React portal");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
