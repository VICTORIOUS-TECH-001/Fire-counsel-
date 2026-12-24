// Fire Counsel Library — the shelf: the lists, adding files, and what can be
// done with a document outside the reader.
import {
  clamp, decodeText, defaultSort, escapeHtml, exportLibraryPayload, filterDocuments, formatBytes, formatFromName, formatLabel,
  groupDocuments, hasPages, isFinished, planLibraryRestore, readingTimeMinutes, saveAsHint, sha256Hex, titleFromName, wordCount,
} from "./library-core.mjs";
import { $, $$, askConfirm, askText, download, el, icon, openMenu, openSheet, toast } from "./library-dom.mjs";
import {
  deleteCollection, findDocument, getSetting, library, loadLibrary, purgeDocument, restore, save, setSetting, uid, updateDocument,
} from "./library-store.mjs";
import { kokoroMissing, loadKokoro, removeKokoro, voiceCard } from "./library-voice.mjs";

export const readerUrl = (id) => `./library.html?view=reader&doc=${id}`;

// --- What a document can do --------------------------------------------------------------

const MARKS = {
  favoriteAt: { icon: "star", on: "Added to Saved Materials", off: "Removed from Saved Materials", add: "Add to Saved Materials", remove: "Remove from Saved Materials" },
  toReadAt: { icon: "clock", on: "Added to your Reading Queue", off: "Removed from your Reading Queue", add: "Add to Reading Queue", remove: "Remove from Reading Queue" },
  finishedAt: { icon: "done", on: "Moved to Completed Reading", off: "Removed from Completed Reading", add: "Mark as completed", remove: "Mark as not completed" },
};
const isMarked = (doc, key) => (key === "finishedAt" ? isFinished(doc) : Boolean(doc[key]));
async function toggleMark(doc, key) {
  const marked = !isMarked(doc, key);
  await updateDocument(doc.id, { [key]: marked ? Date.now() : null, ...(key === "finishedAt" && marked ? { toReadAt: null } : {}) });
  toast(marked ? MARKS[key].on : MARKS[key].off);
}

export const readingTime = (minutes) => (minutes < 100 ? `${minutes} min` : `${Math.round(minutes / 60)} hours`);
export function describe(doc) {
  const minutes = readingTimeMinutes(doc.text);
  return [`${formatLabel(doc.format)}, ${formatBytes(doc.size)}`, doc.pageCount > 1 ? `${doc.pageCount} pages` : "", minutes ? readingTime(minutes) : ""].filter(Boolean).join(" · ");
}

