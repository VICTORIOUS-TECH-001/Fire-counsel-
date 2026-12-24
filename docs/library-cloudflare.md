# Fire Counsel Library (reader.to)

The Library is a reading room that runs in the visitor's browser: it opens
documents, reads the text in them, reads them aloud and keeps notes. Nothing is
uploaded. The same files run on Render, GitHub Pages and Cloudflare Pages.

## What it does

- **Opens** PDF, pictures (PNG, JPG, WebP, GIF, BMP, AVIF), Word (`.docx`,
  `.doc`), PowerPoint (`.pptx`), Excel (`.xlsx`), OpenDocument text, RTF, EPUB,
  FB2, CSV, web pages, Markdown and text. HEIC, TIFF, `.ppt`, `.xls` and MOBI are
  refused with the format to save them as.
- **Reads the words in photos and scanned PDFs** (English, Tesseract), one page
  at a time while the document is open. The words are kept, so they can be
  searched, marked and listened to.
- **Reader:** Text view (12 point by default) and Page view for PDFs and
  pictures, five colour themes, contents, find, bookmarks, highlights in five
  colours, underlines, notes, dictionary, flashcards, speed reading in phrases of
  up to five words, and questions answered with passages of the document. “Ask Fire Counsel Ai” sends only the
  question and those passages to `ai.html`.
- **Listens** with ten Kokoro voices or the device's own voice, marks the
  sentence being read, and goes on from the same place next time.
- **Shelf:** Active Reading, My Legal Library, Saved Materials, Reading Queue,
  Completed Reading, Contributors, My Folders, File Types, Recently Deleted and
  Library Preferences; search inside documents, sharing, and a backup file.

## Files

| File | Purpose |
| --- | --- |
| `library.html`, `library.css` | The shelf and the reader (`?view=reader&doc=<id>`) |
| `library.mjs` | Start: samples, menu, shelf or reader |
| `library-shelf.mjs` | Lists, cards, adding files, folders, sharing, backup, preferences |
| `library-reader.mjs` | Reader, marks, find, listening, speed reading, questions, flashcards |
| `library-extract.mjs`, `library-formats.mjs` | Reading files, and words in pictures |
| `library-voice.mjs`, `library-voice-worker.mjs`, `library-kokoro.mjs` | Player, and the Kokoro voices in a worker |
| `library-store.mjs` | IndexedDB `fire-counsel-library` |
| `library-dom.mjs`, `library-core.mjs` | Page helpers; plain functions covered by `tests/frontend/library.test.mjs` |

`/reader` and `/reader/<id>` redirect to the reader. An address only opens in the
browser that stores the document.

## Engines and the Content Security Policy

`public-files.json` lists the engines that the Render server serves from the
backend's packages under `/vendor/`: pdf.js, JSZip, Mammoth, Tesseract with its
English data, ONNX Runtime and the phonemizer. Its policy blocks scripts from
other sites. Static copies have no `/vendor` folder and use the same versions
from jsDelivr. When a version changes in `backend/package.json`, change it in
`library-extract.mjs`, `library-voice-worker.mjs` and the engine cache name in
`sw.js`.

`isolatedFiles` in `public-files.json` get the `Cross-Origin-Opener-Policy` and
`Cross-Origin-Embedder-Policy` headers. The voices then use up to four
processor cores. Without the headers (GitHub Pages) they use one and are slower.

## Kokoro voices

One download of 112 MB brings everything: the model (92 MB), the engine that runs
it (15 MB) and all ten voices (5 MB). They come from jsDelivr, or from Hugging
Face if that fails; the engine comes from this site. The SHA-256 of the model must
match the original `onnx-community/Kokoro-82M-v1.0-ONNX` file. The files stay in
the browser cache `fire-counsel-kokoro-v1` and work offline. A download that breaks
off keeps the files that arrived and goes on from there. Library Preferences shows
the download and can remove the voices.

Starting the engine takes seconds. If it says nothing for 40 seconds, it is
started again with one processor core, which that browser then remembers; after
150 more seconds the player says that it failed and offers another try or the
device's own voice.

Speech is made on the device, so a slow phone pauses between sentences. The first
sentences are made when a document opens, and the last 150 sentences are kept in
`fire-counsel-speech-v1`, so they play at once the next time. Deleting a document
for good, or removing the voices, empties that cache.

The model is under Apache-2.0. The phonemizer contains eSpeak NG, which is under
GPL-3.0: keep that in mind when choosing a licence for this project.

## Storage

Documents stay in the visitor's browser and duplicates are found by SHA-256. The
database is the one the first version of the Library used, so its documents,
notes and highlights are still there. A backup holds each document's text,
reading place, notes, bookmarks, highlights, flashcards and collections, but not
the original files. Importing one only adds what is missing: it never replaces a
stored file or a note.

## Deploy to Cloudflare Pages

1. Build the standalone folder:

   ```sh
   node tools/build-library-pages.mjs
   ```

   This creates `dist-library/` (git-ignored) with every library file, the
   logo and hero pictures, `_redirects` and `_headers`.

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
