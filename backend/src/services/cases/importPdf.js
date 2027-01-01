// Turns one judgment PDF into one published (or draft) Case Portal case.
//
// This is the same pipeline Admin Studio uses for its PDF upload — sniff the
// real file type, read the text layer with pdf.js, store the bytes (R2, then
// Supabase, then Neon), record the file metadata and save the extracted text so
// Google and the AI can read the judgment — but callable from the command line
// with a file path, so a whole batch of judgments can be imported without
// clicking through the form.
import { caseSlug, prepareCaseInput } from "./core.js";
import { saveExtractedText, saveFileMetadata } from "./repository.js";
import { saveCaseFile } from "./storage.js";
import { needsOcr, readPdfText, sniffType } from "../documents/extract.js";

const MAX_TEXT_CHARS = 2_000_000;

/** Reads the text layer and reports whether OCR would still be needed. */
export async function readJudgment(buffer, { extract = readPdfText } = {}) {
  const pages = await extract(buffer);
  const text = pages.map((page) => page.text).filter(Boolean).join("\n\n").slice(0, MAX_TEXT_CHARS);
  return { pages: pages.length, text, scanned: needsOcr(pages) };
}

/**
 * Imports one PDF as a case.
 *
 * @param {object}  options
 * @param {object}  options.pool            pg-compatible pool
 * @param {Buffer}  options.buffer          the PDF bytes
 * @param {string}  options.fileName        the file name to keep
 * @param {object}  options.input           case fields (case_name, citation, court, year, subject_area, topics, ...)
 * @param {string}  [options.status]        "draft" (default) or "published"
 * @param {boolean} [options.update]        replace the PDF and text of an existing case
 * @param {object}  [options.env]           storage configuration
 */
export async function importCasePdf({ pool, buffer, fileName = "judgment.pdf", input = {}, status = "draft", update = false, env = process.env } = {}) {
  if (!pool) throw new Error("A database pool is required.");
  if (!buffer?.length) throw new Error("The PDF file is empty.");
  const type = sniffType(buffer, fileName);
  if (type !== "application/pdf") throw new Error("That file is not a PDF. Save the judgment as a PDF and try again.");

  const prepared = prepareCaseInput({ ...input, portal_status: status }, {});
  prepared.slug = caseSlug(String(input.slug || prepared.case_name), input.citation || "");
  if (prepared.portal_status === "draft") prepared.published_at = null;

  const existing = await pool.query(
    `SELECT id, slug, published_at, verification_status
       FROM legal_cases
      WHERE slug = $1
         OR (lower(case_name) = lower($2) AND COALESCE(year, 0) = COALESCE($3::int, 0))
      ORDER BY (slug = $1) DESC LIMIT 1`,
    [prepared.slug, prepared.case_name, prepared.year ?? null]
  );

  let id;
  let slug;
  let created = false;
  if (existing.rows.length) {
    const row = existing.rows[0];
    if (!update) {
      throw new Error(`${row.slug} is already in the database. Pass --update to replace its judgment and details.`);
    }
    slug = row.slug || prepared.slug;
    const refreshed = prepareCaseInput(input, { existing: row });
    refreshed.slug = slug;
    if (status) refreshed.portal_status = status;
    if (refreshed.portal_status === "draft") refreshed.published_at = null;
    const keys = Object.keys(refreshed);
    await pool.query(
      `UPDATE legal_cases SET ${keys.map((key, index) => `${key} = $${index + 2}`).join(", ")} WHERE id = $1`,
      [row.id, ...keys.map((key) => refreshed[key])]
    );
    id = row.id;
  } else {
    const keys = Object.keys(prepared);
    const { rows } = await pool.query(
      `INSERT INTO legal_cases (${keys.join(", ")})
       VALUES (${keys.map((_, index) => `$${index + 1}`).join(", ")})
       RETURNING id, slug`,
      keys.map((key) => prepared[key])
    );
    id = rows[0].id;
    slug = rows[0].slug;
    created = true;
  }

  const { pages, text, scanned } = await readJudgment(buffer);
  const stored = await saveCaseFile(buffer, {
    poolProvider: () => pool,
    caseId: id,
    fileName,
    pageCount: pages || null,
    createdBy: "import-case",
    env
  });
  await saveFileMetadata({ poolProvider: () => pool, id, file: stored });
  if (text.trim()) await saveExtractedText({ poolProvider: () => pool, id, fullText: text, pages: pages || null });

  return { id, slug, created, pages, characters: text.length, scanned, storage: stored.storage, status: prepared.portal_status };
}
