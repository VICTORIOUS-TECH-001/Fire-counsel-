// Fire Counsel Library — pure helpers shared by library.mjs and the tests.
// No DOM, no IndexedDB: everything here is deterministic and unit-testable.

export const LIBRARY_FORMATS = ["pdf", "epub", "docx", "txt", "md"];

export function formatFromName(name) {
  const ext = String(name || "").toLowerCase().split(".").pop() || "";
  if (ext === "pdf" || ext === "epub" || ext === "docx") return ext;
  if (ext === "txt") return "txt";
  if (ext === "md" || ext === "markdown") return "md";
  return "unknown";
}

export function formatLabel(format) {
  return { pdf: "PDF", epub: "EPUB", docx: "DOCX", txt: "Text", md: "Markdown", unknown: "File" }[format] || "File";
}

export function slugifyTitle(title) {
  return String(title || "untitled")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "untitled";
}

export function wordCount(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean).length;
}

export function readingTimeMinutes(text, wordsPerMinute = 200) {
  const words = wordCount(text);
  return words === 0 ? 0 : Math.max(1, Math.round(words / wordsPerMinute));
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function estimateProgress(scrollTop, scrollHeight, clientHeight) {
  const range = Number(scrollHeight) - Number(clientHeight);
  if (!Number.isFinite(range) || range <= 0) return 0;
  return Math.min(1, Math.max(0, Number(scrollTop) / range));
}

export function readingStatus(progress, lastOpenedAt) {
  if (progress >= 0.95) return "finished";
  if (progress > 0 || lastOpenedAt) return "reading";
  return "unread";
}

export async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

const STOP_WORDS = new Set(("a an the and or but of to in on for with is are was were be been it its this that these those as at by from on into about not no do does did have has had will would can could should may might i you he she they we as per via than then so such only also just over under between through during before after above below again further once here there when where which who whom what how why").split(" "));

export function tokenize(text) {
  return String(text || "").toLowerCase().replace(/[^a-z0-9'-]+/g, " ").split(/\s+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

export function splitSentences(text) {
  return String(text || "")
    .replace(/\s+/g, " ")
    .match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g)
    ?.map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 3) || [];
}

export function splitWords(text) {
  return String(text || "").split(/\s+/).filter(Boolean);
}

export function chunkText(text, maxChars = 1200) {
  const sentences = splitSentences(text);
  const chunks = [];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length + 1 > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [String(text || "")];
}

// Optimal Recognition Point: the fixed pivot the eye locks onto in an RSVP
// speed reader. Roughly one third into the word, biased by word length.
export function orpIndex(word) {
  const length = String(word || "").length;
  if (length <= 1) return 0;
  if (length <= 3) return 1;
  if (length <= 5) return 1;
  if (length <= 8) return 2;
  if (length <= 12) return 3;
  return Math.floor(length / 3);
}

export function splitAtOrp(word) {
  const index = orpIndex(word);
  return { before: String(word || "").slice(0, index), pivot: String(word || "").slice(index, index + 1), after: String(word || "").slice(index + 1) };
}

export function searchScore(text, query) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length) return 0;
  const haystack = ` ${String(text || "").toLowerCase()} `;
  let score = 0;
  for (const term of terms) {
    let at = haystack.indexOf(term);
    while (at !== -1) {
      score += 1;
      at = haystack.indexOf(term, at + term.length);
    }
  }
  return score;
}

