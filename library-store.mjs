// Fire Counsel Library — documents and notes in this browser (IndexedDB).
// Nothing here is sent to a server.
const DB_NAME = "fire-counsel-library";
const DB_VERSION = 1;
const STORES = ["documents", "collections", "notes", "bookmarks", "highlights", "flashcards", "settings"];
const LISTS = STORES.slice(0, 6);
/** Sentences the Kokoro voices have already spoken (library-voice.mjs). */
export const SPEECH_CACHE = "fire-counsel-speech-v1";
const ATTACHED = ["notes", "bookmarks", "highlights", "flashcards"];

/** What this page knows about the library; refreshed by loadLibrary(). */
export const library = { documents: [], collections: [], notes: [], bookmarks: [], highlights: [], flashcards: [] };

let opening = null;
function openDb() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const store of STORES) {
        if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = null; }; // let another tab upgrade it
      db.onclose = () => { opening = null; };
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
  opening.catch(() => { opening = null; });
  return opening;
}

const settled = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
/** Runs `work` in one transaction: either all of it is stored, or none. */
async function transaction(names, mode, work) {
  const tx = (await openDb()).transaction(names, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("The browser stopped saving"));
  });
  const [result] = await Promise.all([work(Object.fromEntries(names.map((name) => [name, tx.objectStore(name)]))), done]);
  return result;
}

export async function loadLibrary() {
  const lists = await transaction(LISTS, "readonly", (stores) => Promise.all(LISTS.map((name) => settled(stores[name].getAll()))));
  LISTS.forEach((name, index) => { library[name] = lists[index]; });
  library.collections.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  return library;
}

export const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
export const findDocument = (id) => library.documents.find((doc) => doc.id === id);

/** Adds or replaces a record, here and in the browser. */
export async function save(storeName, record) {
  await transaction([storeName], "readwrite", (stores) => settled(stores[storeName].put(record)));
  const list = library[storeName];
  const index = list.findIndex((item) => item.id === record.id);
  if (index === -1) list.push(record); else list[index] = record;
  return record;
}
export async function remove(storeName, id) {
  await transaction([storeName], "readwrite", (stores) => settled(stores[storeName].delete(id)));
  library[storeName] = library[storeName].filter((item) => item.id !== id);
}

/**
 * Changes the stored record, not our copy: another tab may have renamed,
 * trashed or deleted the document since this page read it.
 * `change` is an object, or a function of the stored record that returns one.
 */
export async function updateDocument(id, change) {
  const stored = await transaction(["documents"], "readwrite", async ({ documents }) => {
    const record = await settled(documents.get(id));
    const changes = record && (typeof change === "function" ? change(record) : change);
    if (!changes) return record;
    const next = { ...record, ...changes };
    await settled(documents.put(next));
    return next;
  });
  const local = findDocument(id);
  if (stored && local) Object.assign(local, stored);
  return stored;
}

/** Deletes a document with everything attached to it. */
export async function purgeDocument(id) {
  await transaction(["documents", ...ATTACHED], "readwrite", (stores) => Promise.all([
    settled(stores.documents.delete(id)),
    ...ATTACHED.flatMap((name) => library[name].filter((item) => item.docId === id).map((item) => settled(stores[name].delete(item.id)))),
  ]));
  library.documents = library.documents.filter((doc) => doc.id !== id);
  for (const name of ATTACHED) library[name] = library[name].filter((item) => item.docId !== id);
  // Speech is not kept by document, so all of it goes; what is needed is made again.
  await globalThis.caches?.delete(SPEECH_CACHE).catch(() => {});
}
export async function deleteCollection(id) {
  await transaction(["collections", "documents"], "readwrite", (stores) => Promise.all([
    settled(stores.collections.delete(id)),
    ...library.documents.filter((doc) => doc.collectionIds?.includes(id))
      .map((doc) => settled(stores.documents.put({ ...doc, collectionIds: doc.collectionIds.filter((item) => item !== id) }))),
  ]));
  await loadLibrary();
}
/** Stores the plan made by planLibraryRestore(). */
export async function restore(plan) {
  await transaction(LISTS, "readwrite", (stores) => Promise.all(LISTS.flatMap((name) => plan[name].map((record) => settled(stores[name].put(record))))));
  await loadLibrary();
}

// Small preferences (theme, letter size, voice).
export function getSetting(key, fallback) {
  try { return JSON.parse(localStorage.getItem(`fc-library:${key}`)) ?? fallback; } catch { return fallback; }
}
export function setSetting(key, value) {
  try { localStorage.setItem(`fc-library:${key}`, JSON.stringify(value)); } catch { /* private mode */ }
}