export async function rename(doc) {
  const title = await askText("Rename", { value: doc.title, label: "Title" });
  if (title) await updateDocument(doc.id, { title });
}
export function showDetails(doc) {
  const { body } = openSheet("Details");
  const row = (name, value) => (value ? `<dt>${name}</dt><dd>${escapeHtml(value)}</dd>` : "");
  const date = (time) => (time ? new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");
  body.append(el("dl", { class: "lib-details", html: [
    row("Title", doc.title), row("Author", doc.author || "Not known"), row("Type", formatLabel(doc.format)), row("Size", formatBytes(doc.size)),
    row("Pages", doc.pageCount > 1 ? String(doc.pageCount) : ""), row("Words", doc.text ? wordCount(doc.text).toLocaleString() : "No text read yet"),
    row("Added", date(doc.addedAt)), row("Last opened", date(doc.lastOpenedAt)), row("SHA-256", doc.hash),
  ].join("") }));
}

/** Every choice is saved at once, also when the panel is closed before it was. */
export function chooseFolders(doc) {
  return new Promise((resolve) => {
    const saving = [];
    const { body } = openSheet("My Folders", { onclose: () => resolve(Promise.all(saving)) });
    const put = (id, on) => updateDocument(doc.id, (stored) => {
      const others = (stored.collectionIds || []).filter((other) => other !== id);
      return { collectionIds: on ? [...others, id] : others };
    });
    const create = async () => {
      const created = await newFolder();
      if (created) { await put(created.id, true); draw(); }
    };
    const draw = () => body.replaceChildren(
      ...library.collections.map((collection) => el("label", { class: "lib-check" },
        el("input", { type: "checkbox", checked: Boolean(findDocument(doc.id)?.collectionIds?.includes(collection.id)), onchange: ({ target }) => saving.push(put(collection.id, target.checked)) }),
        el("span", {}, collection.name))),
      library.collections.length ? "" : el("p", {}, "A folder keeps the documents of one course or topic together."),
      el("button", { class: "lib-btn", type: "button", html: `${icon("plus")}<span>New folder</span>`, onclick: () => saving.push(create()) }));
    draw();
  });
}
async function newFolder() {
  const name = await askText("New folder", { label: "Name" });
  return name ? save("collections", { id: uid(), name, createdAt: Date.now() }) : null;
}

const fileName = (doc, extension) => `${doc.title.replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "document"}.${extension}`;
const originalName = (doc) => doc.blob.name || fileName(doc, doc.format === "image" ? "jpg" : doc.format);
const textFile = (doc) => new File([doc.text.replaceAll("\f", "\n\n")], fileName(doc, "txt"), { type: "text/plain" });
export const saveText = (doc) => { const file = textFile(doc); download(file, file.name); };
/** Hands the file to WhatsApp, e-mail and other apps, or saves a copy where the browser cannot. */
export async function share(doc) {
  const file = doc.blob ? new File([doc.blob], originalName(doc), { type: doc.blob.type }) : textFile(doc);
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: doc.title }); return; }
  } catch (error) {
    if (error.name === "AbortError") return; // closed without choosing an app
    console.warn("The file could not be shared", error);
  }
  download(file, file.name);
  toast("This browser cannot share this file, so a copy was saved to your downloads", { time: 6000 });
}
/** Menu lines shared by the shelf and the reader. `changed` runs after a change. */
export function documentActions(doc, changed) {
  const run = (work) => async () => { await work(); changed?.(); };
  const mark = (key) => ({ icon: MARKS[key].icon, label: isMarked(doc, key) ? MARKS[key].remove : MARKS[key].add, run: run(() => toggleMark(doc, key)) });
  return [
    mark("favoriteAt"), mark("toReadAt"), mark("finishedAt"),
    { icon: "folder", label: "My Folders", detail: library.collections.filter(({ id }) => doc.collectionIds?.includes(id)).map(({ name }) => name).join(", ") || "Not in a folder", run: run(() => chooseFolders(doc)) },
    { icon: "edit", label: "Rename", run: run(() => rename(doc)) },
    { icon: "person", label: "Author", detail: doc.author || "Not known", run: run(async () => {
      const author = await askText("Author", { value: doc.author || "" });
      if (author) await updateDocument(doc.id, { author });
    }) },
    { icon: "info", label: "Details", run: () => showDetails(doc) },
    { icon: "share", label: "Share", run: () => share(doc) },
    doc.text && { icon: "copy", label: "Save the text", detail: "A .txt file of everything that was read", run: () => saveText(doc) },
    doc.blob && { icon: "save", label: "Save the original file", run: () => download(doc.blob, originalName(doc)) },
  ].filter(Boolean);
}

// --- Adding files ------------------------------------------------------------------------------

const reading = new Map(); // documents whose text is being read → share done
const storageFull = (error) => error?.name === "QuotaExceededError";

/** Reads a stored file's text. Returns false when it could not be read. */
export async function readStored(doc, onProgress) {
  const { readDocument } = await import("./library-extract.mjs");
  const { title, author, thumb, ...result } = await readDocument(doc.blob, doc.format, onProgress);
  await updateDocument(doc.id, (stored) => {
    // Text that was recognised in a scan is not in the file, so keep it.
    if (!result.text.trim() && stored.text?.trim()) return { readVersion: result.readVersion, thumb: (thumb || stored.thumb) ?? null };
    const pages = result.text.split("\f");
    for (const [number, page] of Object.entries(stored.ocr || {})) if (page.text) { while (pages.length < number) pages.push(""); pages[number - 1] = page.text; }
    return {
      ...result, text: stored.ocr ? pages.join("\f") : result.text, textRead: true, thumb: (thumb || stored.thumb) ?? null,
      author: stored.author || author || "", title: title && stored.title === titleFromName(doc.blob.name) && ["epub", "fb2"].includes(doc.format) ? title : stored.title,
    };
  });
}

