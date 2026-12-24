// Fire Counsel Library — opens files and reads the text in them, on the device.
// Engines (PDF, ZIP, Word, text recognition) load only when a file needs them.
import {
  compact, decodeText, epubPackage, escapeHtml, pageParagraphs,
  resolveZipPath, zipFolder,
} from "./library-core.mjs";
import { docToText, parseCsv, rtfToText } from "./library-formats.mjs";
import { askText, cleanHtml, parseHtml, textBlocks } from "./library-dom.mjs";

/** Raised when reading improves, so stored documents are read again once. */
export const READ_VERSION = 2;

// The Render server serves every engine itself, and its Content Security Policy
// blocks other script origins. The static copies (GitHub Pages, Cloudflare
// Pages) have no /vendor folder, so they fall through to the same versions on
// jsDelivr.
const CDN = "https://cdn.jsdelivr.net/npm";
const PDFJS = [
  { build: "/vendor/pdfjs/build", files: "/vendor/pdfjs" },
  { build: `${CDN}/pdfjs-dist@6.5.438/legacy/build`, files: `${CDN}/pdfjs-dist@6.5.438` },
];
const TESSERACT = [
  { script: "/vendor/tesseract/tesseract.esm.min.js", workerPath: "/vendor/tesseract/worker.min.js", corePath: "/vendor/tesseract/core", langPath: "/vendor/tesseract/lang", workerBlobURL: false },
  { script: `${CDN}/tesseract.js@7.0.0/dist/tesseract.esm.min.js`, workerPath: `${CDN}/tesseract.js@7.0.0/dist/worker.min.js`, corePath: `${CDN}/tesseract.js-core@7.0.0`, langPath: `${CDN}/@tesseract.js-data/eng@1.0.0/4.0.0_best_int`, workerBlobURL: true },
];
const JSZIP = ["/vendor/jszip/jszip.min.js", `${CDN}/jszip@3.10.2/dist/jszip.min.js`];
const MAMMOTH = ["/vendor/mammoth/mammoth.browser.min.js", `${CDN}/mammoth@1.13.0/mammoth.browser.min.js`];

/** Loads something once. After a failure (offline) the next call tries again. */
function once(load) {
  let promise = null;
  return () => {
    promise ??= load();
    promise.catch(() => { promise = null; });
    return promise;
  };
}
async function firstThatLoads(sources, load) {
  let failure;
  for (const source of sources) {
    try { return await load(source); } catch (error) { failure = error; }
  }
  throw failure;
}
const loadGlobal = (sources, name) => once(() => firstThatLoads(sources, (src) => new Promise((resolve, reject) => {
  if (window[name]) { resolve(window[name]); return; }
  const script = document.createElement("script");
  script.src = src;
  script.crossOrigin = "anonymous";
  script.onload = () => (window[name] ? resolve(window[name]) : reject(new Error(`${name} did not start`)));
  script.onerror = () => { script.remove(); reject(new Error(`${src} failed to load`)); };
  document.head.append(script);
})));
const loadJsZip = loadGlobal(JSZIP, "JSZip");
const loadMammoth = loadGlobal(MAMMOTH, "mammoth");
export const loadPdfjs = once(() => firstThatLoads(PDFJS, async ({ build, files }) => {
  const lib = await import(`${build}/pdf.min.mjs`);
  lib.GlobalWorkerOptions.workerSrc = `${build}/pdf.worker.min.mjs`; // must match the library's version
  return { lib, files };
}));

// --- PDF ----------------------------------------------------------------------------------------

const passwords = new Map(); // for this visit only
export async function openPdf(blob) {
  const { lib, files } = await loadPdfjs();
  const task = lib.getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    cMapUrl: `${files}/cmaps/`, cMapPacked: true, standardFontDataUrl: `${files}/standard_fonts/`,
    wasmUrl: `${files}/wasm/`, iccUrl: `${files}/iccs/`, isEvalSupported: false, enableXfa: false,
  });
  task.onPassword = async (update, reason) => {
    const wrong = reason === lib.PasswordResponses.INCORRECT_PASSWORD;
    const password = (!wrong && passwords.get(blob.size)) || await askText(wrong ? "Wrong password" : "This PDF is locked", { label: "Password of this PDF", button: "Open" });
    if (!password) { task.destroy(); return; }
    passwords.set(blob.size, password);
    update(password);
  };
  return task.promise;
}

