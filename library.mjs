// Fire Counsel Library — local-first AI document reader (web edition of the
// Ai-reader app). Documents live in IndexedDB on this device only. The reader
// is the internal "reader.to" destination: library cards link to
// library.html?view=reader&doc=<id>.
import {
  escapeHtml, exportLibraryPayload, extractiveAnswer, filterDocuments,
  formatBytes, formatFromName, formatLabel, makeFlashcardsFromText,
  paragraphsFromText, readingStatus, readingTimeMinutes, renderMarkdown,
  sha256Hex, splitAtOrp, splitSentences, splitWords, wordCount,
} from "./library-core.mjs";

const DB_NAME = "fire-counsel-library";
const DB_VERSION = 1;
const STORES = ["documents", "collections", "notes", "bookmarks", "highlights", "flashcards", "settings"];
const PDFJS_VENDORED = "/vendor/pdfjs/build/pdf.min.mjs";
const PDFJS_CDN = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build/pdf.min.mjs";
const JSZIP_CDN = "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js";
const $ = (selector, root = document) => root.querySelector(selector);

const state = {
  view: "library",
  docId: null,
  documents: [],
  collections: [],
  notes: [],
  bookmarks: [],
  highlights: [],
  flashcards: [],
  status: "active",
  format: "all",
  sort: "newest",
  collectionId: null,
  query: "",
  currentDoc: null,
  currentText: "",
  pdf: null,
  rsvpTimer: null,
  rsvpIndex: 0,
  rsvpWords: [],
  listenIndex: 0,
  listening: false,
  flashcardIndex: 0,
};

function toast(message) {
  const old = $(".lib-toast");
  if (old) old.remove();
  const el = document.createElement("div");
  el.className = "lib-toast";
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 3200);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) {
          db.createObjectStore(store, { keyPath: "id" });
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function dbTx(storeNames, mode, fn) {
  const db = await openDb();
  const tx = db.transaction(storeNames, mode);
  const stores = storeNames.map((name) => tx.objectStore(name));
  const result = await fn(stores, tx);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
  return result;
}

const all = (store) => new Promise((resolve, reject) => {
  const request = store.getAll();
  request.onsuccess = () => resolve(request.result || []);
  request.onerror = () => reject(request.error);
});
const put = (store, value) => new Promise((resolve, reject) => {
  const request = store.put(value);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
});
const del = (store, key) => new Promise((resolve, reject) => {
  const request = store.delete(key);
  request.onsuccess = () => resolve();
  request.onerror = () => reject(request.error);
});

async function loadAll() {
  const [documents, collections, notes, bookmarks, highlights, flashcards] = await dbTx(STORES.slice(0, 6), "readonly", async (stores) => [
    await all(stores[0]), await all(stores[1]), await all(stores[2]),
    await all(stores[3]), await all(stores[4]), await all(stores[5]),
  ]);
  state.documents = documents.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  state.collections = collections.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  state.notes = notes; state.bookmarks = bookmarks;
  state.highlights = highlights; state.flashcards = flashcards;
}

async function save(storeName, record) {
  await dbTx([storeName], "readwrite", (stores) => put(stores[0], record));
}
async function remove(storeName, key) {
  await dbTx([storeName], "readwrite", (stores) => del(stores[0], key));
}
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;

function getSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`fc-library:${key}`)) ?? fallback; } catch { return fallback; }
}
function setSetting(key, value) {
  try { localStorage.setItem(`fc-library:${key}`, JSON.stringify(value)); } catch { /* private mode */ }
}

// --- Text extraction ---------------------------------------------------------

let pdfjsPromise = null;
async function loadPdfjs() {
  if (pdfjsPromise) return pdfjsPromise;
  pdfjsPromise = (async () => {
    try {
      const mod = await import(/* @vite-ignore */ PDFJS_VENDORED);
      return mod;
    } catch {
      return import(/* @vite-ignore */ PDFJS_CDN);
    }
  })();
  return pdfjsPromise;
}

let jszipPromise = null;
function loadJsZip() {
  if (jszipPromise) return jszipPromise;
  jszipPromise = new Promise((resolve, reject) => {
    if (window.JSZip) return resolve(window.JSZip);
    const script = document.createElement("script");
    script.src = JSZIP_CDN;
    script.onload = () => (window.JSZip ? resolve(window.JSZip) : reject(new Error("JSZip failed to load")));
    script.onerror = () => reject(new Error("JSZip failed to load"));
    document.head.append(script);
  });
  return jszipPromise;
}

