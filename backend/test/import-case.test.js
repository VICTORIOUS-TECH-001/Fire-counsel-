// The PDF importer: one judgment PDF in, one Case Portal case out — with the
// text layer stored, the bytes kept for offline reading, and the published
// address ready for /cases/<slug>. Runs on PGlite (in-process PostgreSQL).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { importCasePdf, readJudgment } from "../src/services/cases/importPdf.js";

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

const RATIO = "A party must plead waiver specifically and exhibits that contain no representation of waiver cannot shift liability for breach of contract.";

async function judgmentPdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.TimesRoman);
  const lines = [
    "IN THE SUPREME COURT OF NIGERIA",
    "NBCI v INTEGRATED GAS NIGERIA LTD & ANOR",
    "[2005] 14 NWLR (Pt 945) 484",
    "",
    "HELD:",
    RATIO,
    "",
    "The appeal succeeds. The exhibits relied upon contain no representation of waiver."
  ];
  const page = pdf.addPage([595, 842]);
  let y = 780;
  for (const line of lines) {
    page.drawText(line, { x: 50, y, size: 11, font, maxWidth: 495 });
    y -= 20;
  }
  return Buffer.from(await pdf.save());
}

async function freshDatabase() {
  const db = new PGlite();
  await db.exec(BASE_LEGAL_CASES);
  await db.exec(migration);
  return { db, pool: { async query(text, values) { return db.query(text, values); } } };
}

test("a judgment PDF becomes a case with its text and file stored", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const buffer = await judgmentPdf();
    const result = await importCasePdf({
      pool,
      buffer,
      fileName: "nbci-judgment.pdf",
      input: {
        case_name: "NBCI v Integrated Gas Nigeria Ltd & Anor",
        citation: "[2005] 14 NWLR (Pt 945) 484",
        court: "Supreme Court of Nigeria",
        year: 2005,
        subject_area: "Contract",
        topics: "waiver, pleadings"
      },
      status: "published"
    });

    assert.equal(result.created, true);
    assert.equal(result.slug, "nbci-v-integrated-gas-nigeria-ltd-anor-2005", "the address follows the name and citation year");
    assert.equal(result.status, "published");
    assert.equal(result.storage, "neon", "with no object storage configured the bytes stay in Neon");
    assert.ok(result.pages >= 1);
    assert.ok(result.characters > 100, "the judgment text was read");

    const { rows } = await db.query(
      "SELECT slug, full_text, pdf_storage, pdf_file_name, pdf_pages, published_at, portal_status FROM legal_cases WHERE slug = $1",
      [result.slug]
    );
    assert.equal(rows.length, 1);
    assert.match(rows[0].full_text, /plead waiver specifically/, "the judgment text is searchable");
    assert.equal(rows[0].pdf_storage, "neon");
    assert.equal(rows[0].pdf_file_name, "nbci-judgment.pdf");
    assert.ok(rows[0].pdf_pages >= 1);
    assert.ok(rows[0].published_at, "a published import carries a publishing date");
    assert.equal(rows[0].portal_status, "published");

    const file = await db.query("SELECT size_bytes, data FROM case_portal_files WHERE case_id = (SELECT id FROM legal_cases WHERE slug = $1)", [result.slug]);
    assert.equal(file.rows.length, 1, "the PDF bytes are stored for offline reading");
    assert.ok(file.rows[0].size_bytes > 500);
  } finally {
    await db.close();
  }
});

test("a draft import stays out of the portal until it is published", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const buffer = await judgmentPdf();
    const result = await importCasePdf({
      pool,
      buffer,
      input: { case_name: "Draft Judgment v Test", year: 2020, citation: "(2020) 1 SC 1" }
    });
    assert.equal(result.status, "draft");
    const { rows } = await db.query("SELECT portal_status, published_at FROM legal_cases WHERE slug = $1", [result.slug]);
    assert.equal(rows[0].portal_status, "draft");
    assert.equal(rows[0].published_at, null);
  } finally {
    await db.close();
  }
});

test("re-importing needs --update and then replaces the file and details", async () => {
  const { db, pool } = await freshDatabase();
  try {
    const buffer = await judgmentPdf();
    const input = { case_name: "NBCI v Integrated Gas Nigeria Ltd & Anor", year: 2005, citation: "[2005] 14 NWLR (Pt 945) 484" };
    const first = await importCasePdf({ pool, buffer, input, status: "published" });

    await assert.rejects(
      () => importCasePdf({ pool, buffer, input }),
      /already in the database/,
      "without --update the importer refuses to overwrite"
    );

    const again = await importCasePdf({
      pool,
      buffer,
      input: { ...input, summary: "Re-imported with a corrected headnote." },
      status: "published",
      update: true
    });
    assert.equal(again.created, false);
    assert.equal(again.slug, first.slug);
    const { rows } = await db.query("SELECT summary FROM legal_cases WHERE slug = $1", [first.slug]);
    assert.equal(rows[0].summary, "Re-imported with a corrected headnote.");
    const files = await db.query("SELECT count(*)::int AS n FROM case_portal_files");
    assert.equal(files.rows[0].n, 1, "a replacement does not leave two copies of the file behind");
  } finally {
    await db.close();
  }
});

test("a file that is not a PDF is refused before anything is written", async () => {
  const { db, pool } = await freshDatabase();
  try {
    await assert.rejects(
      () => importCasePdf({ pool, buffer: Buffer.from("just some text"), fileName: "notes.txt", input: { case_name: "Not A Pdf" } }),
      /not a PDF/
    );
    const { rows } = await db.query("SELECT count(*)::int AS n FROM legal_cases");
    assert.equal(rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test("the reader reports the text layer so a scan can be flagged", async () => {
  const buffer = await judgmentPdf();
  const read = await readJudgment(buffer);
  assert.ok(read.pages >= 1);
  assert.equal(read.scanned, false, "a digital PDF has a text layer");
  assert.match(read.text, /SUPREME COURT OF NIGERIA/);
});
