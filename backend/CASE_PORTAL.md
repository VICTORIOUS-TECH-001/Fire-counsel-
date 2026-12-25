# The Case Portal (public case library)

The Case Portal is the public half of Fire Counsel Ai's case law: a searchable
library where every published case has its own address, its own search-engine
metadata and, when the administrator uploads one, the judgment PDF.

**Reading a case never needs an account.** A visitor who arrives from Google can
open `/cases/<slug>` and read the headnote, facts, issues, decision and ratio
immediately. The AI Case Desk, the Examiner, Study Center and Admin Studio keep
their own sign-in rules; the portal does not weaken them.

```
/cases                    search page (server-rendered; works without JavaScript)
/cases/<slug>             one case (server-rendered, full SEO + JSON-LD)
/case-files/<slug>.pdf    the judgment PDF (streamed or redirected to Supabase)
/api/v1/public/cases      public JSON search (no token)
/api/v1/admin/cases       administrator CRUD (Firebase admin claim)
```

Static twin: `cases.html` + `cases.mjs` render the same design in the browser
from the same public API. On the live site `/cases` is server-rendered; the
static page exists so the portal also works on any plain file host, and it
falls back to `data/case-samples.json` (clearly labelled "sample") when the API
is unreachable.

## Where the data lives

Everything is in Neon, in the existing `legal_cases` table. Migration
`025_case_portal.sql` adds only what the portal needs:

| Column | Purpose |
| --- | --- |
| `slug` | permanent public address (unique, partial index) |
| `portal_status` | `draft` / `published` / `archived` — only `published` is public |
| `indexable` | `false` adds `noindex` and keeps the case out of the sitemap |
| `summary` | headnote shown on the card, in Google and to the AI |
| `topics`, `keywords` | topic filter, AI retrieval, `keywords` meta |
| `seo_title`, `meta_description` | optional overrides (else generated) |
| `bench`, `counsel`, `judgment_date` | case metadata shown on the page |
| `full_text` | text extracted from the uploaded PDF |
| `pdf_file_name/size/pages/storage/url` | the attached judgment |
| `published_at`, `views` | publication date and a view counter |

`case_portal_files` holds the PDF bytes **only** when Supabase Storage is not
configured. `fc_case_portal_doc(...)` is the immutable full-text expression that
`legal_cases_portal_search` indexes (case name, citation, headnote, facts,
issues, decision, ratio, obiter, judgment text).

Nothing is seeded: existing imported cases stay `draft` until an administrator
publishes them.

## Admin Studio → Cases

1. Sign in to `admin.html` with a Firebase account that holds the `admin` claim.
2. Open **Cases** → **＋ Post a case**.
3. Fill the case details (name and headnote matter most for Google) and choose
   the judgment PDF.
4. Press **Save case**. The record is created, the PDF uploads, and its text is
   extracted into `full_text` in the same step.
5. Set the status to **Published** to make `/cases/<slug>` public.

The module (`admin-cases.mjs`) talks only to `/api/v1/admin/cases`; the server
verifies the admin claim, sanitises every field, de-duplicates the slug inside a
transaction and never accepts an actor id from the browser.

If the PDF has no text layer (a scan), the file is still attached and the admin
is told the AI and Google cannot read it — paste the judgment text or upload a
text PDF.

## Storage configuration

- **Supabase (preferred):** set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
  (or `SUPABASE_SECRET_KEY`), then create a **public** Storage bucket named
  `case-files`. Files upload with the service key; readers get the public URL
  through a redirect from `/case-files/<slug>.pdf`.
- **Neon fallback:** with no Supabase configuration the bytes go to
  `case_portal_files` and are streamed by the API. The limit is 20 MB per file
  (`services/cases/storage.js`), and a non-PDF is refused (415) before storage.

## Search-engine and AI discovery

Every published case page is generated server-side with:

- a descriptive `<title>` and meta description (generated from the headnote
  when the administrator writes none);
- `<link rel="canonical">`, Open Graph and Twitter tags;
- Google Scholar `citation_*` tags (`citation_title`, `citation_pdf_url`, …);
- JSON-LD `Article`, `CollectionPage` and `BreadcrumbList`;
- the case text itself in the first response — no JavaScript needed.

`/sitemap.xml` lists `/cases` and every published case (`indexable` only).
`robots.txt` allows the portal (only app screens and `/api/` are disallowed),
and `llms.txt` describes the portal for AI assistants.

## AI search across the database

Published cases are part of what the AI may retrieve:

- `/api/v1/research/search` (trusted-source search) returns published cases and
  matches the headnote and judgment text, not just the name;
- `/api/v1/search` (student search console) adds published cases to its ranked
  groups, with `url` pointing at the public page;
- the AI chat appends up to three published case excerpts to the model context
  and cites them as `[Case Portal: case name, citation]`;
- Case analysis looks up published cases by name, citation **and** content, and
  reads the uploaded judgment text.

These paths probe `information_schema` once per pool
(`services/cases/columns.js`). On a database where migration 025 has not run,
they keep the original verified-only query instead of failing.

## Tests

- `backend/test/cases.test.js` — migration idempotency, validation, slug
  de-duplication, public/admin routes, PDF storage and streaming, escaping,
  `noindex`, and the sample fallback (PGlite, no network).
- `tests/frontend/case-portal.test.mjs` — allowlist, metadata, no sign-in client
  on the portal, sitemap/llms entries, admin form wiring.
- `tools/tests/test_dev_server.py` — `/cases` redirect and clean case addresses
  in the preview server.
