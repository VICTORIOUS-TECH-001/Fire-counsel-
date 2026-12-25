// Fire Counsel Library — the reader ("reader.to"): text and page views, marks,
// search, listening, speed reading, questions and flashcards for one document.
//
// Every document is a list of pages. PDFs, pictures and slides have their own;
// other documents are cut into pages of about 300 words. A place is
// { page, block, part, at }: the paragraph and how far into it, or `at`, the
// position in the page's compact text (see compact() in library-core.mjs),
// which is the same in the text view and on the drawn page.
import {
  clamp, compact, escapeHtml, findPassages, hasPages, isFinished, looksLikeHeading, makeCloze, makeFlashcardsFromText, nearest,
  occurrences, readingTimeMinutes, renderMarkdown, phraseDelay, speechUnits, splitPages, splitParagraphs, splitPhrases, splitWords, wordCount,
} from "./library-core.mjs";
import {
  $, $$, askConfirm, askText, cleanHtml, closeTopSheet, download, el, icon, iconButton, openMenu, openSheet, paint, parseHtml, textBlocks, TextIndex, toast,
} from "./library-dom.mjs";
import { findDocument, getSetting, library, remove, save, setSetting, uid, updateDocument } from "./library-store.mjs";
import { KOKORO_VOICES } from "./library-kokoro.mjs";
import { documentActions, readingTime, readStored } from "./library-shelf.mjs";
import { connectMediaKeys, deviceVoices, documentAudio, hasDeviceVoice, kokoroMissing, kokoroState, loadKokoro, megabytes, Narrator, voiceCard } from "./library-voice.mjs";

const COLOURS = ["orange", "yellow", "green", "blue", "purple"];
const THEMES = { night: "Black", white: "White", sepia: "Sepia", twilight: "Twilight", console: "Console" };
const FONTS = { serif: "Serif", sans: "Sans", mono: "Typewriter" };
const TEXT_SIZE = 12; // points, as in a word processor
const WORDS_PER_PAGE = 300;
const engine = () => import("./library-extract.mjs");

let doc = null;
let mode = "text"; // or "page"
let pages = []; // { fill(section), section, raw, blocks, compact }
let holders = []; // the element of each page on the screen
let pdf = null;
let pictureUrl = "";
let narrator = null;
let listenUnits = null;
let restoring = true; // no place is saved until the saved one is shown
const paper = $("#paper");

// --- Pages of text ---------------------------------------------------------------------------

/** One paragraph of a plain text, with lines a text file wrapped at 70 letters joined again. */
function paragraph(text, headings) {
  if (headings.has(compact(text)) || looksLikeHeading(text)) return el("h3", {}, text);
  const lines = text.split("\n");
  const wrapped = lines.length > 1 && lines.slice(0, -1).every((line) => line.length > 50);
  return el("p", {}, wrapped ? lines.join(" ") : lines.flatMap((line, index) => (index ? [el("br"), line] : [line])));
}
function plainPage(text, number) {
  const headings = new Set((doc.outline || []).filter((entry) => entry.page === number).map((entry) => compact(entry.title)));
  return { fill: (section) => section.append(...splitParagraphs(text).map((part) => paragraph(part, headings))) };
}
/** Cuts one long document into pages, at a heading where there is one. */
function flowPages(root) {
  const list = [[]];
  let words = 0;
  for (const node of [...root.childNodes]) {
    const chapter = /^h[12]$/.test(node.localName || "") && words > WORDS_PER_PAGE / 3;
    if (chapter || words >= WORDS_PER_PAGE) { list.push([]); words = 0; }
    list.at(-1).push(node);
    words += wordCount(node.textContent);
  }
  return list.map((nodes) => ({ fill: (section) => section.append(...nodes) }));
}
function buildPages() {
  if (hasPages(doc.format) || doc.format === "pptx") {
    const texts = splitPages(doc.text);
    while (texts.length < (doc.pageCount || 1)) texts.push("");
    return texts.map((text, index) => plainPage(text, index + 1));
  }
  if (doc.html) return flowPages(cleanHtml(parseHtml(doc.html).body));
  if (doc.format === "md") return flowPages(cleanHtml(parseHtml(renderMarkdown(doc.text)).body));
  const holder = el("div", {}, ...splitParagraphs(doc.text.replaceAll("\f", "\n\n")).map((part) => paragraph(part, new Set())));
  return flowPages(holder);
}

const pageCount = () => pages.length;
function sectionOf(number) {
  const page = pages[number - 1];
  if (!page.section) {
    page.section = el("section", { class: "lib-text-page", "data-page": number, "aria-label": `Page ${number}` });
    page.fill(page.section);
    if (!page.section.textContent.trim() && !page.section.querySelector("img")) page.section.append(el("p", { class: "lib-blank" }));
  }
  return page.section;
}
const blocksOf = (number) => { const page = pages[number - 1]; page.blocks ??= textBlocks(sectionOf(number)); return page.blocks; };
const rawOf = (number) => { const page = pages[number - 1]; page.raw ??= blocksOf(number).map((block) => block.text).join("\n"); return page.raw; };
const compactOf = (number) => { const page = pages[number - 1]; page.compact ??= compact(rawOf(number)); return page.compact; };
const hasText = () => pages.some((_, index) => compactOf(index + 1));

// --- Pages as they were printed -------------------------------------------------------------------

const MAX_PIXELS = 12e6; // phones refuse larger canvases
const measure = document.createElement("canvas").getContext("2d");
let zoom = 1;

/** Selectable words over a picture, where the recogniser saw them. */
function wordLayer({ words, width, height }, shownWidth) {
  const scale = shownWidth / width;
  measure.font = "100px sans-serif";
  return el("div", { class: "lib-words" }, words.flatMap(([x0, y0, x1, y1, word]) => {
    const size = (y1 - y0) * scale;
    const natural = (measure.measureText(word).width / 100) * size || 1;
    return [el("span", { style: `left:${(x0 / width) * 100}%;top:${(y0 / height) * 100}%;font-size:${size.toFixed(1)}px;transform:scaleX(${(((x1 - x0) * scale) / natural).toFixed(3)})` }, word), " "];
  }));
}

async function drawPdfPage(holder, number) {
  const { loadPdfjs } = await engine();
  const [{ lib }, page] = await Promise.all([loadPdfjs(), pdf.getPage(number)]);
  const size = page.getViewport({ scale: 1 });
  holder.style.aspectRatio = `${size.width} / ${size.height}`;
  const viewport = page.getViewport({ scale: holder.clientWidth / size.width });
  const sharp = Math.min(devicePixelRatio || 1, 3, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)));
  const canvas = el("canvas", { width: Math.floor(viewport.width * sharp), height: Math.floor(viewport.height * sharp), class: "lib-pdf-page", role: "img", "aria-label": `Page ${number}` });
  await page.render({ canvas, viewport, transform: [sharp, 0, 0, sharp, 0, 0] }).promise;
  const recognised = doc.ocr?.[number];
  let words;
  if (recognised?.words) words = wordLayer(recognised, holder.clientWidth);
  else {
    words = el("div", { class: "textLayer" });
    words.style.setProperty("--total-scale-factor", viewport.scale);
    await new lib.TextLayer({ textContentSource: await page.getTextContent(), container: words, viewport }).render();
  }
  holder.replaceChildren(canvas, words);
}
async function drawPicture(holder) {
  pictureUrl ||= URL.createObjectURL(doc.blob);
  const picture = el("img", { src: pictureUrl, alt: doc.title, class: "lib-picture" });
  await picture.decode();
  holder.style.aspectRatio = `${picture.naturalWidth} / ${picture.naturalHeight}`;
  holder.replaceChildren(picture, ...(doc.ocr?.[1]?.words ? [wordLayer(doc.ocr[1], holder.clientWidth)] : []));
}
function draw(number) {
  const holder = holders[number - 1];
  holder.drawing ??= (doc.format === "image" ? drawPicture(holder) : drawPdfPage(holder, number)).then(() => {
    holder.index = null;
    paintMarks();
  }).catch((error) => {
    holder.drawing = null;
    if (!pdf?.destroyed) console.warn(`Page ${number} could not be drawn`, error);
  });
  return holder.drawing;
}
function release(holder) {
  if (!holder.drawing || !holder.firstChild) return;
  const canvas = $("canvas", holder);
  if (canvas) canvas.width = 0; // gives the memory back at once
  holder.replaceChildren();
  holder.drawing = null;
  holder.index = null;
}
const nearby = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) draw(Number(target.dataset.page)); else release(target);
  }
}, { rootMargin: "120% 0px" });

