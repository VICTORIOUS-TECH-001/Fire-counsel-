// Fire Counsel Library, the bridge other pages use to put something they saved
// into the student's own library. A saved case or a saved publication becomes a
// real library document, so it appears in the shelf, opens in the reader, can be
// listened to, and stays on the device when the connection is gone.
//
// The store below is the one library-store.mjs owns (IndexedDB, this browser
// only). Nothing is uploaded. Both files must agree on the database name, the
// version and the object stores; tests/frontend/library-bridge.test.mjs holds
// them together.
export const LIBRARY_DB_NAME = "fire-counsel-library";
export const LIBRARY_DB_VERSION = 1;
export const LIBRARY_STORES = ["documents", "collections", "notes", "bookmarks", "highlights", "flashcards", "settings"];

/** Formats the shelf knows how to open (library-core.mjs LIBRARY_FORMATS). */
const LIBRARY_FORMATS = ["pdf", "epub", "fb2", "docx", "doc", "odt", "rtf", "pptx", "xlsx", "csv", "tsv", "html", "md", "txt", "image"];
const ID_FIELDS = ["id", "title", "author", "format", "size", "hash", "addedAt", "lastOpenedAt", "progress", "place", "finishedAt", "favoriteAt", "toReadAt", "deletedAt", "collectionIds", "pageCount", "text", "textRead", "thumb", "blob"];
const ID_SAFE = /^[\w-]{1,80}$/;

function openLibrary() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("This browser cannot keep a library."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(LIBRARY_DB_NAME, LIBRARY_DB_VERSION);
    request.onupgradeneeded = () => {
      for (const store of LIBRARY_STORES) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("This browser did not open the library's storage."));
  });
}

/** A stable document id, so saving the same case twice keeps its notes and place. */
export function libraryDocumentId(prefix, key) {
  const slug = String(key || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  const id = `${prefix}-${slug || "untitled"}`.slice(0, 80);
  return ID_SAFE.test(id) ? id : `${prefix}-untitled`;
}

/** Where the reader opens a saved document, with or without the site root. */
export function libraryReaderUrl(id, base = "/library") {
  const root = String(base || "/library").replace(/\?.*$/, "");
  return `${root}?view=reader&doc=${encodeURIComponent(id)}`;
}

const clean = (value, limit) => String(value ?? "").trim().slice(0, limit);
const bytesOf = (text) => new TextEncoder().encode(text).length;

/**
 * Puts a document in the library, or updates the copy already there.
 * The student's own reading state (place, progress, star, folder, highlights and
 * notes) is kept when the same id is saved again; only the words are replaced.
 */
export async function saveLibraryDocument(input = {}) {
  const { id, title, author, format, text, blob, pageCount, savedFrom, sourceUrl } = input;
  if (!ID_SAFE.test(String(id || ""))) throw new Error("A saved document needs a library id.");
  const formatName = LIBRARY_FORMATS.includes(format) ? format : "txt";
  const body = typeof text === "string" ? text : "";
  if (!body.trim() && !blob) throw new Error("There is nothing to save in the library.");
  const database = await openLibrary();
  try {
    const stored = await new Promise((resolve, reject) => {
      const transaction = database.transaction(["documents"], "readwrite");
      const store = transaction.objectStore("documents");
      const request = store.get(id);
      let next = null;
      request.onsuccess = () => {
        const existing = request.result || null;
        const now = Date.now();
        // Text that was already read out of this same file (a PDF edition, for
        // instance) is kept when it is saved again without new words.
        const words = body.trim() || (blob && existing?.text ? existing.text : "");
        next = {
          // The fields library-store.mjs writes, and nothing the shelf cannot read.
          ...(existing ? Object.fromEntries(ID_FIELDS.filter((field) => existing[field] !== undefined).map((field) => [field, existing[field]])) : {}),
          id,
          title: clean(title, 300) || "Untitled",
          author: clean(author, 200),
          format: formatName,
          size: blob?.size || bytesOf(words),
          hash: `saved-${id}`,
          addedAt: existing?.addedAt || now,
          lastOpenedAt: existing?.lastOpenedAt ?? null,
          progress: existing?.progress || 0,
          place: existing?.place ?? null,
          finishedAt: existing?.finishedAt ?? null,
          favoriteAt: existing?.favoriteAt || now, // saved on purpose, so it is a starred material
          toReadAt: existing?.toReadAt ?? now,
          deletedAt: null, // saving it again brings it back from Recently Deleted
          collectionIds: Array.isArray(existing?.collectionIds) ? existing.collectionIds : [],
          pageCount: Number.isFinite(Number(pageCount)) ? Number(pageCount) : existing?.pageCount || 0,
          text: words,
          textRead: Boolean(words.trim()),
          thumb: blob ? existing?.thumb ?? null : "",
          blob: blob || existing?.blob || null,
          // Everything below is information about where it came from. The shelf
          // ignores it; the reader and a backup keep it.
          savedFrom: clean(savedFrom, 40) || "fire-counsel",
          sourceUrl: clean(sourceUrl, 500),
          savedAt: now,
        };
        store.put(next);
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(next);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("The browser stopped saving."));
    });
    return stored;
  } finally {
    database.close();
  }
}

/** Reads one saved document, or null when it is not in this browser. */
export async function readLibraryDocument(id) {
  const database = await openLibrary();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(["documents"], "readonly");
      const request = transaction.objectStore("documents").get(id);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

/**
 * Takes a saved document out of the shelf. It is moved to Recently Deleted
 * rather than destroyed, so a student who unsaves by mistake can restore it, and
 * everything written in it stays.
 */
export async function removeLibraryDocument(id) {
  if (!ID_SAFE.test(String(id || ""))) return false;
  const database = await openLibrary();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(["documents"], "readwrite");
      const store = transaction.objectStore("documents");
      const request = store.get(id);
      let changed = false;
      request.onsuccess = () => {
        const existing = request.result;
        if (!existing) return;
        changed = true;
        store.put({ ...existing, deletedAt: Date.now() });
      };
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => resolve(changed);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error("The browser stopped saving."));
    });
  } finally {
    database.close();
  }
}

/** True when the document is in the shelf and was not deleted. */
export async function libraryDocumentExists(id) {
  try {
    const document = await readLibraryDocument(id);
    return Boolean(document && !document.deletedAt);
  } catch {
    return false;
  }
}

/** The document text the reader shows for a saved case: real headings, real paragraphs. */
export function markdownSections(sections) {
  return sections
    .map(({ heading, body }) => {
      const items = (Array.isArray(body) ? body : String(body || "").split("\n"))
        .map((item) => String(item || "").trim())
        .filter(Boolean);
      if (!items.length) return "";
      const text = Array.isArray(body) ? items.map((item) => `- ${item}`).join("\n") : items.join("\n\n");
      return heading ? `## ${String(heading).trim()}\n\n${text}` : text;
    })
    .filter(Boolean)
    .join("\n\n");
}