function stripXmlToText(xml) {
  const doc = new DOMParser().parseFromString(String(xml || ""), "application/xml");
  return doc.documentElement.textContent.replace(/\s+/g, " ").trim();
}

async function extractPdfText(buffer) {
  const pdfjs = await loadPdfjs();
  if (pdfjs.GlobalWorkerOptions) {
    pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_CDN.replace("pdf.min.mjs", "pdf.worker.min.mjs");
  }
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).join(" "));
    page.cleanup();
  }
  return { text: pages.join("\f"), pageCount: pdf.numPages };
}

async function extractEpubText(buffer) {
  const JSZip = await loadJsZip();
  const zip = await JSZip.loadAsync(buffer);
  const container = await zip.file("META-INF/container.xml")?.async("text");
  if (!container) throw new Error("EPUB has no container.xml");
  const opfPath = /full-path="([^"]+)"/.exec(container)?.[1];
  if (!opfPath) throw new Error("EPUB has no OPF manifest");
  const opf = await zip.file(opfPath)?.async("text");
  if (!opf) throw new Error("EPUB OPF is missing");
  const base = opfPath.includes("/") ? opfPath.slice(0, opfPath.lastIndexOf("/") + 1) : "";
  const spine = [...opf.matchAll(/<itemref[^>]*\bhref="([^"]+)"/g)].map((m) => m[1]);
  const parts = [];
  for (const href of spine) {
    const file = zip.file(base + decodeURIComponent(href.split("#")[0]));
    if (file) parts.push(stripXmlToText(await file.async("text")));
  }
  if (!parts.length) throw new Error("EPUB has no readable chapters");
  return { text: parts.join("\n\n"), pageCount: parts.length };
}

async function extractDocxText(buffer) {
  const JSZip = await loadJsZip();
  const zip = await JSZip.loadAsync(buffer);
  const xml = await zip.file("word/document.xml")?.async("text");
  if (!xml) throw new Error("DOCX has no document.xml");
  return { text: stripXmlToText(xml), pageCount: 1 };
}

async function extractText(file) {
  const format = formatFromName(file.name);
  if (format === "txt" || format === "md") {
    return { text: await file.text(), pageCount: 1 };
  }
  if (format === "pdf") return extractPdfText(await file.arrayBuffer());
  if (format === "epub") return extractEpubText(await file.arrayBuffer());
  if (format === "docx") return extractDocxText(await file.arrayBuffer());
  throw new Error(`Unsupported file type: ${file.name}`);
}

// --- Import ------------------------------------------------------------------

async function importFiles(files) {
  const list = [...files];
  if (!list.length) return;
  for (const file of list) {
    const format = formatFromName(file.name);
    if (format === "unknown") {
      toast(`Skipped ${file.name} — use PDF, EPUB, DOCX, TXT or Markdown`);
      continue;
    }
    try {
      const buffer = await file.arrayBuffer();
      const hash = await sha256Hex(buffer);
      const duplicate = state.documents.find((doc) => doc.hash === hash && !doc.deletedAt);
      if (duplicate) {
        toast(`Already in your library: ${duplicate.title}`);
        continue;
      }
      let extracted = null;
      try {
        extracted = await extractText(file);
      } catch (error) {
        console.warn("Text extraction failed", error);
      }
      const doc = {
        id: uid(),
        title: file.name.replace(/\.[^.]+$/, ""),
        format,
        size: file.size,
        hash,
        addedAt: Date.now(),
        lastOpenedAt: null,
        progress: 0,
        deletedAt: null,
        collectionIds: [],
        pageCount: extracted?.pageCount || 0,
        text: extracted?.text || "",
        blob: file,
      };
      await save("documents", doc);
      toast(`Added ${doc.title}`);
    } catch (error) {
      console.error(error);
      toast(`Could not import ${file.name}`);
    }
  }
  await loadAll();
  renderLibrary();
}