/** Shows the document as text or as printed pages, at the same place. */
async function show(next, place = currentPlace()) {
  nearby.disconnect();
  if (next === "page" && doc.format === "pdf" && !pdf) {
    try {
      pdf = await (await engine()).openPdf(doc.blob);
    } catch (error) {
      console.warn(error);
      toast("The pages of this PDF could not be opened. Check your connection, then try again.");
      if (mode === "page") next = "text";
    }
    if (!pdf) return show("text", place);
  }
  mode = next;
  paper.dataset.mode = mode;
  if (mode === "text") {
    holders = pages.map((_, index) => sectionOf(index + 1));
    paper.replaceChildren(...holders);
    if (!hasText() && !recogniser.waiting.size) paper.replaceChildren(noText());
  } else {
    const size = doc.format === "pdf" ? (await pdf.getPage(1)).getViewport({ scale: 1 }) : { width: 3, height: 4 };
    holders = pages.map((_, index) => el("section", { class: "lib-page", "data-page": index + 1, style: `aspect-ratio:${size.width} / ${size.height}` }));
    paper.replaceChildren(...holders);
    holders.forEach((holder) => nearby.observe(holder));
  }
  for (const button of $$("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === mode));
  await goTo(place, { quiet: true });
  paintMarks();
  updatePager();
  return undefined;
}
function noText() {
  const box = el("div", { class: "lib-empty" }, el("p", {}, doc.blob ? "No text was found in this document." : "This document came from a backup that had no text in it. Add the original file again to read it."));
  if (doc.blob && !doc.textRead) {
    box.append(el("p", {}, "Its text could not be read last time. The reader needs a connection the first time it opens a kind of file."), el("button", { class: "lib-btn is-primary", type: "button", onclick: () => location.reload() }, "Try again"));
  }
  if (doc.blob && hasPages(doc.format)) box.append(el("button", { class: "lib-btn", type: "button", onclick: () => show("page") }, "Look at the pages"));
  return box;
}

// --- Place in the document ----------------------------------------------------------------------------

const edge = { top: () => ($("#reader-view").classList.contains("is-clear") ? 0 : $("#reader-top").offsetHeight), bottom: () => innerHeight - ($("#reader-view").classList.contains("is-clear") ? 0 : $("#reader-bottom").offsetHeight) };

/** The page that crosses a height of the screen. */
function pageAt(y) {
  let low = 0;
  let high = holders.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (holders[middle].getBoundingClientRect().bottom > y) high = middle; else low = middle + 1;
  }
  return low + 1;
}
const partOf = (rect, y) => clamp((y - rect.top) / (rect.height || 1), 0, 1);

function currentPlace() {
  if (!holders.length || !holders[0].isConnected) return doc.place || { page: 1, block: 0, part: 0 };
  const y = edge.top() + 12;
  const page = pageAt(y);
  if (mode === "text") {
    const blocks = [...holders[page - 1].children];
    const block = blocks.findIndex((node) => node.getBoundingClientRect().bottom > y);
    if (block > 0) return { page, block, part: partOf(blocks[block].getBoundingClientRect(), y) };
    if (block === 0) return { page, block: 0, part: partOf(blocks[0].getBoundingClientRect(), y) };
  }
  return { page, block: 0, part: 0, down: partOf(holders[page - 1].getBoundingClientRect(), y) };
}
function progressNow() {
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) return 1;
  const y = edge.bottom();
  const page = pageAt(y);
  return clamp((page - 1 + partOf(holders[page - 1].getBoundingClientRect(), y)) / holders.length, 0, 1);
}

const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(() => resolve()); setTimeout(resolve, 60); });
const scrollBy = (distance, smooth) => window.scrollBy({ top: distance, behavior: smooth ? "smooth" : "instant" });
/** The screen range of a passage. A drawn page can hold a little more text than was read from it. */
function visibleRange(page, at, length) {
  const index = indexOf(page);
  const whole = compactOf(page);
  if (index.text === whole) return index.range(at, length);
  const start = nearest(occurrences(index.text, whole.slice(at, at + length)), at);
  return start === null ? null : index.range(start, length);
}
async function rangeOf(page, at, length) {
  if (mode === "page") await draw(page);
  return visibleRange(page, at, length);
}
function indexOf(number) {
  const holder = holders[number - 1];
  holder.index ??= new TextIndex(mode === "text" ? holder : $(".textLayer, .lib-words", holder) || holder);
  return holder.index;
}
/** `quiet` always moves; otherwise only a place that is off the screen does. `high` puts it at the top. */
async function goTo(place, { quiet = false, smooth = false, high = false, length = 1 } = {}) {
  const page = clamp(Math.round(place?.page) || 1, 1, holders.length);
  const holder = holders[page - 1];
  if (!holder?.isConnected) return;
  if (page === 1 && !place.at && !place.block && !place.part && !place.down) { window.scrollTo({ top: 0, behavior: "instant" }); return; }
  // Pages far away have an estimated height until they are laid out, so look twice.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let rect = null;
    if (place.at !== undefined) rect = (await rangeOf(page, place.at, length))?.getBoundingClientRect();
    if (rect?.height) {
      const y = edge.top() + (high ? 16 : (edge.bottom() - edge.top()) * 0.3);
      if (quiet || rect.top < edge.top() + 24 || rect.bottom > edge.bottom() - 40) scrollBy(rect.top - y, smooth);
    } else {
      const block = mode === "text" && holder.children[place.block || 0];
      const target = (block || holder).getBoundingClientRect();
      const part = block ? place.part || 0 : place.down || 0;
      const atStart = !(place.block || part);
      scrollBy((atStart ? holder.getBoundingClientRect().top : target.top + target.height * part) - edge.top() - (atStart ? 0 : 12), false);
    }
    if (smooth) return;
    await nextFrame();
  }
}

let saving;
function savePlace() {
  clearTimeout(saving);
  saving = null;
  if (restoring || !holders[0]?.isConnected) return;
  const progress = progressNow();
  const place = currentPlace();
  const ended = progress >= 0.995 && document.documentElement.scrollHeight > innerHeight + 40 && scrollY > 0;
  updateDocument(doc.id, (stored) => ({
    place, progress, lastOpenedAt: Date.now(),
    finishedAt: ended ? stored.finishedAt || Date.now() : stored.finishedAt === undefined ? (isFinished(stored) ? Date.now() : null) : stored.finishedAt,
  })).catch((error) => console.warn("The reading place was not saved", error));
}
function updatePager() {
  const page = pageAt(edge.top() + (edge.bottom() - edge.top()) * 0.35);
  if (!pagerHeld) $("#pager").value = page;
  $("#pager-label").textContent = `${pagerHeld ? $("#pager").value : page} of ${pageCount()}`;
  $("#pager-percent").textContent = `${Math.round(progressNow() * 100)}% read`;
  const marked = Boolean(bookmarkHere());
  $("#bookmark").classList.toggle("is-on", marked);
  $("#bookmark").setAttribute("aria-pressed", String(marked));
}
let pagerHeld = false;
let queued = false;
function onScroll() {
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; updatePager(); }); }
  hidePopup();
  if (!restoring) { clearTimeout(saving); saving = setTimeout(savePlace, 500); }
}

// --- Highlights, notes and bookmarks --------------------------------------------------------------------

const ofDocument = (store) => library[store].filter((item) => item.docId === doc.id);
const marksOfDocument = () => [
  ...ofDocument("highlights").map((item) => ({ ...item, store: "highlights" })),
  ...ofDocument("notes").filter((item) => item.quote).map((item) => ({ ...item, store: "notes" })),
];
/** Where a mark is: its stored place, or for marks made before places were kept, the first match. */
function locate(item) {
  const quote = compact(item.quote);
  if (!quote) return null;
  const search = (page) => { const at = nearest(occurrences(compactOf(page), quote), item.at || 0); return at === null ? null : { page, at, length: quote.length }; };
  if (item.page && item.page <= pageCount()) { const found = search(item.page); if (found) return found; }
  for (let page = 1; page <= pageCount(); page += 1) { const found = search(page); if (found) return found; }
  return null;
}
let found = { hits: [], current: -1 };
let spoken = null;
function paintMarks() {
  const layers = new Map();
  const add = (name, { page, at, length }) => {
    const holder = holders[page - 1];
    if (!holder?.isConnected || (mode === "page" && !holder.firstChild)) return;
    const range = visibleRange(page, at, length);
    if (range) layers.set(name, [...(layers.get(name) || []), range]);
  };
  for (const item of marksOfDocument()) {
    const place = locate(item);
    if (place) add(item.store === "notes" ? "fc-note" : `fc-${item.kind === "underline" ? "line-" : ""}${COLOURS.includes(item.color) ? item.color : "orange"}`, place);
  }
  found.hits.forEach((hit, index) => add(index === found.current ? "fc-found-now" : "fc-found", hit));
  if (spoken) add("fc-spoken", spoken);
  for (const name of ["fc-note", "fc-found", "fc-found-now", "fc-spoken", ...COLOURS.flatMap((colour) => [`fc-${colour}`, `fc-line-${colour}`])]) paint(name, layers.get(name) || []);
  $("#marks-count").textContent = String(["highlights", "notes", "bookmarks"].reduce((sum, store) => sum + ofDocument(store).length, 0) || "");
}

