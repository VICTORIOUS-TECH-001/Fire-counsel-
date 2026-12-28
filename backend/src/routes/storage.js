// Central authenticated Cloudflare R2 storage API routes.
// Mount at /api/v1/storage. Every route enforces Firebase Auth (except public
// media resolution where handled separately) and validates ownership, category,
// MIME type, and file size server-side before issuing short-lived SigV4 URLs.

import { Router } from "express";
import { createStorageService, StorageError } from "../services/storage/index.js";
import { runR2Migration } from "../services/storage/migrate.js";

function handleStorageError(res, error) {
  if (error instanceof StorageError) {
    return res.status(error.status).json({ error: error.message, code: error.code });
  }
  console.error("Storage route error:", error?.message || error);
  return res.status(500).json({ error: "Storage request failed.", code: "STORAGE_INTERNAL_ERROR" });
}

function getUserId(req) {
  return req.user?.uid || req.user?.id || null;
}

function isAdminUser(req) {
  return Boolean(req.user?.admin === true || req.user?.role === "admin");
}

export function createStorageRouter({
  env = process.env,
  poolProvider,
  configured = () => Boolean(String(env.DATABASE_URL || "").trim()),
  storageService = createStorageService(env)
} = {}) {
  const router = Router();

  // Safe health/status check (never exposes credentials or endpoints).
  router.get("/status", (_req, res) => {
    const cfg = storageService.config;
    res.json({
      provider: "cloudflare-r2",
      configured: storageService.isConfigured(),
      bucketConfigured: Boolean(cfg?.bucketName),
      publicDomainConfigured: Boolean(cfg?.publicMediaDomain)
    });
  });

  // 1. Authorize direct-to-R2 PUT upload and record pending metadata in Neon.
  router.post("/upload-url", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });

      const { category, originalFilename, mimeType, sizeBytes, visibility, relatedEntityType, relatedEntityId } = req.body || {};
      const init = storageService.initiateUpload({
        category,
        originalFilename,
        mimeType,
        sizeBytes,
        ownerUserId: userId,
        visibility
      });

      if (configured() && poolProvider) {
        await poolProvider().query(
          `INSERT INTO storage_objects (
            id, object_key, bucket_name, owner_user_id, original_filename,
            mime_type, size_bytes, storage_category, visibility, upload_status,
            related_entity_type, related_entity_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10, $11)`,
          [
            init.objectId,
            init.objectKey,
            init.bucketName,
            userId,
            init.originalFilename,
            init.mimeType,
            init.sizeBytes,
            init.storageCategory,
            init.visibility,
            relatedEntityType || null,
            relatedEntityId || null
          ]
        );
      }

      return res.status(201).json({
        objectId: init.objectId,
        objectKey: init.objectKey,
        uploadUrl: init.uploadUrl,
        expiresInSeconds: init.expiresInSeconds,
        visibility: init.visibility,
        mimeType: init.mimeType,
        sizeBytes: init.sizeBytes
      });
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 2. Verify completed direct upload against R2 HEAD and mark verified in Neon.
  router.post("/complete", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });

      const { objectId, checksumSha256 } = req.body || {};
      if (!objectId) return res.status(400).json({ error: "objectId is required.", code: "OBJECT_ID_REQUIRED" });
      if (!configured() || !poolProvider) {
        return res.status(503).json({ error: "Database is not configured.", code: "DB_NOT_CONFIGURED" });
      }

      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT * FROM storage_objects WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [objectId]
      );
      const record = rows[0];
      storageService.assertOwnership(record, userId, { isAdmin: isAdminUser(req) });

      const head = await storageService.headObject(record.object_key);
      if (!head) {
        return res.status(404).json({ error: "Uploaded object was not found in R2.", code: "R2_OBJECT_MISSING" });
      }

      const updated = await db.query(
        `UPDATE storage_objects
            SET upload_status = 'verified',
                size_bytes = $2,
                checksum_sha256 = COALESCE($3, checksum_sha256),
                updated_at = now()
          WHERE id = $1
          RETURNING id, object_key, original_filename, mime_type, size_bytes, storage_category, visibility, upload_status, created_at`,
        [objectId, head.sizeBytes || record.size_bytes, checksumSha256 || null]
      );

      const obj = updated.rows[0];
      const publicUrl = obj.visibility === "public"
        ? storageService.resolvePublicUrl(obj.object_key, "public")
        : null;

      return res.json({
        object: obj,
        publicUrl
      });
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 3. Resolve a download URL (public domain for public objects, short-lived signed GET for private).
  router.get("/:objectId/download-url", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!configured() || !poolProvider) {
        return res.status(503).json({ error: "Database is not configured.", code: "DB_NOT_CONFIGURED" });
      }

      const { rows } = await poolProvider().query(
        `SELECT * FROM storage_objects WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [req.params.objectId]
      );
      const record = rows[0];
      if (!record) {
        return res.status(404).json({ error: "Storage object not found.", code: "OBJECT_NOT_FOUND" });
      }

      if (record.visibility === "public") {
        const publicUrl = storageService.resolvePublicUrl(record.object_key, "public");
        if (publicUrl) {
          return res.json({ url: publicUrl, visibility: "public", expiresInSeconds: null });
        }
      } else {
        storageService.assertOwnership(record, userId, { isAdmin: isAdminUser(req) });
      }

      const expiresInSeconds = 900;
      const signedUrl = storageService.createDownloadUrl({
        objectKey: record.object_key,
        expiresInSeconds
      });
      return res.json({ url: signedUrl, visibility: record.visibility, expiresInSeconds });
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 4. Delete an object from R2 and soft-delete metadata in Neon.
  router.delete("/:objectId", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });
      if (!configured() || !poolProvider) {
        return res.status(503).json({ error: "Database is not configured.", code: "DB_NOT_CONFIGURED" });
      }

      const db = poolProvider();
      const { rows } = await db.query(
        `SELECT * FROM storage_objects WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
        [req.params.objectId]
      );
      const record = rows[0];
      storageService.assertOwnership(record, userId, { isAdmin: isAdminUser(req) });

      await storageService.deleteObject(record.object_key);
      await db.query(
        `UPDATE storage_objects SET upload_status = 'deleted', deleted_at = now(), updated_at = now() WHERE id = $1`,
        [record.id]
      );
      return res.json({ deleted: true, objectId: record.id });
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 5. Multipart upload initiation (for large videos / textbooks).
  router.post("/multipart/initiate", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });

      const { category, originalFilename, mimeType, sizeBytes, visibility } = req.body || {};
      const init = await storageService.initiateMultipartUpload({
        category,
        originalFilename,
        mimeType,
        sizeBytes,
        ownerUserId: userId,
        visibility
      });

      if (configured() && poolProvider) {
        await poolProvider().query(
          `INSERT INTO storage_objects (
            id, object_key, bucket_name, owner_user_id, original_filename,
            mime_type, size_bytes, storage_category, visibility, upload_status, multipart_upload_id
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10)`,
          [
            init.objectId,
            init.objectKey,
            init.bucketName,
            userId,
            init.originalFilename,
            init.mimeType,
            init.sizeBytes,
            init.storageCategory,
            init.visibility,
            init.uploadId
          ]
        );
      }

      return res.status(201).json(init);
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 6. Presigned URL for a single multipart upload part.
  router.post("/multipart/part-url", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });

      const { objectKey, uploadId, partNumber } = req.body || {};
      if (!objectKey || !uploadId || !partNumber) {
        return res.status(400).json({ error: "objectKey, uploadId, and partNumber are required.", code: "INVALID_PART_REQUEST" });
      }
      const url = storageService.createMultipartPartUrl({ objectKey, uploadId, partNumber });
      return res.json({ url, partNumber: Number(partNumber), expiresInSeconds: 900 });
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 7. Abort an incomplete multipart upload.
  router.post("/multipart/abort", async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ error: "Authentication required.", code: "AUTH_REQUIRED" });

      const { objectKey, uploadId } = req.body || {};
      if (!objectKey || !uploadId) {
        return res.status(400).json({ error: "objectKey and uploadId are required.", code: "INVALID_ABORT_REQUEST" });
      }
      const result = await storageService.abortMultipartUpload({ objectKey, uploadId });
      return res.json(result);
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  // 8. Admin-only Neon bytea -> Cloudflare R2 batch migration endpoint
  // (for deployments without shell access, e.g. Render Free plan).
  router.post("/admin/migrate", async (req, res) => {
    try {
      if (!isAdminUser(req)) {
        return res.status(403).json({ error: "Administrator access required.", code: "ADMIN_REQUIRED" });
      }
      if (!configured() || !poolProvider) {
        return res.status(503).json({ error: "Database is not configured.", code: "DB_NOT_CONFIGURED" });
      }
      const { dryRun = true, source = "all", batchSize = 10 } = req.body || {};
      const summary = await runR2Migration({
        pool: poolProvider(),
        storage: storageService,
        source: String(source || "all"),
        batchSize: Math.max(1, Math.min(50, Number(batchSize) || 10)),
        dryRun: Boolean(dryRun)
      });
      return res.json(summary);
    } catch (error) {
      return handleStorageError(res, error);
    }
  });

  return router;
}