async function seedSamples() {
  if (getSetting("seeded", false)) return;
  setSetting("seeded", true);
  const samples = [
    {
      title: "Welcome to the Fire Counsel Library",
      format: "md",
      text: "# Welcome to the Fire Counsel Library\n\nThis is a local-first reading room. Everything you import stays in this browser — nothing is uploaded to a server.\n\n## What you can do\n\n- Import PDF, EPUB, DOCX, TXT and Markdown files.\n- Read with white, sepia, night, twilight or console themes.\n- Listen with the Listen Vault, or speed-read with the Fast Reader.\n- Highlight passages, add notes and bookmarks, and build flashcards.\n- Ask grounded questions: answers use passages from the open document only.\n\n## How to start\n\nUse **Add a document** above, then open it in **reader.to**. Your progress, notes and highlights are saved on this device.",
    },
    {
      title: "How to read a case: a study guide",
      format: "txt",
      text: "How to read a case: a study guide\n\n1. Start with the facts. Note who the parties are and what actually happened, in order.\n\n2. Find the issue. A case turns on a question of law, not on the story alone. Write the issue in one sentence before reading the judgment.\n\n3. Read the ratio, not every paragraph. The reasoning that decides the case is the ratio decidendi. Everything else is context or obiter dicta.\n\n4. Note the headnote carefully. Headnotes are written by editors, not by the court. Check them against the judgment itself.\n\n5. Test the principle. Ask what would change if one fact were different. That is how you learn to apply a case rather than memorise it.\n\n6. Record authorities. Keep a note of the statutes and earlier cases the court relied on, so you can trace the line of authority yourself.",
    },
  ];
  for (const sample of samples) {
    await save("documents", {
      id: uid(), title: sample.title, format: sample.format, size: new Blob([sample.text]).size,
      hash: await sha256Hex(new TextEncoder().encode(sample.text)),
      addedAt: Date.now(), lastOpenedAt: null, progress: 0, deletedAt: null,
      collectionIds: [], pageCount: 1, text: sample.text, blob: null, sample: true,
    });
  }
  await loadAll();
}

// --- Library view ------------------------------------------------------------

function docStatus(doc) {
  return readingStatus(doc.progress || 0, doc.lastOpenedAt);
}

function renderLibrary() {
  const visible = filterDocuments(state.documents, {
    query: state.query, format: state.format, status: state.status,
    collection: state.collectionId, sort: state.sort,
  });
  const grid = $("#library-grid");
  const empty = $("#library-empty");
  $("#library-count").textContent = state.status === "trash"
    ? `${visible.length} item(s) in Trash`
    : `${visible.length} document(s) · ${state.documents.filter((d) => !d.deletedAt).length} in library`;
  grid.innerHTML = visible.map((doc) => {
    const status = docStatus(doc);
    const progress = Math.round((doc.progress || 0) * 100);
    const collections = (doc.collectionIds || []).map((id) => state.collections.find((c) => c.id === id)?.name).filter(Boolean);
    return `<article class="lib-card">
      <div class="lib-card-top"><span class="lib-badge">${formatLabel(doc.format)}</span>
      <span class="lib-status">${doc.deletedAt ? "Trashed" : status}</span></div>
      <h2>${escapeHtml(doc.title)}</h2>
      <p class="lib-meta">${formatBytes(doc.size)}${doc.pageCount ? ` · ${doc.pageCount} page(s)` : ""}${doc.text ? ` · ${readingTimeMinutes(doc.text)} min read` : ""}</p>
      ${doc.progress ? `<div class="lib-progress" aria-hidden="true"><i style="width:${progress}%"></i></div>` : ""}
      ${collections.length ? `<div class="lib-collections">${collections.map((name) => `<span class="lib-tag">${escapeHtml(name)}</span>`).join("")}</div>` : ""}
      <p class="lib-hash" title="SHA-256 fingerprint">SHA-256 ${escapeHtml(String(doc.hash || "").slice(0, 16))}…</p>
      <div class="lib-card-actions">
        ${doc.deletedAt
          ? `<button class="lib-btn small" data-action="restore" data-id="${doc.id}">Restore</button>
             <button class="lib-btn small danger" data-action="purge" data-id="${doc.id}">Delete permanently</button>`
          : `<a class="lib-btn small primary" href="./library.html?view=reader&amp;doc=${doc.id}">Open in reader.to</a>
             <button class="lib-btn small" data-action="collections" data-id="${doc.id}">Collections</button>
             <button class="lib-btn small danger" data-action="trash" data-id="${doc.id}">Trash</button>`}
      </div>
    </article>`;
  }).join("");
  const inTrash = state.documents.some((doc) => doc.deletedAt);
  empty.hidden = visible.length > 0;
  empty.innerHTML = state.status === "trash"
    ? (inTrash ? "" : "<p>Trash is empty. Trashed documents stay here until you delete them permanently.</p>")
    : "<p><strong>Your library is empty.</strong> Add a PDF, EPUB, DOCX, TXT or Markdown file — it stays on this device. Sample documents are added automatically on first visit.</p>";
  renderCollectionChips();
}

