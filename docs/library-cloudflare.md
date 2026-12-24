# Fire Counsel Library (reader.to) — Cloudflare Pages

The Library is a local-first AI document reader, the web edition of the
`Ai-reader-` Android app (Kotlin/Compose, Room). The Android app has no web
code, so the web Library is a new static build in this repository that mirrors
its features: import, search, filters, collections, soft-delete/trash, reader
themes, Listen Vault, RSVP fast reader, flashcards, dictionary, notes,
bookmarks, highlights and grounded (document-only) Ask AI.

## Where it lives in this repository

| File | Purpose |
| --- | --- |
| `library.html` | Library listing + reader (`?view=reader&doc=<id>`) |
| `library.css` | Black-and-orange Fire Counsel styling |
| `library.mjs` | IndexedDB storage, import/extraction, reader, RSVP, listen, Ask AI |
| `library-core.mjs` | Pure helpers: filtering, ORP, extractive Q&A, cloze, Markdown |
| `tools/build-library-pages.mjs` | Assembles a self-contained Pages folder |

`reader.to` is the internal reader destination. Every Library card's primary
action is **“Open in reader.to”** (`library.html?view=reader&doc=<id>`), and
`/reader` / `/reader/<id>` redirect there on Render and Cloudflare Pages (the
id only opens in the browser that stores the document). The Library is also linked from
the homepage nav and footer (via `data/site-content.json` and the
`ensureLibraryLink` guard in `site.js`, so stale published navigation still
shows it) and from every page footer.

Documents stay on the visitor's device (IndexedDB, SHA-256 duplicate
detection). Nothing is uploaded. Render serves the PDF engine
(`/vendor/pdfjs/`) and the ZIP engine for EPUB and Word files
(`/vendor/jszip/`) from the backend's own packages, because its Content
Security Policy blocks scripts from any other site. Pages has no `/vendor`
folder, so both fall back to pinned jsDelivr copies there.

A backup holds each document's text, reading progress, notes, bookmarks,
highlights, flashcards and collections, but not the original files. Importing
one only adds what is missing: it never replaces a stored file or a note.

## Deploy to Cloudflare Pages

1. Build the standalone folder:

   ```sh
   node tools/build-library-pages.mjs
   ```

   This creates `dist-library/` (git-ignored) with `library.html`,
   `library.css`, `library.mjs`, `library-core.mjs`, the logo/hero assets,
   `_redirects` and `_headers`.

2. In Cloudflare, create a **Pages** project and connect this repository, or
   upload `dist-library/` with Wrangler:

   ```sh
   npx wrangler pages deploy dist-library --project-name fire-counsel-library
   ```

3. No build command is needed; the output directory is `dist-library/`
   (or upload the folder directly). Routes handled by `_redirects`:
   `/` → library, `/reader` and `/reader/<id>` → the reader view.

The same `library.html` also serves on Render and GitHub Pages via
`public-files.json` — the Pages folder is an extra, standalone deployment,
not a replacement.

## Sources

- GitHub: https://github.com/VICTORIOUS-TECH-001/Ai-reader- (cloned locally
  as `ai-reader-source/` during development; not committed).
- Drive zip: `Ai-reader--main.zip` (ID `17PPXOWeL1w7IgHTZNTOl1KmCJ2yqrSzk`,
  871 KB) — the `main` export of the same repository.