async function pageText(page) {
  const { items } = await page.getTextContent();
  return pageParagraphs(items.map((item) => ({ str: item.str, x: item.transform?.[4] ?? 0, y: item.transform?.[5] ?? 0, width: item.width || 0, height: item.height || Math.abs(item.transform?.[3] || 0) })));
}

async function pdfOutline(pdf, headings) {
  const entries = [];
  const visit = async (items, level) => {
    for (const item of items || []) {
      if (entries.length >= 400) return;
      try {
        const target = typeof item.dest === "string" ? await pdf.getDestination(item.dest) : item.dest;
        if (target && item.title?.trim()) entries.push({ title: item.title.trim().slice(0, 200), level, page: (await pdf.getPageIndex(target[0])) + 1 });
      } catch { /* a link to nowhere is left out */ }
      if (level < 3) await visit(item.items, level + 1);
    }
  };
  await visit(await pdf.getOutline().catch(() => null), 1);
  if (entries.length) return entries;
  // No contents in the file: use its headings, without what repeats on every page.
  const repeats = new Map();
  for (const { title } of headings) repeats.set(title, (repeats.get(title) || 0) + 1);
  return headings.filter(({ title }) => repeats.get(title) < Math.max(3, pdf.numPages * 0.3)).slice(0, 300);
}

async function readPdf(blob, onProgress) {
  const pdf = await openPdf(blob);
  try {
    const pages = [];
    const headings = [];
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number);
      const paragraphs = await pageText(page);
      pages.push(paragraphs.map((paragraph) => paragraph.text).join("\n\n"));
      for (const { text, heading } of paragraphs) if (heading && /\p{L}{3}/u.test(text)) headings.push({ title: text.slice(0, 200), level: 1, page: number });
      page.cleanup();
      onProgress?.(number / pdf.numPages);
    }
    const [{ info = {} } = {}, outline, thumb] = await Promise.all([pdf.getMetadata().catch(() => ({})), pdfOutline(pdf, headings), pdfThumb(pdf)]);
    return { text: pages.some(Boolean) ? pages.join("\f") : "", pageCount: pdf.numPages, outline, author: info.Author, thumb };
  } finally {
    pdf.loadingTask.destroy();
  }
}

async function drawPage(page, longest) {
  const size = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: longest / Math.max(size.width, size.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

// --- Small pictures for the shelf ------------------------------------------------------------------

const toJpeg = (canvas) => new Promise((resolve) => { canvas.toBlob(resolve, "image/jpeg", 0.8); });
async function pdfThumb(pdf) {
  try { return await toJpeg(await drawPage(await pdf.getPage(1), 420)); } catch { return null; }
}
async function pictureThumb(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 420 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await toJpeg(canvas);
  } catch { return null; }
}
/** The first page of a PDF or a picture, for documents stored before the shelf had covers. */
export async function makeThumb(blob, format) {
  if (format === "image") return pictureThumb(blob);
  if (format !== "pdf") return null;
  const pdf = await openPdf(blob);
  try { return await pdfThumb(pdf); } finally { pdf.loadingTask.destroy(); }
}

/**
 * The first page of a document's own words, for the shelf tile: what a phone's
 * downloads list shows for a text file — a white page with the beginning of
 * the text, so the shelf shows the book itself and not only a file icon.
 */
export async function makeTextThumb(text) {
  try {
    const width = 420;
    const height = 594; // A4-ish, like the page a PDF cover shows
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const pen = canvas.getContext("2d");
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = "#141414";
    pen.font = '15px "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
    const margin = 28;
    const room = width - margin * 2;
    const bottom = height - margin;
    // Drop the marks markdown writes around words; keep the words themselves.
    const lines = String(text).replace(/\r\n?/g, "\n").slice(0, 8000).split("\n")
      .map((line) => line.replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|>\s?)/, "").replace(/\s+/g, " ").trim());
    let y = margin + 15;
    let gap = 0;
    for (const line of lines) {
      if (y > bottom) break;
      if (!line) { gap = 8; continue; } // a blank line is a paragraph
      if (gap) { y += gap; gap = 0; }
      let out = "";
      for (const word of line.split(" ")) {
        const probe = out ? `${out} ${word}` : word;
        if (pen.measureText(probe).width > room && out) {
          pen.fillText(out, margin, y);
          y += 21;
          out = word;
        } else out = probe;
      }
      if (out) {
        pen.fillText(out, margin, y);
        y += 21;
      }
    }
    return await toJpeg(canvas);
  } catch { return null; }
}