const bookmarkHere = () => {
  const page = pageAt(edge.top() + (edge.bottom() - edge.top()) * 0.35);
  return ofDocument("bookmarks").find((item) => item.page === page && !item.quote);
};
async function toggleBookmark() {
  const present = bookmarkHere();
  if (present) { await remove("bookmarks", present.id); toast("Bookmark removed"); } else {
    const place = currentPlace();
    const page = pageAt(edge.top() + (edge.bottom() - edge.top()) * 0.35);
    const words = rawOf(page).replace(/\s+/g, " ").trim().slice(0, 80);
    await save("bookmarks", { id: uid(), docId: doc.id, ...(place.page === page ? place : { page, block: 0, part: 0 }), label: words || `Page ${page}`, createdAt: Date.now() });
    toast(`Page ${page} bookmarked`);
  }
  updatePager();
  paintMarks();
}
/** A bookmark's place; the first ones only said "Position 40%". */
const placeOfBookmark = (item) => (item.page ? item : item.quote ? locate(item) : { page: Math.ceil(((parseInt(/(\d+)%/.exec(item.label || "")?.[1] || "0", 10) / 100) || 0.001) * pageCount()) });

function openMarks() {
  const { body, close } = openSheet("Notes & highlights", { wide: true });
  const visit = (place, length) => { close(); if (place) goTo(place, { quiet: true, length }); else toast("That passage is not in the text any more"); };
  const drawList = () => {
    const items = [
      ...ofDocument("bookmarks").map((item) => ({ item, store: "bookmarks", sign: "bookmark", text: item.label || "Bookmark", place: placeOfBookmark(item) })),
      ...ofDocument("highlights").map((item) => ({ item, store: "highlights", sign: item.kind === "underline" ? "underline" : "marker", text: item.quote, place: locate(item) })),
      ...ofDocument("notes").map((item) => ({ item, store: "notes", sign: "note", text: item.text, quote: item.quote, place: item.quote ? locate(item) : item.page ? item : null })),
    ].sort((a, b) => (a.place?.page || 0) - (b.place?.page || 0) || (a.place?.at || 0) - (b.place?.at || 0));
    body.replaceChildren(
      el("div", { class: "lib-row" },
        el("button", { class: "lib-btn is-primary", type: "button", id: "note-add", onclick: async () => {
          const text = await askText("New note", { label: "Note about this document", long: true });
          if (text) { await save("notes", { id: uid(), docId: doc.id, text, page: currentPlace().page, createdAt: Date.now() }); drawList(); paintMarks(); }
        } }, "Write a note"),
        items.length ? el("button", { class: "lib-btn", type: "button", onclick: () => saveMarks(items) }, "Save as a file") : ""),
      items.length ? el("ul", { class: "lib-marks", id: "reader-items" }, items.map(({ item, store, sign, text, quote, place }) => el("li", { "data-colour": item.color || (store === "highlights" ? "orange" : false) },
        el("button", { type: "button", class: "lib-mark-go", onclick: () => visit(place, place?.length), html: `${icon(sign)}<span>${escapeHtml(text)}${quote ? `<q>${escapeHtml(quote)}</q>` : ""}<small>${place ? `Page ${place.page}` : "Whole document"}</small></span>` }),
        store === "notes" ? iconButton("edit", "Edit this note", async () => { const next = await askText("Edit the note", { value: item.text, label: "Note", long: true, quote: item.quote || "" }); if (next) { await save("notes", { ...item, text: next }); drawList(); } }) : "",
        iconButton("trash", "Delete", async () => { await remove(store, item.id); drawList(); paintMarks(); updatePager(); }))))
        : el("p", { class: "lib-empty" }, "Nothing here yet. Hold your finger on a word to highlight, underline or write a note about it."),
    );
  };
  drawList();
}
function saveMarks(items) {
  const lines = [`# ${doc.title}`, "", ...items.flatMap(({ sign, text, quote, place }) => [`- ${place ? `Page ${place.page}: ` : ""}${{ bookmark: "Bookmark: ", note: "Note: " }[sign] || ""}${text.replace(/\s+/g, " ")}${quote ? `\n  > ${quote.replace(/\s+/g, " ")}` : ""}`])];
  download(new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" }), `${doc.title.slice(0, 60).replace(/[\\/:*?"<>|]+/g, " ")} notes.md`);
}

// --- What to do with selected words --------------------------------------------------------------------------

const popup = $("#selection-bar");
let picked = null; // { text, page, at, length }
let colour = getSetting("mark-colour", "orange");
function hidePopup() { popup.hidden = true; }

function readSelection() {
  const selection = getSelection();
  if (!selection.rangeCount || selection.isCollapsed || !paper.contains(selection.anchorNode) || !paper.contains(selection.focusNode)) return null;
  const range = selection.getRangeAt(0);
  const text = selection.toString().replace(/\s+/g, " ").trim();
  if (!compact(text)) return null;
  const node = range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer.childNodes[range.startOffset] || range.startContainer : range.startContainer;
  const holder = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement).closest("[data-page]");
  if (!holder) return null;
  return { text, page: Number(holder.dataset.page), at: indexOf(Number(holder.dataset.page)).offsetOf(range.startContainer, range.startOffset), length: compact(text).length, rect: range.getBoundingClientRect() };
}
function showPopup() {
  picked = readSelection();
  if (!picked) { hidePopup(); return; }
  $("[data-action=define]", popup).hidden = picked.text.split(" ").length > 3;
  for (const button of $$("[data-colour]", popup)) button.setAttribute("aria-pressed", String(button.dataset.colour === colour));
  $("#popup-voice").textContent = voiceName();
  popup.hidden = false;
  // Below the words, where the phone's own Copy menu is not.
  const { offsetWidth: width, offsetHeight: height } = popup;
  const { rect } = picked;
  const below = rect.bottom + 28;
  const top = below + height < innerHeight - 8 ? below : rect.top - height - 64 > 8 ? rect.top - height - 64 : innerHeight - height - 8;
  popup.style.left = `${clamp(rect.left + rect.width / 2 - width / 2, 8, Math.max(8, innerWidth - width - 8))}px`;
  popup.style.top = `${top}px`;
}
let settling;
document.addEventListener("selectionchange", () => {
  if (!doc) return;
  clearTimeout(settling);
  settling = setTimeout(showPopup, 220);
});

/** One page's part of a passage; the rest of it on the next page gets its own mark. */
async function mark(kind) {
  const quote = compact(picked.text);
  let { page, at } = picked;
  let done = 0;
  while (done < quote.length && page <= pageCount()) {
    const rest = compactOf(page).length - at;
    const part = quote.slice(done, done + Math.max(0, rest));
    if (part) await save("highlights", { id: uid(), docId: doc.id, quote: done || rest < quote.length ? (await rangeOf(page, at, part.length))?.toString() || part : picked.text, page, at, kind, color: colour, createdAt: Date.now() });
    done += Math.max(0, rest);
    page += 1;
    at = 0;
  }
  paintMarks();
}
const ACTIONS = {
  highlight: () => mark("highlight"),
  underline: () => mark("underline"),
  note: async () => {
    const passage = picked;
    const text = await askText("Note", { label: "Note on this passage", long: true, quote: passage.text });
    if (!text) return;
    await save("notes", { id: uid(), docId: doc.id, text, quote: passage.text, page: passage.page, at: passage.at, createdAt: Date.now() });
    paintMarks();
    toast("Note saved");
  },
  bookmark: async () => {
    await save("bookmarks", { id: uid(), docId: doc.id, label: picked.text.slice(0, 80), quote: picked.text, page: picked.page, at: picked.at, createdAt: Date.now() });
    paintMarks();
    toast("Bookmark added");
  },
  flashcard: async () => {
    const back = picked.text;
    const front = await askText("New flashcard", { label: "Question side", value: splitWords(back).length > 3 ? makeCloze(back) || "" : `What is “${back}”?`, long: true, quote: back });
    if (front) { await save("flashcards", { id: uid(), docId: doc.id, front, back, source: back, page: picked?.page, again: 0 }); toast("Flashcard added to Study"); }
  },
  // Holding a word and choosing Read from here plays the document on from that
  // word, in the player, the way the Listen button reads it — not only the
  // words under the finger. The place is taken now, because the selection goes
  // away as soon as the bar is used.
  read: () => {
    const { page, at } = picked;
    const units = allUnits();
    withVoice(() => narrate(units, unitAt(units, { page, at }), true));
  },
  speak: () => {
    const { text, page, at } = picked;
    withVoice(() => narrate(unitsFrom(text, page, at), 0, false));
  },
  rsvp: () => openSpeedReader(picked),
  ask: () => openAsk(picked.text),
  define: () => define(picked.text),
  copy: async () => { try { await navigator.clipboard.writeText(picked.text); toast("Copied"); } catch { toast("The browser did not allow copying"); } },
};
popup.addEventListener("pointerdown", (event) => event.preventDefault()); // keep the words selected
popup.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button || !picked) return;
  if (button.dataset.colour) {
    colour = button.dataset.colour;
    setSetting("mark-colour", colour);
    for (const other of $$("[data-colour]", popup)) other.setAttribute("aria-pressed", String(other === button));
    return;
  }
  hidePopup();
  const work = ACTIONS[button.dataset.action]?.();
  getSelection().removeAllRanges();
  await work;
});

async function define(text) {
  const word = text.replace(/[^\p{L}' -]/gu, "").trim().toLowerCase();
  const { body } = openSheet(word || "Define");
  body.append(el("p", {}, "Looking it up…"));
  try {
    const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`);
    if (response.status === 404) { body.replaceChildren(el("p", {}, "The dictionary does not have this word.")); return; }
    if (!response.ok) throw new Error(`Dictionary answered ${response.status}`);
    const [entry] = await response.json();
    body.replaceChildren(...(entry.phonetic ? [el("p", { class: "lib-hint" }, entry.phonetic)] : []), ...(entry.meanings || []).slice(0, 4).flatMap((meaning) => [
      el("h3", {}, meaning.partOfSpeech), el("ol", {}, (meaning.definitions || []).slice(0, 3).map((definition) => el("li", {}, definition.definition, definition.example ? el("q", {}, definition.example) : ""))),
    ]));
  } catch {
    body.replaceChildren(el("p", {}, "The dictionary needs an internet connection. Try again when you are online."));
  }
}