function renderCollectionChips() {
  const wrap = $("#collection-chips");
  const chips = state.collections.map((collection) => {
    const count = state.documents.filter((doc) => !doc.deletedAt && (doc.collectionIds || []).includes(collection.id)).length;
    return `<button class="lib-chip ${state.collectionId === collection.id ? "is-active" : ""}" type="button" data-collection="${collection.id}">${escapeHtml(collection.name)} (${count})</button>`;
  }).join("");
  wrap.innerHTML = `${chips}<button class="lib-chip" type="button" id="collection-new">+ New collection</button>`;
  wrap.querySelectorAll("[data-collection]").forEach((button) => {
    button.addEventListener("click", () => {
      state.collectionId = state.collectionId === button.dataset.collection ? null : button.dataset.collection;
      renderLibrary();
    });
  });
  $("#collection-new").addEventListener("click", async () => {
    const name = prompt("Collection name:");
    if (!name?.trim()) return;
    await save("collections", { id: uid(), name: name.trim(), createdAt: Date.now() });
    await loadAll();
    renderLibrary();
    toast(`Collection “${name.trim()}” created`);
  });
}

async function assignCollections(docId) {
  const doc = state.documents.find((item) => item.id === docId);
  if (!doc) return;
  const chosen = [];
  for (const collection of state.collections) {
    if (confirm(`Add “${doc.title}” to “${collection.name}”?`)) chosen.push(collection.id);
  }
  doc.collectionIds = [...new Set([...(doc.collectionIds || []), ...chosen])];
  await save("documents", doc);
  await loadAll();
  renderLibrary();
}

$("#library-grid").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const doc = state.documents.find((item) => item.id === button.dataset.id);
  if (!doc) return;
  if (button.dataset.action === "trash") {
    await save("documents", { ...doc, deletedAt: Date.now() });
    toast(`Trashed “${doc.title}” — restore it from Trash`);
  } else if (button.dataset.action === "restore") {
    await save("documents", { ...doc, deletedAt: null });
    toast(`Restored “${doc.title}”`);
  } else if (button.dataset.action === "purge") {
    if (!confirm(`Delete “${doc.title}” permanently? This cannot be undone.`)) return;
    await remove("documents", doc.id);
  } else if (button.dataset.action === "collections") {
    await assignCollections(doc.id);
    return;
  } else {
    return;
  }
  await loadAll();
  renderLibrary();
});

$("#status-chips").addEventListener("click", (event) => {
  const chip = event.target.closest("[data-status]");
  if (!chip) return;
  state.status = chip.dataset.status;
  document.querySelectorAll("#status-chips .lib-chip").forEach((el) => el.classList.toggle("is-active", el === chip));
  renderLibrary();
});
$("#search-input").addEventListener("input", (event) => { state.query = event.target.value; renderLibrary(); });
$("#format-filter").addEventListener("change", (event) => { state.format = event.target.value; renderLibrary(); });
$("#sort-select").addEventListener("change", (event) => { state.sort = event.target.value; renderLibrary(); });

const fileInput = $("#file-input");
$("#import-open").addEventListener("click", () => fileInput.click());
$("#import-pick").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => { importFiles(fileInput.files); fileInput.value = ""; });
const dropzone = $("#dropzone");
dropzone.addEventListener("click", () => fileInput.click());
["dragenter", "dragover"].forEach((type) => dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.add("is-dragging"); }));
["dragleave", "drop"].forEach((type) => dropzone.addEventListener(type, (event) => { event.preventDefault(); dropzone.classList.remove("is-dragging"); }));
dropzone.addEventListener("drop", (event) => importFiles(event.dataTransfer.files));

