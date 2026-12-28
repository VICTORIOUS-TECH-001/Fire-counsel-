# Fire Counsel — Storage Audit Report (Phase 1)

**Date:** 2026-12-26  
**Target Architecture:** Cloudflare R2 (primary object storage) + Neon PostgreSQL (relational metadata & relationships)  
**Target Scale:** ~1,000 registered students (initial launch)

---

## 1. Executive Summary

Contrary to the common assumption that all files live in Firebase Storage, inspecting the repository reveals that **Firebase Storage is NOT used in production** for application uploads (as noted in `backend/migrations/003_site_and_documents.sql`: *"Firebase Storage now needs the paid Blaze plan, so the original files and website photos are kept in Neon instead."*).

Instead, Fire Counsel currently stores binary files across **three locations**:

1. **Neon PostgreSQL (`bytea` columns)** — primary fallback & active store for uploaded documents, site images, exam answer scripts, reading group chat files, and case PDFs (capped at `FILE_STORAGE_LIMIT_MB=350`).
2. **Supabase Storage** — optional primary store when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are configured:
   - Public bucket: `publication-images` (article featured images)
   - Public bucket: `case-files` (Case Portal judgment PDFs)
3. **Cloudflare R2 (already partially present)** — public development endpoint `https://pub-8f421f9b11d64c18bb8a952d99a77e62.r2.dev` used solely for the homepage case-library preview video (`hipage%20(1).mp4`), configured in `backend/src/website.js` and `homepage-media.mjs`.

`firebase/storage.rules` and `firebase/tests/security.rules.test.mjs` exist in the repo as maintained deployment inputs for `site/slides/{fileName}`, and Firebase Authentication remains the sole identity provider.

---

## 2. Inventory of Existing Storage Locations

| Feature / File Type | Current Provider | DB Table & Column(s) | Upload Route / Service | Download / Display Route | Access Level | Target R2 Prefix |
|---|---|---|---|---|---|---|
| **Homepage slideshow photos** | Neon PostgreSQL (`bytea`) | `site_images (id, mime_type, size_bytes, data)` | `backend/src/routes/siteContent.js` | `/media/<id>.<ext>` | Public | `articles/covers/` or `social/attachments/` |
| **Uploaded legal documents** (PDF, DOCX, images, TXT) | Neon PostgreSQL (`bytea`) | `uploaded_files (id, mime_type, size_bytes, data, ...)` | `backend/src/routes/adminDocuments.js`, `backend/src/services/documents/importer.js` | Admin document routes | Private / Admin | `library/textbooks/`, `library/cases/`, `library/legislation/`, `library/past-questions/` |
| **Examination answer scripts / uploaded pages** | Neon PostgreSQL (`bytea`) | `exam_uploads (id, ..., size_bytes, data)` | `backend/src/routes/exams.js` | Authorized exam session routes | **Private** (student / examiner / admin) | `examinations/submissions/`, `examinations/answer-scripts/` |
| **Reading group chat attachments** (≤ 10 MB, expiring) | Neon PostgreSQL (`bytea`) | `student_workspace.reading_group_chat_files (id, group_id, uploaded_by, filename, mime_type, size_bytes, file_data, expires_at)` | `backend/src/routes/studentWorkspace.js` | Authorized group member route | **Private** (group members only) | `messaging/documents/`, `messaging/images/`, `messaging/audio/` |
| **Case Portal judgment PDFs** | Supabase Storage (`case-files`) → Neon fallback | `legal_cases` / `case_portal_files (data bytea)` | `backend/src/services/cases/storage.js`, `backend/src/routes/cases.js` | `/case-files/<slug>.pdf` (redirects to Supabase or streams from Neon) | Public (published) / Admin | `library/cases/` |
| **Publication / article featured images** | Supabase Storage (`publication-images`) → Neon fallback | `publications (featured_image_url)` | `backend/src/services/publications/storage.js`, `backend/src/routes/publications.js` | Public URL stored in `featured_image_url` | Public (published) | `articles/covers/` |
| **Homepage case-library video** | Cloudflare R2 (`r2.dev`) | Firebase/Firestore `siteContent` (`caseNotes.videoUrl`) | Manual upload to R2 | Direct public `r2.dev` URL (`homepage-media.mjs`) | Public | Existing R2 bucket (switch to custom domain in prod) |
| **Student profile pictures** | URL column (external/Google photo or none) | `app_users (profile_photo_url, avatar_url)` | `backend/src/routes/studentProfile.js`, `unifiedStudent.js` | Direct URL on profile cards | Public / Permitted | `profiles/avatars/` |
| **Student profile cover images** | Not yet stored as binary | Planned via `storage_objects` | New direct-to-R2 endpoint | Public R2 URL | Public / Permitted | `profiles/covers/` |
| **Social media posts / videos / attachments** | Metadata only in workspace | `student_workspace.reading_group_posts` | New direct-to-R2 endpoint | Public/group R2 URL | Public or group | `social/posts/`, `social/videos/`, `social/attachments/` |
| **Materials & versions (RAG / Library)** | Path metadata only | `materials (file_storage_path)`, `material_versions (file_storage_path)` | `backend/src/routes/adminDocuments.js` | Existing RAG/search routes | Restricted / Course-scoped | `library/textbooks/`, `library/legislation/` |
| **AI Studio message attachments** | JSON metadata | `ai_messages (attachments jsonb)` | `backend/src/routes/ai.js`, `backend/src/services/ai/attachments.js` | Inline / scoped | **Private** (owner only) | `processing/` or `messaging/documents/` |
| **Generated audio lessons (Kokoro)** | Client-side worker (`library-kokoro.mjs`, `library-mp3.mjs`) | IndexedDB / local browser store | N/A (can optionally upload to R2 later) | Local playback | User-scoped | `audio-lessons/` |

