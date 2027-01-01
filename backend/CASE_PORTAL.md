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
/api/v1/admin/cases/import-starter  load the bundled landmark set as drafts
```

The React source is in `case-portal/`; the production build writes the static
bundle to `cases/`. The Express website handler, development server and static
hosting redirects serve that bundle. The old `cases.mjs` and `cases.css` browser
implementation is retired. `admin-cases.mjs` remains the database-backed Admin
Studio module; it is not the retired public case-page implementation.

## Feeding the portal with cases

Admin Studio → **Database cases** is the editor, but a fresh database does not
have to start empty. `backend/data/case-seed.json` holds a starter set of
landmark Nigerian and common-law cases (name, citation, court, year, subject,
topics, keywords, headnote, facts, issues, decision, ratio), and
`backend/scripts/seed-cases.js` writes them through the same validation the
admin form uses.

```sh
npm --prefix backend run db:seed-cases              # insert missing cases
npm --prefix backend run db:seed-cases -- --dry-run # show the plan, write nothing
npm --prefix backend run db:seed-cases -- --update  # refresh rows that exist
npm --prefix backend run db:seed-cases -- --draft   # import as drafts (not public)
npm --prefix backend run db:seed-cases -- --file ./my-cases.json
```

It needs `DATABASE_URL`, the same Neon URL the API uses. The run is idempotent:
a case is matched by its slug, or by case name + year so an older hand-made
record is not duplicated, and is skipped unless `--update` is passed. Nothing is
deleted, an existing `published_at` and view count are preserved, and every
address is derived exactly like the admin form does (`caseSlug`), so
`Donoghue v Stevenson [1932] AC 562` becomes `/cases/donoghue-v-stevenson-1932`.

Seeded records are published but carry `verification_status = 'unverified'`.
Verify each citation and holding in Admin Studio before students rely on it, and
replace the seed file with your own when you have a curated list.

### Loading the set from Admin Studio (no shell)

You do not need a shell, a database URL or Render to get the starter set into
the panel. In Admin Studio → **Cases**, sign in as an administrator and press
**“Load landmark set (drafts)”**. The button calls
`POST /api/v1/admin/cases/import-starter`, which inserts every case in
`backend/data/case-seed.json` as a **draft** — `portal_status = 'draft'`,
`published_at` empty, invisible to readers and to Google — with all of its
fields filled in, including a derived SEO title and meta description.

The panel switches to the **Draft** filter when the import finishes. Open a
draft to review the citation, facts, issues, decision and ratio, attach the
judgment PDF if you have it, then publish:

* **Publish** in the row — publishes the case exactly as saved.
* **Edit → Status → Published → Save** — publishes with changes.

Publishing is what makes the case public: the row stays in Neon, its file is
served from R2 when R2 is configured (Supabase is skipped, then the database
copy is the fallback), `published_at` is stamped and the case appears on
`/cases/`, in the offline library download and at `/cases/<slug>`.

The import is idempotent — pressing it twice adds nothing, and a case that is
already in the database is reported as skipped rather than duplicated. Nothing
is ever published, updated or deleted by the import itself.

If you would rather find the drafts already waiting the next time you open the
panel, set `FIRE_COUNSEL_IMPORT_STARTER_CASES=true` in the Render environment and
redeploy. On the next boot the server runs the same import once (after the
migrations, before it accepts traffic) and logs how many drafts it added. It is
opt-in, because it writes to the shared database; leave the variable out and
nothing is inserted. A boot that cannot reach Neon logs a warning and starts
anyway — press the button when the database is awake.

### Importing a judgment PDF

`backend/scripts/import-case.js` turns one judgment PDF into one case, using the
same pipeline as Admin Studio's upload (pdf.js text layer → stored bytes →
`full_text`), so a batch of judgments can be imported from files instead of the
form.

```sh
npm --prefix backend run db:import-case -- ./judgment.pdf \
  --name "NBCI v Integrated Gas Nigeria Ltd & Anor" \
  --citation "[2005] 14 NWLR (Pt 945) 484" \
  --court "Supreme Court of Nigeria" --year 2005 --subject Contract \
  --topics "waiver, pleadings" --keywords "waiver, breach" \
  --publish
```

- `--name` is required: the public address (`/cases/<slug>`) is derived from it
  and the citation year. `--citation`, `--court`, `--jurisdiction`, `--year`,
  `--subject`, `--topics`, `--keywords`, `--summary`, `--slug` and `--file-name`
  are optional.
- The import is a **draft** by default. Add `--publish`, or publish it later in
  Admin Studio. `--update` replaces the judgment and details of a case that is
  already in the database; without it the importer refuses to overwrite.
- The PDF must be a real PDF (checked from its bytes, not its name), unlocked,
  and within the API's 20 MB / 900-page limits. A scanned PDF with no text layer
  is still attached, and the run reports `scanned pages` so the text can be
  pasted in Admin Studio.
- With R2 or Supabase configured the bytes go there; otherwise they are stored
  in `case_portal_files` and served from `/case-files/<slug>.pdf`, which the
  portal caches for offline reading.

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
- `backend/test/import-case.test.js` — a judgment PDF becomes a published case
  with its text layer stored, the bytes kept, drafts staying private, `--update`
  replacing in place and non-PDFs being refused (PGlite, no network).
- `backend/test/seed-cases.test.js` — the starter set seeds once, derives clean
  addresses, never duplicates a case, refreshes on `--update`, writes nothing on
  `--dry-run` and stays unpublished with `--draft` (PGlite, no network).
- `backend/test/import-starter.test.js` — the Admin Studio button: unauthorized
  call refused, every bundled case arrives as a complete draft, readers see
  none of them, a second press adds nothing, the Draft filter finds them and
  publishing one moves it to the public portal (PGlite, no network).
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
