// Turns an uploaded article file (PDF, Word .docx, or plain text) into an
// editable article draft for Admin Studio → Publications. The admin always
// reviews and completes the details (title, category, image, hashtags)
// before saving — nothing is published automatically from an upload.
// Digital PDFs and Word files are read locally (pdf.js / mammoth, the same
// engines the document library uses); scanned PDFs go through the existing
// admin-only OCR path in extract.js. Images are rejected here on purpose:
// photos belong in the featured-image upload, not the article text.
import mammoth from "mammoth";
import { sniffType, extractDocument, DOCX_TYPE, DocumentError } from "../documents/extract.js";
import { slugify, truncateText, normalizeHashtags, hashtagsFromKeywords } from "./core.js";
import { frequentWords } from "./aiAssist.js";

const MAX_PAGES = 200;

function decodeEntities(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function stripTags(html) {
  return decodeEntities(String(html || "").replace(/<[^>]*>/g, ""));
}

/** Minimal, safe HTML → Markdown for mammoth's Word output (local file only). */
export function htmlToMarkdown(html) {
  let out = String(html || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "");
  // Tables first: one Markdown row per table row.
  out = out.replace(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi, (_all, table) => {
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)]
      .map((row) => [...row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi)]
        .map((cell) => stripTags(cell[1]).replace(/\|/g, "\\|").trim()))
      .filter((cells) => cells.length);
    if (!rows.length) return "";
    const width = Math.max(...rows.map((r) => r.length));
    const line = (cells) => `| ${Array.from({ length: width }, (_v, i) => cells[i] || "").join(" | ")} |`;
    const separator = `| ${Array.from({ length: width }, () => "---").join(" | ")} |`;
    return `\n\n${line(rows[0])}\n${separator}${rows.length > 1 ? `\n${rows.slice(1).map(line).join("\n")}` : ""}\n\n`;
  });
  out = out
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_a, level, inner) => `\n\n${"#".repeat(Math.min(Number(level) + 1, 6))} ${stripTags(inner).trim()}\n\n`)
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, "**$2**")
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, "*$2*")
    .replace(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi,
      (_a, dq, sq, inner) => {
        const url = dq || sq || "";
        const label = stripTags(inner).trim();
        return /^https?:\/\//i.test(url) && label ? `[${label}](${url})` : label;
      })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi, (_a, inner) => `\n- ${stripTags(inner).trim()}`)
    .replace(/<\/(ul|ol)\s*>/gi, "\n")
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote\s*>/gi, (_a, inner) => `\n\n> ${stripTags(inner).trim().replace(/\n+/g, "\n> ")}\n\n`)
    .replace(/<\/p\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "");
  return decodeEntities(out)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/ {2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const isHeadingLine = (line) => {
  const text = line.trim();
  if (text.length < 3 || text.length > 110) return false;
  if (/[.;,]$/.test(text) && !/:$/.test(text)) return false;
  if (/^(?:[-*•]|\d+[.)]\s)/.test(text)) return false;
  const words = text.split(/\s+/);
  if (words.length > 14) return false;
  const capitalised = words.filter((w) => /^[A-Z0-9]/.test(w)).length;
  return /^(chapter|part|section)\b/i.test(text)
    || /^[IVXLCDM]+\.\s+\S/.test(text) || /^\d+\.\s+[A-Z]/.test(text)
    || capitalised / words.length >= 0.6
    || text === text.toUpperCase();
};

/** Plain extracted text (PDF pages or .txt) → Markdown with likely headings. */
export function textToArticleMarkdown(pages) {
  const source = (Array.isArray(pages) ? pages : [{ page: null, text: String(pages || "") }])
    .map((page) => String(page.text || ""))
    .join("\n\n")
    .replace(/^\s*\[Page \d+\]\s*$/gm, "")
    .replace(/\r\n?/g, "\n");
  const blocks = source.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const lines = [];
  for (const block of blocks) {
    const blockLines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (blockLines.length === 1 && isHeadingLine(blockLines[0])) {
      lines.push(`## ${blockLines[0].replace(/:$/, "")}`);
    } else if (blockLines.length > 1 && isHeadingLine(blockLines[0]) && blockLines.slice(1).join(" ").length > 30) {
      // A heading line sharing the PDF paragraph with the body text.
      lines.push(`## ${blockLines[0].replace(/:$/, "")}`);
      lines.push(blockLines.slice(1).join(" "));
    } else if (blockLines.length > 1 && blockLines.every((l) => /^(?:[-*•]|\d+[.)]\s)/.test(l))) {
      for (const line of blockLines) lines.push(line.replace(/^•\s*/, "- "));
    } else {
      lines.push(blockLines.join(" "));
    }
  }
  return lines.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}

