import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { renderPdfPages } from "../src/services/documents/renderPdfPages.js";

async function makePdf(pageCount) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = pdf.addPage([612, 792]);
    page.drawText(`Submitted handwritten answer page ${pageNumber}`, {
      x: 44, y: 720, size: 18, font, color: rgb(0.05, 0.1, 0.2)
    });
  }
  return Buffer.from(await pdf.save());
}

test("PDF visual marking renders bounded page images and labels the source page numbers", async () => {
  const result = await renderPdfPages(await makePdf(2));
  assert.equal(result.pageCount, 2);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.pages.map(page => page.page), [1, 2]);
  for (const page of result.pages) {
    assert.equal(page.mimeType, "image/jpeg");
    const bytes = Buffer.from(page.data, "base64");
    assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]);
    assert.equal(bytes.length, page.size);
    assert.ok(bytes.length > 1_000 && bytes.length < 10 * 1024 * 1024);
  }
});

test("PDF visual marking caps page images and reports omitted source pages", async () => {
  const result = await renderPdfPages(await makePdf(3), { maxPages: 2 });
  assert.equal(result.pageCount, 3);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.pages.map(page => page.page), [1, 2]);
});

test("invalid PDF bytes fail clearly instead of silently producing no visual evidence", async () => {
  await assert.rejects(renderPdfPages(Buffer.from("not a pdf")), /could not be rendered/i);
});
