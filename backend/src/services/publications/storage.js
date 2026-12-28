// Featured-image storage for Publications.
//
// Primary: Supabase Storage (public "publication-images" bucket) when
// SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) are set.
// The backend uploads with the service key; public URLs are returned so
// social crawlers can fetch them without authentication.
// Fallback: the existing Neon site_images table, served as /media/<id>.<ext>
// (the same path the homepage slide photos use). No database at all -> 503.
import { randomUUID } from "node:crypto";
import { createStorageService, buildObjectKey } from "../storage/index.js";

const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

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

/** Upload a validated image buffer. Returns { url, storage: "r2"|"supabase"|"neon", objectKey? }. */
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
