# Fire Counsel — Cloudflare R2 Migration & Operations Guide

## 1. Architecture Summary

```text
Browser / Mobile Client
   │
   ├─ 1. Authenticated request (Firebase ID Token)
   ▼
Fire Counsel Backend (Render / Node.js)
   │  • verifyFirebaseToken
   │  • StorageService (backend/src/services/storage/)
   │  • Ownership, category, MIME & size validation
   │  • SigV4 presigned URL generation (15-min TTL)
   ▼
Neon PostgreSQL (metadata, relationships, RAG chunks, exams)
   │  • storage_objects (object_key, bucket_name, owner_user_id, checksum_sha256, visibility, status)
   │  • storage_object_links (many-to-many entity attachment links)
   ▼
Cloudflare R2 (actual binary files & media)
   • Direct-to-R2 browser PUT via presigned URL
   • Progressive MP4/audio delivery via HTTP range requests
   • Private files: short-lived presigned GET only
   • Public files: served via R2_PUBLIC_MEDIA_DOMAIN (Cloudflare CDN)
```

---

## 2. Bucket Setup & Environments

Create **two separate buckets** in Cloudflare R2:
- `fire-counsel-dev` (development / staging)
- `fire-counsel-prod` (production)

Configure an R2 API Token with **Object Read & Write** scoped strictly to the target bucket. Set these variables in Render (never in frontend code or Git):

| Variable | Required | Description |
|---|---|---|
| `R2_ACCOUNT_ID` | Yes | 32-char Cloudflare account ID |
| `R2_ACCESS_KEY_ID` | Yes | R2 S3-compatible access key ID |
| `R2_SECRET_ACCESS_KEY` | Yes | R2 S3-compatible secret access key |
| `R2_BUCKET_NAME` | Yes | Target bucket (`fire-counsel-dev` or `fire-counsel-prod`) |
| `R2_ENDPOINT` | No | Optional override; defaults to `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com` |
| `R2_PUBLIC_MEDIA_DOMAIN` | For public assets | Custom domain bound to the bucket (e.g. `https://media.firecounsel.com`) |

---

## 3. CORS Policy (Direct-to-R2 Browser Uploads)

Apply a restrictive CORS policy in the Cloudflare R2 bucket settings for the actual Fire Counsel origins only:

```json
[
  {
    "AllowedOrigins": [
      "https://fire-counsel-2.onrender.com",
      "http://localhost:8080",
      "http://127.0.0.1:8080"
    ],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type", "Content-Length", "Content-MD5"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Range"],
    "MaxAgeSeconds": 3600
  }
]
```

---

## 4. Object Key Prefixes

```text
profiles/avatars/         profiles/covers/
social/posts/             social/videos/             social/attachments/
articles/covers/          articles/attachments/
messaging/images/         messaging/audio/           messaging/documents/
library/textbooks/        library/cases/             library/legislation/
library/past-questions/
examinations/questions/   examinations/answer-scripts/ examinations/submissions/
audio-lessons/            generated-documents/       processing/
```

Every object uses a UUID-based key (`<prefix>/<uuid>.<ext>`). The original filename is stored only as metadata in `storage_objects.original_filename`.

---

## 5. Phased Rollout & Migration Checklist

1. **Phase 1 (Complete):** Repository storage audit (`docs/r2-storage-audit.md`).
2. **Phase 2 (Complete):** R2 config, central `StorageService` with SigV4 presigning & unit tests (`backend/src/services/storage/`, `backend/test/storageService.test.js`).
3. **Phase 3 (Schema Ready):** Apply additive migration `backend/migrations/028_storage_objects.sql` via `npm --prefix backend run db:migrate`.
4. **Phase 4–6 (Feature Rollout):**
   - Wire student profile avatars/covers and social media posts to `StorageService`.
   - Wire publications/articles and reading-group chat attachments (verifying group membership before issuing signed GET URLs).
   - Wire legal library uploads (`adminDocuments.js`, `cases/storage.js`) and examination submissions (`exams.js`).
   - Update Helmet CSP in `backend/src/website.js` to allow `R2_PUBLIC_MEDIA_DOMAIN`.
5. **Phase 7 (Data Migration):**
   - Backfill existing `site_images`, `uploaded_files`, `exam_uploads`, `reading_group_chat_files`, and `case_portal_files` in resumable batches.
   - Verify byte size and SHA-256 checksum on every migrated object before updating metadata.
   - Keep legacy Neon `bytea` and Supabase buckets intact during the rollback window.
6. **Phase 8 (Verification & Monitoring):**
   - Run full regression tests for auth, profiles, social, articles, chat privacy, RAG search, and exam marking.
   - Monitor R2 Class A/B operations, total storage GB, egress, failed uploads, and Neon database size.

---

## 6. Rollback Procedure

Because `028_storage_objects.sql` is strictly additive and legacy columns (`data`, `file_data`, `pdf_url`, `featured_image_url`) are **not** dropped during migration:

1. Disable direct-to-R2 writes on the affected feature route.
2. Fall back to reading legacy `bytea` / Supabase URLs for historical records.
3. No data is lost because source files are retained until post-migration verification completes.

---

## 7. Cost Monitoring (~1,000 Students)

- Cloudflare R2 has **zero egress fees**.
- Add a lifecycle rule on `processing/` to expire temporary files after 7 days.
- Add a cleanup task for expired `messaging/` attachments matching `reading_group_chat_files.expires_at`.
- Set Cloudflare billing notifications for unexpected Class A (writes/lists) or Class B (reads) spikes.
- Do **not** add Backblaze B2 or Cloudflare Stream until traffic/revenue justifies it.