async function addFile(file) {
  let format = formatFromName(file.name, file.type);
  const hint = saveAsHint(file.name);
  if (format === "unknown") {
    if (hint) { toast(`${file.name} is an older or closed format. Save it as ${hint}, then add it again.`, { time: 8000 }); return null; }
    if (decodeText(await file.slice(0, 65536).arrayBuffer()) === null) { toast(`${file.name} has no text or pages that can be shown here`, { time: 6000 }); return null; }
    format = "txt"; // unknown ending, but readable
  }
  const hash = await sha256Hex(await file.arrayBuffer());
  const duplicate = library.documents.find((doc) => doc.hash === hash && !doc.deletedAt);
  if (duplicate) { toast(`Already in your library: ${duplicate.title}`, { action: "Open", onaction: () => { location.href = readerUrl(duplicate.id); } }); return null; }
  const doc = await save("documents", {
    id: uid(), title: titleFromName(file.name), author: "", format, size: file.size, hash, addedAt: Date.now(), lastOpenedAt: null,
    progress: 0, place: null, finishedAt: null, favoriteAt: null, toReadAt: null, deletedAt: null, collectionIds: [], pageCount: 0,
    text: "", textRead: false, thumb: null, blob: file,
  });
  reading.set(doc.id, 0);
  shelf.render();
  try {
    await readStored(doc, (part) => { reading.set(doc.id, part); shelf.showProgress(doc.id, part); });
    const { title, text } = findDocument(doc.id) || doc;
    const message = text.trim() ? `Added ${title}` : hasPages(format) ? `Added ${title}. Open it to read the words in the picture.` : `Added ${title}, but there is no text in it.`;
    toast(message, { action: "Open", onaction: () => { location.href = readerUrl(doc.id); } });
  } catch (error) {
    if (storageFull(error)) throw error;
    console.warn("The text could not be read", error);
    toast(`Added ${doc.title}, but its text could not be read. Open it to try again.`, { time: 6000 });
  } finally {
    reading.delete(doc.id);
  }
  return doc;
}

export async function importFiles(files) {
  const list = [...files];
  if (!list.length) return;
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the library
  if (["reading", "trash", "finished"].includes(shelf.view.section)) shelf.show({ section: "all" });
  for (const file of list) {
    try {
      await addFile(file);
    } catch (error) {
      console.error(error);
      toast(storageFull(error) ? `There is no room left in this browser for ${file.name}` : `Could not add ${file.name}`, { time: 6000 });
    }
    shelf.render();
  }
}

export function openAddMenu() {
  openMenu("Add a document", [
    { icon: "save", label: "Choose files", detail: "PDF, pictures, Word, PowerPoint, Excel, EPUB, web pages and text", run: () => $("#file-input").click() },
    { icon: "image", label: "Take a photo of a page", detail: "The words are read from the picture", run: () => $("#photo-input").click() },
    { icon: "layers", label: "Bring back a backup", run: () => $("#backup-input").click() },
  ]);
}

// --- Backup and settings ----------------------------------------------------------------------------

function exportBackup() {
  const payload = exportLibraryPayload(library);
  download(new Blob([JSON.stringify(payload)], { type: "application/json" }), `fire-counsel-library-${new Date().toISOString().slice(0, 10)}.json`);
}
export async function importBackup(file) {
  try {
    const plan = planLibraryRestore(JSON.parse(await file.text()), library);
    await restore(plan);
    shelf.render();
    toast(`Backup imported: ${plan.documents.length} documents, ${plan.notes.length + plan.highlights.length + plan.bookmarks.length} notes and marks${plan.skipped ? `. ${plan.skipped} had no saved text, so add those files again` : ""}`, { time: 7000 });
  } catch (error) {
    console.warn(error);
    toast("That file is not a Fire Counsel Library backup");
  }
}
export async function openSettings() {
  const { body, close } = openSheet("Library Preferences");
  const [{ usage } = {}] = await Promise.all([navigator.storage?.estimate?.().catch(() => ({})) ?? {}, kokoroMissing()]);
  const voices = voiceCard(() => { navigator.storage?.persist?.().catch(() => {}); loadKokoro().catch((error) => console.warn("The voices were not downloaded", error)); },
    () => [el("button", { class: "lib-btn is-small", type: "button", onclick: async () => { await removeKokoro(); close(); toast("The voices were removed from this device"); } }, "Remove the voices")]);
  body.append(
    el("h3", {}, "Your documents"),
    el("p", {}, `Your documents, notes and reading places are kept in this browser only${usage ? ` and use ${formatBytes(usage)}` : ""}. Clearing the browser's data deletes them, so save a backup now and then.`),
    el("div", { class: "lib-row" },
      el("button", { class: "lib-btn is-primary", id: "backup-export", type: "button", onclick: exportBackup }, "Save a backup"),
      el("button", { class: "lib-btn", type: "button", onclick: () => { close(); $("#backup-input").click(); } }, "Bring back a backup")),
    el("p", { class: "lib-hint" }, "A backup has the text of every document with its notes, highlights, flashcards and folders. It does not have the original files."),
    voices,
  );
}

