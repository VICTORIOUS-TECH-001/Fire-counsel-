# FIRE COUNSEL Ai exam and AI readiness review

**Reviewed:** 19 December 2026 (UTC)  
**Branch:** `arena/ccfffc82-fire-counsel`

## Summary

The exam flow is already integrated with the student Victorious AI writer and the authenticated Results Centre. Submission persistence, marking-job recovery, database-backed result retrieval and ownership checks are implemented. The important gap found was scanned PDFs: the server extracted selectable text, but did not give the PDF page images to the vision-capable AI route. Scanned PDF work therefore went to manual review even when a vision model could have read it.

That gap is addressed in code. PDF.js extracts available text and renders up to six original pages as bounded JPEGs; those images are included with the question, answer, guide and extracted/OCR text in the same Victorious marking request. The original upload remains unchanged in Neon. Page omissions, render failures, unsupported vision input and uncertainty still withhold a confirmed mark and require examiner review.

This follow-up also traced the Render `client.query()` deprecation warning to `getAllowance()` issuing parallel queries on the checked-out transaction client used by `reserveUsage()`. Those allowance reads now execute sequentially. Failure persistence records a stable failure code and a safe, actionable student-facing explanation. Provider diagnostics in the supplied screenshot show Victorious healthy; Gemini outages should not block marking because the route is pinned to Victorious. The screenshot's Premium error exposed a separate policy mismatch: exam marking was reserving a normal `chat` use and therefore inheriting the student's Premium, pause and daily-chat gates. Marking now reserves the existing unmetered `extract` accounting category instead, so it still records completion/provider/model without checking those account gates or consuming a chat allowance.

A separate likely timeout issue is now addressed in the Render blueprint: marking's chat writer and per-provider budgets are set to 200 seconds, within the 240-second exam worker deadline. A service-level Render Environment value overrides the blueprint, so confirm the live `AI_CHAT_WRITER_TIMEOUT_MS` and `AI_WRITER_PROVIDER_TIMEOUT_MS` values are not still `60000`. Provider timeouts cool the writer for 10 minutes; an explicit retry now clears the configured writer cooldown before one new attempt. This is a code/config change only and does not confirm the live service's deployed values or response time.

This is not a claim that the live Victorious deployment, live Neon schema, or handwriting accuracy has been verified. There are no live AI or Neon credentials in this checkout, and outbound access to the Victorious host is unavailable here.

## What is working in code

- **Student AI routing:** chat and Examiner marking use the server-side Victorious provider configuration (`AI_API_KEY` or `VICTORIOUS_API_KEY`, `AI_BASE_URL`, `AI_DEFAULT_MODEL`). Student Gemini/Groq/other writer fallback is intentionally disabled.
- **Exam flow:** exam papers and mark guides are saved server-side; selected questions, answers, uploads and submission are persisted; marking jobs have durable stage/status fields and recovery; submissions are associated with the student's Firebase UID.
- **Result retrieval:** Results Centre uses authenticated requests and the attempt/session ID. Result list, status, report and original upload endpoints are scoped to the signed-in student in SQL. The result UI does not invent grades or question-level scores that were not stored.
- **Database evidence retrieval:** the marking call passes its course ID into the AI studio; approved, published, current-version material chunks are searched and included as evidence. Failed library queries are identified in AI metadata rather than being represented as a successful search. Retrieval is PostgreSQL full-text search; pgvector is not currently used for ranking.
- **Uploads:** content types, byte limits and image/PDF signatures are checked. Original submissions are retained separately from text extraction. Results and original pages have retention/ownership controls.
- **Handwritten images:** original photos already go to the multimodal request. Scanned PDFs now also reach that request as rendered page images. OCR.space remains an optional separate transcript, not ground truth.

## Changes made in this review

