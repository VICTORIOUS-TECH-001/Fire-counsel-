import test from "node:test";
import assert from "node:assert/strict";
import {
  StorageService,
  StorageError,
  buildObjectKey,
  sanitizeOriginalFilename,
  computeSha256,
  readR2Config
} from "../src/services/storage/index.js";

function makeTestService(overrides = {}) {
  const config = {
    configured: true,
    accountId: "0123456789abcdef0123456789abcdef",
    accessKeyId: "test-access-key-id",
    secretAccessKey: "test-secret-access-key",
    bucketName: "fire-counsel-test",
    endpoint: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    region: "auto",
    publicMediaDomain: "https://media.firecounsel.example",
    ...overrides.config
  };
  return new StorageService({
    config,
    clock: () => new Date("2026-12-26T12:00:00.000Z"),
    fetchImpl: overrides.fetchImpl || (async () => new Response(null, { status: 200 }))
  });
}

test("readR2Config detects unconfigured vs configured state", () => {
  const empty = readR2Config({});
  assert.equal(empty.configured, false);
  assert.equal(empty.endpoint, "");

  const full = readR2Config({
    R2_ACCOUNT_ID: "abc123",
    R2_ACCESS_KEY_ID: "key",
    R2_SECRET_ACCESS_KEY: "secret",
    R2_BUCKET_NAME: "my-bucket",
    R2_PUBLIC_MEDIA_DOMAIN: "https://cdn.example.com/"
  });
  assert.equal(full.configured, true);
  assert.equal(full.endpoint, "https://abc123.r2.cloudflarestorage.com");
  assert.equal(full.publicMediaDomain, "https://cdn.example.com");
});

test("buildObjectKey uses logical prefixes and unpredictable IDs", () => {
  const key = buildObjectKey("profile_avatar", "image/jpeg", "obj-123");
  assert.equal(key, "profiles/avatars/obj-123.jpg");

  const examKey = buildObjectKey("exam_submission", "application/pdf", "sub-999");
  assert.equal(examKey, "examinations/submissions/sub-999.pdf");

  assert.throws(() => buildObjectKey("unknown_category", "image/png", "x"), StorageError);
});

test("sanitizeOriginalFilename strips paths and control characters", () => {
  assert.equal(sanitizeOriginalFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeOriginalFilename("My Case Note?.pdf"), "My Case Note_.pdf");
});

test("validateUpload enforces MIME allowlists and size limits", () => {
  const svc = makeTestService();
  const ok = svc.validateUpload({
    category: "profile_avatar",
    mimeType: "image/png",
    sizeBytes: 1024 * 500
  });
  assert.equal(ok.mimeType, "image/png");
  assert.equal(ok.rule.defaultVisibility, "public");

  assert.throws(
    () => svc.validateUpload({ category: "profile_avatar", mimeType: "application/pdf", sizeBytes: 100 }),
    (err) => err instanceof StorageError && err.code === "INVALID_MIME_TYPE"
  );

  assert.throws(
    () => svc.validateUpload({ category: "profile_avatar", mimeType: "image/png", sizeBytes: 99 * 1024 * 1024 }),
    (err) => err instanceof StorageError && err.code === "FILE_TOO_LARGE"
  );
});

test("initiateUpload returns short-lived SigV4 presigned PUT URL", () => {
  const svc = makeTestService();
  const init = svc.initiateUpload({
    category: "messaging_document",
    originalFilename: "brief.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2048,
    ownerUserId: "user-42"
  });

  assert.equal(init.visibility, "private");
  assert.equal(init.ownerUserId, "user-42");
  assert.ok(init.objectKey.startsWith("messaging/documents/"));
  assert.ok(init.objectKey.endsWith(".pdf"));
  assert.ok(init.uploadUrl.includes("X-Amz-Algorithm=AWS4-HMAC-SHA256"));
  assert.ok(init.uploadUrl.includes("X-Amz-Signature="));
  assert.ok(init.uploadUrl.includes("X-Amz-Expires=900"));
});

test("resolvePublicUrl refuses private objects", () => {
  const svc = makeTestService();
  assert.equal(
    svc.resolvePublicUrl("profiles/avatars/abc.jpg", "public"),
    "https://media.firecounsel.example/profiles/avatars/abc.jpg"
  );
  assert.throws(
    () => svc.resolvePublicUrl("examinations/submissions/secret.pdf", "private"),
    (err) => err instanceof StorageError && err.code === "PRIVATE_OBJECT"
  );
});

test("assertOwnership allows owner or admin and rejects others", () => {
  const svc = makeTestService();
  const record = { owner_user_id: "student-1" };
  assert.equal(svc.assertOwnership(record, "student-1"), true);
  assert.equal(svc.assertOwnership(record, "admin-9", { isAdmin: true }), true);
  assert.throws(
    () => svc.assertOwnership(record, "student-2"),
    (err) => err instanceof StorageError && err.code === "FORBIDDEN"
  );
});

test("computeSha256 and verifyChecksum match identically", () => {
  const svc = makeTestService();
  const buf = Buffer.from("Fire Counsel legal document test payload");
  const digest = computeSha256(buf);
  assert.equal(digest.length, 64);
  assert.equal(svc.verifyChecksum(digest, digest), true);
  assert.equal(svc.verifyChecksum(digest, "0".repeat(64)), false);
});

test("headObject and deleteObject call signed R2 endpoints", async () => {
  const calls = [];
  const svc = makeTestService({
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method });
      if (init.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-length": "4096", "content-type": "application/pdf", etag: '"etag-1"' }
        });
      }
      return new Response(null, { status: 204 });
    }
  });

  const head = await svc.headObject("library/cases/abc.pdf");
  assert.equal(head.sizeBytes, 4096);
  assert.equal(head.mimeType, "application/pdf");
  assert.equal(head.etag, "etag-1");

  const del = await svc.deleteObject("library/cases/abc.pdf");
  assert.equal(del.deleted, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, "HEAD");
  assert.equal(calls[1].method, "DELETE");
});