/** Tapping a mark opens it; tapping anywhere else hides or shows the bars. */
function onTap(event) {
  if (event.target.closest("a, button, .lib-empty") || !getSelection().isCollapsed) return;
  if (!popup.hidden) { hidePopup(); return; }
  const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  const point = caret ? { node: caret.offsetNode, offset: caret.offset } : (() => { const range = document.caretRangeFromPoint?.(event.clientX, event.clientY); return range && { node: range.startContainer, offset: range.startOffset }; })();
  const page = Number(event.target.closest("[data-page]")?.dataset.page);
  if (point && page && point.node.nodeType === Node.TEXT_NODE) {
    const at = indexOf(page).offsetOf(point.node, point.offset);
    const item = marksOfDocument().find((candidate) => { const place = locate(candidate); return place?.page === page && at >= place.at && at <= place.at + place.length; });
    if (item) { openMark(item); return; }
  }
  $("#reader-view").classList.toggle("is-clear");
}
function openMark({ store, ...item }) {
  const change = async (next) => { await save(store, { ...item, ...next }); paintMarks(); };
  openMenu(store === "notes" ? item.text : "Highlight", [
    ...(store === "highlights" ? COLOURS.map((name) => ({ icon: item.kind === "underline" ? "underline" : "marker", label: name[0].toUpperCase() + name.slice(1), active: (item.color || "orange") === name, run: () => change({ color: name }) })) : [
      { icon: "edit", label: "Edit the note", run: async () => { const text = await askText("Edit the note", { value: item.text, label: "Note", long: true, quote: item.quote }); if (text) change({ text }); } },
    ]),
    { icon: "trash", danger: true, label: "Delete", run: async () => { await remove(store, item.id); paintMarks(); } },
  ]);
}

// --- Find in the document -------------------------------------------------------------------------------------

function runFind(query) {
  found = { hits: [], current: -1 };
  const words = splitWords(query);
  if (query.length > 1 && words.length) {
    const pattern = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]")).join("\\s+"), "giu");
    for (let page = 1; page <= pageCount() && found.hits.length < 1000; page += 1) {
      const raw = rawOf(page);
      for (const match of raw.matchAll(pattern)) found.hits.push({ page, at: compact(raw.slice(0, match.index)).length, length: compact(match[0]).length });
    }
    const here = currentPlace().page;
    found.current = found.hits.length ? Math.max(0, found.hits.findIndex((hit) => hit.page >= here)) : -1;
  }
  showHit();
}
function showHit() {
  const { hits, current } = found;
  $("#find-count").textContent = hits.length ? `${current + 1} of ${hits.length}` : $("#find-input").value.trim().length > 1 ? "Not found" : "";
  paintMarks();
  if (hits.length) goTo(hits[current], { quiet: true, length: hits[current].length });
}
function moveHit(by) {
  if (!found.hits.length) return;
  found.current = (found.current + by + found.hits.length) % found.hits.length;
  showHit();
}
function toggleFind(open = $("#find-bar").hidden) {
  $("#find-bar").hidden = !open;
  if (open) $("#find-input").focus(); else { found = { hits: [], current: -1 }; $("#find-input").value = ""; $("#find-count").textContent = ""; paintMarks(); }
}

// --- Contents -----------------------------------------------------------------------------------------------------

function contents() {
  if (doc.outline?.length) return doc.outline.map((entry) => { const at = compactOf(clamp(entry.page, 1, pageCount())).indexOf(compact(entry.title)); return { ...entry, ...(at > 0 ? { at } : {}) }; });
  return pages.flatMap((_, index) => $$("h1, h2, h3, h4", sectionOf(index + 1)).map((heading) => ({
    title: heading.textContent.replace(/\s+/g, " ").trim(), level: Math.max(1, Number(heading.localName[1]) - 1), page: index + 1, block: [...sectionOf(index + 1).children].indexOf(heading), at: undefined,
  }))).filter((entry) => entry.title);
}
function openContents() {
  const { body, close } = openSheet("Contents");
  const entries = contents();
  const here = currentPlace().page;
  const now = entries.findLast((entry) => entry.page <= here);
  body.append(entries.length ? el("ol", { class: "lib-contents" }, entries.map((entry) => el("li", { style: `--level:${entry.level - 1}` },
    el("button", { type: "button", "aria-current": entry === now ? "true" : false, onclick: () => { close(); goTo(entry.at === undefined ? { page: entry.page, block: Math.max(0, entry.block ?? 0) } : entry, { quiet: true, high: true }); } }, el("span", {}, entry.title), el("small", {}, String(entry.page))))))
    : el("p", { class: "lib-empty" }, "This document has no headings. Use the slider under the page to move through it."));
  $("[aria-current]", body)?.scrollIntoView({ block: "center" });
}

// --- Display ------------------------------------------------------------------------------------------------------