function titleFromMarkdown(markdown, fileName) {
  const lines = String(markdown || "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 4)) {
    const heading = line.replace(/^#{1,6}\s*/, "").trim();
    if (heading.length >= 8 && heading.length <= 160 && !/^(page \d+|introduction)$/i.test(heading)) return heading;
  }
  const fromFile = String(fileName || "").replace(/\.[^.]+$/, "")
    .replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
  return fromFile && !/^(scan|document|file|upload)\b/i.test(fromFile) ? fromFile : "Untitled article";
}

const CATEGORY_HINTS = [
  ["Constitution", /\bconstitution\b/],
  ["Contract", /\bcontract\b/],
  ["Criminal", /\b(criminal|crime|offence|offense|penal code)\b/],
  ["Evidence", /\bevidence\b/],
  ["Torts", /\btort/],
  ["Company", /\b(company|corporate)\b/],
  ["Family", /\bfamily\b/],
  ["Land", /\b(land|property law|conveyanc)/],
  ["Civil Procedure", /\b(civil procedure|rules of court)\b/],
  ["Human Rights", /\bhuman rights\b/]
];

export function suggestCategory(text) {
  const sample = String(text || "").slice(0, 6000).toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const [category, pattern] of CATEGORY_HINTS) {
    const score = (sample.match(new RegExp(pattern.source, "g")) || []).length;
    if (score > bestScore) { best = category; bestScore = score; }
  }
  return bestScore >= 2 ? best : null;
}

function draftFromMarkdown(markdown, { fileName, format, pageCount, method, warnings }) {
  let content = String(markdown || "").trim();
  const title = titleFromMarkdown(content, fileName);
  // Drop a leading "## <Title>" line when it is the document's own title,
  // so the article page does not repeat the title as its first heading.
  content = content.replace(new RegExp(`^##\\s+${title.replace(/[.*+?^${"{}"}()|[\\]\\]/g, "\\$&")}\\s*\\n+`, "i"), "");
  const paragraphs = content.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const excerptSource = paragraphs.find((p) => !p.startsWith("#") && !p.startsWith("-") && p.length >= 60)
    || paragraphs.find((p) => !p.startsWith("#"));
  const category = suggestCategory(`${title}\n${content}`);
  return {
    file_name: fileName,
    format,
    page_count: pageCount ?? null,
    characters: content.length,
    method,
    warnings: warnings || [],
    title_suggestion: title,
    slug_suggestion: slugify(title),
    excerpt_suggestion: excerptSource ? truncateText(excerptSource.replace(/^#+\s*/, ""), 300) : "",
    category_suggestion: category,
    content_markdown: content.slice(0, 200_000),
    suggested_hashtags: normalizeHashtags([
      ...hashtagsFromKeywords({ title, category: category || "General" }),
      ...frequentWords(`${title} ${content}`),
      /\bnigeria/i.test(content) ? "NigerianLaw" : null
    ].filter(Boolean))
  };
}

/**
 * Read one uploaded article file into a draft. Throws DocumentError with a
 * friendly, admin-facing message for unsupported or unreadable files.
 */
export async function draftFromDocument({ buffer, mimeType = "", name = "article" },
  { env = process.env, generate, fetchImpl = fetch, onProgress = () => {} } = {}) {
  const fileName = String(name || "article").slice(0, 300);
  if (!buffer?.length) throw new DocumentError(400, "The uploaded file is empty. Choose a PDF, Word (.docx) or .txt file with text in it.", "EMPTY_FILE");
  const type = sniffType(buffer, fileName, mimeType);
  if (!type) {
    throw new DocumentError(415, "Upload a PDF, Word (.docx) or .txt file. If yours is an old .doc file, open it in Word and choose Save As → Word Document (.docx), then upload again.", "UNSUPPORTED_FILE");
  }
  if (type.startsWith("image/")) {
    throw new DocumentError(415, "That is a photo. Use the featured-image upload for photos — upload the article itself as a PDF, Word (.docx) or .txt file.", "UNSUPPORTED_FILE");
  }
  if (type === DOCX_TYPE) {
    let html;
    try {
      const converted = await mammoth.convertToHtml({ buffer });
      html = converted.value;
    } catch {
      throw new DocumentError(400, "This Word file could not be opened. Save it again as .docx and re-upload.", "DOCX_DAMAGED");
    }
    const markdown = htmlToMarkdown(html);
    if (!markdown.trim()) throw new DocumentError(422, "No readable text was found in this Word file.", "NO_TEXT");
    return draftFromMarkdown(markdown, { fileName, format: "docx", pageCount: null, method: "docx", warnings: [] });
  }
  if (type === "text/plain") {
    const markdown = textToArticleMarkdown([{ page: null, text: buffer.toString("utf8").replace(/^\uFEFF/, "") }]);
    if (!markdown.trim()) throw new DocumentError(422, "No readable text was found in this file.", "NO_TEXT");
    return draftFromMarkdown(markdown, { fileName, format: "text", pageCount: null, method: "text", warnings: [] });
  }
  // PDF — digital PDFs are read locally; scanned pages use the caller's
  // admin-only OCR (generateAdmin), injected by the route.
  const result = await extractDocument(
    { buffer, mimeType: type, name: fileName },
    { env, generate, fetchImpl, onProgress, maxPages: MAX_PAGES }
  );
  const markdown = textToArticleMarkdown(result.pages);
  if (!markdown.trim()) throw new DocumentError(422, "No readable text was found in this PDF. If it is a scan, make sure the pages are clear and the right way up.", "NO_TEXT");
  return draftFromMarkdown(markdown, {
    fileName, format: "pdf", pageCount: result.pageCount, method: result.method, warnings: result.warnings
  });
}
