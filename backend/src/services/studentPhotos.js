// One profile photo per student, stored in Neon with the rest of their profile
// and served from this server.
//
// The dashboard "Change Photo" button used to depend on a third-party upload
// host being configured and reachable from the phone; when that chain failed the
// student only saw "Failed to fetch" and kept their old picture. The photo now
// travels like every other profile field: straight to the Fire Counsel API, in
// the student's own Firebase session, and is served back from /media/avatar/…
import { getPool } from "../config/database.js";

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIME_TYPES = Object.freeze(["image/jpeg", "image/png", "image/webp"]);
const EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const AVATAR_FILE_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|png|webp)$/i;
/** The avatar URLs the profile API accepts: this server's own media path. */
export const AVATAR_PATH_RE = /^\/media\/avatar\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|webp)$/i;

/** Sniffs the real image type from the bytes; the client's claim is never trusted. */
export function avatarMimeType(buffer) {
  if (!buffer?.length) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer[0] === 0x89 && buffer.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (buffer.subarray(0, 4).toString("latin1") === "RIFF" && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

/** The stored path for one photo. The id changes on every upload, so no cache keeps a stale face. */
export function avatarPathFor(id, mimeType) {
  return `/media/avatar/${id}.${EXT[mimeType] || "jpg"}`;
}

/**
 * Stores (or replaces) the signed-in student's photo and returns its public path.
 * One row per student keeps hundreds of students inside a few megabytes.
 */
export async function saveStudentAvatar(db, { uid, buffer }) {
  const mimeType = avatarMimeType(buffer);
  if (!mimeType) throw Object.assign(new Error("Upload a JPG, PNG or WebP photo."), { status: 415, code: "UNSUPPORTED_FILE" });
  if (buffer.length > MAX_AVATAR_BYTES) {
    throw Object.assign(new Error("Your photo must be 2 MB or smaller. Choose a smaller picture."), { status: 413, code: "PHOTO_TOO_LARGE" });
  }
  const { rows } = await db.query(
    `INSERT INTO student_avatars (firebase_uid, mime_type, size_bytes, data)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (firebase_uid) DO UPDATE SET
       id = gen_random_uuid(), mime_type = EXCLUDED.mime_type,
       size_bytes = EXCLUDED.size_bytes, data = EXCLUDED.data, updated_at = now()
     RETURNING id`,
    [uid, mimeType, buffer.length, buffer]
  );
  return { url: avatarPathFor(rows[0].id, mimeType), mimeType, size: buffer.length };
}

/** Public reader for /media/avatar/<id>.<ext>. Photos are public; nothing else is. */
export function createStudentPhotoHandlers({ poolProvider = getPool, configured = () => Boolean(process.env.DATABASE_URL) } = {}) {
  return {
    async avatar(req, res, next) {
      const match = AVATAR_FILE_RE.exec(String(req.params.file || ""));
      if (!match || !configured()) return next();
      try {
        const { rows } = await poolProvider().query("SELECT mime_type, data FROM student_avatars WHERE id = $1", [match[1]]);
        const row = rows[0];
        if (!row || EXT[row.mime_type] !== match[2].toLowerCase()) return res.status(404).type("text/plain").send("Not found");
        res.set("Cache-Control", "public, max-age=31536000, immutable");
        res.set("X-Content-Type-Options", "nosniff");
        res.set("Cross-Origin-Resource-Policy", "same-site");
        res.type(row.mime_type);
        return res.send(Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data));
      } catch {
        return res.status(503).type("text/plain").send("Image temporarily unavailable");
      }
    }
  };
}
