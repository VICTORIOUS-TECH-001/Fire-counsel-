// Examiner source extraction (PyMuPDF -> pdf.js -> vision -> OCR.space) and
// invitation phone-push plumbing. Engines are injected fakes; the real
// PyMuPDF helper is covered by tools/tests/test_exam_extract.py.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { extractExamSource } from "../src/services/exams/sourceExtract.js";
import {
  notifyExamInvitation, pushConfigured, storePushSubscription, vapidPublicKey
} from "../src/services/exams/pushNotify.js";

const PDF_BYTES = Buffer.from("%PDF-1.4\n% fake digital pdf for sniffing\n");
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const LONG_TEXT = "Chapter IV Fundamental Rights protect the right to fair hearing under section 36 of the 1999 Constitution.";

const noPython = async () => null;

test("PyMuPDF result wins when the python helper reads the file", async () => {
  const result = await extractExamSource(
    { buffer: PDF_BYTES, mimeType: "application/pdf", name: "notes.pdf" },
    {
      env: {},
      pythonRunner: async () => ({
        ok: true, method: "pymupdf", pageCount: 1,
        pages: [{ page: 1, text: LONG_TEXT }], warnings: []
      })
    }
  );
  assert.equal(result.method, "pymupdf");
  assert.match(result.text, /Fair Hearing|fair hearing/i);
  assert.equal(result.pageCount, 1);
});

test("digital PDFs fall back to the pdf.js text layer", async () => {
  const result = await extractExamSource(
    { buffer: PDF_BYTES, mimeType: "application/pdf", name: "notes.pdf" },
    {
      env: {},
      pythonRunner: noPython,
      pdfTextReader: async () => [{ page: 1, text: LONG_TEXT }]
    }
  );
  assert.equal(result.method, "pdf_text");
  assert.match(result.text, /1999 Constitution/);
});

test("scanned PDFs are read by the vision model over rendered pages", async () => {
  const result = await extractExamSource(
    { buffer: PDF_BYTES, mimeType: "application/pdf", name: "scan.pdf" },
    {
      env: {},
      pythonRunner: noPython,
      pdfTextReader: async () => [{ page: 1, text: "" }, { page: 2, text: "" }],
      pdfRenderer: async () => ({
        pages: [{ page: 1, mimeType: "image/jpeg", data: "Zm9v" }, { page: 2, mimeType: "image/jpeg", data: "YmFy" }],
        pageCount: 2, truncated: false
      }),
      transcribePdf: async () => ({ text: "[Page 1]\nScanned locus standi notes from the lecture.", provider: "fake" })
    }
  );
  assert.equal(result.method, "vision_pdf");
  assert.match(result.text, /locus standi/i);
});

test("photos fall back to OCR.space when the vision model fails", async () => {
  const result = await extractExamSource(
    { buffer: PNG_BYTES, mimeType: "image/png", name: "photo.png" },
    {
      env: { OCR_SPACE_API_KEY: "test-key" },
      pythonRunner: noPython,
      transcribeImage: async () => { throw new Error("vision down"); },
      ocrProvider: async () => [{ page: 1, text: "Contract consideration past question with facts." }]
    }
  );
  assert.equal(result.method, "ocr_space");
  assert.match(result.text, /consideration/i);
});

test("a photo with no working OCR engine fails with setup guidance, never invented text", async () => {
  await assert.rejects(
    extractExamSource(
      { buffer: PNG_BYTES, mimeType: "image/png", name: "photo.png" },
      {
        env: {},
        pythonRunner: noPython,
        transcribeImage: async () => { throw new Error("not configured"); }
      }
    ),
    (error) => error.code === "OCR_NOT_CONFIGURED" && /PyMuPDF/.test(error.message)
  );
});

test("unsupported files are refused by content sniffing", async () => {
  await assert.rejects(
    extractExamSource(
      { buffer: Buffer.from([0x00, 0x01, 0x02, 0x03]), mimeType: "application/octet-stream", name: "blob.bin" },
      { env: {}, pythonRunner: noPython }
    ),
    (error) => error.code === "UNSUPPORTED_FILE"
  );
});

test("plain text uploads pass through the shared extractor", async () => {
  const result = await extractExamSource(
    { buffer: Buffer.from(LONG_TEXT, "utf8"), mimeType: "text/plain", name: "notes.txt" },
    { env: {}, pythonRunner: noPython }
  );
  assert.equal(result.method, "text");
  assert.match(result.text, /1999 Constitution/);
});

test("push: unconfigured VAPID skips delivery without throwing", async () => {
  assert.equal(pushConfigured({}), false);
  assert.equal(vapidPublicKey({}), null);
  const report = await notifyExamInvitation({
    db: { query: async () => { throw new Error("must not be called"); } },
    env: {},
    emails: ["student@example.invalid"],
    examId: "00000000-0000-4000-8000-000000000001",
    title: "Constitutional Law"
  });
  assert.equal(report.delivered, 0);
  assert.equal(report.skipped, 1);
});

test("push: malformed subscriptions are rejected before storage", async () => {
  await assert.rejects(
    storePushSubscription({ query: async () => {} }, "uid-1", { endpoint: "http://193", keys: {} }),
    (error) => error.code === "PUSH_SUBSCRIPTION_INVALID"
  );
});

test("routes: extraction, invitation inbox, accept-by-id and push endpoints exist", () => {
  const routes = readFileSync(new URL("../src/routes/exams.js", import.meta.url), "utf8");
  for (const needle of [
    'router.post("/extract-source"',
    'router.get("/invitations/mine"',
    'router.post("/invitations/accept-by-id"',
    'router.get("/push/public-key"',
    'router.post("/push/subscriptions"',
    "sourceText", "markingScheme", "Student marking scheme (follow this first when marking)"
  ]) {
    assert.ok(routes.includes(needle), `exams routes contain ${needle}`);
  }
});