// --- The lists ------------------------------------------------------------------------------------------

const SECTIONS = {
  reading: { title: "Active Reading", icon: "repeat", empty: "Documents you open appear here with your place in them." },
  all: { title: "My Legal Library", icon: "book", empty: "Your library is empty. Add a PDF, a picture of a page, a Word file or any other document." },
  favorites: { title: "Saved Materials", icon: "star", empty: "Tap Save on a document to keep it here." },
  toread: { title: "Reading Queue", icon: "clock", empty: "Tap ⋮ on a document and choose Add to Reading Queue to read it later." },
  finished: { title: "Completed Reading", icon: "done", empty: "Documents you finish appear here." },
  authors: { title: "Contributors", icon: "person", group: "author", empty: "No document in your library names its author." },
  collections: { title: "My Folders", icon: "folder", empty: "A folder keeps the documents of one course or topic together." },
  formats: { title: "File Types", icon: "layers", group: "format", empty: "Your library is empty." },
  trash: { title: "Recently Deleted", icon: "trash", empty: "Nothing was deleted." },
};
const SORT_NAMES = { newest: "Newest First", recent: "Last Used", opened: "Last Opened", title: "Title A to Z", largest: "Largest First", progress: "Most Read" };

/** Three or four letters for the tile; the full name is in the line under the title. */
const BADGES = { image: "IMG", html: "WEB" };
const badgeOf = (doc) => BADGES[doc.format] || String(doc.format || "file").toUpperCase().slice(0, 4);
const tilePicture = (thumb) => `<img src="${shelf.address(thumb)}" alt="" loading="lazy" decoding="async">`;
function card(doc) {
  const progress = Math.round(clamp(isFinished(doc) ? 1 : doc.progress || 0, 0, 1) * 100);
  const busy = reading.has(doc.id);
  const title = escapeHtml(doc.title);
  const saved = isMarked(doc, "favoriteAt");
  return `<article class="lib-card" data-id="${escapeHtml(doc.id)}">
    <a class="lib-tile" href="${readerUrl(doc.id)}" tabindex="-1" aria-hidden="true">${doc.thumb ? tilePicture(doc.thumb) : icon("file")}<b>${escapeHtml(badgeOf(doc))}</b></a>
    <div class="lib-card-main">
      <h2><a href="${readerUrl(doc.id)}">${title}</a></h2>
      ${doc.author ? `<p class="lib-meta">${escapeHtml(doc.author)}</p>` : ""}
      <p class="lib-meta">${icon("clock")}<span>${escapeHtml(describe(doc))}</span></p>
      <p class="lib-status" ${busy ? "" : "hidden"}>Reading the document… <span>${Math.round((reading.get(doc.id) || 0) * 100)}%</span></p>
      <div class="lib-track" role="img" aria-label="${progress}% read"><i style="width:${progress}%"></i></div>
    </div>
    ${doc.deletedAt ? "" : `<button class="lib-icon-btn" type="button" data-action="more" aria-label="More for ${title}" title="More">${icon("more")}</button>`}
    <div class="lib-card-actions">${doc.deletedAt
    ? `<button class="lib-act" type="button" data-action="restore">Restore</button><button class="lib-act is-danger" type="button" data-action="purge">Delete for good</button>`
    : `<button class="lib-act ${saved ? "is-on" : ""}" type="button" data-action="save" aria-pressed="${saved}" aria-label="Save ${title}">${icon("star")}Save</button>
       <a class="lib-act" href="${readerUrl(doc.id)}" aria-label="Read ${title}">${icon("resume")}Read</a>
       <a class="lib-act is-fire" href="${readerUrl(doc.id)}&listen=1" aria-label="Listen to ${title}">${icon("listen")}Listen</a>
       <button class="lib-act" type="button" data-action="share" aria-label="Share ${title}">${icon("share")}Share</button>`}
    </div>
  </article>`;
}

