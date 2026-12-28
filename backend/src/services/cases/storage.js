// Judgment PDF storage for the Case Portal.
//
// Primary: Supabase Storage, public "case-files" bucket, when SUPABASE_URL and
// a service key are configured (the same configuration Publications uses for
// featured images). The service key never reaches the browser.
// Fallback: the case_portal_files table in Neon, streamed by our own
// /case-files/<slug>.pdf route. Either way the public URL is stable.
import { randomUUID } from "node:crypto";
import { supabaseStorageConfig } from "../publications/storage.js";
import { createStorageService, buildObjectKey } from "../storage/index.js";
import { CaseError, CASE_FILE_MAX_BYTES } from "./core.js";

export const CASE_FILE_BUCKET = "case-files";

/** A real PDF starts with "%PDF-". A renamed .docx does not, and is refused. */
export function isPdfBuffer(buffer) {
  return Boolean(buffer?.length > 4 && buffer.subarray(0, 5).toString("latin1") === "%PDF-");
}

export function validateCaseFile(buffer) {
  if (!buffer?.length) throw new CaseError("Choose a PDF file first.", "FILE_REQUIRED");
  if (!isPdfBuffer(buffer)) throw new CaseError("That file is not a PDF. Export the judgment as PDF and try again.", "FILE_NOT_PDF", 415);
  if (buffer.length > CASE_FILE_MAX_BYTES) {
    throw new CaseError(`This PDF is larger than ${Math.round(CASE_FILE_MAX_BYTES / (1024 * 1024))} MB. Split the judgment and upload the part you need.`, "FILE_TOO_LARGE", 413);
  }
  return true;
}

export function safeFileName(name, fallback = "judgment.pdf") {
  // No path separators, no control characters, no leading dots: the name is
  // shown to a reader and used in Content-Disposition, never as a path.
  const raw = String(name || "").replace(/[\\/\u0000-\u001f]/g, "").replace(/^\.+/, "").trim().slice(0, 160);
  if (!raw) return fallback;
  return raw.toLowerCase().endsWith(".pdf") ? raw : `${raw}.pdf`;
}

async function uploadToSupabase(buffer, { caseId, fetchImpl = fetch, env = process.env }) {
  const config = supabaseStorageConfig(env);
  if (!config) return null;
  const path = `${caseId || "case"}/${randomUUID()}.pdf`;
  const response = await fetchImpl(`${config.url}/storage/v1/object/${CASE_FILE_BUCKET}/${path}`, {
    method: "POST",
    headers: {
      apikey: config.key,
      Authorization: `Bearer ${config.key}`,
      "Content-Type": "application/pdf",
      "x-upsert": "true"
    },
    body: buffer
  });
  if (!response.ok) throw new Error(`Supabase Storage upload failed (${response.status}).`);
  return `${config.url}/storage/v1/object/public/${CASE_FILE_BUCKET}/${path}`;
}

/**
 * Saves one PDF. Returns the metadata that legal_cases keeps:
 * { storage: "supabase"|"neon", url, file_name, mime_type, size_bytes }.
 */
export async function saveCaseFile(buffer, { poolProvider, caseId, fileName = "judgment.pdf", pageCount = null, createdBy = "cases-admin", env = process.env, fetchImpl = fetch } = {}) {
  validateCaseFile(buffer);
  const name = safeFileName(fileName);
  const base = { file_name: name, mime_type: "application/pdf", size_bytes: buffer.length, page_count: pageCount };
  const r2 = createStorageService(env, { fetchImpl });
  if (r2.isConfigured() && r2.config.publicMediaDomain) {
    try {
      const objectKey = buildObjectKey("library_case", "application/pdf");
      await r2.putObject({ objectKey, body: buffer, mimeType: "application/pdf" });
      const url = r2.resolvePublicUrl(objectKey, "public");
      if (url) return { ...base, storage: "r2", url, objectKey };
    } catch (error) {
      console.error("R2 case file upload failed, falling back:", error.message);
    }
  }
  const supabaseUrl = await uploadToSupabase(buffer, { caseId, fetchImpl, env }).catch((error) => {
    console.error("Supabase case file upload failed, falling back to Neon:", error.message);
    return null;
  });
  if (supabaseUrl) return { ...base, storage: "supabase", url: supabaseUrl };
  if (!poolProvider) throw new CaseError("File storage is not configured on this server.", "STORAGE_NOT_CONFIGURED", 503);
  const db = poolProvider();
  await db.query("DELETE FROM case_portal_files WHERE case_id = $1", [caseId]);
  await db.query(
    `INSERT INTO case_portal_files (case_id, file_name, mime_type, size_bytes, page_count, data, created_by)
     VALUES ($1, $2, 'application/pdf', $3, $4, $5, $6)`,
    [caseId, name, buffer.length, pageCount, buffer, createdBy]);
  return { ...base, storage: "neon", url: null };
}

/**
 * The bytes (or the Supabase redirect) for a published case.
 * Returns { redirect } or { buffer, file_name, size_bytes }.
 */
export async function readCaseFile({ poolProvider, configured, record }) {
  if (!record?.pdf_storage) return null;
  if ((record.pdf_storage === "r2" || record.pdf_storage === "supabase") && record.pdf_url) return { redirect: record.pdf_url };
  if (!configured()) return null;
  const { rows } = await poolProvider().query(
    `SELECT data, file_name, size_bytes FROM case_portal_files
      WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1`, [record.id]);
  if (!rows.length) return null;
  return { buffer: Buffer.from(rows[0].data), file_name: rows[0].file_name, size_bytes: Number(rows[0].size_bytes || 0) };
}
