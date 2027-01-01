# The Case Portal

The Case Portal is the public, offline-capable React case library at `/cases/`.
Reading and searching cases never requires an account. The AI Case Desk,
Examiner, Study Center and Admin Studio retain their own authentication rules.

## Routes

```
/cases                    301 to /cases/ (canonical service-worker scope)
/cases/                   React case portal shell
/cases.html               301 to /cases/ (legacy alias)
/cases/<slug>             server-rendered case detail on Express; static hosts
                          can use the React clean-URL fallback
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
it does not write anything from the browser's offline Case Studio.

When a student opens `/cases/`, reloads it, or reconnects, the portal requests
the current published set, merges it with locally authored/imported cases, and
saves a new IndexedDB snapshot (with a localStorage fallback). A successful
response also removes unpublished records and replaces edited records. A failed
request leaves the last good snapshot available offline. The sync requests the
public full-text field explicitly; ordinary list responses remain small. Available
judgment PDFs and case images are cached without making one missing file block
the text library.

The **Case Studio** button in the React portal remains available for local
authoring and versioned JSON case-pack transfer. Those local records are not a
substitute for administrator publishing to the shared database.

## Existing case data and PDF storage

The existing Neon case tables, public/admin APIs, AI retrieval and judgment PDF
storage remain shared with the rest of Fire Counsel. Migration
`027_case_portal.sql` adds the portal fields. `case_portal_files` holds PDF bytes
only when the configured object storage is not available; otherwise files use
the configured public storage and `/case-files/<slug>.pdf` redirects to them.
The `/cases/files/<slug>.pdf` alias uses the same handler.

## Discovery

`/sitemap.xml` continues to list the canonical `/cases/` entry and published case addresses.
`robots.txt` and `llms.txt` continue to describe the portal. On Express,
`/cases/<slug>` retains the established server-rendered title, metadata, full
text, Scholar tags and JSON-LD. The React shell supplies the interactive listing
and offline reader; static hosting retains its clean-URL fallback.

## Tests

- `backend/test/cases.test.js` — migration, validation, API, full-text sync,
  both PDF routes and server-rendered detail coverage (PGlite, no network).
- `tests/frontend/case-portal.test.mjs` — static bundle, allowlist, scoped
  worker, image paths, no student sign-in client and database admin entry point.
- `tests/browser/case-portal.spec.mjs` — authenticated admin publish, automatic
  reload updates/removals, offline snapshot reuse and offline PDF retrieval.
- `tests/frontend/pwa-install.test.mjs` and
  `tests/frontend/social-footer-links.test.mjs` — install sheet and footer on
  both the legacy alias and the React shell.
- `tools/tests/test_dev_server.py` — canonical redirects, clean case addresses,
  trailing slashes and preview-server asset serving.