// --- Office files, books and web pages ----------------------------------------------------------------

const MAX_PICTURES = 12e6; // characters of picture data kept with one document
/** What is stored for a document with formatting: its cleaned HTML and its words. */
function fromHtml(root, details = {}) {
  let room = MAX_PICTURES;
  const clean = cleanHtml(root, (source) => {
    if (!/^data:image\/(png|jpe?g|gif|webp|bmp|avif);/i.test(source) || source.length > room) return "";
    room -= source.length;
    return source;
  });
  const holder = document.createElement("div");
  holder.append(clean);
  return { html: holder.innerHTML, text: textBlocks(holder).map((block) => block.text.replace(/\s+/g, " ").trim()).join("\n\n"), pageCount: 0, ...details };
}

function parseXml(source, type = "application/xml") {
  const doc = parseHtml(source, type);
  return doc.getElementsByTagName("parsererror").length ? null : doc;
}
const tagged = (node, name) => [...node.getElementsByTagNameNS("*", name)];
const attribute = (node, name) => [...node.attributes].find((item) => item.localName === name)?.value;
async function openZip(blob) {
  const JSZip = await loadJsZip();
  const zip = await JSZip.loadAsync(blob);
  const read = (path) => zip.file(path)?.async("text");
  return { zip, read, xml: async (path) => { const source = await read(path); return source ? parseXml(source) : null; } };
}
async function officeAuthor(blob) {
  const core = await (await openZip(blob)).xml("docProps/core.xml").catch(() => null);
  return core && tagged(core, "creator")[0]?.textContent;
}

async function readDocx(blob) {
  const mammoth = await loadMammoth();
  const { value } = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() }, {
    styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh", "u => u"],
  });
  return fromHtml(parseHtml(value).body, { author: await officeAuthor(blob).catch(() => "") });
}

async function readEpub(blob) {
  const { zip, read } = await openZip(blob);
  const container = await read("META-INF/container.xml");
  const opfPath = /full-path\s*=\s*["']([^"']+)["']/.exec(container || "")?.[1];
  const opf = opfPath && await read(opfPath);
  if (!opf) throw new Error("This EPUB does not say where its chapters are");
  const { chapters, cover } = epubPackage(opf, opfPath);
  const book = document.createElement("div");
  let room = MAX_PICTURES;
  for (const path of chapters) {
    const source = await read(path);
    if (!source) continue;
    // Named entities such as &nbsp; are not valid XML, so fall back to HTML.
    const doc = parseXml(source, "application/xhtml+xml") || parseHtml(source);
    const pictures = new Map();
    for (const node of tagged(doc, "img")) {
      const link = node.getAttribute("src") || "";
      const file = /\.(png|jpe?g|gif|webp)$/i.exec(link) && zip.file(resolveZipPath(zipFolder(path), link));
      const data = file && !pictures.has(link) ? await file.async("base64") : "";
      if (data && data.length < room) {
        room -= data.length;
        pictures.set(link, `data:image/${/jpe?g$/i.test(link) ? "jpeg" : link.split(".").pop().toLowerCase()};base64,${data}`);
      }
    }
    const body = tagged(doc, "body")[0];
    if (body) book.append(cleanHtml(body, (link) => pictures.get(link) || ""));
  }
  if (!book.textContent.trim()) throw new Error("This EPUB has no readable chapters");
  const details = parseXml(opf);
  const say = (name) => (details ? tagged(details, name)[0]?.textContent : "");
  const coverFile = cover && zip.file(cover);
  return fromHtml(book, { author: say("creator"), title: say("title"), thumb: coverFile ? await pictureThumb(await coverFile.async("blob")) : null });
}

/** Rebuilds XML from OpenDocument and FictionBook as ordinary HTML elements. */
function translate(node, tagOf) {
  const out = document.createDocumentFragment();
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) { out.append(child.nodeValue); continue; }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = tagOf(child);
    if (tag === null) continue;
    if (tag.startsWith("=")) { out.append(tag.slice(1)); continue; }
    const target = tag ? document.createElement(tag) : out;
    target.append(translate(child, tagOf));
    if (tag) out.append(target);
  }
  return out;
}

