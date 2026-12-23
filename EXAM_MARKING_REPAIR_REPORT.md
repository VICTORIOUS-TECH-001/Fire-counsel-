# Fire Counsel Ai exam marking repair — delivery report

**Branch:** `arena/b1367340-fire-counsel`  
**Date:** 17 December 2026 (UTC)

## Confirmed cause of the frozen “Preparing your examination report” page

The page HTML was returned with Helmet’s default Content Security Policy (`script-src 'self'`), but the page’s loader, Firebase API fetch and render code were an inline module. The browser rejected that script; the initial loading markup therefore remained indefinitely. This is the direct cause of the screenshot’s unchanged loading screen.

Two additional defects were found in the same handoff: Examiner redirected with the **exam ID** although the results API queries by the student’s **session/attempt ID**, and the results page used plain `fetch` without a Firebase Bearer token although the endpoint requires `Authorization: Bearer ...`. The old page also made one unbounded request and did not poll the saved job. Those issues would prevent a successful result load even after the CSP issue was corrected.

## Changes made

- Moved the page logic to same-origin `exam-results.mjs`; served the result route with the existing website CSP that permits the pinned Firebase SDK and its required API origins. All assets now use root-relative URLs so `/exam-results/:attemptId` works when nested.
- Examiner now redirects using `serverExam.session.id`. The auth return path safely retains the attempt ID and opens Results Centre without requiring a profile-creation detour. Static hosting and the local protected preview serve the same results shell for attempt and dashboard URLs.
- Results Centre uses `firebase/auth-client.mjs` and authenticated same-origin API calls, with bounded auth/API waits, durable status polling, safe failure/retry UI, a paginated “My Results” list, responsive review tabs, print-to-PDF, and owner-only original paper viewing.
- Result API now returns saved question text, original answers, official stored guides/keys, OCR metadata and job stage. Results listing, status polling, and original upload streaming are scoped to the verified student UID in SQL. Missing question marks, grades, targets, trends or per-question comments are not fabricated.
- Added migration `013_persistent_exam_marking_jobs.sql`: unique durable job ID, job state/stage, attempt count, safe error, submission reference and rubric-version slot on each existing result row. Existing `status` API values remain compatible.
- Marking persists stages, increments attempts on a successful claim, applies the previously unused 240-second timeout to the AI marking wait, records safe failure text, and ends as `COMPLETED`, `NEEDS_MANUAL_REVIEW` or `FAILED`. Refresh reads the existing job; it does not submit or restart it.
- Existing Node `pdfjs-dist` extraction now reads selectable PDF text before the existing OCR.space fallback. Scanned PDFs lacking image-level verification are withheld for manual review. Victorious requests now encode uploaded images in OpenAI-compatible `image_url` format; unsupported vision input fails closed to manual review rather than claiming a mark.

## Victorious AI verification boundary

The application’s student writer remains the existing Victorious router. Render configuration already declares the Victorious endpoint, model `auto`, and secret settings as dashboard-provided values; no key was added to source. Local request-shape tests verify that images are forwarded in the expected multimodal format and that PDFs are never silently dropped.

A live provider call could **not** be verified from this sandbox: local provider health reports `configured: false`, secrets are not present here, and outbound access to the Victorious host is not available. Check the admin-only `/api/v1/admin/health` setting states in the deployed service (never share key values) and run its protected model test after deploy. This report does not claim the live Render credential or model is currently valid or vision-capable.

## Explicit remaining scope / deployment notes

- The supplied spec’s PyMuPDF/PyMuPDF4LLM + RapidOCR/ONNX/OpenCV CPU worker was **not installed or deployed**. The current app uses its already-installed Node PDF.js digital-text extraction and existing OCR.space path. No Python OCR model was downloaded or benchmarked; Render remains on its existing Node-only build. Scanned PDFs without usable OCR/visual verification are routed to manual review.
- Image visual input is now sent through the existing Victorious-compatible route, but the configured `auto` model’s actual vision support and structured per-page verification have not been live-tested. The flow remains conservative when that capability is rejected.
- Deploy the code, then apply the additive migration with `npm --prefix backend run db:migrate` against the configured database before using the new stage/list fields. No production database or Render service was accessed or changed here.

## Verification performed

- Root `npm test` end-to-end: **all configured test stages passed**, including backend **381**, frontend **172**, proxy **15**, and Firebase local **13** tests.
- `npm --prefix backend test`: **381 passed, 0 failed**.
- `npm run check`: syntax checks passed for **185 JS modules/Python tools**; backend check passed for **53 files**.
- `npm run test:frontend`: **172 passed, 0 failed**.
- `npm run test:proxy`: **15 passed, 0 failed**.
- `npm --prefix firebase run test:local`: **13 passed, 0 failed**.
- Focused database/API, full-migration, provider image-input, and CSP route checks passed. No live database migration, Firebase account sign-in, real student result, Render deployment, or live Victorious inference was performed.