---

## 3. Infrastructure Preserved Unchanged

- **Neon PostgreSQL**: Remains the sole relational database for all application data, relationships, metadata, RAG chunks, exams, messaging records, and permissions.
- **Firebase Authentication**: Remains the sole auth provider (`backend/src/middleware/verifyFirebaseToken.js`).
- **Firebase Storage Rules**: Retained in `firebase/storage.rules` until migration is verified in production.
- **Render Deployment**: Preserved (`render.yaml`). Direct-to-R2 uploads avoid routing large binaries through Render.
- **Victorious AI Router & API**: Untouched.
- **Document Intelligence & RAG**: Extracted text, chunks, embeddings, and search indexes remain in Neon; only original binary files move to R2.
- **Supabase**: Preserved as fallback during the verification and rollback window.
- **No Backblaze B2, no Hugging Face, no Cloudflare Stream mandatory dependency.**

---

## 4. Storage Budget Check Code

`backend/src/services/storageBudget.js` currently sums `uploaded_files`, `site_images`, and `exam_uploads` against `FILE_STORAGE_LIMIT_MB` (default 350 MB). During migration, this budget check remains valid for any legacy rows still holding `bytea` data in Neon and naturally drops toward zero as files migrate to R2.

---

## 5. Potential Breaking Changes & Mitigations

1. **CSP (`backend/src/website.js`)**: Currently allows `R2_MEDIA_ORIGIN = "https://pub-8f421f9b11d64c18bb8a952d99a77e62.r2.dev"`. Once `R2_PUBLIC_MEDIA_DOMAIN` is configured for production (custom domain), it must be added to `imgSrc`, `mediaSrc`, and `connectSrc` in Helmet CSP.
2. **Expiring chat attachments**: `student_workspace.reading_group_chat_files` has an `expires_at` column. R2 lifecycle rules or a cleanup job should delete expired objects to control storage cost.
3. **Private vs Public access**: `exam_uploads`, `reading_group_chat_files`, and unpublished `uploaded_files` must **never** be stored under public URLs without short-lived signed GET URLs generated after backend authorization.
4. **Dual-read during migration**: Legacy rows with `bytea` data or `supabase` URLs must continue resolving until every row is verified in R2 and its metadata points to `storage_objects`.
5. **No destructive migration**: Never drop `data` / `file_data` columns or delete Supabase/Firebase files until checksum verification and rollback testing pass.
