# The Case Portal

The Case Portal is the public, offline-capable React case library at `/cases/`.
Reading and searching cases never requires an account. The AI Case Desk,
Examiner, Study Center and Admin Studio retain their own authentication rules.

## Routes

```
/cases                    301 to /cases/ (canonical service-worker scope)
/cases/                   React case portal shell
/cases.html               301 to /cases/ (legacy alias)
/cases/<slug>             the React portal itself, its <head> written for that
                          case (title, description, canonical, OG, Scholar,
                          JSON-LD); 404 + noindex when the case is unpublished
/case-files/<slug>.pdf    existing public judgment PDF route (retained)
/cases/files/<slug>.pdf   same judgment PDF inside the portal worker scope
/api/v1/public/cases      public JSON search (no token)
/api/v1/admin/cases       administrator CRUD (Firebase admin claim)
```

The React source is in `case-portal/`; the production build writes the static
bundle to `cases/`. The Express website handler, development server and static
hosting redirects serve that bundle. The old `cases.mjs` and `cases.css` browser
implementation is retired. `admin-cases.mjs` remains the database-backed Admin
Studio module; it is not the retired public case-page implementation.

## Publishing and offline synchronization

**Admin Studio → Database cases** provides the authenticated form for creating,
editing, publishing, archiving and deleting cases, and for attaching a judgment
PDF. A draft is not public. Publishing writes the shared `legal_cases` record;
case authoring and file preparation never happen in the student portal.

When a student opens `/cases/`, reloads it, or reconnects, the portal requests
the current published set and saves a new IndexedDB snapshot (with a
localStorage fallback). Students can view the saved snapshot offline but cannot
create, edit, import, or manually update cases. A successful response replaces
the snapshot with only the current published records, including edits and
removals. Bundled samples and records left by the retired student authoring or
case-pack features are not used as student cases. A failed request leaves the
last good published snapshot available offline. The sync requests the public
full-text field explicitly; ordinary list responses remain small. Available
judgment PDFs and case images are cached automatically without making one
missing file block the text library.

## Existing case data and PDF storage

The existing Neon case tables, public/admin APIs, AI retrieval and judgment PDF
storage remain shared with the rest of Fire Counsel. Migration
`027_case_portal.sql` adds the portal fields. `case_portal_files` holds PDF bytes
only when the configured object storage is not available; otherwise files use
the configured public storage and `/case-files/<slug>.pdf` redirects to them.
The `/cases/files/<slug>.pdf` alias uses the same handler.

## Discovery

`/sitemap.xml` continues to list the canonical `/cases/` entry and published case addresses.
`robots.txt` and `llms.txt` continue to describe the portal. One page serves the
whole portal: `/cases/<slug>` returns the React portal shell from `cases/index.html`
with the case title, meta description, canonical URL, Open Graph/Twitter tags,
Google Scholar `citation_*` tags and `Article`/`BreadcrumbList` JSON-LD written
into `<head>` by `backend/src/services/cases/portalPage.js`. The portal then opens
that case from the address, so a shared or indexed link lands on the real case in
the real portal rather than on a second, older page. The old server-rendered
detail implementation (`backend/src/services/cases/render.js` and
`cases-detail.css`) is deleted.

## Tests

- `backend/test/cases.test.js` — migration, validation, API, full-text sync,
  both PDF routes and the `/cases/<slug>` portal page (PGlite, no network).
- `tests/frontend/case-portal.test.mjs` — static bundle, allowlist, scoped
  worker, image paths, published-only student controls and database admin entry point.
- `tests/browser/case-portal.spec.mjs` — authenticated admin publish/edit,
  automatic reload updates/removals, legacy-snapshot filtering, offline snapshot
  reuse and offline image/PDF retrieval.
- `tests/frontend/pwa-install.test.mjs` and
  `tests/frontend/social-footer-links.test.mjs` — install sheet and footer on
  both the legacy alias and the React shell.
- `tools/tests/test_dev_server.py` — canonical redirects, clean case addresses,
  trailing slashes and preview-server asset serving.
