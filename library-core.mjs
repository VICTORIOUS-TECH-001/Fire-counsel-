// Fire Counsel Library, pure helpers shared by the Library modules and tests.
// No DOM, no IndexedDB: everything here is deterministic and unit-testable.

// --- Formats -------------------------------------------------------------------

const EXTENSIONS = {
  pdf: "pdf",
  png: "image", jpg: "image", jpeg: "image", jfif: "image", webp: "image", gif: "image", bmp: "image", avif: "image",
  epub: "epub", docx: "docx", docm: "docx", doc: "doc", odt: "odt", rtf: "rtf", fb2: "fb2",
  pptx: "pptx", xlsx: "xlsx", xlsm: "xlsx", csv: "csv", tsv: "csv",
  html: "html", htm: "html", xhtml: "html", md: "md", markdown: "md",
  txt: "txt", text: "txt", log: "txt", json: "txt", xml: "txt", srt: "txt", vtt: "txt", yml: "txt", yaml: "txt", ini: "txt", tex: "txt",
};
const LABELS = {
  pdf: "PDF", image: "Image", epub: "EPUB", docx: "DOCX", doc: "DOC", odt: "ODT", rtf: "RTF", fb2: "FB2",
  pptx: "PPTX", xlsx: "XLSX", csv: "CSV", html: "HTML", md: "Markdown", txt: "TXT",
};
export const LIBRARY_FORMATS = Object.keys(LABELS);
export const ACCEPTED_FILES = ["image/*", ...Object.keys(EXTENSIONS).map((extension) => `.${extension}`)].join(",");

// Older and closed formats that a browser cannot read.
const OLD_OFFICE = { ppt: "PowerPoint (.pptx)", xls: "Excel (.xlsx)", pages: "PDF or Word (.docx)", key: "PDF or PowerPoint (.pptx)", numbers: "PDF or Excel (.xlsx)", heic: "JPG", heif: "JPG", tif: "PDF or JPG", tiff: "PDF or JPG", mobi: "EPUB", azw3: "EPUB" };
export function saveAsHint(name) {
  return OLD_OFFICE[extensionOf(name)] || "";
}

