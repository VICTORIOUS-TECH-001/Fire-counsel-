import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const MAX_PAGES = 6;
const MAX_EDGE = 1_600;
const MIN_EDGE = 850;
const JPEG_QUALITY = 82;

/**
 * Render each page of a submitted PDF to a bounded JPEG for the multimodal
 * student marker. PDF.js handles the PDF; the original upload remains the
 * evidence of record. This is intentionally rendering, not OCR: handwriting
 * transcription/assessment is still done by the configured vision model and
 * uncertainty must be routed to human review.
 *
 * @returns {Promise<{pages: Array<{page:number, mimeType:string, data:string, size:number}>, pageCount:number, truncated:boolean}>}
 */
export async function renderPdfPages(buffer, { maxPages = MAX_PAGES, maxEdge = MAX_EDGE } = {}) {
  const task = getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0
  });
  let pdf;
  try {
    pdf = await task.promise;
  } catch {
    await task.destroy().catch(() => {});
    throw new Error("The PDF could not be rendered for visual marking.");
  }

  try {
    const pageLimit = Math.min(MAX_PAGES, Math.max(1, Number(maxPages) || MAX_PAGES));
    const edgeLimit = Math.min(MAX_EDGE, Math.max(MIN_EDGE, Number(maxEdge) || MAX_EDGE));
    const pages = [];
    const count = Math.min(pdf.numPages, pageLimit);
    for (let pageNumber = 1; pageNumber <= count; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, edgeLimit / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.max(1, Math.ceil(viewport.width)), Math.max(1, Math.ceil(viewport.height)));
      const context = canvas.getContext("2d");
      try {
        await page.render({ canvas, canvasContext: context, viewport, background: "#ffffff" }).promise;
        const encoded = await canvas.encode("jpeg", { quality: JPEG_QUALITY });
        pages.push({
          page: pageNumber,
          mimeType: "image/jpeg",
          data: encoded.toString("base64"),
          size: encoded.length
        });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        page.cleanup();
      }
    }
    return { pages, pageCount: pdf.numPages, truncated: pdf.numPages > count };
  } finally {
    await task.destroy().catch(() => {});
  }
}
