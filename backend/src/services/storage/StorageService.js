// Central StorageService for Cloudflare R2 (S3-compatible API).
// Uses Node.js built-in crypto for AWS SigV4 presigning & SHA-256 checksums,
// keeping R2 credentials strictly server-side with zero heavy SDK bloat.

import crypto from "node:crypto";
import { CATEGORY_RULES, readR2Config } from "./r2Config.js";

const DEFAULT_PRESIGN_EXPIRES_SECONDS = 900; // 15 minutes
const MAX_PRESIGN_EXPIRES_SECONDS = 3600; // 1 hour

export class StorageError extends Error {
  constructor(message, code = "STORAGE_ERROR", status = 500) {
    super(message);
    this.name = "StorageError";
    this.code = code;
    this.status = status;
  }
}

const MIME_EXTENSIONS = Object.freeze({
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/wav": "wav",
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/msword": "doc",
  "text/plain": "txt",
  "text/markdown": "md"
});

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value).digest();
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function formatAmzDate(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function buildSigningKey(secretAccessKey, dateStamp, region = "auto", service = "s3") {
  const kDate = hmac(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, "aws4_request");
}

/**
 * Generates an unpredictable object key under the category prefix.
 * Never uses the original filename as the sole identifier.
 */
export function buildObjectKey(category, mimeType, id = crypto.randomUUID()) {
  const rule = CATEGORY_RULES[category];
  if (!rule) {
    throw new StorageError(`Unsupported storage category: ${category}`, "INVALID_CATEGORY", 400);
  }
  const normalizedMime = String(mimeType || "").trim().toLowerCase();
  const ext = MIME_EXTENSIONS[normalizedMime] || "bin";
  const safeId = String(id).replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) {
    throw new StorageError("Object ID cannot be empty.", "INVALID_OBJECT_ID", 400);
  }
  return `${rule.prefix}/${safeId}.${ext}`;
}