function extensionOf(name) {
  const match = /\.([a-z0-9]+)$/i.exec(String(name || ""));
  return match ? match[1].toLowerCase() : "";
}
export function formatFromName(name, type = "") {
  const known = EXTENSIONS[extensionOf(name)];
  if (known) return known;
  if (saveAsHint(name)) return "unknown";
  if (type === "application/pdf") return "pdf";
  if (/^image\/(png|jpe?g|webp|gif|bmp|avif)$/.test(type)) return "image";
  if (/^text\//.test(type)) return "txt";
  return "unknown";
}
export const formatLabel = (format) => LABELS[format] || "File";
/** Documents with real pages to look at, not only text. */
export const hasPages = (format) => format === "pdf" || format === "image";
export const titleFromName = (name) => String(name || "").replace(/\.[^.]+$/, "").trim() || "Untitled";

/** Plain text of an unknown file type, or null when the bytes are not text. */
export function decodeText(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data.subarray(2));
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data.subarray(2));
  if (data.subarray(0, 4096).includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

// --- Sizes, counts and progress --------------------------------------------------

export function wordCount(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}
export function readingTimeMinutes(text, wordsPerMinute = 200) {
  const words = wordCount(text);
  return words === 0 ? 0 : Math.max(1, Math.round(words / wordsPerMinute));
}
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1000 * 1000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1e6).toFixed(1)} MB`;
}
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function isFinished(doc) {
  // Documents read before "Completed Reading" existed only have their progress.
  return doc.finishedAt === undefined ? (doc.progress || 0) >= 0.95 : Boolean(doc.finishedAt);
}

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// --- Library sections ------------------------------------------------------------

const SECTIONS = {
  reading: (doc) => Boolean(doc.lastOpenedAt) && !isFinished(doc),
  all: () => true,
  favorites: (doc) => Boolean(doc.favoriteAt),
  toread: (doc) => Boolean(doc.toReadAt),
  finished: isFinished,
  trash: () => true,
};
export const LIBRARY_SECTIONS = Object.keys(SECTIONS);

const lastUsed = (doc) => Math.max(doc.lastOpenedAt || 0, doc.addedAt || 0);
const SORTS = {
  recent: (a, b) => lastUsed(b) - lastUsed(a),
  opened: (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0) || (b.addedAt || 0) - (a.addedAt || 0),
  newest: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
  title: (a, b) => String(a.title || "").localeCompare(String(b.title || ""), undefined, { numeric: true, sensitivity: "base" }),
  largest: (a, b) => (b.size || 0) - (a.size || 0),
  progress: (a, b) => (b.progress || 0) - (a.progress || 0),
};

/** The order of a section until the reader picks another one. */
export const defaultSort = (section) => (section === "reading" ? "opened" : "newest");

/** Documents of one section, optionally narrowed by author, format, collection or a search. */
export function filterDocuments(documents, { section = "all", author, format, collection, query = "", sort } = {}) {
  const words = String(query).trim().toLowerCase();
  const belongs = SECTIONS[section] || SECTIONS.all;
  const matches = (doc) => `${doc.title || ""} ${doc.author || ""} ${formatLabel(doc.format)}`.toLowerCase().includes(words)
    || (words.length > 2 && String(doc.text || "").toLowerCase().includes(words));
  return (documents || [])
    .filter((doc) => Boolean(doc.deletedAt) === (section === "trash") && belongs(doc))
    .filter((doc) => (!author || (doc.author || "") === author) && (!format || doc.format === format) && (!collection || (doc.collectionIds || []).includes(collection)))
    .filter((doc) => !words || matches(doc))
    .sort(SORTS[sort] || SORTS[defaultSort(section)]);
}

/** Names with counts for the Contributors and File Types lists. */
export function groupDocuments(documents, key) {
  const counts = new Map();
  for (const doc of documents || []) {
    const value = doc.deletedAt ? "" : doc[key];
    if (value) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => a.value.localeCompare(b.value));
}

// --- Text of a page ----------------------------------------------------------------

/**
 * Turns the positioned words of a PDF page into paragraphs. A new paragraph
 * starts at a wider line gap, an indent, a different letter size, or after a
 * line that stops short. Words split over two lines are joined again.
 * @param {{str: string, x: number, y: number, width: number, height: number}[]} items
 */
export function pageParagraphs(items) {
  const lines = [];
  for (const item of items) {
    if (!item.str) continue;
    const height = item.height || lines.at(-1)?.height || 10;
    const line = lines.at(-1);
    if (line && Math.abs(line.y - item.y) < Math.max(2, height * 0.5) && item.x >= line.right - height * 3) {
      const gap = item.x - line.right;
      line.text += (gap > height * 0.18 && !/\s$/.test(line.text) && !/^\s/.test(item.str) ? " " : "") + item.str;
      if (item.str.trim()) { line.right = item.x + item.width; line.height = Math.max(line.height, height); }
    } else if (item.str.trim()) {
      lines.push({ text: item.str, x: item.x, y: item.y, right: item.x + item.width, height });
    }
  }
  if (!lines.length) return [];
  const middle = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const body = middle(lines.map((line) => line.height));
  const gaps = lines.slice(1).map((line, index) => lines[index].y - line.y).filter((gap) => gap > 0 && gap < body * 4);
  // On a page with few lines the space between two paragraphs may be the usual one.
  const leading = gaps.length > 3 ? middle(gaps) : Math.min(middle(gaps) || Infinity, body * 1.7);
  const right = Math.max(...lines.map((line) => line.right));
  const left = Math.min(...lines.map((line) => line.x));

  const paragraphs = [];
  lines.forEach((line, index) => {
    const text = line.text.replace(/\s+/g, " ").trim();
    const before = lines[index - 1];
    const gap = before ? before.y - line.y : 0;
    const short = before && before.right < right - (right - left) * 0.18;
    const ended = before && /[.!?:;”"')\]]$/.test(before.text.trim());
    const starts = !before
      || (isShouted(text) ? ended : short && isShouted(before.text)) // a heading in capitals, or the text after it
      || gap > leading * 1.35 * Math.max(1, line.height / body) || gap < -body // a wider space, or the top of the next column
      || Math.abs(line.height - before.height) > body * 0.15
      || (line.x > before.x + body * 0.8 && line.x < left + body * 6 && ended)
      || (short && /[.!?:]["”')\]]?$/.test(before.text.trim()))
      || /^(?:[•●▪‣\u2013]|\(?(?:\d{1,3}|[a-z]|[ivx]{1,4})[.)])\s/i.test(text);
    if (starts) {
      paragraphs.push({ text, heading: (line.height > body * 1.18 || isShouted(text)) && text.length < 120 });
      return;
    }
    const last = paragraphs.at(-1);
    last.text = /[a-z]-$/.test(last.text) && /^[a-z]/.test(text) ? last.text.slice(0, -1) + text : `${last.text} ${text}`;
    if (last.text.length >= 120) last.heading = false;
  });
  return paragraphs.filter((paragraph) => paragraph.text);
}
/** "F. DECISION / HOLDING": a short line in capitals is almost always a heading. */
function isShouted(text) {
  const letters = text.replace(/[^\p{L}]/gu, "");
  return letters.length > 3 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/** Pages are stored in one string, separated by form feeds. */
export const splitPages = (text) => String(text || "").split("\f");
export function splitParagraphs(text) {
  const source = String(text || "").replace(/\r\n?/g, "\n");
  return source.split(source.includes("\n\n") ? /\n\s*\n/ : /\n/).map((part) => part.replace(/[ \t]*\n[ \t]*/g, "\n").trim()).filter(Boolean);
}
/** Whether a line of a plain text file is a heading worth listing in Contents. */
export const looksLikeHeading = (text) => text.length < 90 && !text.includes("\n") && isShouted(text) && !/^[^\p{L}\d]/u.test(text);

// --- Finding a passage again ---------------------------------------------------------

// A page drawn from a PDF, its reflowed text and a note taken last month all
// break lines differently. Comparing them without spaces and hyphens finds the
// same passage in each.
const SKIPPED = /[\s\u00ad\u200b\u2010\u2011-]/;
export function compact(text) {
  const source = String(text || "");
  const lower = source.toLowerCase();
  return (lower.length === source.length ? lower : source).replace(/[\s\u00ad\u200b\u2010\u2011-]+/g, "");
}
/** Position in `text` of its `count`-th letter, not counting what compact() removes. */
export function expandOffset(text, count) {
  let seen = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (SKIPPED.test(text[index])) continue;
    if (seen === count) return index;
    seen += 1;
  }
  return text.length;
}
/** Every place `needle` occurs in `haystack` (both already compact). */
export function occurrences(haystack, needle, limit = 500) {
  const found = [];
  if (!needle) return found;
  for (let at = haystack.indexOf(needle); at !== -1 && found.length < limit; at = haystack.indexOf(needle, at + needle.length)) found.push(at);
  return found;
}
export const nearest = (values, target) => values.reduce((best, value) => (best === null || Math.abs(value - target) < Math.abs(best - target) ? value : best), null);

// --- Reading aloud and speed reading -----------------------------------------------------

const ABBREVIATION = /(?:^|[\s("“[])(?:[A-Z]|v|vs|cf|no|nos|art|arts|s|ss|sec|para|paras|p|pp|ch|cap|vol|ed|eds|mr|mrs|ms|dr|prof|hon|jr|sr|st|co|ltd|plc|inc|etc|al|ibid|e\.g|i\.e|j\.?s\.?c|j\.?c\.?a|c\.?j\.?n)\.$/i;

export function splitSentences(text) {
  const source = String(text || "").replace(/\s+/g, " ").trim();
  const sentences = [];
  let start = 0;
  for (const match of source.matchAll(/[.!?…]+["”’')\]]*(?=\s|$)/g)) {
    const end = match.index + match[0].length;
    const sentence = source.slice(start, end).trim();
    const next = source.slice(end).trimStart()[0] || "";
    if (/\.$/.test(match[0]) && (ABBREVIATION.test(sentence) || /\p{Ll}/u.test(next))) continue; // "Carlill v. Smith", "s. 5 applies"
    if (sentence) sentences.push(sentence);
    start = end;
  }
  const rest = source.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences;
}

/**
 * Pieces of text short enough to speak one at a time: a whole sentence each,
 * so the voice never breaks one in the middle. Only an unusually long legal
 * sentence, one that would not fit the model's ear, is divided, and then at
 * its punctuation (a comma, a semicolon, a bracket), never mid-thought and
 * never at a bare space when a pause can be found. The pieces a worker joins
 * back together seamlessly; the words are all spoken, in order.
 */
export function speechUnits(text, max = 200) {
  const units = [];
  for (const sentence of splitSentences(text)) {
    let rest = sentence;
    while (rest.length > max) {
      const head = rest.slice(0, max);
      const clause = Math.max(...[...head.matchAll(/[,;:\u2014)](?=\s)/g)].map((match) => match.index + 1), 0);
      const cut = clause > max * 0.35 ? clause : head.lastIndexOf(" ") > 0 ? head.lastIndexOf(" ") : max;
      units.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) units.push(rest);
  }
  return units.filter((unit) => /[\p{L}\p{N}]/u.test(unit));
}

export const splitWords = (text) => String(text || "").split(/\s+/).filter(Boolean);

// Words that begin a new phrase, and words that must not end one.
const OPENS_PHRASE = new Set("and or but nor so yet that which who whom whose where when while whether because although though if unless until since than then as after before in on at by for from with without within into onto upon under over between among against through during about towards per is are was were has have had may must shall will would can could should cannot".split(" "));
const LEANS_FORWARD = new Set("a an the of to and or but nor in on at by for from with without into upon under between against his her its their our your my this these those no every each any is are was were be been has have had may must shall will would can could should not v vs versus as if that which who".split(" "));
const PHRASE_LETTERS = 30;
const PHRASE_SIZES = [Infinity, 3, 1, 0, 0, 0.8]; // how much worse a phrase of one, two … five words is
const bareWord = (word) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const endsClause = (word) => (/[.!?…][\"”’')\]]*$/.test(word) ? !ABBREVIATION.test(` ${word}`) : /[,;:\u2014\u2013)\]][\"”’']*$/.test(word));

/**
 * Speed reading shows a few words that belong together, so the eye takes in a
 * thought at a time. Splits `words` ({ text, … }) into phrases of up to five:
 * always at a comma or full stop, and inside a clause where it reads best, so
 * "was made | to the whole world" and not "was made to the | whole world".
 */
export function splitPhrases(words) {
  const phrases = [];
  let clause = [];
  const close = () => {
    const best = [{ cost: 0 }]; // the best way to split the words before each position
    for (let end = 1; end <= clause.length; end += 1) {
      const joint = end === clause.length ? 0 : (OPENS_PHRASE.has(bareWord(clause[end].text)) ? 0 : /^(?:of|to)$/i.test(clause[end].text) ? 1 : 2) + (LEANS_FORWARD.has(bareWord(clause[end - 1].text)) ? 4 : 0);
      let letters = -1;
      for (let size = 1; size < PHRASE_SIZES.length && size <= end; size += 1) {
        letters += clause[end - size].text.length + 1;
        if (size > 1 && letters > PHRASE_LETTERS) break;
        const cost = best[end - size].cost + PHRASE_SIZES[size] + joint;
        if (!best[end] || cost < best[end].cost) best[end] = { cost, start: end - size };
      }
    }
    const found = [];
    for (let end = clause.length; end > 0; end = best[end].start) found.unshift(clause.slice(best[end].start, end));
    phrases.push(...found);
    clause = [];
  };
  for (const word of words) { clause.push(word); if (endsClause(word.text)) close(); }
  close();
  return phrases;
}
/** Milliseconds to show a phrase: its words at the chosen speed, and a breath where a clause ends. */
export function phraseDelay(phrase, wordsPerMinute) {
  const last = phrase.at(-1).text;
  const breath = !endsClause(last) ? 0 : /[.!?…]/.test(last) ? 1.2 : 0.5;
  const long = phrase.reduce((sum, { text }) => sum + Math.max(0, text.length - 9) * 0.06, 0);
  return (60000 / wordsPerMinute) * (Math.max(phrase.length, 1.6) + breath + long);
}

// --- Questions about the document -----------------------------------------------------------

const STOP_WORDS = new Set(("a an the and or but of to in on for with is are was were be been it its this that these those as at by from into about not no do does did have has had will would can could should may might i you he she they we per via than then so such only also just over under between through during before after above below again further once here there when where which who whom what how why").split(" "));

export function tokenize(text) {
  return String(text || "").toLowerCase().replace(/[^\p{L}\p{N}'-]+/gu, " ").split(/\s+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

/**
 * The passages of this document that best match a question. Nothing is made
 * up: when no passage mentions the question's words, the list is empty.
 * @param {{text: string}[]} blocks
 */
export function findPassages(blocks, question, limit = 4) {
  const terms = [...new Set(tokenize(question))].map((term) => term.replace(/(?:ies|es|s|ing|ed)$/, "")).filter((term) => term.length > 1);
  if (!terms.length) return [];
  return (blocks || [])
    .map((block, index) => {
      const text = block.text.toLowerCase();
      const hits = terms.map((term) => Math.min(3, text.split(term).length - 1));
      const found = hits.filter(Boolean).length;
      // A passage with several of the words beats one that repeats a single word.
      return { ...block, index, score: found * 10 + hits.reduce((sum, count) => sum + count, 0) - (text.length < 40 ? 6 : 0) };
    })
    .filter((block) => block.score > 0 && terms.some((term) => block.text.toLowerCase().includes(term)))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit);
}

// --- Flashcards ---------------------------------------------------------------------------------

export function makeCloze(sentence, blankCount = 1) {
  const words = splitWords(sentence);
  // Positions in the whole sentence, so a short word before the blank cannot shift it.
  const candidates = words.flatMap((word, index) => (/[a-zA-Z]{4,}/.test(word) && !STOP_WORDS.has(word.toLowerCase().replace(/[^a-z]/g, "")) ? [index] : []));
  if (!candidates.length) return null;
  const picks = new Set();
  while (picks.size < Math.min(blankCount, candidates.length)) picks.add(candidates[Math.floor(Math.random() * candidates.length)]);
  return words.map((word, index) => (picks.has(index) ? "____" : word)).join(" ");
}
export function makeFlashcardsFromText(text, count = 10) {
  const candidates = splitSentences(text)
    .filter((sentence) => wordCount(sentence) >= 6 && wordCount(sentence) <= 30)
    .filter((sentence) => !/^\s*\d/.test(sentence));
  const picked = [];
  const used = new Set();
  let guard = 0;
  while (picked.length < count && guard++ < candidates.length * 3) {
    const sentence = candidates[Math.floor(Math.random() * candidates.length)];
    if (!sentence || used.has(sentence)) continue;
    const front = makeCloze(sentence, 1);
    if (!front) continue;
    used.add(sentence);
    picked.push({ front, back: sentence, source: sentence });
  }
  return picked;
}

// --- Markdown -------------------------------------------------------------------------------------

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

// Small, safe Markdown subset for .md documents. Input is escaped first, so no
// raw HTML passes; lines of one paragraph stay together.
export function renderMarkdown(markdown) {
  const inline = (text) => escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\s][^*]*)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const html = [];
  let list = "";
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    paragraph = [];
    if (list) html.push(`</${list}>`);
    list = "";
  };
  for (const line of String(markdown || "").split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    const item = /^\s*(?:([-*+])|\d+[.)])\s+(.+)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (heading) {
      flush();
      const level = Math.min(4, heading[1].length);
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
    } else if (item) {
      const type = item[1] ? "ul" : "ol";
      if (list !== type) { flush(); list = type; html.push(`<${type}>`); }
      html.push(`<li>${inline(item[2])}</li>`);
    } else if (quote) {
      flush();
      html.push(`<blockquote>${inline(quote[1])}</blockquote>`);
    } else if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      flush();
      html.push("<hr>");
    } else if (line.trim() === "") {
      flush();
    } else {
      if (list) flush();
      paragraph.push(line);
    }
  }
  flush();
  return html.join("\n");
}

// --- EPUB package --------------------------------------------------------------------------------

function xmlAttributes(tag) {
  const attributes = {};
  for (const [, name, double, single] of String(tag).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[name.toLowerCase()] = double ?? single;
  }
  return attributes;
}
export function resolveZipPath(base, href) {
  let path = String(href || "").split("#")[0];
  try { path = decodeURIComponent(path); } catch { /* keep the name as written */ }
  const parts = [];
  for (const part of (path.startsWith("/") ? path : `${base}${path}`).split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}
export const zipFolder = (path) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");

/**
 * Chapter files of an EPUB in reading order, and its cover image. The spine
 * names manifest items by id (`<itemref idref="c1">`); only the manifest knows
 * the file (`href`).
 */
export function epubPackage(opf, opfPath = "") {
  const source = String(opf || "");
  const base = zipFolder(opfPath);
  const manifest = new Map();
  for (const [tag] of source.matchAll(/<(?:[\w-]+:)?item\b[^>]*>/gi)) {
    const { id, href, properties = "", "media-type": type = "" } = xmlAttributes(tag);
    if (id && href) manifest.set(id, { path: resolveZipPath(base, href), properties, type });
  }
  const chapters = [...source.matchAll(/<(?:[\w-]+:)?itemref\b[^>]*>/gi)]
    .map(([tag]) => manifest.get(xmlAttributes(tag).idref)?.path)
    .filter(Boolean);
  const coverId = [...source.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => xmlAttributes(tag)).find((meta) => meta.name === "cover")?.content;
  const images = [...manifest].filter(([, item]) => item.type.startsWith("image/"));
  const cover = (images.find(([, item]) => /\bcover-image\b/.test(item.properties)) || images.find(([id]) => id === coverId) || images.find(([id, item]) => /cover/i.test(`${id} ${item.path}`)))?.[1].path || "";
  return { chapters, cover };
}

// --- Backup ---------------------------------------------------------------------------------------

const DOCUMENT_FIELDS = ["id", "title", "author", "format", "size", "hash", "addedAt", "lastOpenedAt", "progress", "finishedAt", "favoriteAt", "toReadAt", "deletedAt", "place", "outline", "html"];
export function exportLibraryPayload({ documents, collections, notes, bookmarks, highlights, flashcards }) {
  return {
    app: "fire-counsel-library",
    version: 2,
    exportedAt: new Date().toISOString(),
    documents: (documents || []).map((doc) => ({
      ...Object.fromEntries(DOCUMENT_FIELDS.filter((field) => doc[field] !== undefined).map((field) => [field, doc[field]])),
      collectionIds: doc.collectionIds || [], pageCount: doc.pageCount || 0,
      text: doc.text || "", // the text that was read; the original files are not exported
    })),
    collections: collections || [], notes: notes || [], bookmarks: bookmarks || [],
    highlights: highlights || [], flashcards: flashcards || [],
  };
}

const RECORD_ID_RE = /^[\w-]{1,80}$/;
const ATTACHED_STORES = ["notes", "bookmarks", "highlights", "flashcards"];
const records = (value) => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object" && RECORD_ID_RE.test(item.id)) : []);
const count = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const timestamp = (value) => count(value) || null;

/**
 * Works out what a backup adds to this library. It never removes anything: a
 * document already here keeps its stored file and only gains what it is missing.
 * Notes, bookmarks, highlights and flashcards follow their document, including
 * one that was imported again and so has a new id (matched by SHA-256).
 * `skipped` counts documents the backup lists without text and that are not here.
 */
export function planLibraryRestore(payload, current = {}) {
  if (payload?.app !== "fire-counsel-library") throw new Error("Not a Fire Counsel Library backup");
  const local = current.documents || [];
  const plan = { documents: [], collections: [], notes: [], bookmarks: [], highlights: [], flashcards: [], skipped: 0 };
  const documentIds = new Map();

  for (const doc of records(payload.documents)) {
    const existing = local.find((item) => item.id === doc.id) || (doc.hash ? local.find((item) => item.hash === doc.hash) : null);
    const text = typeof doc.text === "string" ? doc.text : "";
    if (!existing && !text.trim()) { plan.skipped += 1; continue; }
    documentIds.set(doc.id, existing?.id || doc.id);
    const collectionIds = [...new Set([...(existing?.collectionIds || []), ...(Array.isArray(doc.collectionIds) ? doc.collectionIds : [])])].filter((id) => RECORD_ID_RE.test(id));
    // "Completed Reading" is only stored once it is known; see isFinished().
    const finishedAt = timestamp(existing?.finishedAt) || timestamp(doc.finishedAt) || (existing ? existing.finishedAt : doc.finishedAt === undefined ? undefined : null);
    const marks = {
      favoriteAt: timestamp(existing?.favoriteAt) || timestamp(doc.favoriteAt),
      toReadAt: timestamp(existing?.toReadAt) || timestamp(doc.toReadAt),
      ...(finishedAt === undefined ? {} : { finishedAt }),
      collectionIds,
    };
    if (existing) {
      plan.documents.push({
        ...existing,
        ...marks,
        text: String(existing.text || "").trim() ? existing.text : text,
        progress: Math.max(count(existing.progress), Math.min(1, count(doc.progress))),
        lastOpenedAt: Math.max(count(existing.lastOpenedAt), count(doc.lastOpenedAt)) || null,
        deletedAt: existing.deletedAt && doc.deletedAt ? existing.deletedAt : null,
      });
    } else {
      const outline = Array.isArray(doc.outline) ? doc.outline.filter((entry) => typeof entry?.title === "string").slice(0, 500).map((entry) => ({ title: entry.title.slice(0, 200), level: clamp(count(entry.level), 1, 4), page: count(entry.page) })) : [];
      const place = doc.place && typeof doc.place === "object" ? { page: count(doc.place.page), block: count(doc.place.block), part: Math.min(1, count(doc.place.part)) } : null;
      plan.documents.push({
        id: doc.id, title: String(doc.title || "Untitled").slice(0, 300), author: String(doc.author || "").slice(0, 200),
        format: LIBRARY_FORMATS.includes(doc.format) ? doc.format : "txt",
        size: count(doc.size), hash: String(doc.hash || ""), addedAt: timestamp(doc.addedAt) || Date.now(),
        lastOpenedAt: timestamp(doc.lastOpenedAt), progress: Math.min(1, count(doc.progress)), deletedAt: timestamp(doc.deletedAt),
        ...marks, pageCount: count(doc.pageCount), text, blob: null, place, outline,
        html: typeof doc.html === "string" ? doc.html : "", // cleaned again before it is shown
      });
    }
  }

  const missing = (store) => {
    const present = new Set((current[store] || []).map((item) => item.id));
    return records(payload[store]).filter((item) => !present.has(item.id));
  };
  plan.collections = missing("collections").map((item) => ({ ...item, name: String(item.name || "Folder").slice(0, 120) }));
  for (const store of ATTACHED_STORES) {
    plan[store] = missing(store).filter((item) => documentIds.has(item.docId)).map((item) => ({ ...item, docId: documentIds.get(item.docId) }));
  }
  return plan;
}
