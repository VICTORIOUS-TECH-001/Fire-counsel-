// Fire Counsel Library, starts the page: the shelf, or the reader for
// library.html?view=reader&doc=<id>. Everything is stored in this browser's
// IndexedDB (library-store.mjs); no document is uploaded.
import { sha256Hex } from "./library-core.mjs";
import { $, closeTopSheet, drawIcons, toast } from "./library-dom.mjs";
import { getSetting, library, loadLibrary, save, setSetting, uid } from "./library-store.mjs";
import { importBackup, openSettings, readerUrl, shelf } from "./library-shelf.mjs";

const SAMPLES = [
  {
    title: "Welcome to the Fire Counsel Library", format: "md",
    text: "# Welcome to the Fire Counsel Library\n\nThis is your legal reading room. Everything you add stays in this browser. Nothing is uploaded.\n\n## Add a document\n\nTap the orange button. The Library opens PDF, Word, PowerPoint, Excel, EPUB, web pages and text. It also reads the words in photos and scanned pages, so you can take a picture of a textbook page and listen to it.\n\n## Read it your way\n\n- **Text** shows the words at a comfortable size. **Page** shows the document as it was printed.\n- **Listen** reads aloud with a Kokoro voice, made on your own device.\n- **Speed** shows a few words at a time in the same place.\n- **Display** changes the colours, the letters and the brightness.\n\n## Work with the text\n\nHold your finger on a word to highlight it, underline it, write a note, look it up, make a flashcard or ask Fire Counsel Ai about it. Your place, notes and highlights are saved as you read.",
  },
  {
    title: "How to read a case: a study guide", format: "txt",
    text: "HOW TO READ A CASE\n\nStart with the facts. Note who the parties are and what actually happened, in order.\n\nFind the issue. A case turns on a question of law, not on the story alone. Write the issue in one sentence before reading the judgment.\n\nRead for the ratio, not every paragraph. The reasoning that decides the case is the ratio decidendi. Everything else is context or obiter dicta.\n\nTake care with the headnote. Headnotes are written by editors, not by the court. Check them against the judgment itself.\n\nTest the principle. Ask what would change if one fact were different. That is how you learn to apply a case rather than memorise it.\n\nRecord authorities. Keep a note of the statutes and earlier cases the court relied on, so you can trace the line of authority yourself.",
  },
];
async function addSamples() {
  if (getSetting("seeded", false)) return;
  setSetting("seeded", true);
  if (library.documents.length) return;
  const now = Date.now();
  for (const [index, { title, format, text }] of SAMPLES.entries()) {
    const bytes = new TextEncoder().encode(text);
    await save("documents", {
      id: uid(), title, author: "Fire Counsel", format, size: bytes.length, hash: await sha256Hex(bytes), addedAt: now - index, lastOpenedAt: null, progress: 0,
      place: null, finishedAt: null, favoriteAt: null, toReadAt: null, deletedAt: null, collectionIds: [], pageCount: 0, text, textRead: true, thumb: null, blob: null, sample: true,
    });
  }
}

// --- Drawer --------------------------------------------------------------------------------

const drawer = $("#lib-menu");
const wide = matchMedia("(min-width: 1000px)"); // the drawer is always open beside the shelf
function setDrawer(open) {
  drawer.classList.toggle("is-open", open);
  $("#drawer-shade").hidden = !open;
  $("#lib-menu-btn").setAttribute("aria-expanded", String(open));
  drawer.inert = !open && !wide.matches;
  if (!open) return;
  $(".lib-toast")?.remove(); // it would cover the lower links
  $("a, button", drawer).focus({ preventScroll: true });
}
function connectDrawer() {
  $("#lib-menu-btn").addEventListener("click", () => setDrawer(true));
  $("#drawer-shade").addEventListener("click", () => { setDrawer(false); $("#lib-menu-btn").focus(); });
  wide.addEventListener("change", () => setDrawer(false));
  drawer.addEventListener("click", (event) => {
    const button = event.target.closest("[data-section], #open-settings");
    if (!button) return;
    event.preventDefault();
    setDrawer(false);
    if (button.dataset.section) shelf.show({ section: button.dataset.section }); else openSettings();
  });
  addEventListener("keydown", (event) => { if (event.key === "Escape" && drawer.classList.contains("is-open") && !closeTopSheet()) { setDrawer(false); $("#lib-menu-btn").focus(); } });
  setDrawer(false);
}

// --- Start ------------------------------------------------------------------------------------

// The library is shown in two places: its own page, and inside the student
// workspace, which has a navigation bar of its own. ?embed=1 keeps the shelf and
// drops the drawer, and the choice is remembered so reading a document and coming
// back does not bring the drawer in again.
const EMBED_KEY = "fc-library:embed";
function embeddedHere(address) {
  if (address.has("embed")) {
    try { sessionStorage.setItem(EMBED_KEY, "1"); } catch { /* private mode */ }
    return true;
  }
  try { return sessionStorage.getItem(EMBED_KEY) === "1"; } catch { return false; }
}

async function start() {
  const address = new URLSearchParams(location.search);
  const embedded = embeddedHere(address);
  document.body.classList.toggle("is-embed", embedded);
  const isReader = address.get("view") === "reader";
  $("#library-view").hidden = isReader;
  $("#reader-view").hidden = !isReader;
  document.body.classList.toggle("is-reader", isReader);
  drawIcons();
  try {
    await loadLibrary();
    await addSamples();
  } catch (error) {
    console.error(error);
    toast("This browser did not open the library's storage. A private window may not allow it.", { time: 9000 });
  }
  if (isReader) {
    const { openReader } = await import("./library-reader.mjs");
    const id = address.get("doc");
    const last = id ? null : library.documents.filter((doc) => doc.lastOpenedAt && !doc.deletedAt).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0];
    if (last) history.replaceState(null, "", readerUrl(last.id));
    const listen = address.has("listen");
    if (listen) history.replaceState(null, "", readerUrl(id)); // a reload should not start to speak
    await openReader(id || last?.id, { listen });
  } else {
    if (!embedded) connectDrawer();
    $("#backup-input").addEventListener("change", ({ target }) => { const [file] = target.files; target.value = ""; if (file) importBackup(file); });
    shelf.start(address.get("section"));
    // The workspace search box hands its words over, so a student who searched
    // there lands on the same results here.
    const query = (address.get("q") || "").trim();
    if (query) {
      $("#search-bar").hidden = false;
      $("#search-input").value = query;
      shelf.query = query;
      shelf.render();
    }
  }
  document.body.dataset.ready = "true";
  // Documents saved here open without a connection. Static copies have no sw.js.
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
}
start();
