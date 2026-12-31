// Examiner source extraction: turns a student's uploaded PDF/photo for exam
// creation into faithful, page-numbered text the AI then sets questions from.
//
// Engine order (first success wins):
//   1. PyMuPDF (+ Tesseract for scans) via backend/python/exam_extract.py —
//      spawns only when python3/PyMuPDF are installed on the server
//      (EXAM_SOURCE_PYTHON=0 disables; EXAM_PYTHON_BIN overrides the binary).
//   2. Node pdf.js text layer (digital PDFs, no AI cost).
//   3. The configured Victorious vision model (scanned pages / photos).
//   4. OCR.space when OCR_SPACE_API_KEY is set.
// Every engine failure falls through to the next; the last failure is
// reported with a clear, actionable message. Nothing here ever invents text.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DocumentError, extractDocument, needsOcr, ocrSpace, pagesToText, readPdfText, sniffType
} from "../documents/extract.js";
import { renderPdfPages } from "../documents/renderPdfPages.js";
import {
  transcribeAnswerImageWithVictorious, transcribeRenderedPdfPagesWithVictorious
} from "../ai/victorious.js";
import { validateAttachments } from "../ai/attachments.js";

const MAX_TEXT_CHARS = 24_000;
const PYTHON_TIMEOUT_MS = 120_000;
const PYTHON_OUTPUT_LIMIT = 8 * 1024 * 1024;
const SCRIPT_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "python", "exam_extract.py");

const clean = (text) => String(text || "")
  .replace(/\r\n?/g, "\n")
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/[ \t]+\n/g, "\n")
  .replace(/\n{4,}/g, "\n\n\n")
  .trim();

function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/** Run the PyMuPDF/Tesseract helper. Resolves null when unavailable or unreadable. */
export function runPythonExtractor(buffer, mimeType, { env = process.env, spawnImpl = spawn } = {}) {
  if (String(env.EXAM_SOURCE_PYTHON || "1") === "0") return Promise.resolve(null);
  if (!existsSync(SCRIPT_PATH)) return Promise.resolve(null);
  const bin = String(env.EXAM_PYTHON_BIN || "python3").trim() || "python3";
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnImpl(bin, [SCRIPT_PATH, String(mimeType || "")], { stdio: ["pipe", "pipe", "pipe"] });
    } catch {
      resolve(null);
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch { /* already gone */ }
      finish(null);
    }, PYTHON_TIMEOUT_MS);
    child.on("error", () => finish(null));
    child.stdout.on("data", (chunk) => {
      size += chunk.length;
      if (size > PYTHON_OUTPUT_LIMIT) {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
        finish(null);
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", () => { /* keep stdout protocol clean */ });
    child.on("close", (code) => {
      if (code !== 0) return finish(null);
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed?.ok || !Array.isArray(parsed.pages)) return finish(null);
        finish(parsed);
      } catch {
        finish(null);
      }
    });
    child.stdin.on("error", () => { /* broken pipe is handled by close */ });
    child.stdin.end(buffer);
  });
}

function normalize(pages, pageCount, method, warnings = []) {
  const kept = (pages || [])
    .map((page) => ({ page: page.page ?? null, text: clean(page.text) }))
    .filter((page) => page.text);
  let text = pagesToText(kept);
  let truncated = false;
  if (text.length > MAX_TEXT_CHARS) {
    truncated = true;
    text = text.slice(0, MAX_TEXT_CHARS);
  }
  return {
    pages: kept,
    pageCount: pageCount ?? (kept.length || null),
    method,
    characters: text.length,
    warnings: [...warnings],
    text,
    truncated
  };
}

const hasText = (result) => Boolean(result?.pages?.some((page) => page.text?.trim()));

/**
 * Extract text from one uploaded source file.
 * @returns {Promise<{pages, pageCount, method, characters, warnings, text, truncated}>}
 */