async function readOdt(blob) {
  const { xml } = await openZip(blob);
  const content = await xml("content.xml");
  const body = content && tagged(content, "text")[0];
  if (!body) throw new Error("This OpenDocument file has no text");
  const styles = new Map(tagged(content, "style").map((style) => {
    const look = tagged(style, "text-properties")[0];
    return [attribute(style, "name"), look && (attribute(look, "font-weight") === "bold" ? "strong" : attribute(look, "font-style") === "italic" ? "em" : "")];
  }));
  const tags = { p: "p", list: "ul", "list-item": "li", table: "table", "table-row": "tr", "table-cell": "td", "line-break": "br", tab: "=\t", s: "= ", "tracked-changes": null, "sequence-decls": null, annotation: null, "note-citation": "sup" };
  const translated = translate(body, (node) => {
    if (node.localName === "h") return `h${Math.min(4, Number(attribute(node, "outline-level")) || 1)}`;
    if (node.localName === "span") return styles.get(attribute(node, "style-name")) || "";
    return node.localName in tags ? tags[node.localName] : "";
  });
  const meta = await xml("meta.xml").catch(() => null);
  return fromHtml(translated, { author: meta && (tagged(meta, "initial-creator")[0] || tagged(meta, "creator")[0])?.textContent });
}

async function readFb2(blob) {
  const doc = parseXml(decodeText(await blob.arrayBuffer()));
  if (!doc) throw new Error("This FB2 book is damaged");
  const tags = { title: "h2", subtitle: "h3", p: "p", v: "p", emphasis: "em", strong: "strong", cite: "blockquote", epigraph: "blockquote", table: "table", tr: "tr", td: "td", th: "th", image: null, binary: null, description: null };
  const book = document.createDocumentFragment();
  for (const body of tagged(doc, "body")) book.append(translate(body, (node) => (node.localName === "p" && node.parentNode.localName === "title" ? "" : node.localName in tags ? tags[node.localName] : "")));
  const author = tagged(doc, "author")[0];
  return fromHtml(book, { title: tagged(doc, "book-title")[0]?.textContent, author: author && ["first-name", "middle-name", "last-name"].map((name) => tagged(author, name)[0]?.textContent || "").join(" ") });
}

async function relations(xml, path) {
  const doc = await xml(path);
  return new Map((doc ? tagged(doc, "Relationship") : []).map((node) => [node.getAttribute("Id"), node.getAttribute("Target")]));
}

async function readPptx(blob) {
  const { xml } = await openZip(blob);
  const [show, targets] = await Promise.all([xml("ppt/presentation.xml"), relations(xml, "ppt/_rels/presentation.xml.rels")]);
  if (!show) throw new Error("This PowerPoint file has no slides");
  const pages = [];
  for (const slide of tagged(show, "sldId")) {
    const relation = [...slide.attributes].find((item) => item.localName === "id" && item.prefix)?.value;
    const doc = await xml(resolveZipPath("ppt/", targets.get(relation)));
    pages.push(doc ? tagged(doc, "p").map((line) => tagged(line, "t").map((run) => run.textContent).join("").trim()).filter(Boolean).join("\n\n") : "");
  }
  return {
    text: pages.join("\f"), pageCount: pages.length, author: await officeAuthor(blob).catch(() => ""),
    outline: pages.map((page, index) => ({ title: page.split("\n")[0].slice(0, 120) || `Slide ${index + 1}`, level: 1, page: index + 1 })),
  };
}