export function sanitizeOriginalFilename(filename) {
  const base = String(filename || "file").split(/[\\/]/).pop() || "file";
  const cleaned = base.replace(/[\x00-\x1f\x7f<>:"|?*]/g, "_").trim();
  return (cleaned || "file").slice(0, 255);
}

export function computeSha256(buffer) {
  if (!buffer || (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array))) {
    throw new StorageError("Buffer is required for checksum calculation.", "INVALID_BUFFER", 400);
  }
  return sha256Hex(buffer);
}

export class StorageService {
  constructor({ config = readR2Config(), fetchImpl = fetch, clock = () => new Date() } = {}) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.clock = clock;
  }

  isConfigured() {
    return Boolean(this.config?.configured);
  }

  assertConfigured() {
    if (!this.isConfigured()) {
      throw new StorageError(
        "Cloudflare R2 storage is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME.",
        "R2_NOT_CONFIGURED",
        503
      );
    }
  }

  /**
   * Validates category, MIME type, and file size against CATEGORY_RULES.
   */
  validateUpload({ category, mimeType, sizeBytes }) {
    const rule = CATEGORY_RULES[category];
    if (!rule) {
      throw new StorageError(`Unknown storage category: ${category}`, "INVALID_CATEGORY", 400);
    }
    const normalizedMime = String(mimeType || "").trim().toLowerCase();
    if (!rule.allowedMimeTypes.includes(normalizedMime)) {
      throw new StorageError(
        `MIME type "${normalizedMime || "unknown"}" is not permitted for category "${category}".`,
        "INVALID_MIME_TYPE",
        400
      );
    }
    const size = Number(sizeBytes);
    if (!Number.isFinite(size) || size <= 0) {
      throw new StorageError("File size must be a positive number of bytes.", "INVALID_FILE_SIZE", 400);
    }
    if (size > rule.maxBytes) {
      throw new StorageError(
        `File exceeds maximum allowed size (${rule.maxBytes} bytes) for category "${category}".`,
        "FILE_TOO_LARGE",
        413
      );
    }
    return { rule, mimeType: normalizedMime, sizeBytes: Math.floor(size) };
  }

  /**
   * Verifies that a user owns a storage object record (or has admin privilege).
   */
  assertOwnership(record, userId, { isAdmin = false } = {}) {
    if (!record) {
      throw new StorageError("Storage object not found.", "OBJECT_NOT_FOUND", 404);
    }
    if (isAdmin) return true;
    if (!userId || record.owner_user_id !== userId) {
      throw new StorageError("You do not have permission to access this file.", "FORBIDDEN", 403);
    }
    return true;
  }

  /**
   * Verifies an expected SHA-256 checksum against the actual checksum.
   */
  verifyChecksum(expectedSha256, actualSha256) {
    if (!expectedSha256) return true;
    const expected = String(expectedSha256).trim().toLowerCase();
    const actual = String(actualSha256 || "").trim().toLowerCase();
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
  }

  /**
   * Builds a public URL for a public object key (never use for private objects).
   */
  resolvePublicUrl(objectKey, visibility = "public") {
    if (visibility !== "public") {
      throw new StorageError("Private objects cannot use a public media URL.", "PRIVATE_OBJECT", 403);
    }
    if (!this.config.publicMediaDomain) return null;
    const keyPath = String(objectKey || "").replace(/^\/+/, "").split("/").map(encodeRfc3986).join("/");
    return `${this.config.publicMediaDomain}/${keyPath}`;
  }

  /**
   * Generates an AWS SigV4 presigned URL for Cloudflare R2.
   */
  presignUrl({ method, objectKey, expiresInSeconds = DEFAULT_PRESIGN_EXPIRES_SECONDS, queryParams = {} }) {
    this.assertConfigured();
    const upperMethod = String(method || "GET").toUpperCase();
    const expires = Math.min(Math.max(Number(expiresInSeconds) || DEFAULT_PRESIGN_EXPIRES_SECONDS, 60), MAX_PRESIGN_EXPIRES_SECONDS);
    const { amzDate, dateStamp } = formatAmzDate(this.clock());
    const region = this.config.region || "auto";
    const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;

    const endpointUrl = new URL(this.config.endpoint);
    const host = endpointUrl.host;
    const encodedKey = String(objectKey).replace(/^\/+/, "").split("/").map(encodeRfc3986).join("/");
    const canonicalUri = `/${encodeRfc3986(this.config.bucketName)}/${encodedKey}`;

    const params = {
      ...queryParams,
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${this.config.accessKeyId}/${credentialScope}`,
      "X-Amz-Date": amzDate,
      "X-Amz-Expires": String(expires),
      "X-Amz-SignedHeaders": "host"
    };

    const canonicalQueryString = Object.keys(params)
      .sort()
      .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(String(params[k]))}`)
      .join("&");

    const canonicalHeaders = `host:${host}\n`;
    const canonicalRequest = [
      upperMethod,
      canonicalUri,
      canonicalQueryString,
      canonicalHeaders,
      "host",
      "UNSIGNED-PAYLOAD"
    ].join("\n");

    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join("\n");

    const signingKey = buildSigningKey(this.config.secretAccessKey, dateStamp, region, "s3");
    const signature = crypto.createHmac("sha256", signingKey).update(stringToSign).digest("hex");

    const base = `${endpointUrl.protocol}//${host}${canonicalUri}`;
    return `${base}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  }

  /**
   * Authorizes a direct-to-R2 PUT upload and returns the object metadata + presigned URL.
   */
  initiateUpload({ category, originalFilename, mimeType, sizeBytes, ownerUserId = null, visibility, expiresInSeconds = DEFAULT_PRESIGN_EXPIRES_SECONDS }) {
    const { rule, mimeType: normalizedMime, sizeBytes: validatedSize } = this.validateUpload({
      category,
      mimeType,
      sizeBytes
    });
    const objectId = crypto.randomUUID();
    const objectKey = buildObjectKey(category, normalizedMime, objectId);
    const resolvedVisibility = visibility || rule.defaultVisibility;
    const safeFilename = sanitizeOriginalFilename(originalFilename);
    const uploadUrl = this.presignUrl({
      method: "PUT",
      objectKey,
      expiresInSeconds
    });

    return {
      objectId,
      objectKey,
      bucketName: this.config.bucketName,
      ownerUserId,
      originalFilename: safeFilename,
      mimeType: normalizedMime,
      sizeBytes: validatedSize,
      storageCategory: category,
      visibility: resolvedVisibility,
      uploadUrl,
      expiresInSeconds
    };
  }

  /**
   * Returns a short-lived presigned GET URL for private/authenticated objects.
   */
  createDownloadUrl({ objectKey, expiresInSeconds = DEFAULT_PRESIGN_EXPIRES_SECONDS }) {
    return this.presignUrl({
      method: "GET",
      objectKey,
      expiresInSeconds
    });
  }

  /**
   * Reads an object's body back from R2 via a short-lived signed GET request.
   * Returns null when the object does not exist.
   */
  async getObject(objectKey) {
    this.assertConfigured();
    const key = String(objectKey || "").replace(/^\/+/, "");
    if (!key) throw new StorageError("objectKey is required.", "INVALID_OBJECT_KEY", 400);
    const url = this.presignUrl({ method: "GET", objectKey: key, expiresInSeconds: 120 });
    const response = await this.fetchImpl(url, { method: "GET" });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new StorageError(`R2 GET failed with status ${response.status}.`, "R2_GET_FAILED", 502);
    }
    return Buffer.from(await response.arrayBuffer());
  }

  /**
   * Verifies object existence and retrieves size/ETag/Content-Type via signed HEAD request.
   */
  async headObject(objectKey) {
    const url = this.presignUrl({ method: "HEAD", objectKey, expiresInSeconds: 120 });
    const response = await this.fetchImpl(url, { method: "HEAD" });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new StorageError(`R2 HEAD failed with status ${response.status}.`, "R2_HEAD_FAILED", 502);
    }
    return {
      objectKey,
      sizeBytes: Number(response.headers.get("content-length") || 0),
      mimeType: response.headers.get("content-type") || "application/octet-stream",
      etag: (response.headers.get("etag") || "").replace(/"/g, "")
    };
  }

  async exists(objectKey) {
    const info = await this.headObject(objectKey);
    return Boolean(info);
  }

  /**
   * Uploads a Buffer directly from the backend (used by migration scripts and server-side generators).
   */
  async putObject({ objectKey, body, mimeType = "application/octet-stream" }) {
    const url = this.presignUrl({ method: "PUT", objectKey, expiresInSeconds: 300 });
    const response = await this.fetchImpl(url, {
      method: "PUT",
      headers: { "Content-Type": mimeType },
      body
    });
    if (!response.ok) {
      throw new StorageError(`R2 PUT failed with status ${response.status}.`, "R2_PUT_FAILED", 502);
    }
    return {
      objectKey,
      etag: (response.headers.get("etag") || "").replace(/"/g, ""),
      sizeBytes: body.length,
      checksumSha256: computeSha256(body)
    };
  }

  /**
   * Deletes an object from R2 via signed DELETE request.
   */
  async deleteObject(objectKey) {
    const url = this.presignUrl({ method: "DELETE", objectKey, expiresInSeconds: 120 });
    const response = await this.fetchImpl(url, { method: "DELETE" });
    if (response.status !== 204 && response.status !== 200 && response.status !== 404) {
      throw new StorageError(`R2 DELETE failed with status ${response.status}.`, "R2_DELETE_FAILED", 502);
    }
    return { deleted: true, objectKey };
  }

  /**
   * Initiates an S3-compatible multipart upload for large files (videos, textbooks).
   */
  async initiateMultipartUpload({ category, originalFilename, mimeType, sizeBytes, ownerUserId = null, visibility }) {
    const { rule, mimeType: normalizedMime, sizeBytes: validatedSize } = this.validateUpload({
      category,
      mimeType,
      sizeBytes
    });
    const objectId = crypto.randomUUID();
    const objectKey = buildObjectKey(category, normalizedMime, objectId);
    const url = this.presignUrl({ method: "POST", objectKey, queryParams: { uploads: "" }, expiresInSeconds: 300 });
    const response = await this.fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": normalizedMime }
    });
    if (!response.ok) {
      throw new StorageError(`R2 multipart initiation failed (${response.status}).`, "R2_MULTIPART_INIT_FAILED", 502);
    }
    const xml = await response.text();
    const match = xml.match(/<UploadId>([^<]+)<\/UploadId>/);
    if (!match) {
      throw new StorageError("R2 multipart initiation did not return an UploadId.", "R2_MULTIPART_INIT_FAILED", 502);
    }
    return {
      objectId,
      objectKey,
      uploadId: match[1],
      bucketName: this.config.bucketName,
      ownerUserId,
      originalFilename: sanitizeOriginalFilename(originalFilename),
      mimeType: normalizedMime,
      sizeBytes: validatedSize,
      storageCategory: category,
      visibility: visibility || rule.defaultVisibility
    };
  }

  /**
   * Generates a presigned URL for uploading a single part in a multipart upload.
   */
  createMultipartPartUrl({ objectKey, uploadId, partNumber, expiresInSeconds = DEFAULT_PRESIGN_EXPIRES_SECONDS }) {
    const num = Number(partNumber);
    if (!Number.isInteger(num) || num < 1 || num > 10000) {
      throw new StorageError("partNumber must be an integer between 1 and 10000.", "INVALID_PART_NUMBER", 400);
    }
    return this.presignUrl({
      method: "PUT",
      objectKey,
      expiresInSeconds,
      queryParams: { partNumber: String(num), uploadId }
    });
  }

  /**
   * Aborts an incomplete multipart upload to avoid orphaned storage costs.
   */
  async abortMultipartUpload({ objectKey, uploadId }) {
    const url = this.presignUrl({
      method: "DELETE",
      objectKey,
      expiresInSeconds: 120,
      queryParams: { uploadId }
    });
    const response = await this.fetchImpl(url, { method: "DELETE" });
    if (response.status !== 204 && response.status !== 200 && response.status !== 404) {
      throw new StorageError(`R2 multipart abort failed (${response.status}).`, "R2_MULTIPART_ABORT_FAILED", 502);
    }
    return { aborted: true, objectKey, uploadId };
  }
}