// Grounded, document-only Q&A: ranks passages from the document itself and
// answers with those passages only. Returns no answer (rather than guessing)
// when the document does not mention the query.
export function extractiveAnswer(text, query, limit = 3) {
  const terms = [...new Set(tokenize(query))];
  if (!terms.length || !String(text || "").trim()) return { answer: "", citations: [], found: false };
  const ranked = chunkText(text)
    .map((chunk, index) => ({ chunk, index, score: searchScore(chunk, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit);
  if (!ranked.length) return { answer: "", citations: [], found: false };
  const citations = ranked.map((entry, position) => ({ n: position + 1, chunkIndex: entry.index, text: entry.chunk }));
  const answer = ranked.map((entry, position) => `${entry.chunk} [s${position + 1}]`).join("\n\n");
  return { answer, citations, found: true };
}

export function makeCloze(sentence, blankCount = 1) {
  const words = splitWords(sentence);
  // Positions in the whole sentence, so a short word before the blank cannot shift it.
  const candidates = words.flatMap((word, index) => (/[a-zA-Z]{4,}/.test(word) ? [index] : []));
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

export function filterDocuments(documents, options = {}) {
  const query = String(options.query || "").trim().toLowerCase();
  const format = options.format && options.format !== "all" ? options.format : null;
  const status = options.status || "active"; // active | trash | all | unread | reading | finished
  const collection = options.collection || null;
  const sort = options.sort || "newest";
  const filtered = (documents || []).filter((doc) => {
    if (status === "trash") {
      if (!doc.deletedAt) return false;
    } else if (status !== "all") {
      if (doc.deletedAt) return false;
    }
    if (format && doc.format !== format) return false;
    if (collection && !(doc.collectionIds || []).includes(collection)) return false;
    if (status === "unread" && readingStatus(doc.progress || 0, doc.lastOpenedAt) !== "unread") return false;
    if (status === "reading" && readingStatus(doc.progress || 0, doc.lastOpenedAt) !== "reading") return false;
    if (status === "finished" && readingStatus(doc.progress || 0, doc.lastOpenedAt) !== "finished") return false;
    if (query && !`${doc.title || ""} ${doc.format || ""}`.toLowerCase().includes(query)) return false;
    return true;
  });
  const comparators = {
    newest: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    title: (a, b) => String(a.title || "").localeCompare(String(b.title || "")),
    opened: (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0),
    largest: (a, b) => (b.size || 0) - (a.size || 0),
    progress: (a, b) => (b.progress || 0) - (a.progress || 0),
  };
  return filtered.sort(comparators[sort] || comparators.newest);
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

// Small, safe Markdown subset for .md documents: headings, bold, italic,
// links, lists and paragraphs. Input is escaped first, so no raw HTML passes.
export function renderMarkdown(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const html = [];
  let inList = false;
  const inline = (text) => escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const closeList = () => { if (inList) { html.push("</ul>"); inList = false; } };
  for (const line of lines) {
    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    const item = /^[-*]\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    } else if (item) {
      if (!inList) { html.push("<ul>"); inList = true; }
      html.push(`<li>${inline(item[1])}</li>`);
    } else if (line.trim() === "") {
      closeList();
    } else {
      closeList();
      html.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

export function paragraphsFromText(text, format) {
  const source = String(text || "");
  if (format === "md") return null; // rendered by renderMarkdown instead
  const parts = source.includes("\f") ? source.split("\f") : source.split(/\n{2,}/);
  return parts.map((part) => part.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function exportLibraryPayload({ documents, collections, notes, bookmarks, highlights, flashcards }) {
  return {
    app: "fire-counsel-library",
    version: 1,
    exportedAt: new Date().toISOString(),
    documents: (documents || []).map((doc) => ({
      id: doc.id, title: doc.title, format: doc.format, size: doc.size, hash: doc.hash,
      addedAt: doc.addedAt, lastOpenedAt: doc.lastOpenedAt, progress: doc.progress,
      deletedAt: doc.deletedAt, collectionIds: doc.collectionIds || [], pageCount: doc.pageCount || 0,
      text: doc.text || "", // text-extracted documents only; blobs are not exported
    })),
    collections: collections || [],
    notes: notes || [],
    bookmarks: bookmarks || [],
    highlights: highlights || [],
    flashcards: flashcards || [],
  };
}

// --- EPUB package --------------------------------------------------------------

function xmlAttributes(tag) {
  const attributes = {};
  for (const [, name, double, single] of String(tag).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    attributes[name.toLowerCase()] = double ?? single;
  }
  return attributes;
}

function resolveZipPath(base, href) {
  let path = String(href || "").split("#")[0];
  try { path = decodeURIComponent(path); } catch { /* keep the name as written */ }
  const parts = [];
  for (const part of `${base}${path}`.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Chapter files of an EPUB in reading order. The spine names manifest items by
 * id (`<itemref idref="c1">`); only the manifest knows the file (`href`).
 */
export function epubChapterPaths(opf, opfPath = "") {
  const source = String(opf || "");
  const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const manifest = new Map();
  for (const [tag] of source.matchAll(/<(?:[\w-]+:)?item\b[^>]*>/gi)) {
    const { id, href } = xmlAttributes(tag);
    if (id && href) manifest.set(id, resolveZipPath(base, href));
  }
  return [...source.matchAll(/<(?:[\w-]+:)?itemref\b[^>]*>/gi)]
    .map(([tag]) => manifest.get(xmlAttributes(tag).idref))
    .filter(Boolean);
}

// --- Backup restore ------------------------------------------------------------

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
  const known = new Set(LIBRARY_FORMATS);

  for (const doc of records(payload.documents)) {
    const existing = local.find((item) => item.id === doc.id) || (doc.hash ? local.find((item) => item.hash === doc.hash) : null);
    const text = typeof doc.text === "string" ? doc.text : "";
    if (!existing && !text.trim()) { plan.skipped += 1; continue; }
    documentIds.set(doc.id, existing?.id || doc.id);
    const collectionIds = [...new Set([...(existing?.collectionIds || []), ...(Array.isArray(doc.collectionIds) ? doc.collectionIds : [])])].filter((id) => RECORD_ID_RE.test(id));
    if (existing) {
      plan.documents.push({
        ...existing,
        text: String(existing.text || "").trim() ? existing.text : text,
        progress: Math.max(count(existing.progress), Math.min(1, count(doc.progress))),
        lastOpenedAt: Math.max(count(existing.lastOpenedAt), count(doc.lastOpenedAt)) || null,
        deletedAt: existing.deletedAt && doc.deletedAt ? existing.deletedAt : null,
        collectionIds,
      });
    } else {
      plan.documents.push({
        id: doc.id, title: String(doc.title || "Untitled").slice(0, 300), format: known.has(doc.format) ? doc.format : "txt",
        size: count(doc.size), hash: String(doc.hash || ""), addedAt: timestamp(doc.addedAt) || Date.now(),
        lastOpenedAt: timestamp(doc.lastOpenedAt), progress: Math.min(1, count(doc.progress)), deletedAt: timestamp(doc.deletedAt),
        collectionIds, pageCount: count(doc.pageCount), text, blob: null,
      });
    }
  }

  const missing = (store) => {
    const present = new Set((current[store] || []).map((item) => item.id));
    return records(payload[store]).filter((item) => !present.has(item.id));
  };
  plan.collections = missing("collections").map((item) => ({ ...item, name: String(item.name || "Collection").slice(0, 120) }));
  for (const store of ATTACHED_STORES) {
    plan[store] = missing(store).filter((item) => documentIds.has(item.docId)).map((item) => ({ ...item, docId: documentIds.get(item.docId) }));
  }
  return plan;
}
