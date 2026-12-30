-- 029_storage_objects.sql
-- Additive Cloudflare R2 object-storage metadata layer for Fire Counsel.
-- NEON = APPLICATION DATA AND RELATIONSHIPS.
-- R2   = ACTUAL FILES AND MEDIA.
--
-- This migration does NOT alter, drop, or duplicate any existing table,
-- column, user record, or binary fallback column. Legacy bytea/Supabase data
-- remains readable until migration and rollback verification succeed.

CREATE TABLE IF NOT EXISTS storage_objects (
  id text PRIMARY KEY,
  object_key text NOT NULL UNIQUE,
  bucket_name text NOT NULL,
  owner_user_id text,
  original_filename text NOT NULL,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  checksum_sha256 text,
  storage_category text NOT NULL,
  visibility text NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('public', 'private', 'authenticated')),
  upload_status text NOT NULL DEFAULT 'pending'
    CHECK (upload_status IN ('pending', 'uploaded', 'verified', 'failed', 'deleted')),
  related_entity_type text,
  related_entity_id text,
  -- Migration tracking (idempotent, resumable, rollback-safe)
  legacy_provider text,
  legacy_table text,
  legacy_record_id text,
  migrated_at timestamptz,
  -- Multipart upload tracking
  multipart_upload_id text,
  -- Soft deletion / audit timestamps
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_storage_objects_owner
  ON storage_objects (owner_user_id, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_storage_objects_category_status
  ON storage_objects (storage_category, upload_status)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_storage_objects_entity
  ON storage_objects (related_entity_type, related_entity_id)
  WHERE deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_objects_legacy_ref
  ON storage_objects (legacy_provider, legacy_table, legacy_record_id)
  WHERE legacy_provider IS NOT NULL
    AND legacy_table IS NOT NULL
    AND legacy_record_id IS NOT NULL;

-- Many-to-many attachment links (e.g., social posts with multiple images/videos,
-- articles with multiple attachments, exam questions with multiple images).
CREATE TABLE IF NOT EXISTS storage_object_links (
  id text PRIMARY KEY,
  storage_object_id text NOT NULL REFERENCES storage_objects(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  role text NOT NULL DEFAULT 'attachment',
  sort_order integer NOT NULL DEFAULT 0,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (storage_object_id, entity_type, entity_id, role)
);

CREATE INDEX IF NOT EXISTS idx_storage_object_links_entity
  ON storage_object_links (entity_type, entity_id, sort_order ASC);

-- Record migration if schema_migrations table exists. The shared
-- schema_migrations table keys migrations by `name` (see 000_original_tables.sql);
-- the runner also records this file itself when it applies it.
INSERT INTO schema_migrations (name)
SELECT '029_storage_objects'
WHERE to_regclass('schema_migrations') IS NOT NULL
ON CONFLICT (name) DO NOTHING;