$("#backup-export").addEventListener("click", () => {
  const payload = exportLibraryPayload({
    documents: state.documents, collections: state.collections, notes: state.notes,
    bookmarks: state.bookmarks, highlights: state.highlights, flashcards: state.flashcards,
  });
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `fire-counsel-library-backup-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
  toast("Backup exported (text documents included; file blobs stay on this device)");
});
const backupInput = $("#backup-input");
$("#backup-import").addEventListener("click", () => backupInput.click());
backupInput.addEventListener("change", async () => {
  try {
    const payload = JSON.parse(await backupInput.files[0].text());
    if (payload.app !== "fire-counsel-library") throw new Error("Not a Fire Counsel Library backup");
    for (const doc of payload.documents || []) {
      if (!doc.text) continue; // blob-only documents cannot be restored from JSON
      await save("documents", { ...doc, blob: null });
    }
    for (const collection of payload.collections || []) await save("collections", collection);
    await loadAll();
    renderLibrary();
    toast("Backup imported");
  } catch {
    toast("That file is not a valid Fire Counsel Library backup");
  }
  backupInput.value = "";
});

// --- Reader ------------------------------------------------------------------

function setView(view) {
  state.view = view;
  $("#library-view").hidden = view !== "library";
  $("#reader-view").hidden = view !== "reader";
  window.scrollTo(0, 0);
}

async function openReader(docId) {
  const doc = state.documents.find((item) => item.id === docId && !item.deletedAt);
  if (!doc) {
    toast("Document not found in this library");
    setView("library");
    return;
  }
  state.currentDoc = doc;
  state.pdf = null;
  setView("reader");
  $("#reader-title").textContent = doc.title;
  $("#reader-home-link").href = "./library.html?view=reader";
  $("#reader-meta").textContent = `${formatLabel(doc.format)} · ${formatBytes(doc.size)} · ${doc.pageCount ? `${doc.pageCount} page(s) · ` : ""}${doc.text ? `${wordCount(doc.text)} words · ${readingTimeMinutes(doc.text)} min read` : "text extraction unavailable"}`;
  if (doc.lastOpenedAt !== Date.now()) {
    await save("documents", { ...doc, lastOpenedAt: Date.now() });
  }
  const theme = getSetting("reader-theme", "night");
  const fontSize = getSetting("reader-font", 18);
  $("#theme-select").value = theme;
  $("#font-size").value = fontSize;
  applyPaper();
  if ($("#pages-mode").checked && doc.format === "pdf" && doc.blob) {
    await renderPdfPages(doc);
  } else if (doc.text) {
    renderTextReader(doc);
  } else if (doc.blob) {
    $("#paper").innerHTML = `<p>This document was imported without extractable text. <a href="${URL.createObjectURL(doc.blob)}" download="${escapeHtml(doc.title)}">Download the original file</a> to read it in its own app.</p>`;
  } else {
    $("#paper").innerHTML = "<p>No readable content is stored for this document on this device.</p>";
  }
  renderReaderItems();
  renderFlashcard();
}

function applyPaper() {
  const paper = $("#paper");
  paper.dataset.theme = $("#theme-select").value;
  paper.style.fontSize = `${$("#font-size").value}px`;
}

$("#theme-select").addEventListener("change", () => { setSetting("reader-theme", $("#theme-select").value); applyPaper(); });
$("#font-size").addEventListener("input", () => { setSetting("reader-font", Number($("#font-size").value)); applyPaper(); });
$("#pages-mode").addEventListener("change", async () => {
  if (!state.currentDoc) return;
  if ($("#pages-mode").checked && state.currentDoc.format === "pdf" && state.currentDoc.blob) {
    await renderPdfPages(state.currentDoc);
  } else if (state.currentText) {
    renderTextReader(state.currentDoc);
  }
});

function renderTextReader(doc) {
  state.currentText = doc.text;
  if (doc.format === "md") {
    $("#paper").innerHTML = renderMarkdown(doc.text);
  } else {
    $("#paper").innerHTML = paragraphsFromText(doc.text, doc.format).map((para) => `<p>${escapeHtml(para)}</p>`).join("");
  }
  applyHighlights();
}

async function renderPdfPages(doc) {
  try {
    const pdfjs = await loadPdfjs();
    if (pdfjs.GlobalWorkerOptions) {
      pdfjs.GlobalWorkerOptions.workerSrc = PDFJS_CDN.replace("pdf.min.mjs", "pdf.worker.min.mjs");
    }
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await doc.blob.arrayBuffer()) }).promise;
    state.pdf = pdf;
    const paper = $("#paper");
    paper.innerHTML = "";
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const canvas = document.createElement("canvas");
      canvas.className = "lib-pdf-page";
      canvas.dataset.page = pageNumber;
      canvas.setAttribute("aria-label", `Page ${pageNumber}`);
      paper.append(canvas);
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && !entry.target.dataset.rendered) {
          entry.target.dataset.rendered = "1";
          drawPdfPage(pdf, Number(entry.target.dataset.page), entry.target);
        }
      });
    }, { rootMargin: "600px" });
    paper.querySelectorAll("canvas").forEach((canvas) => observer.observe(canvas));
  } catch (error) {
    console.error(error);
    if (doc.text) renderTextReader(doc);
    else toast("PDF pages could not be rendered — check your connection");
  }
}

async function drawPdfPage(pdf, pageNumber, canvas) {
  try {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1.6 });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
  } catch { /* page stays blank rather than breaking the reader */ }
}

function applyHighlights() {
  if (!state.currentDoc) return;
  const paper = $("#paper");
  const marks = state.highlights.filter((item) => item.docId === state.currentDoc.id);
  for (const mark of marks) {
    const needle = String(mark.quote || "").slice(0, 60);
    if (!needle) continue;
    const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const at = node.textContent.indexOf(needle);
      if (at !== -1) {
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        const markEl = document.createElement("mark");
        try { range.surroundContents(markEl); } catch { /* crossing element boundaries: skip */ }
        break;
      }
    }
  }
}

document.addEventListener("scroll", () => {
  if (state.view !== "reader" || !state.currentDoc) return;
  const progress = Math.min(1, (window.scrollY + window.innerHeight) / (document.body.scrollHeight || 1));
  state.currentDoc.progress = Math.max(state.currentDoc.progress || 0, Math.min(0.99, progress));
}, { passive: true });

// Listen Vault (Web Speech)
function stopListening() {
  state.listening = false;
  $("#listen-play").textContent = "▶ Listen";
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}
$("#listen-stop").addEventListener("click", stopListening);
$("#listen-rate").addEventListener("input", (event) => {
  $("#listen-rate-label").textContent = `${event.target.value}%`;
});
$("#listen-play").addEventListener("click", () => {
  if (!state.currentText) { toast("No extractable text to listen to"); return; }
  if (state.listening) { stopListening(); return; }
  if (!("speechSynthesis" in window)) { toast("Speech is not available in this browser"); return; }
  const sentences = splitSentences(state.currentText);
  if (!sentences.length) return;
  state.listening = true;
  state.listenIndex = 0;
  $("#listen-play").textContent = "❚❚ Pause";
  const speakNext = () => {
    if (!state.listening || state.listenIndex >= sentences.length) { stopListening(); return; }
    const utterance = new SpeechSynthesisUtterance(sentences[state.listenIndex]);
    utterance.rate = Number($("#listen-rate").value) / 100;
    utterance.onend = () => { state.listenIndex += 1; speakNext(); };
    window.speechSynthesis.speak(utterance);
  };
  speakNext();
});

// RSVP fast reader
function stopRsvp() {
  if (state.rsvpTimer) clearInterval(state.rsvpTimer);
  state.rsvpTimer = null;
  $("#rsvp-start").textContent = "Start";
}
$("#rsvp-wpm").addEventListener("input", (event) => { $("#rsvp-wpm-label").textContent = `${event.target.value} WPM`; });
$("#rsvp-start").addEventListener("click", () => {
  if (!state.currentText) { toast("No extractable text to speed-read"); return; }
  if (state.rsvpTimer) return;
  state.rsvpWords = splitWords(state.currentText);
  if (!state.rsvpWords.length) return;
  if (state.rsvpIndex >= state.rsvpWords.length) state.rsvpIndex = 0;
  $("#rsvp-start").textContent = "Running…";
  const intervalMs = 60000 / Number($("#rsvp-wpm").value);
  state.rsvpTimer = setInterval(() => {
    if (state.rsvpIndex >= state.rsvpWords.length) { stopRsvp(); $("#rsvp-word").textContent = "Done"; return; }
    const parts = splitAtOrp(state.rsvpWords[state.rsvpIndex]);
    $("#rsvp-word").innerHTML = `${escapeHtml(parts.before)}<span class="pivot">${escapeHtml(parts.pivot)}</span>${escapeHtml(parts.after)}`;
    state.rsvpIndex += 1;
  }, intervalMs);
});
$("#rsvp-pause").addEventListener("click", () => { stopRsvp(); $("#rsvp-start").textContent = "Resume"; });

// Grounded Ask AI
$("#ask-submit").addEventListener("click", () => {
  if (!state.currentText) { toast("No extractable text to ask about"); return; }
  const query = $("#ask-input").value.trim();
  if (!query) return;
  const { answer, citations, found } = extractiveAnswer(state.currentText, query);
  const box = $("#ask-answer");
  box.hidden = false;
  box.innerHTML = found
    ? `${escapeHtml(answer).replace(/\[s(\d+)\]/g, '<span class="lib-qa-cite">[s$1]</span>')}<hr><strong>Sources from this document</strong>${citations.map((cite) => `<p>[s${cite.n}] ${escapeHtml(cite.text.slice(0, 220))}…</p>`).join("")}`
    : "<p>This document does not appear to answer that question. The reader only reports what the document says.</p>";
});
$("#ask-input").addEventListener("keydown", (event) => { if (event.key === "Enter") $("#ask-submit").click(); });

// Flashcards
function renderFlashcard() {
  const cards = state.flashcards.filter((card) => card.docId === state.currentDoc?.id);
  const cardEl = $("#flashcard-card");
  if (!cards.length) {
    cardEl.hidden = true;
    $("#flashcard-status").textContent = "No flashcards yet for this document.";
    return;
  }
  cardEl.hidden = false;
  const card = cards[state.flashcardIndex % cards.length];
  cardEl.classList.remove("is-shown");
  $("#flashcard-front").textContent = card.front;
  $("#flashcard-back").textContent = card.back;
  $("#flashcard-status").textContent = `Card ${((state.flashcardIndex % cards.length) + 1)} of ${cards.length}`;
}
$("#flashcards-generate").addEventListener("click", async () => {
  if (!state.currentText) { toast("No extractable text to build flashcards from"); return; }
  const made = makeFlashcardsFromText(state.currentText, 10);
  if (!made.length) { toast("Not enough suitable sentences in this document"); return; }
  for (const card of made) {
    await save("flashcards", { id: uid(), docId: state.currentDoc.id, ...card, again: 0 });
  }
  state.flashcardIndex = 0;
  await loadAll();
  renderFlashcard();
  toast(`Generated ${made.length} flashcards`);
});
$("#flashcards-flip").addEventListener("click", () => $("#flashcard-card").classList.toggle("is-shown"));
async function gradeFlashcard(again) {
  const cards = state.flashcards.filter((card) => card.docId === state.currentDoc?.id);
  if (!cards.length) return;
  const card = cards[state.flashcardIndex % cards.length];
  await save("flashcards", { ...card, again: (card.again || 0) + (again ? 1 : 0), reviewedAt: Date.now() });
  state.flashcardIndex += 1;
  await loadAll();
  renderFlashcard();
}
$("#flashcards-good").addEventListener("click", () => gradeFlashcard(false));
$("#flashcards-again").addEventListener("click", () => gradeFlashcard(true));

// Notes, bookmarks, highlights
async function renderReaderItems() {
  const docId = state.currentDoc?.id;
  const items = [
    ...state.bookmarks.filter((item) => item.docId === docId).map((item) => ({ kind: "Bookmark", label: item.label || "Bookmark" })),
    ...state.notes.filter((item) => item.docId === docId).map((item) => ({ kind: "Note", label: item.text })),
    ...state.highlights.filter((item) => item.docId === docId).map((item) => ({ kind: "Highlight", label: item.quote })),
  ];
  $("#reader-items").innerHTML = items.length
    ? items.map((item) => `<li><strong>${escapeHtml(item.kind)}:</strong> ${escapeHtml(item.label)}</li>`).join("")
    : "<li>No notes, bookmarks or highlights yet. Select text in the reader for quick actions.</li>";
}

$("#bookmark-add").addEventListener("click", async () => {
  if (!state.currentDoc) return;
  await save("bookmarks", { id: uid(), docId: state.currentDoc.id, label: `Position ${Math.round((state.currentDoc.progress || 0) * 100)}%`, createdAt: Date.now() });
  await loadAll(); renderReaderItems();
  toast("Bookmark added");
});
$("#note-add").addEventListener("click", async () => {
  if (!state.currentDoc) return;
  const text = prompt("Add a note for this document:");
  if (!text?.trim()) return;
  await save("notes", { id: uid(), docId: state.currentDoc.id, text: text.trim(), createdAt: Date.now() });
  await loadAll(); renderReaderItems();
  toast("Note saved");
});

// Selection quick actions (reader.to passage actions)
const selectionBar = $("#selection-bar");
document.addEventListener("selectionchange", () => {
  const selection = window.getSelection();
  if (state.view === "reader" && selection && !selection.isCollapsed && selection.toString().trim().length > 2) {
    selectionBar.hidden = false;
  } else {
    selectionBar.hidden = true;
  }
});
selectionBar.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || !state.currentDoc) return;
  const quote = window.getSelection().toString().trim();
  if (!quote) return;
  const action = button.dataset.action;
  if (action === "highlight") {
    await save("highlights", { id: uid(), docId: state.currentDoc.id, quote, createdAt: Date.now() });
    renderTextReader(state.currentDoc);
  } else if (action === "note") {
    const text = prompt("Note on this passage:", quote);
    if (text?.trim()) await save("notes", { id: uid(), docId: state.currentDoc.id, text: text.trim(), quote, createdAt: Date.now() });
  } else if (action === "bookmark") {
    await save("bookmarks", { id: uid(), docId: state.currentDoc.id, label: quote.slice(0, 60), quote, createdAt: Date.now() });
  } else if (action === "flashcard") {
    const cards = makeFlashcardsFromText(quote, 1);
    if (cards.length) await save("flashcards", { id: uid(), docId: state.currentDoc.id, ...cards[0], again: 0 });
    else toast("No flashcard could be made from that passage");
  } else if (action === "speak") {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new SpeechSynthesisUtterance(quote));
    }
  } else if (action === "define") {
    await showDefinition(quote.split(/\s+/).filter(Boolean).at(-1) || quote);
  } else if (action === "copy") {
    try { await navigator.clipboard.writeText(quote); toast("Copied"); } catch { toast("Copy was blocked by the browser"); }
  }
  window.getSelection().removeAllRanges();
  selectionBar.hidden = true;
  await loadAll();
  renderReaderItems();
  renderFlashcard();
});

async function showDefinition(word) {
  const clean = String(word || "").replace(/[^a-zA-Z'-]/g, "").toLowerCase();
  openModal(`Definition: ${escapeHtml(clean)}`, "<p>Looking it up…</p>");
  try {
    const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(clean)}`);
    if (!response.ok) throw new Error("not found");
    const [entry] = await response.json();
    const meanings = (entry.meanings || []).slice(0, 2).map((meaning) =>
      `<p><strong>${escapeHtml(meaning.partOfSpeech)}</strong></p><ul>${(meaning.definitions || []).slice(0, 2).map((definition) => `<li>${escapeHtml(definition.definition)}</li>`).join("")}</ul>`).join("");
    setModalBody(meanings || "<p>No definitions returned.</p>");
  } catch {
    setModalBody("<p>Dictionary lookup needs an internet connection. The word could not be looked up offline.</p>");
  }
}