const look = {
  theme: getSetting("reader-theme", "night"), size: getSetting("text-size", TEXT_SIZE), font: getSetting("reader-face", "serif"),
  spacing: getSetting("line-spacing", 1.6), justify: getSetting("justify", false), light: getSetting("brightness", 100),
};
function applyLook() {
  if (!THEMES[look.theme]) look.theme = "night";
  document.body.dataset.theme = look.theme;
  paper.dataset.font = look.font;
  paper.style.setProperty("--reader-size", `${look.size}pt`);
  paper.style.setProperty("--reader-spacing", look.spacing);
  paper.style.setProperty("--zoom", zoom);
  paper.classList.toggle("is-justified", look.justify);
  $("#dimmer").style.opacity = String((100 - look.light) / 100);
}
function openDisplay() {
  const { body } = openSheet("Display", { className: "is-low" });
  const keep = (key, stored, value) => {
    const place = currentPlace();
    look[key] = value;
    setSetting(stored, value);
    applyLook();
    if (key !== "light" && key !== "theme") goTo(place, { quiet: true });
  };
  const choices = (label, options, current, choose) => el("fieldset", { class: "lib-choices" }, el("legend", {}, label), Object.entries(options).map(([key, name]) => el("button", {
    type: "button", "data-choice": key, "aria-pressed": String(key === String(current)), onclick: ({ currentTarget }) => { for (const other of $$("button", currentTarget.parentNode)) other.setAttribute("aria-pressed", String(other === currentTarget)); choose(key); },
  }, name)));
  const size = el("output", { id: "text-size" }, String(look.size));
  const resize = (by) => { keep("size", "text-size", clamp(look.size + by, 9, 28)); size.textContent = String(look.size); };
  body.append(
    el("label", { class: "lib-slide" }, el("span", { html: `${icon("sun")} Brightness` }), el("input", { type: "range", min: 25, max: 100, value: look.light, oninput: (event) => keep("light", "brightness", Number(event.target.value)) })),
    choices("Colours", THEMES, look.theme, (key) => keep("theme", "reader-theme", key)),
    el("div", { class: "lib-stepper", role: "group", "aria-label": "Text size" }, el("span", {}, "Text size"), iconButton("minus", "Smaller text", () => resize(-1)), size, iconButton("plus", "Larger text", () => resize(1))),
    choices("Letters", FONTS, look.font, (key) => keep("font", "reader-face", key)),
    choices("Line spacing", { 1.35: "Close", 1.6: "Normal", 1.9: "Wide" }, look.spacing, (key) => keep("spacing", "line-spacing", Number(key))),
    choices("Edges", { false: "Left", true: "Both sides" }, look.justify, (key) => keep("justify", "justify", key === "true")),
    hasPages(doc.format) ? choices("Page size", { 1: "Fit", 1.5: "150%", 2: "200%", 3: "300%" }, zoom, async (key) => {
      const place = currentPlace();
      zoom = Number(key);
      applyLook();
      holders.forEach(release);
      await show("page", place);
    }) : "",
  );
}

// --- Listening ------------------------------------------------------------------------------------------------------

function unitsFrom(text, page, start = 0) {
  let cursor = start;
  const whole = compactOf(page);
  return speechUnits(text).map((unit) => {
    const words = compact(unit);
    const at = whole.indexOf(words, cursor);
    if (at !== -1) cursor = at + words.length;
    return { text: unit, page, at: at === -1 ? cursor : at, length: words.length };
  });
}
function pageUnits(page) {
  let cursor = 0;
  return blocksOf(page).flatMap((block, blockIndex) => {
    const units = unitsFrom(block.text, page, cursor);
    if (units.length) cursor = units.at(-1).at + units.at(-1).length;
    // Where the voice takes a breath: before a heading, and before a new
    // paragraph — the pauses a printed page shows with white space. Commas,
    // semicolons and full stops are pauses the voice itself makes from the
    // punctuation kept in the sentence. Footnote and other short blocks are
    // paragraphs like any other: they are read in place, never skipped.
    const heading = /^h[1-6]$/.test(block.el?.localName || "");
    units.forEach((unit, at) => { if (!at) unit.lead = heading ? 760 : blockIndex ? 560 : 0; });
    return units;
  });
}
const allUnits = () => pages.flatMap((_, index) => pageUnits(index + 1));
/** Position in the page's compact text of the first words on the screen. */
function firstVisible() {
  const place = currentPlace();
  if (mode === "page") return { page: place.page, at: (place.down || 0) < 0.04 ? 0 : Math.floor(place.down * compactOf(place.page).length) };
  const block = holders[place.page - 1].children[place.block];
  const start = block ? indexOf(place.page).offsetOf(block, 0) : 0;
  return { page: place.page, at: start + Math.floor(place.part * compact(block?.textContent).length) };
}
const unitAt = (units, { page, at }) => { const index = units.findIndex((unit) => unit.page > page || (unit.page === page && unit.at + unit.length > at)); return index === -1 ? 0 : index; };

const voiceName = () => {
  const voice = narrator?.voice;
  if (!voice) return "Choose a voice";
  return voice.engine === "kokoro" ? `${KOKORO_VOICES.find((item) => item.id === voice.id)?.name || voice.id} · Kokoro` : "Device voice";
};
function narrate(units, index, whole = true) {
  if (!units.length) { toast("There is no text here to read aloud"); return; }
  listenUnits = whole ? units : null;
  $("#player").hidden = false;
  connectMediaKeys(narrator, doc.title);
  narrator.start(units, index);
}
/** Runs `work` once a voice is chosen and here, so nobody downloads 112 MB by accident. */
async function withVoice(work) {
  const { voice } = narrator;
  if (voice?.engine === "device") { work(); return; }
  narrator.unlock(); // this tap lets the sound play later, after a download
  if (kokoroState().missing === null) await kokoroMissing(); // asked in the first moments of the page
  const { stage, missing } = kokoroState();
  if (voice && (stage === "ready" || missing === 0)) { work(); return; }
  openVoices(work);
}
/** Where listening starts: the last sentence if its page is the one on the screen. */
function startOf(units) {
  const seen = firstVisible();
  return unitAt(units, doc.listen?.page === seen.page ? doc.listen : seen);
}
/** Starts the chosen voice while the reader reads, so Listen has no wait. */
async function warmVoice() {
  const missing = await kokoroMissing();
  if (missing || narrator.voice?.engine !== "kokoro" || navigator.deviceMemory < 2) return;
  const units = pageUnits(firstVisible().page);
  const start = startOf(units);
  await narrator.prime(units.slice(start, start + 2));
}

