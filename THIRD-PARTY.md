# Third-party engines

The site serves these from `backend/node_modules` through the `vendorFiles`
mapping in `public-files.json` (URL → package file). They are pinned in
`backend/package.json` / `backend/package-lock.json`; each package ships its
license file inside the npm package.

| Engine | Package | Version | License | Used for |
| --- | --- | --- | --- | --- |
| PDF.js | `pdfjs-dist` | 6.5.438 | Apache-2.0 | Reading PDFs and their covers |
| JSZip | `jszip` | 3.10.2 | MIT OR GPL-3.0-or-later | Opening EPUB, DOCX, PPTX, XLSX packages |
| Mammoth | `mammoth` | 1.13.0 | BSD-2-Clause | Word documents to readable HTML |
| ONNX Runtime Web | `onnxruntime-web` | 1.31.1 | MIT | Running the Kokoro voice model |
| phonemizer | `phonemizer` | 1.2.1 | Apache-2.0 | Text to phonemes for the voices |
| tesseract.js | `tesseract.js` + `@tesseract.js-data/eng` | 7.0.0 / 1.0.0 | Apache-2.0 / MIT | Reading text in pictures (OCR) |
| lamejs (LAME) | `lamejs` | 1.2.1 | LGPL-3.0 | Encoding the saved document audio as MP3 |

## lamejs / LAME — LGPL-3.0

`lamejs` wraps the LAME MP3 encoder and is distributed under the GNU Lesser
General Public License v3.0. The Library loads it as a separate classic script
(`/vendor/lamejs/lame.min.js`, with a package-CDN copy as the fallback where a
static deployment has no `/vendor` folder), so it remains a separate work that
can be replaced or relinked. The complete, unmodified source for the exact
pinned version is the npm package `lamejs@1.2.1` (its `LICENSE` file is served
at `/vendor/lamejs/LICENSE`); the upstream project is
<https://github.com/rafaelreis-hotmart/lamejs>.