const MAX_ROWS = 2000;
function table(rows, title = "") {
  const shown = rows.slice(0, MAX_ROWS);
  const line = (cells, tag) => `<tr>${cells.map((cell) => `<${tag}>${escapeHtml(cell ?? "")}</${tag}>`).join("")}</tr>`;
  return `${title ? `<h2>${escapeHtml(title)}</h2>` : ""}<table>${shown.map((cells, index) => line(cells, index ? "td" : "th")).join("")}</table>${rows.length > MAX_ROWS ? `<p>Only the first ${MAX_ROWS} of ${rows.length} rows are shown.</p>` : ""}`;
}
async function readXlsx(blob) {
  const { xml } = await openZip(blob);
  const [book, targets, shared, styles] = await Promise.all([xml("xl/workbook.xml"), relations(xml, "xl/_rels/workbook.xml.rels"), xml("xl/sharedStrings.xml"), xml("xl/styles.xml")]);
  if (!book) throw new Error("This Excel file has no sheets");
  const words = shared ? tagged(shared, "si").map((item) => tagged(item, "t").map((run) => run.textContent).join("")) : [];
  // Excel stores a date as a day number; only the cell's style says it is a date.
  const custom = new Map(styles ? tagged(styles, "numFmt").map((node) => [node.getAttribute("numFmtId"), node.getAttribute("formatCode")]) : []);
  const dates = new Set((styles ? [...(tagged(styles, "cellXfs")[0]?.children || [])] : []).flatMap((node, index) => {
    const id = node.getAttribute("numFmtId");
    return (Number(id) >= 14 && Number(id) <= 17) || id === "22" || /[dy]/i.test((custom.get(id) || "").replace(/\[[^\]]*\]|"[^"]*"/g, "")) ? [String(index)] : [];
  }));
  const parts = [];
  for (const sheet of tagged(book, "sheet")) {
    const relation = [...sheet.attributes].find((item) => item.localName === "id" && item.prefix)?.value;
    const doc = await xml(resolveZipPath("xl/", targets.get(relation)));
    const rows = (doc ? tagged(doc, "row") : []).map((row) => {
      const cells = [];
      for (const cell of tagged(row, "c")) {
        const column = [...(cell.getAttribute("r") || "").replace(/\d/g, "")].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
        const type = cell.getAttribute("t");
        const value = tagged(cell, "v")[0]?.textContent ?? tagged(cell, "t").map((run) => run.textContent).join("");
        const shownValue = type === "s" ? words[Number(value)] : type === "b" ? (value === "1" ? "TRUE" : "FALSE")
          : dates.has(cell.getAttribute("s")) && Number(value) > 0 ? new Date(Math.round((Number(value) - 25569) * 864e5)).toISOString().slice(0, 10) : value;
        if (column >= 0 && column < 100) cells[column] = shownValue; else cells.push(shownValue);
      }
      return Array.from(cells, (cell) => cell ?? "");
    }).filter((cells) => cells.some(Boolean));
    if (rows.length) parts.push(table(rows, sheet.getAttribute("name")));
  }
  return fromHtml(parseHtml(parts.join("")).body, { author: await officeAuthor(blob).catch(() => "") });
}

const PLACEHOLDER_AUTHORS = /^(user|admin|administrator|owner|unknown|anonymous|\(anonymous\)|author|pc|hp|dell|lenovo|acer|windows user|microsoft office user|python-docx|un-?named|default)$/i;
const tidy = (value, length = 200) => String(value || "").replace(/\s+/g, " ").trim().slice(0, length);

/**
 * Reads a file. Always gives { text, pageCount, … }; `html` for documents with
 * formatting, `outline` for the Contents list and `thumb` for the shelf.
 * A picture or a scan comes back with no text: recognise() reads those.
 */
export async function readDocument(blob, format, onProgress) {
  const plain = async () => decodeText(await blob.arrayBuffer()) ?? "";
  const readers = {
    pdf: () => readPdf(blob, onProgress),
    image: async () => ({ text: "", pageCount: 1, thumb: await pictureThumb(blob) }),
    docx: () => readDocx(blob),
    doc: async () => ({ text: docToText(await blob.arrayBuffer()), pageCount: 0 }),
    rtf: async () => ({ text: rtfToText(await plain()), pageCount: 0 }),
    epub: () => readEpub(blob),
    odt: () => readOdt(blob),
    fb2: () => readFb2(blob),
    pptx: () => readPptx(blob),
    xlsx: () => readXlsx(blob),
    csv: async () => fromHtml(parseHtml(table(parseCsv(await plain()))).body),
    html: async () => { const doc = parseHtml(await plain()); return fromHtml(doc.body, { title: doc.title }); },
    md: async () => ({ text: await plain(), pageCount: 0 }),
    txt: async () => ({ text: await plain(), pageCount: 0 }),
  };
  if (format === "image") (await createImageBitmap(blob)).close(); // a damaged picture stops here
  const result = await readers[format]();
  const author = tidy(result.author);
  return { ...result, author: PLACEHOLDER_AUTHORS.test(author) ? "" : author, title: tidy(result.title), readVersion: READ_VERSION };
}

