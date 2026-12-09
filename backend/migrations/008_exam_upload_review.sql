BEGIN;

-- Keep page order, OCR text and provider confidence separate from the original
-- files. Original bytes remain in the private exam_uploads table unchanged.
ALTER TABLE exam_uploads
  ADD COLUMN IF NOT EXISTS page_number integer NOT NULL DEFAULT 1
  CHECK (page_number BETWEEN 1 AND 6);
ALTER TABLE exam_uploads
  ADD COLUMN IF NOT EXISTS ocr_text text;
ALTER TABLE exam_uploads
  ADD COLUMN IF NOT EXISTS ocr_confidence numeric(5,2)
  CHECK (ocr_confidence IS NULL OR (ocr_confidence >= 0 AND ocr_confidence <= 100));
ALTER TABLE exam_uploads
  ADD COLUMN IF NOT EXISTS ocr_status text NOT NULL DEFAULT 'not_processed'
  CHECK (ocr_status IN ('not_processed', 'complete', 'needs_review', 'unavailable', 'failed'));
ALTER TABLE exam_uploads
  ADD COLUMN IF NOT EXISTS ocr_provider text;

CREATE INDEX IF NOT EXISTS exam_uploads_question_pages
  ON exam_uploads (session_id, question_id, page_number, created_at);

INSERT INTO schema_migrations (name) VALUES ('008_exam_upload_review')
ON CONFLICT (name) DO NOTHING;

COMMIT;