export async function extractExamSource(
  { buffer, mimeType, name = "source" },
  {
    env = process.env,
    fetchImpl = (...args) => globalThis.fetch(...args),
    pythonRunner = runPythonExtractor,
    pdfTextReader = readPdfText,
    pdfRenderer = renderPdfPages,
    transcribeImage = transcribeAnswerImageWithVictorious,
    transcribePdf = transcribeRenderedPdfPagesWithVictorious,
    ocrProvider = ocrSpace
  } = {}
) {
  if (!buffer?.length) throw httpError(400, "SOURCE_EMPTY", "Choose a PDF or photo to upload first.");
  const type = sniffType(buffer, name, mimeType);
  if (!type) throw httpError(415, "UNSUPPORTED_FILE", "Upload a PDF, Word (.docx), photo (JPG, PNG, WEBP) or .txt file.");

  // 1) PyMuPDF + Tesseract (exact text layer first, OCR for scans).
  const fromPython = await pythonRunner(buffer, type, { env }).catch(() => null);
  if (hasText(fromPython)) {
    const warnings = [...(fromPython.warnings || [])];
    // Pages PyMuPDF could not read still fall through below when nothing was read.
    return normalize(fromPython.pages, fromPython.pageCount, fromPython.method || "pymupdf", warnings);
  }

  const finishOrThrow = (result, ocrHint) => {
    if (hasText(result)) return result;
    throw new DocumentError(503, ocrHint, "OCR_NOT_CONFIGURED");
  };

  // Word / plain text: the shared extractor handles both without AI.
  if (type === "text/plain" || type.endsWith("document.wordprocessingml.document")) {
    const extracted = await extractDocument({ buffer, mimeType: type, name }, { env, fetchImpl });
    return normalize(extracted.pages, extracted.pageCount, extracted.method, extracted.warnings);
  }

  if (type === "application/pdf") {
    // 2) Digital text layer via pdf.js.
    const maxPages = Math.min(Math.max(Number(env.EXAM_SOURCE_MAX_PAGES) || 60, 1), 200);
    const pages = await pdfTextReader(buffer, { maxPages });
    if (!needsOcr(pages)) {
      return normalize(pages, pages.length, "pdf_text", []);
    }
    const readable = pages.filter((page) => page.text?.trim());
    const warnings = readable.length
      ? ["Some pages of this PDF have no text layer (they appear to be scans)."]
      : [];
    // 3) Vision model over rendered pages (bounded batches inside the renderer).
    try {
      const rendered = await pdfRenderer(buffer, { maxPages: pages.length });
      if (rendered.pages?.length) {
        const read = await transcribePdf({ env, pages: rendered.pages, filename: name });
        const text = clean(read?.text);
        if (text) {
          if (rendered.truncated) warnings.push(`Only the first ${rendered.pages.length} scanned pages were read by the vision model. Split the PDF into smaller files to read the rest.`);
          return normalize([{ page: null, text }], rendered.pageCount || pages.length, "vision_pdf", warnings);
        }
      }
    } catch { /* fall through to OCR.space / partial text */ }
    // 4) OCR.space fallback.
    const ocrKey = String(env.OCR_SPACE_API_KEY || "").trim();
    if (ocrKey) {
      try {
        const ocrPages = await ocrProvider({ data: buffer, mimeType: type, name }, { key: ocrKey, fetchImpl });
        return normalize(ocrPages, pages.length, "ocr_space", warnings);
      } catch { /* fall through */ }
    }
    if (readable.length) {
      warnings.push("The scanned pages could not be read automatically. Ask an administrator to configure OCR (PyMuPDF + Tesseract, the vision model, or OCR_SPACE_API_KEY), or upload clearer photos of those pages.");
      return normalize(pages, pages.length, "pdf_text_partial", warnings);
    }
    return finishOrThrow(null, "This PDF looks like a scan with no text layer, and no OCR engine is available on this server yet. Ask an administrator to install PyMuPDF + Tesseract (backend/python/requirements.txt), configure the vision model, or set OCR_SPACE_API_KEY — then upload again.");
  }

  // Images: vision model first, then OCR.space.
  const imageWarnings = [];
  try {
    const validated = validateAttachments([{ name, mimeType: type, data: buffer.toString("base64") }])[0];
    const read = await transcribeImage({ env, imageData: validated.data, mimeType: type, filename: name });
    const text = clean(read?.text);
    if (text) return normalize([{ page: 1, text }], 1, "vision_image", imageWarnings);
  } catch { /* fall through */ }
  const ocrKey = String(env.OCR_SPACE_API_KEY || "").trim();
  if (ocrKey) {
    try {
      const ocrPages = await ocrProvider({ data: buffer, mimeType: type, name }, { key: ocrKey, fetchImpl });
      return normalize(ocrPages, 1, "ocr_space", imageWarnings);
    } catch { /* fall through */ }
  }
  return finishOrThrow(null, "This photo needs OCR, and no OCR engine is available on this server yet. Ask an administrator to install PyMuPDF + Tesseract (backend/python/requirements.txt), configure the vision model, or set OCR_SPACE_API_KEY — then upload again.");
}