export const shelf = {
  view: { section: "all" }, // plus author, format or collection
  query: "",
  sorts: {},
  addresses: new Map(),

  address(blob) {
    if (!this.addresses.has(blob)) this.addresses.set(blob, URL.createObjectURL(blob));
    return this.addresses.get(blob);
  },

  show(view) {
    this.view = view;
    this.closeSearch();
    history.replaceState(null, "", view.section === "all" ? "./library.html" : `./library.html?section=${view.section}`);
    this.render();
    scrollTo(0, 0);
  },

  showProgress(id, part) {
    const status = $(`.lib-card[data-id="${id}"] .lib-status span`);
    if (status) status.textContent = `${Math.round(part * 100)}%`;
  },

  render() {
    const { section, author, format, collection } = this.view;
    const settings = SECTIONS[section];
    const narrowed = author || (format && formatLabel(format)) || (collection && library.collections.find((item) => item.id === collection)?.name);
    $("#shelf-title").textContent = narrowed || (section === "all" ? "Library" : settings.title);
    document.title = `${narrowed || settings.title} — Fire Counsel Library`;
    const list = $("#library-grid");
    const focused = document.activeElement?.closest?.(".lib-card") && { id: document.activeElement.closest(".lib-card").dataset.id, name: document.activeElement.dataset.action };

    const isGroupList = !narrowed && !this.query && (settings.group || section === "collections");
    const visible = isGroupList ? [] : filterDocuments(library.documents, { section, author, format, collection, query: this.query, sort: this.sort });
    const groups = !isGroupList ? [] : section === "collections"
      ? library.collections.map((item) => ({ name: item.name, view: { section, collection: item.id }, count: filterDocuments(library.documents, { collection: item.id }).length }))
      : groupDocuments(library.documents, settings.group).map(({ value, count }) => ({ name: section === "formats" ? formatLabel(value) : value, view: { section, [settings.group]: value }, count }));

    list.className = isGroupList ? "lib-groups" : "lib-grid";
    list.innerHTML = visible.map(card).join("");
    list.append(...groups.map((group) => el("button", { class: "lib-group", type: "button", onclick: () => this.show(group.view), html: `${icon(settings.icon)}<span>${escapeHtml(group.name)}</span><b>${group.count}</b>` })));
    if (section === "collections" && isGroupList) {
      list.append(el("button", { class: "lib-group is-new", type: "button", html: `${icon("plus")}<span>New folder</span>`, onclick: async () => { if (await newFolder()) this.render(); } }));
    }

    const shown = isGroupList ? groups.length : visible.length;
    $("#library-count").textContent = isGroupList ? settings.title : `${visible.length} ${visible.length === 1 ? "Document" : "Documents"}${this.query ? ` with “${this.query}”` : ""}`;
    $("#shelf-sort").hidden = isGroupList || visible.length < 2;
    $("#sort-name").textContent = SORT_NAMES[this.sort];
    $("#shelf-more").hidden = !this.listActions().length;
    $("#library-empty").hidden = shown > 0;
    $("#library-empty").textContent = this.query ? `Nothing in your library matches “${this.query}”.` : settings.empty;
    $("#shelf-hero").hidden = section !== "all" || Boolean(narrowed || this.query);
    for (const link of $$("#lib-menu [data-section]")) {
      link.classList.toggle("is-active", link.dataset.section === section);
      if (link.dataset.section === section) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    }
    if (focused?.name) $(`.lib-card[data-id="${focused.id}"] [data-action="${focused.name}"]`)?.focus();
    this.makeCovers(visible);
  },

  /**
   * Covers for every document on the shelf, one at a time: the entire first
   * page of a PDF or picture — the book's cover — and for everything with
   * words the beginning of the text typed on a white page, the way a phone's
   * downloads list shows a file. Nothing is generated twice.
   */
  async makeCovers(documents) {
    if (this.making) return;
    this.making = true;
    for (const doc of documents.slice(0, 40)) {
      const page = hasPages(doc.format);
      // A real cover is a picture. "" records a document with nothing to show:
      // a page file that failed, or words that were read and found empty. A text
      // document whose words have not been read yet is tried again later, and
      // one whose words arrived after a too-early "" is tried again now.
      if (doc.thumb && (page || doc.thumb !== "")) continue;
      if (page && !doc.blob) continue;
      if (!page && !doc.text?.trim()) {
        if (doc.textRead) await updateDocument(doc.id, { thumb: "" }).catch(() => {});
        continue;
      }
      const { makeThumb, makeTextThumb } = await import("./library-extract.mjs");
      const thumb = page
        ? await makeThumb(doc.blob, doc.format).catch(() => null)
        : await makeTextThumb(doc.text).catch(() => null);
      await updateDocument(doc.id, { thumb: thumb || "" }).catch(() => {});
      const place = $(`.lib-card[data-id="${doc.id}"] .lib-tile .lib-icon`);
      if (place && thumb) place.outerHTML = tilePicture(thumb);
    }
    this.making = false;
  },

  closeSearch() {
    this.query = "";
    $("#search-input").value = "";
    $("#search-bar").hidden = true;
  },

  get sort() { return this.sorts[this.view.section] || defaultSort(this.view.section); },
  openSort() {
    openMenu("Sort by", Object.entries(SORT_NAMES).map(([key, label]) => ({ label, active: key === this.sort, run: () => { this.sorts[this.view.section] = key; setSetting("sorts", this.sorts); this.render(); } })));
  },
  /** What can be done with the whole list: a folder, or the deleted documents. */
  listActions() {
    const folder = library.collections.find((item) => item.id === this.view.collection);
    const deleted = this.view.section === "trash" ? filterDocuments(library.documents, { section: "trash" }) : [];
    return [
      folder && { icon: "edit", label: "Rename the folder", run: async () => {
        const name = await askText("Rename the folder", { value: folder.name, label: "Name" });
        if (name) { await save("collections", { ...folder, name }); this.render(); }
      } },
      folder && { icon: "trash", danger: true, label: "Delete the folder", detail: "Its documents stay in your library", run: async () => { await deleteCollection(folder.id); this.show({ section: "collections" }); } },
      deleted.length && { icon: "trash", danger: true, label: "Delete all of these for good", run: async () => {
        if (!await askConfirm("Delete all of these for good?", `${deleted.length} documents and everything written about them will be deleted. This cannot be undone.`, "Delete for good")) return;
        for (const doc of deleted) await purgeDocument(doc.id);
        this.render();
      } },
    ].filter(Boolean);
  },

  async act(button) {
    const doc = findDocument(button.closest(".lib-card").dataset.id);
    if (!doc) return;
    const { action } = button.dataset;
    const again = () => this.render();
    if (action === "save") await toggleMark(doc, "favoriteAt");
    else if (action === "share") { await share(doc); return; }
    else if (action === "restore") { await updateDocument(doc.id, { deletedAt: null }); toast(`Restored ${doc.title}`); }
    else if (action === "purge") {
      if (!await askConfirm("Delete for good?", `${doc.title} and everything written about it will be deleted. This cannot be undone.`, "Delete for good")) return;
      await purgeDocument(doc.id);
    } else {
      openMenu(doc.title, [
        ...documentActions(doc, again),
        { icon: "trash", danger: true, label: "Delete", detail: "Moves it to Recently Deleted", run: async () => {
          await updateDocument(doc.id, { deletedAt: Date.now() });
          again();
          toast(`${doc.title} is in Recently Deleted`, { action: "Undo", onaction: async () => { await updateDocument(doc.id, { deletedAt: null }); again(); } });
        } },
      ]);
      return;
    }
    again();
  },

  start(section) {
    this.sorts = getSetting("sorts", {});
    this.view = { section: SECTIONS[section] ? section : "all" };
    $("#library-grid").addEventListener("click", (event) => {
      const button = event.target.closest("[data-action]");
      if (button) this.act(button);
    });
    $("#shelf-more").addEventListener("click", () => openMenu($("#shelf-title").textContent, this.listActions()));
    $("#shelf-sort").addEventListener("click", () => this.openSort());
    $("#shelf-add").addEventListener("click", openAddMenu);
    $("#hero-add").addEventListener("click", openAddMenu);
    $("#shelf-search").addEventListener("click", () => {
      if ($("#search-bar").hidden) { $("#search-bar").hidden = false; $("#search-input").focus(); } else { this.closeSearch(); this.render(); }
    });
    let typing;
    $("#search-input").addEventListener("input", () => {
      clearTimeout(typing);
      typing = setTimeout(() => { this.query = $("#search-input").value.trim(); this.render(); }, 150);
    });
    $("#search-bar").addEventListener("submit", (event) => event.preventDefault());
    for (const id of ["#file-input", "#photo-input"]) {
      $(id).addEventListener("change", ({ target }) => { const files = [...target.files]; target.value = ""; importFiles(files); });
    }
    addEventListener("dragover", (event) => { if (event.dataTransfer?.types.includes("Files")) { event.preventDefault(); document.body.classList.add("is-dragging"); } });
    addEventListener("dragleave", (event) => { if (!event.relatedTarget) document.body.classList.remove("is-dragging"); });
    addEventListener("drop", (event) => { event.preventDefault(); document.body.classList.remove("is-dragging"); importFiles(event.dataTransfer.files); });
    // Another tab, or the reader in this one, may have changed the library.
    addEventListener("pageshow", async (event) => { if (event.persisted) { await loadLibrary(); this.render(); } });
    this.render();
  },
};
