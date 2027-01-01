// Publications storage. Two halves, one of each:
//
//   Neon    — metadata (title, slug, category, author, SEO, dates, views…).
//   R2      — the article body (articles/content/<id>.md) and the featured image
//     (articles/covers/<id>.<ext>). Images keep their public URL so social
//     crawlers can fetch them without authentication; content objects are
//     private and only ever read server-side through the public API.
//
// When R2 is unavailable (local development, static preview) the article body
// is stored in the legacy publication table columns instead, so the editor,
// the public API and the SSR pages still work. New rows written while R2 is
// configured never land in the legacy columns.
import { randomUUID } from "node:crypto";
import { createStorageService, buildObjectKey } from "../storage/index.js";

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const CONTENT_MIME = "text/markdown";
const CONTENT_MAX_BYTES = 200 * 1024;

export function imageTypeFromBuffer(buffer) {
  if (!buffer?.length) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer[0] === 0x89 && buffer.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export function supabaseStorageConfig(env = process.env) {
  const url = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = String(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "").trim();
  return url && key ? { url, key } : null;
}

export async function uploadToSupabaseStorage(buffer, type, { fetchImpl = fetch, env = process.env } = {}) {
  const config = supabaseStorageConfig(env);
  if (!config) return null;
  const path = `${randomUUID()}.${EXT[type]}`;
  const response = await fetchImpl(`${config.url}/storage/v1/object/publication-images/${path}`, {
    method: "POST",
    headers: { apikey: config.key, Authorization: `Bearer ${config.key}`, "Content-Type": type },
    body: buffer
  });
  if (!response.ok) throw new Error(`Supabase Storage upload failed (${response.status}).`);
  return `${config.url}/storage/v1/object/public/publication-images/${path}`;
}

/** Object key for the article body. One object per article, replaced on edit. */
export function articleContentObjectKey(id) {
  const safeId = String(id || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new Error("Article id is required for content storage.");
  return buildObjectKey("article_content", CONTENT_MIME, safeId);
}

/** Write the article body to R2. Returns { contentKey, storage: "r2" }. */
export async function putArticleContent({ id, markdown, env = process.env, fetchImpl = fetch } = {}) {
  const body = String(markdown || "");
  if (!body.trim()) throw Object.assign(new Error("Article content is required."), { status: 400, code: "VALIDATION_ERROR" });
  if (Buffer.byteLength(body) > CONTENT_MAX_BYTES) throw Object.assign(new Error("Article content is larger than 200 KB."), { status: 413, code: "FILE_TOO_LARGE" });
  const r2 = createStorageService(env, { fetchImpl });
  if (!r2.isConfigured()) return null;
  const contentKey = articleContentObjectKey(id);
  const buffer = Buffer.from(body, "utf8");
  const stored = await r2.putObject({ objectKey: contentKey, body: buffer, mimeType: CONTENT_MIME });
  return { contentKey: stored.objectKey, storage: "r2" };
}

/** Read the article body back from R2. Returns the markdown string or null. */
export async function getArticleContent({ contentKey, env = process.env, fetchImpl = fetch } = {}) {
  const key = String(contentKey || "").replace(/^\/+/, "");
  if (!key) return null;
  const r2 = createStorageService(env, { fetchImpl });
  if (!r2.isConfigured()) return null;
  const body = await r2.getObject(key);
  if (!body) return null;
  return body.toString("utf8");
}

/** Remove the article body from R2. Best effort — never throws. */
export async function deleteArticleContent({ contentKey, env = process.env, fetchImpl = fetch } = {}) {
  const key = String(contentKey || "").replace(/^\/+/, "");
  if (!key) return;
  try {
    const r2 = createStorageService(env, { fetchImpl });
    if (r2.isConfigured()) await r2.deleteObject(key);
  } catch (error) {
    console.error("R2 article content delete failed:", error.message);
  }
}

/**
 * Upload a validated image buffer. Returns { url, storage: "r2"|"supabase"|"neon", objectKey? }.
 * R2 (public) is the primary destination; Supabase and the Neon media store
 * are kept as the preview/legacy fallbacks so image upload never breaks.
 */
export async function uploadPublicationImage(buffer, { poolProvider, env = process.env, fetchImpl = fetch } = {}) {
  const type = imageTypeFromBuffer(buffer);
  if (!type) { const error = new Error("Upload a JPG, PNG or WEBP photo."); error.status = 415; throw error; }
  if (buffer.length > 8 * 1024 * 1024) { const error = new Error("This photo is larger than 8 MB."); error.status = 413; throw error; }
  const r2 = createStorageService(env, { fetchImpl });
  if (r2.isConfigured() && r2.config.publicMediaDomain) {
    try {
      const objectKey = buildObjectKey("article_cover", type);
      await r2.putObject({ objectKey, body: buffer, mimeType: type });
      const url = r2.resolvePublicUrl(objectKey, "public");
      if (url) return { url, storage: "r2", objectKey };
    } catch (error) {
      console.error("R2 publication image upload failed, falling back:", error.message);
    }
  }
  const supabaseUrl = await uploadToSupabaseStorage(buffer, type, { fetchImpl, env }).catch((error) => {
    console.error("Supabase Storage upload failed, falling back to Neon media:", error.message);
    return null;
  });
  if (supabaseUrl) return { url: supabaseUrl, storage: "supabase" };
  if (!poolProvider) { const error = new Error("Image storage is not configured on this server."); error.status = 503; throw error; }
  const { rows } = await poolProvider().query(
    "INSERT INTO site_images (file_name, mime_type, size_bytes, data, uploaded_by) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [`publication-${randomUUID()}`, type, buffer.length, buffer, "publications-admin"]
  );
  return { url: `/media/${rows[0].id}.${EXT[type]}`, storage: "neon" };
}