- Added `backend/src/services/documents/renderPdfPages.js`, using PDF.js plus `@napi-rs/canvas` to produce JPEG page images without introducing a separate Python service.
- Connected rendered PDF page images to the existing Victorious exam-marking call. Selectable PDF text and optional OCR transcripts remain labelled as separate evidence.
- Added question/page labels, a six-image request cap, and explicit manual-review reasons when coverage is incomplete or a document cannot be rendered.
- Broadened uncertainty detection so common “not fully legible” responses withhold the score.
- Added unit and PGlite route coverage proving a scanned PDF is rendered, sent as an image attachment to the marker, and its result is persisted.
- Sequentialized quota reads that run inside the usage-reservation transaction, removing concurrent `client.query()` calls on one PostgreSQL client.
- Made marking failures identify provider, timeout, connection and schema causes without exposing upstream messages or secrets; record a stable failure code for diagnosis.
- Separated exam marking usage from premium-gated student chat: marking records usage as `extract` and bypasses per-student Premium, pause and chat daily-limit checks, while regular AI chat retains its paywall.
- Added a PGlite route regression test proving a paused, non-Premium student can still complete marking; the result persists provider/model and the job is logged without consuming chat usage.

**Why not PyMuPDF:** this production service is Node-only, and the project already uses PDF.js for text extraction. PyMuPDF is useful for PDF inspection/rendering but is not, by itself, a handwriting recognizer; adding a Python runtime would duplicate the PDF stack. The integrated PDF.js render path gives the existing multimodal writer the actual page image. No local OCR model is represented as handwriting-accurate.

## Limits and release gates

1. **Live Victorious verification is still required.** Deploy `@napi-rs/canvas`, configure the Victorious secret privately, and use the protected Admin AI diagnostics to verify the active key/model. Confirm that the selected `auto` route accepts image inputs and returns a useful response. If it rejects vision input, the system intentionally sends the result to manual review.
2. **Handwriting accuracy requires real evaluation.** Test with owner-supplied, consented sample scripts covering clear and difficult handwriting. Compare every transcription and mark with a human marker. Do not advertise guaranteed handwriting recognition or fully automated authoritative grading.
3. **Database readiness is environment-dependent.** Apply the reviewed Neon migrations (including `007`–`013`, especially upload review and persistent marking jobs) using `npm --prefix backend run db:migrate` before production use. This review used PGlite fixtures; no live Neon connection or migration was performed.
4. **Identity and Firebase setup remain required.** The deployed Firebase Admin service account and verified student identities must be configured. Admin-granted Premium access remains required for the main AI chat, but exam marking no longer checks a student's Premium/pause/chat-limit status. Course/library publication settings still affect available legal-study evidence. A local test cannot validate those live services.
5. **Coverage is bounded.** At most six visual images/pages are sent per marking request. PDFs above the render limit, missing pages, image-cap overflow and unclear writing require human review; the original submission is preserved.
6. **Scoring granularity:** the result currently saves a validated total and overall examiner report. It does not persist independently validated marks/comments per question, so the UI correctly does not fabricate those breakdowns.

## Verification

- `npm test`: **passed** — syntax checks, frontend unit tests, protected preview/proxy tests, backend tests (**393 passed**) and Firebase local compatibility tests (**13 passed**).
- Focused AI quota, exam-route and PDF-render tests: **71 passed**, including sequential PostgreSQL client queries, scanned-PDF marking persistence, marking despite student AI-chat restrictions, and explicit retry after writer cooldown.
- Focused browser tests for mock exam launch, invitation/selection/upload/submission lifecycle: **passed**.
- PDF reader, homepage keyboard-focus and profile mobile-layout browser tests that failed during the resource-heavy full browser run each **passed when rerun individually**. The initial full browser run had 3 intermittent failures out of 174; no confirmed exam-flow regression was found.
- `npm audit --prefix backend`: **0 vulnerabilities**.
- Live Victorious inference, live Neon access/migration and production Firebase sign-in were **not** tested.
