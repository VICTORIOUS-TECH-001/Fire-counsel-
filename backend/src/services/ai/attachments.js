import { AiError } from "./providers.js";

export const ATTACHMENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf", "text/plain"]);
export const MAX_FILES = 6;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 18 * 1024 * 1024;

// Non-backtracking base64 character check (paired with length % 4 === 0).
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);

function matchesDeclaredMime(mimeType, header) {
  if (!header.length) return false;
  if (mimeType === "image/jpeg") return header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  if (mimeType === "image/png") return header.length >= 8 && header[0] === 0x89 && header.subarray(1, 4).toString("latin1") === "PNG" && header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a;
  if (mimeType === "image/webp") return header.length >= 12 && header.subarray(0, 4).toString("latin1") === "RIFF" && header.subarray(8, 12).toString("latin1") === "WEBP";
  if (mimeType === "image/heic" || mimeType === "image/heif") {
    return header.length >= 12 && header.subarray(4, 8).toString("latin1") === "ftyp" && HEIF_BRANDS.has(header.subarray(8, 12).toString("latin1"));
  }
  if (mimeType === "application/pdf") return header.subarray(0, 1024).includes(Buffer.from("%PDF-"));
  if (mimeType === "text/plain") return !header.includes(0);
  return false;
}

/** Validates base64 uploads sent as JSON: [{ name, mimeType, data }]. */
export function validateAttachments(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new AiError(400, "Attachments must be a list of files.", "VALIDATION_ERROR");
  if (input.length > MAX_FILES) throw new AiError(400, `Attach at most ${MAX_FILES} files at a time.`, "VALIDATION_ERROR");
  let total = 0;
  return input.map((file, index) => {
    const mimeType = String(file?.mimeType || "").toLowerCase().trim();
    if (!ATTACHMENT_TYPES.has(mimeType)) throw new AiError(400, `File ${index + 1}: only photos (JPG, PNG, WEBP, HEIC), PDF and .txt files are supported.`, "UNSUPPORTED_FILE");
    const data = typeof file?.data === "string" ? file.data.replace(/^data:[^,]*,/, "").replace(/\s+/g, "") : "";
    if (!data) throw new AiError(400, `File ${index + 1} could not be read. Try selecting it again.`, "VALIDATION_ERROR");
    const size = Math.floor((data.length * 3) / 4) - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
    if (size > MAX_FILE_BYTES) throw new AiError(413, `File ${index + 1} is larger than 10 MB. Use a smaller photo or split the PDF.`, "FILE_TOO_LARGE");
    if (data.length % 4 !== 0 || !BASE64_RE.test(data)) throw new AiError(400, `File ${index + 1} could not be read. Try selecting it again.`, "VALIDATION_ERROR");
    if (size <= 0) throw new AiError(400, `File ${index + 1} is empty.`, "VALIDATION_ERROR");
    total += size;
    if (total > MAX_TOTAL_BYTES) throw new AiError(413, "Files are larger than 18 MB in total. Send fewer pages at a time.", "FILE_TOO_LARGE");
    // Sniff magic bytes on the decoded prefix so a spoofed mimeType is rejected.
    const prefixBase64 = data.slice(0, mimeType === "application/pdf" || mimeType === "text/plain" ? 1400 : 48);
    const header = Buffer.from(prefixBase64, "base64");
    if (!matchesDeclaredMime(mimeType, header)) {
      throw new AiError(400, `File ${index + 1} does not match its declared ${mimeType} format.`, "UNSUPPORTED_FILE");
    }
    const name = String(file?.name || `file-${index + 1}`).replace(/[\u0000-\u001f\u007f/\\]/g, "_").slice(0, 120);
    return { name, mimeType, data, size };
  });
}

export const attachmentSummary = (files) => files.map(({ name, mimeType, size }) => ({ name, mime_type: mimeType, size }));