function listenHere() {
  withVoice(() => {
    if (!$("#player").hidden) { narrator.toggle(); return; }
    const units = allUnits();
    narrate(units, startOf(units));
  });
}
let wanted = null; // the Kokoro voice picked while it is still being downloaded
/** Downloads the voices. The reader can close the sheet and read on. */
async function getVoices() {
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear them
  try {
    await loadKokoro(wanted?.id); // only the chosen voice comes with this download
    if ($(".lib-download")) return;
    toast("The voices are ready", { action: "Listen", onaction: () => { narrator.choose(wanted); if ($("#player").hidden) listenHere(); else if (!narrator.active) narrator.play(); } });
  } catch (error) {
    console.warn("The voices were not downloaded", error);
    if (!$(".lib-download") && kokoroState().error) toast("The voice download stopped. Tap Listen to go on with it.", { time: 6000 });
  }
}
async function openVoices(after) {
  const { body, close } = openSheet("Listen", { wide: true });
  await kokoroMissing();
  wanted ??= narrator.voice?.engine === "kokoro" ? narrator.voice : { engine: "kokoro", id: "af_heart" };
  const listen = (voice) => { narrator.choose(voice); close(); showPlayer(); after?.(); };
  const here = () => { const { stage, missing } = kokoroState(); return stage === "ready" || missing === 0; };
  const card = voiceCard(getVoices, () => (after ? [el("button", { class: "lib-btn is-primary", type: "button", onclick: () => listen(wanted), html: `${icon("play")}<span>Start listening</span>` })] : []));
  // The GPU engine makes each sentence several times faster where it is
  // offered. Turning it off is one tap: the plain engine then runs instead,
  // on the processor, in every browser.
  const gpu = "gpu" in navigator ? el("div", { class: "lib-row" }, el("button", {
    class: "lib-btn is-small", type: "button",
    onclick: ({ currentTarget }) => {
      const on = !getSetting("voice-webgpu", true);
      setSetting("voice-webgpu", on);
      currentTarget.textContent = on ? "WebGPU: on" : "WebGPU: off";
      kokoroMissing().catch(() => {});
    },
  }, getSetting("voice-webgpu", true) ? "WebGPU: on" : "WebGPU: off")) : null;
  const isOn = (voice) => { const now = narrator.voice?.engine === "device" ? narrator.voice : wanted; return String(now.engine === voice.engine && now.id === voice.id); };
  const row = (voice, name, detail) => el("button", { type: "button", class: "lib-voice", "aria-pressed": isOn(voice), html: `${icon("listen")}<span>${escapeHtml(name)}<small>${escapeHtml(detail)}</small></span>`, onclick: ({ currentTarget }) => {
    if (voice.engine === "kokoro") wanted = voice;
    if (voice.engine === "device" || here()) { listen(voice); return; }
    for (const button of $$(".lib-voice", body)) button.setAttribute("aria-pressed", String(button === currentTarget));
    if (kokoroState().stage === "off") getVoices();
    card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } });
  const device = deviceVoices();
  // Turn the open document into one audio file, as an online converter does,
  // but made here with the Kokoro voice heard in the reader: nothing is
  // uploaded, and the file is kept on this device.
  const saveRow = el("div", { class: "lib-row" });
  const saveBtn = el("button", { class: "lib-btn is-primary", type: "button", html: `${icon("save")}<span>Make audio file</span>` });
  saveRow.append(saveBtn);
  const saveFile = (blob, name) => {
    const url = URL.createObjectURL(blob);
    const link = el("a", { href: url, download: `${String(name || "document").replace(/[\\/:*?"<>|]+/g, " ").trim() || "document"}.mp3` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // the download needs the file for a while
  };
  saveBtn.addEventListener("click", async () => {
    const units = allUnits();
    if (!units.length) { toast("There is no text here to turn into audio"); return; }
    const voice = narrator.voice?.engine === "kokoro" ? narrator.voice : wanted;
    if (!here()) {
      if (kokoroState().stage === "off") getVoices();
      toast("Download the voices first — tap Make audio file again when they are ready.", { time: 5000 });
      return;
    }
    const control = new AbortController();
    const label = el("span", {}, `Making audio… 0 of ${units.length}`);
    const meter = el("div", { class: "lib-meter" }, el("i"));
    saveRow.replaceChildren(label, el("button", { class: "lib-btn is-small", type: "button", onclick: () => control.abort() }, "Stop"));
    saveRow.before(meter);
    let made = null;
    try {
      made = await documentAudio(units, {
        voice,
        speed: narrator.speed,
        signal: control.signal,
        onprogress: (done, total) => {
          label.textContent = `Making audio… ${done} of ${total}`;
          $("i", meter).style.width = `${(done / total) * 100}%`;
        },
        onencode: (part) => {
          label.textContent = `Encoding the MP3… ${Math.round(part * 100)}%`;
          $("i", meter).style.width = `${part * 100}%`;
        },
      });
    } catch (error) {
      if (error?.name === "AbortError" || error?.name === "Cancelled") toast("Stopped");
      else {
        console.warn("The audio file could not be made", error);
        toast(error?.message || "The audio file could not be made", { time: 5000 });
      }
    } finally {
      meter.remove();
    }
    if (!made) { saveRow.replaceChildren(saveBtn); return; }
    // Making a document takes minutes, and a phone only starts a download
    // from a fresh tap: the file is ready, and the next tap keeps it.
    const name = `${String(doc.title || "document").replace(/[\\/:*?"<>|]+/g, " ").trim() || "document"}.mp3`;
    saveRow.replaceChildren(el("button", {
      class: "lib-btn is-primary",
      type: "button",
      html: `${icon("save")}<span>Save ${escapeHtml(name)}</span>`,
      onclick: () => {
        saveFile(made, doc.title);
        toast("Audio file saved");
        saveRow.replaceChildren(saveBtn);
      },
    }));
  });
  body.append(
    card,
    ...(gpu ? [gpu] : []),
    el("h3", {}, "Kokoro voices"),
    el("div", { class: "lib-voices" }, KOKORO_VOICES.map((voice) => row({ engine: "kokoro", id: voice.id }, voice.name, voice.detail))),
    el("h3", {}, "Device voice"),
    el("p", { class: "lib-hint" }, hasDeviceVoice() ? "Starts at once with no download, but sounds less natural." : "This browser has no voice of its own."),
    hasDeviceVoice() ? el("div", { class: "lib-voices" }, device.length ? device.map((voice) => row({ engine: "device", id: voice.voiceURI }, voice.name.replace(/^(Microsoft|Google) /, ""), voice.lang.replace("_", "-"))) : row({ engine: "device", id: "" }, "Device voice", "The voice set on this device")) : "",
    el("h3", {}, "Save as audio"),
    el("p", { class: "lib-hint" }, `Turn this document into one MP3 audio file with the Kokoro voice chosen above, made on this device — then save it to keep or share. A long document takes a while and makes a large file.`),
    saveRow,
  );
}

let scrolledAt = 0; // when the reader last moved the page by hand
let waitingSince = 0; // when the sentence now being made was asked for
let waitingClock = 0; // the second-by-second count shown while it is made

/** The line under the words: what is being made, and for how long it has been. */
function drawWaiting(waiting) {
  const hint = $("#player-hint");
  clearInterval(waitingClock);
  waitingClock = 0;
  hint.hidden = !waiting;
  if (!waiting) { hint.textContent = ""; return; }
  if (!waitingSince) waitingSince = Date.now();
  const draw = () => {
    const seconds = Math.round((Date.now() - waitingSince) / 1000);
    hint.textContent = seconds > 2 ? `${waiting} ${seconds} seconds` : waiting;
  };
  draw();
  waitingClock = setInterval(draw, 1000);
}

function showPlayer() {
  if (narrator.status !== "buffering") waitingSince = 0;
  const { status, unit } = narrator;
  const { stage, missing, loaded, total, waited } = kokoroState();
  const downloading = status === "loading" && stage === "downloading" && missing;
  const failed = status === "failed";
  $("#player").classList.toggle("is-busy", status === "loading" || status === "buffering");
  $("#player-play").innerHTML = icon(narrator.active ? "pause" : "play");
  $("#player-play").setAttribute("aria-label", narrator.active ? "Pause" : "Play");
  $("#player-voice").textContent = voiceName();
  $("#player-speed").textContent = `${narrator.speed}×`;
  // While the next sentence is made, the words it will say stay on screen: the
  // waiting is what the reader needs to know, but only as a line underneath,
  // and it counts the seconds so a slow phone does not look like a dead one.
  const waiting = status === "buffering"
    ? narrator.slow ? "Making the next sentence. This device is slower than the voice, so there are pauses." : narrator.first ? "Making the first sentence…" : "Making the next sentence…"
    : "";
  const text = {
    loading: downloading ? `Downloading the voices once: ${megabytes(loaded)} of ${megabytes(total)} MB` : waited > 3 ? `Starting the voice… ${waited} seconds` : "Starting the voice…",
    buffering: unit?.text || waiting,
    playing: unit?.text, paused: narrator.message === "tap" ? "Ready. Tap play to listen." : unit?.text, idle: narrator.message === "finished" ? "Finished" : "", failed: narrator.message,
  }[status];
  $("#player-text").textContent = narrator.note && text ? `${text} — ${narrator.note}` : text || "";
  drawWaiting(waiting);
  $("#player-meter").style.width = downloading ? `${(loaded / total) * 100}%` : `${listenUnits ? ((narrator.index + 1) / listenUnits.length) * 100 : 0}%`;
  $("#player-switch").hidden = !(narrator.voice?.engine === "kokoro" && hasDeviceVoice() && (status === "loading" || (status === "buffering" && narrator.first) || failed || narrator.slow));
}
function onNarrator() {
  showPlayer();
  // Kokoro said nothing for a minute, so the device voice took over. Say so
  // once: the reader should know why the voice changed, and that the download
  // they started is still going.
  if (narrator.autoSwitched) {
    narrator.autoSwitched = false;
    toast("Kokoro did not start in a minute, so the device voice is reading now. Pick Kokoro again in Voice when it is ready.", { time: 7000 });
  }
  const { status, unit } = narrator;
  if (status === "idle") { spoken = null; paintMarks(); return; }
  if (!unit || status !== "playing") return;
  spoken = unit;
  if (listenUnits) updateDocument(doc.id, { listen: { page: unit.page, at: unit.at } }).catch(() => {});
  if (Date.now() - scrolledAt > 6000) goTo(unit, { smooth: true, length: unit.length }).then(paintMarks); else paintMarks();
}
function closePlayer() { narrator.stop(); $("#player").hidden = true; listenUnits = null; }

// --- Speed reading ------------------------------------------------------------------------------------------------------

function openSpeedReader(from = firstVisible()) {
  const phrases = pages.flatMap((_, index) => {
    let at = 0;
    return blocksOf(index + 1).flatMap((block) => splitPhrases(splitWords(block.text).flatMap((text) => {
      const word = { text, page: index + 1, at };
      at += compact(text).length;
      return /[\p{L}\p{N}]/u.test(text) ? [word] : [];
    })));
  });
  if (!phrases.length) { toast("There is no text here to read"); return; }
  narrator.pause();
  const wordsBefore = [0];
  for (const phrase of phrases) wordsBefore.push(wordsBefore.at(-1) + phrase.length);
  const isAfter = ({ page, at, text }) => page > from.page || (page === from.page && at + compact(text).length > from.at);
  let index = Math.max(0, phrases.findIndex((phrase) => isAfter(phrase.at(-1))));
  let speed = getSetting("rsvp-wpm", 280);
  let timer = null;
  const stage = el("div", { class: "lib-rsvp", id: "rsvp-phrase" });
  const place = el("p", { class: "lib-hint" });
  const start = el("button", { class: "lib-btn is-primary", type: "button", id: "rsvp-start", onclick: () => (timer ? stop() : run()) });
  const { body } = openSheet("Speed read", { wide: true, onclose: () => { stop(); goTo(phrases[index][0], { quiet: true }); } });
  const showPhrase = () => {
    const phrase = phrases[index];
    stage.textContent = phrase.map(({ text }) => text).join(" ");
    const minutes = Math.ceil((wordsBefore.at(-1) - wordsBefore[index]) / speed);
    place.textContent = `Page ${phrase[0].page} of ${pageCount()} · ${readingTime(minutes)} left`;
  };
  function stop() { clearTimeout(timer); timer = null; start.innerHTML = `${icon("play")}<span>${index ? "Go on" : "Start"}</span>`; }
  function run() {
    if (index === phrases.length - 1) index = 0;
    start.innerHTML = `${icon("pause")}<span>Pause</span>`;
    const next = () => {
      showPhrase();
      timer = setTimeout(() => { if (index < phrases.length - 1) { index += 1; next(); } else stop(); }, phraseDelay(phrases[index], speed));
    };
    next();
  }
  const jump = (by) => { index = clamp(index + by, 0, phrases.length - 1); showPhrase(); };
  const shownSpeed = el("output", {}, `${speed} words a minute`);
  body.append(stage, place, el("div", { class: "lib-row is-centred" }, iconButton("previous", "Back 5 phrases", () => jump(-5)), start, iconButton("next", "Forward 5 phrases", () => jump(5))),
    el("label", { class: "lib-slide" }, shownSpeed, el("input", { type: "range", min: 120, max: 700, step: 20, value: speed, "aria-label": "Words a minute", oninput: (event) => { speed = Number(event.target.value); setSetting("rsvp-wpm", speed); shownSpeed.textContent = `${speed} words a minute`; } })));
  showPhrase();
  stop();
}

// --- Questions ------------------------------------------------------------------------------------------------------------

function openAsk(passage = "") {
  const { body, close } = openSheet("Ask about this document", { wide: true });
  const input = el("input", { class: "lib-field", type: "search", id: "ask-input", "aria-label": "Your question", placeholder: "What did the court decide?", enterkeyhint: "search" });
  const answer = el("div", { id: "ask-answer", role: "status" });
  const chat = (question, passages) => {
    const about = `${question || "Explain this passage in plain words."}\n\nFrom “${doc.title}”:\n${passages.map((item) => `“${item.text.replace(/\s+/g, " ").trim()}”${item.page ? ` (page ${item.page})` : ""}`).join("\n")}`;
    return el("a", { class: "lib-btn is-primary", href: `./ai.html?q=${encodeURIComponent(about.slice(0, 3800))}`, html: `${icon("spark")}<span>Ask Fire Counsel Ai</span>` });
  };
  const ask = () => {
    const question = input.value.trim();
    if (!question) return;
    const blocks = pages.flatMap((_, index) => { let at = 0; return blocksOf(index + 1).map((block) => { const item = { text: block.text, page: index + 1, at }; at += compact(block.text).length; return item; }); });
    const passages = findPassages(blocks, question);
    answer.replaceChildren(...(passages.length ? [
      el("p", { class: "lib-hint" }, "The parts of this document that match your question:"),
      ...passages.map((item, index) => el("button", { type: "button", class: "lib-passage", onclick: () => { close(); goTo(item, { quiet: true }); } }, el("span", {}, item.text.replace(/\s+/g, " ").trim().slice(0, 420)), el("small", {}, `[s${index + 1}] Page ${item.page}`))),
      el("p", { class: "lib-hint" }, "Fire Counsel Ai can explain them. Only your question and these passages are sent."),
      chat(question, passages),
    ] : [el("p", {}, "This document does not say anything about that."), chat(question, [])]));
  };
  body.append(el("form", { class: "lib-row", onsubmit: (event) => { event.preventDefault(); ask(); } }, input, el("button", { class: "lib-btn is-primary", id: "ask-submit", type: "submit" }, "Find")), answer);
  if (passage) answer.append(el("blockquote", { class: "lib-quote" }, passage), el("p", { class: "lib-hint" }, "Only this passage is sent to Fire Counsel Ai."), chat("", [{ text: passage, page: picked?.page }]));
  input.focus();
}

// --- Flashcards --------------------------------------------------------------------------------------------------------------

function openStudy() {
  const { body } = openSheet("Study", { wide: true });
  const cards = () => ofDocument("flashcards").sort((a, b) => (a.reviewedAt || 0) - (b.reviewedAt || 0));
  let queue = cards();
  const drawCard = () => {
    const card = queue[0];
    const all = ofDocument("flashcards");
    const grade = (again) => async () => {
      await save("flashcards", { ...card, again: (card.again || 0) + (again ? 1 : 0), reviewedAt: Date.now() });
      queue = again ? [...queue.slice(1), card] : queue.slice(1);
      drawCard();
    };
    const back = card && el("p", { class: "lib-card-back", id: "flashcard-back", hidden: true }, card.back);
    const buttons = card && el("div", { class: "lib-row is-centred" }, el("button", { class: "lib-btn is-primary", type: "button", onclick: () => {
      back.hidden = false;
      buttons.replaceChildren(el("button", { class: "lib-btn", type: "button", onclick: grade(true) }, "Again"), el("button", { class: "lib-btn is-primary", type: "button", onclick: grade(false) }, "I knew it"));
    } }, "Show the answer"));
    body.replaceChildren(
      card ? el("div", { class: "lib-flashcard", id: "flashcard-card" }, el("p", { id: "flashcard-front" }, card.front), back) : el("p", { class: "lib-empty" }, all.length ? "You have been through all the cards." : "Flashcards hide one word of a sentence from this document. Make some, or select words in the text and choose Card."),
      ...(card ? [buttons, el("p", { class: "lib-hint", id: "flashcard-status" }, `${queue.length} of ${all.length} left`)] : []),
      el("div", { class: "lib-row" },
        !card && all.length ? el("button", { class: "lib-btn is-primary", type: "button", onclick: () => { queue = cards(); drawCard(); } }, "Go through them again") : "",
        el("button", { class: "lib-btn", type: "button", id: "flashcards-generate", onclick: async () => {
          const known = new Set(all.map((item) => item.back));
          const made = makeFlashcardsFromText(pages.map((_, index) => rawOf(index + 1)).join("\n\n"), 10).filter((item) => !known.has(item.back));
          if (!made.length) { toast("No more sentences here suit a flashcard"); return; }
          for (const item of made) await save("flashcards", { id: uid(), docId: doc.id, ...item, again: 0 });
          queue = cards();
          drawCard();
        } }, "Make 10 cards"),
        card ? el("button", { class: "lib-btn is-danger", type: "button", onclick: async () => { await remove("flashcards", card.id); queue = queue.slice(1); drawCard(); } }, "Delete this card") : ""),
    );
  };
  drawCard();
}

// --- Text in pictures ------------------------------------------------------------------------------------------------------------

const recogniser = {
  waiting: new Set(),
  total: 0,
  stopped: false,

  /** Pages with nothing but a picture on them, from the one on the screen onwards. */
  async start() {
    if (!doc.blob || !hasPages(doc.format)) return;
    const { isEmptyPage } = await engine();
    pages.forEach((_, index) => { if (!doc.ocr?.[index + 1] && isEmptyPage(rawOf(index + 1))) this.waiting.add(index + 1); });
    if (!this.waiting.size) return;
    this.total = this.waiting.size;
    let failures = 0;
    while (this.waiting.size && !this.stopped) {
      const here = currentPlace().page;
      const list = [...this.waiting];
      const page = list.find((number) => number >= here) ?? list[0];
      try {
        await this.read(page);
        failures = 0;
      } catch (error) {
        console.warn(`The text on page ${page} could not be read`, error);
        failures += 1;
        this.waiting.delete(page);
        if (failures > 1 || this.total === 1) {
          this.say("The words in the picture could not be read. The reader needs a connection the first time.", "Try again", () => { this.waiting.clear(); this.start(); });
          return;
        }
      }
    }
    if (!this.stopped) this.finish();
  },

  async read(page) {
    const { recognisePicture, recognisePdfPage, openPdf } = await engine();
    const report = (part) => this.say(this.total > 1 ? `Reading the words on page ${page}. ${this.total - this.waiting.size} of ${this.total} pages done.` : `Reading the words in the picture: ${Math.round((part || 0) * 100)}%`, this.total > 1 ? "Stop" : "", () => { this.stopped = true; $("#reader-notice").hidden = true; });
    report(0);
    if (doc.format === "pdf") pdf ??= await openPdf(doc.blob);
    const result = doc.format === "pdf" ? await recognisePdfPage(pdf, page, report) : await recognisePicture(doc.blob, report);
    await updateDocument(doc.id, (stored) => {
      const texts = splitPages(stored.text);
      while (texts.length < pageCount()) texts.push("");
      texts[page - 1] = result.text;
      return { text: texts.join("\f"), textRead: true, ocr: { ...stored.ocr, [page]: result } };
    });
    this.waiting.delete(page);
    this.put(page, result.text);
  },

  /** Puts the words in the open document without moving what is being read. */
  put(page, text) {
    const place = currentPlace();
    const old = pages[page - 1].section;
    pages[page - 1] = plainPage(text, page);
    if (mode === "text") {
      const section = sectionOf(page);
      if (old?.isConnected) old.replaceWith(section);
      holders[page - 1] = section;
      if (!section.isConnected) show("text", place); else if (page <= place.page) goTo(place, { quiet: true });
    } else if (holders[page - 1].drawing) {
      release(holders[page - 1]);
      draw(page);
    }
    if (listenUnits && narrator.unit) {
      const now = narrator.unit;
      listenUnits = allUnits();
      narrator.replace(listenUnits, unitAt(listenUnits, now));
    }
    describeDocument();
    paintMarks();
  },

  finish() {
    $("#reader-notice").hidden = true;
    if (!hasText()) { toast("No words were found in the picture"); if (mode === "text") show("text"); return; }
    if (mode === "page") toast("The words have been read", { action: "Show the text", onaction: () => show("text") });
  },

  say(message, action = "", run = null) {
    $("#reader-notice").hidden = false;
    $("#notice-text").textContent = message;
    const button = $("#notice-action");
    button.hidden = !action;
    button.textContent = action;
    button.onclick = run;
  },
};

// --- Opening ------------------------------------------------------------------------------------------------------------------------

function describeDocument() {
  const minutes = readingTimeMinutes(doc.text);
  $("#reader-meta").textContent = [doc.author, minutes ? `${readingTime(minutes)} to read` : ""].filter(Boolean).join(" · ");
}
function openMore() {
  const again = () => { $("#reader-title").textContent = doc.title; describeDocument(); };
  openMenu(doc.title, [
    { icon: "note", label: "Notes & highlights", run: openMarks },
    ...documentActions(doc, again),
    { icon: "trash", danger: true, label: "Delete", detail: "Moves it to Recently Deleted", run: async () => {
      if (!await askConfirm("Delete this document?", `${doc.title} can be brought back from Recently Deleted in the library.`, "Delete")) return;
      restoring = true;
      await updateDocument(doc.id, { deletedAt: Date.now() });
      location.href = "./library.html";
    } },
  ]);
}

function connect() {
  const click = (selector, run) => $(selector).addEventListener("click", run);
  for (const button of $$("[data-view]")) button.addEventListener("click", () => { const here = firstVisible(); if (button.dataset.view !== mode) show(button.dataset.view, here.at ? here : { page: here.page }).then(() => { if (!restoring) updateDocument(doc.id, { view: mode }); }); });
  click("#find-open", () => toggleFind());
  click("#bookmark", toggleBookmark);
  click("#reader-more", openMore);
  click("#open-contents", openContents);
  click("#open-listen", listenHere);
  click("#open-rsvp", () => openSpeedReader());
  click("#open-ask", () => openAsk());
  click("#open-study", openStudy);
  click("#open-marks", openMarks);
  click("#open-display", openDisplay);
  click("#find-next", () => moveHit(1));
  click("#find-previous", () => moveHit(-1));
  click("#find-close", () => toggleFind(false));
  $("#find-bar").addEventListener("submit", (event) => { event.preventDefault(); moveHit(1); });
  let typing;
  $("#find-input").addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => runFind($("#find-input").value.trim()), 200); });

  click("#player-play", () => narrator.toggle());
  click("#player-previous", () => narrator.step(-1));
  click("#player-next", () => narrator.step(1));
  click("#player-close", closePlayer);
  click("#player-voice", () => openVoices());
  click("#player-switch", () => { narrator.borrow({ engine: "device", id: "" }); showPlayer(); });
  click("#player-speed", () => openMenu("Speed", [0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => ({ label: `${speed}×`, active: speed === narrator.speed, run: () => { narrator.setSpeed(speed); showPlayer(); } }))));

  const pager = $("#pager");
  pager.addEventListener("input", () => { pagerHeld = true; $("#pager-label").textContent = `${pager.value} of ${pageCount()}`; });
  pager.addEventListener("change", () => { pagerHeld = false; goTo({ page: Number(pager.value) }, { quiet: true }); });
  paper.addEventListener("click", onTap);
  addEventListener("scroll", onScroll, { passive: true });
  for (const type of ["wheel", "touchmove"]) addEventListener(type, () => { scrolledAt = Date.now(); }, { passive: true });
  addEventListener("keydown", (event) => {
    if (event.key === "Escape") { hidePopup(); if (!closeTopSheet() && !$("#find-bar").hidden) toggleFind(false); }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && hasText()) { event.preventDefault(); toggleFind(true); }
  });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") savePlace(); });
  addEventListener("pagehide", savePlace);
  let width = innerWidth;
  let resizing;
  addEventListener("resize", () => {
    if (innerWidth === width) return; // only the browser's own bar moved
    width = innerWidth;
    const place = doc.place || currentPlace();
    clearTimeout(resizing);
    resizing = setTimeout(() => { if (mode === "page") { holders.forEach(release); show("page", place); } else goTo(place, { quiet: true }); }, 200);
  });
}