function openModal(title, bodyHtml) {
  $("#modal-title").innerHTML = title;
  $("#modal-body").innerHTML = bodyHtml;
  $("#modal").hidden = false;
}
function setModalBody(bodyHtml) { $("#modal-body").innerHTML = bodyHtml; }
$("#modal-close").addEventListener("click", () => { $("#modal").hidden = true; });
$("#modal").addEventListener("click", (event) => { if (event.target === $("#modal")) $("#modal").hidden = true; });

// Header menu
const menuButton = $("#lib-menu-btn");
const menu = $("#lib-menu");
menuButton.addEventListener("click", () => {
  const open = menu.hidden;
  menu.hidden = !open;
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
});

// Boot
async function init() {
  const params = new URLSearchParams(window.location.search);
  try {
    await loadAll();
    await seedSamples();
  } catch (error) {
    console.error(error);
    toast("The library storage could not be opened in this browser");
  }
  if (params.get("view") === "reader") {
    const docId = params.get("doc");
    if (docId) {
      await openReader(docId);
    } else {
      // reader.to home: show the reader shell with a prompt to pick a document.
      setView("reader");
      $("#reader-title").textContent = "reader.to";
      $("#paper").innerHTML = "<p>Pick a document from the <a href=\"./library.html\">Library</a> to read it here. Your progress, highlights, notes and flashcards are saved on this device.</p>";
    }
  } else {
    renderLibrary();
  }
}

init();