// --- Text in pictures and scans (OCR) ------------------------------------------------------------------------

let listen = null; // progress of the page being recognised
const loadRecogniser = once(() => firstThatLoads(TESSERACT, async ({ script, ...paths }) => {
  const module = await import(script);
  const { createWorker } = module.default || module;
  return createWorker("eng", 1, { ...paths, logger: ({ status, progress }) => listen?.(status === "recognizing text" ? 0.15 + progress * 0.85 : 0.1), errorHandler: () => {} });
}));

/** Bigger letters, no colour, and dark text on a light page: what recognition reads best. */
function prepare(source, width, height) {
  const longest = Math.max(width, height);
  const scale = longest > 2400 ? 2400 / longest : longest < 1500 ? Math.min(2, 2400 / longest) : 1;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  const picture = pen.getImageData(0, 0, canvas.width, canvas.height);
  const data = picture.data;
  let light = 0;
  for (let index = 0; index < data.length; index += 4) {
    const grey = data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114;
    data[index] = grey; data[index + 1] = grey; data[index + 2] = grey;
    light += grey;
  }
  if (light / (data.length / 4) < 100) for (let index = 0; index < data.length; index += 4) { data[index] = 255 - data[index]; data[index + 1] = data[index]; data[index + 2] = data[index]; }
  pen.putImageData(picture, 0, 0);
  return { canvas, scale };
}

/**
 * Reads the words in a picture: { text, width, height, words: [x0, y0, x1, y1, word] }.
 * The boxes let the reader lay selectable words over the picture.
 */
export async function recognise(source, width, height, onProgress) {
  const worker = await loadRecogniser();
  const { canvas, scale } = prepare(source, width, height);
  listen = onProgress;
  try {
    const { data } = await worker.recognize(canvas, {}, { text: true, blocks: true });
    const words = [];
    const lines = [];
    for (const line of (data.blocks || []).flatMap((block) => block.paragraphs).flatMap((paragraph) => paragraph.lines)) {
      const clear = line.words.filter((word) => word.confidence > 35 && word.text.trim());
      if (!/[\p{L}\p{N}]/u.test(clear.map((word) => word.text).join(""))) continue; // specks and rules
      for (const word of clear) words.push([word.bbox.x0, word.bbox.y0, word.bbox.x1, word.bbox.y1].map((value) => Math.round(value / scale)).concat(word.text));
      const { x0, x1, y0, y1 } = line.bbox;
      lines.push({ str: clear.map((word) => word.text).join(" "), x: x0, y: -(line.baseline?.y0 ?? y1), width: x1 - x0, height: y1 - y0 });
    }
    // A line without tall letters looks smaller than it is; only clearly larger ones are titles.
    const usual = lines.map((line) => line.height).sort((a, b) => a - b)[lines.length >> 1];
    for (const line of lines) if (line.height < usual * 1.45) line.height = usual;
    const paragraphs = pageParagraphs(lines).map((paragraph) => paragraph.text);
    return { text: paragraphs.join("\n\n"), words, width, height };
  } finally {
    listen = null;
    canvas.width = 0; // give the memory back at once
  }
}
export async function recognisePicture(blob, onProgress) {
  const bitmap = await createImageBitmap(blob);
  try { return await recognise(bitmap, bitmap.width, bitmap.height, onProgress); } finally { bitmap.close(); }
}
export async function recognisePdfPage(pdf, number, onProgress) {
  const page = await pdf.getPage(number);
  const size = page.getViewport({ scale: 1 });
  const canvas = await drawPage(page, 2400);
  const result = await recognise(canvas, canvas.width, canvas.height, onProgress);
  const scale = size.width / canvas.width; // word boxes in PDF units
  canvas.width = 0;
  return { ...result, width: size.width, height: size.height, words: result.words.map(([x0, y0, x1, y1, word]) => [x0, y0, x1, y1].map((value) => Math.round(value * scale * 10) / 10).concat(word)) };
}

export const isEmptyPage = (text) => compact(text).length < 12;