function message(title, text, ...more) {
  $("#reader-title").textContent = title;
  $("#reader-view").classList.add("is-message");
  paper.replaceChildren(el("div", { class: "lib-empty" }, el("p", {}, text), ...more));
}
const libraryLink = () => el("a", { class: "lib-btn is-primary", href: "./library.html" }, "Go to the library");

export async function openReader(id, { listen = false } = {}) {
  applyLook();
  const target = id ? findDocument(id) : null;
  if (!target) {
    if (id) message("Not in this browser", "This document is not in the library of this browser. Documents stay on the device they were added on; a backup can bring them here.", libraryLink());
    else message("reader.to", "Choose a document in the library to read it here.", libraryLink());
    return;
  }
  if (target.deletedAt) {
    message(target.title, "This document is in Recently Deleted.", el("button", { class: "lib-btn is-primary", type: "button", onclick: async () => { await updateDocument(target.id, { deletedAt: null }); location.reload(); } }, "Restore and read it"), libraryLink());
    return;
  }
  doc = target;
  document.title = `${doc.title} — Fire Counsel Library`;
  $("#reader-title").textContent = doc.title;
  const { READ_VERSION } = doc.blob ? await engine() : {};
  if (doc.blob && (doc.readVersion || 0) < READ_VERSION) {
    recogniser.say("Opening the document…");
    try {
      await readStored(doc, (part) => recogniser.say(`Reading the document: ${Math.round(part * 100)}%`));
    } catch (error) {
      console.warn("The text could not be read", error);
      if (doc.text) toast("Opened the text that was saved earlier");
    }
    $("#reader-notice").hidden = true;
  }
  doc = findDocument(id);
  narrator = new Narrator(onNarrator);
  pages = buildPages();
  $("#pager").max = pageCount();
  $("#view-switch").hidden = !(doc.blob && hasPages(doc.format));
  describeDocument();
  connect();
  const canShowPages = Boolean(doc.blob) && hasPages(doc.format);
  const view = canShowPages ? doc.view || (doc.text.trim() ? "text" : "page") : "text";
  // Documents read before the reader kept an exact place only have a share of the text.
  const share = isFinished(doc) ? 0 : doc.progress || 0;
  await show(view, doc.place || { page: clamp(Math.ceil(share * pageCount()), 1, pageCount()) });
  await updateDocument(doc.id, { lastOpenedAt: Date.now() });
  restoring = false;
  savePlace();
  recogniser.start();
  if (listen) { await kokoroMissing(); listenHere(); } else setTimeout(() => warmVoice().catch((error) => console.warn("The voice was not started early", error)), 800);
}
