// The Library is one shelf in this browser. These checks hold the pieces
// together: the page that owns the storage, the bridge every other page saves
// through, the student workspace tab that shows the shelf, and the offline shell.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  LIBRARY_DB_NAME,
  LIBRARY_DB_VERSION,
  LIBRARY_STORES,
  libraryDocumentId,
  libraryReaderUrl,
  markdownSections,
} from "../../library-bridge.mjs";
import { caseLibraryText, savedCaseLibraryId } from "../../case-portal/src/lib/librarySync.ts";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

test("the bridge writes into the same store the library page owns", () => {
  const store = read("library-store.mjs");
  const dbName = store.match(/const DB_NAME = "([^"]+)"/)?.[1];
  const version = Number(store.match(/const DB_VERSION = (\d+)/)?.[1]);
  const stores = store.match(/const STORES = \[([^\]]+)\]/)?.[1].split(",").map((name) => name.trim().replace(/"/g, ""));
  assert.equal(LIBRARY_DB_NAME, dbName, "one database name");
  assert.equal(LIBRARY_DB_VERSION, version, "one database version");
  assert.deepEqual(LIBRARY_STORES, stores, "one set of object stores");
  assert.match(read("library-bridge.mjs"), /keyPath: "id"/, "documents keep the id key library-store.mjs reads");
});

test("a saved document gets a stable id the shelf accepts, and its own reader address", () => {
  assert.equal(libraryDocumentId("case", "Carlill v Carbolic Smoke Ball Co"), "case-carlill-v-carbolic-smoke-ball-co");
  assert.equal(libraryDocumentId("case", "Carlill v Carbolic Smoke Ball Co"), savedCaseLibraryId({ title: "Carlill v Carbolic Smoke Ball Co" }));
  assert.equal(libraryDocumentId("publication", ""), "publication-untitled");
  // library-core.mjs only accepts record ids of this shape.
  assert.match(libraryDocumentId("case", "Àdà Ǹkịta & Ors."), /^[\w-]{1,80}$/);
  assert.equal(libraryReaderUrl("case-carlill"), "/library?view=reader&doc=case-carlill");
});

test("a case becomes a readable judgment, not a list of fields", () => {
  const legalCase = {
    id: "carlill", title: "Carlill v Carbolic Smoke Ball Co", shortTitle: "Carlill", citation: "[1893] 1 QB 256",
    court: "Court of Appeal", courtHandle: "@fire_counsel", courtCode: "CA", year: 1893, subject: "Contract",
    jurisdiction: "England", judges: "Lindley LJ", image: "", imageAlt: "", headlinePrinciple: "A unilateral offer can be accepted by conduct",
    summaryHook: "The smoke ball case", facts: ["The company advertised a reward."], issues: ["Was there an offer to the world?"],
    held: ["Yes."], ratio: "An offer to the world becomes a contract with whoever performs.", statutes: ["Sale of Goods Act"],
    examKeywords: ["offer", "consideration"], views: 0, likes: 0, saves: 0, shares: 0, obiterDicta: "Addresses may differ.",
    fullText: "CARLILL v CARBOLIC SMOKE BALL COMPANY.", trendingLabel: "Landmark", accentColor: "#FF8A00",
    application: { examFocus: "Offer and acceptance", realLife: [{ title: "Reward", description: "A poster promising money" }], examSteps: ["State the offer"], distinguishWith: "An invitation to treat is not an offer" },
    comments: [],
  };
  const text = caseLibraryText(legalCase);
  assert.match(text, /^# Carlill v Carbolic Smoke Ball Co/);
  assert.match(text, /\*\*\[1893\] 1 QB 256\*\*/);
  assert.match(text, /## Facts\n\n- The company advertised a reward\./);
  assert.match(text, /## Ratio decidendi\n\nAn offer to the world becomes a contract with whoever performs\./);
  assert.match(text, /## Judgment\n\nCARLILL v CARBOLIC SMOKE BALL COMPANY\./);
  assert.match(text, /## Exam keywords\n\n- offer\n- consideration/);
  assert.equal(markdownSections([{ heading: "Facts", body: [] }]), "", "empty sections are not printed");
});

test("saving a case also puts it in the library, and un-saving takes it out", () => {
  const app = read("case-portal/src/App.tsx");
  assert.match(app, /import \{ removeCaseFromLibrary, saveCaseToLibrary \} from '\.\/lib\/librarySync'/);
  const toggle = app.slice(app.indexOf("const handleToggleSave"), app.indexOf("const handleToggleLike"));
  assert.match(toggle, /void saveCaseToLibrary\(legalCase\)/, "saving writes the case into the library");
  assert.match(toggle, /void removeCaseFromLibrary\(legalCase\)/, "un-saving removes it again");
  assert.match(toggle, /Saved to your study list and Library/);
  assert.match(read("case-portal/src/lib/librarySync.ts"), /saveLibraryDocument\(\{/, "the case is stored through the shared bridge");
});

test("saving a publication puts it in the library, text or PDF", () => {
  const reader = read("publications-app/src/components/ArticleReaderView.tsx");
  assert.match(reader, /savePublicationToLibrary/, "the reader saves the publication");
  assert.match(reader, /Save to Library/);
  assert.match(reader, /Read &amp; listen offline/, "a saved publication links to the library reader");
  const sync = read("publications-app/src/lib/librarySync.ts");
  assert.match(sync, /format: 'md'/, "a written article is stored as text");
  assert.match(sync, /format: 'pdf'/, "a PDF edition is stored as the file itself");
  assert.match(sync, /publicationLibraryId/);
});

test("the student workspace Library tab is the Fire Counsel Library itself", () => {
  const page = read("student-workspace/src/components/LibraryPage.tsx");
  assert.match(page, /embed', '1'/, "the real library page is embedded");
  assert.match(page, /src=\{source\}/);
  assert.match(page, /iframe/);
  assert.match(page, /Saved on this device\. Cases and books you save open here with no connection\./);
  assert.match(page, /fullLibraryUrl/, "the whole page is still one tap away");
  const app = read("student-workspace/src/App.tsx");
  assert.match(app, /activeTab === 'library' && <LibraryPage initialSearch=\{librarySearchFilter\} \/>/);
  // The old workspace library is gone: no second materials list, no upload form.
  assert.doesNotMatch(app, /Upload Study Material/);
  assert.doesNotMatch(app, /<LibraryPage\s+subjects=/, "the library tab takes no materials list any more");
  const oldPage = read("student-workspace/src/components/LibraryPage.tsx");
  for (const retired of ["My Learning & Legal Library", "Upload Study Material", "All Materials", "shareTargetType"]) {
    assert.ok(!oldPage.includes(retired), `${retired} is retired with the old workspace library`);
  }
  // The workspace hands its search words to the library's own search.
  assert.match(read("library.mjs"), /address\.get\("q"\)/, "the library reads the query");
});

test("the embedded library keeps the shelf and drops its own drawer", () => {
  const css = read("library.css");
  assert.match(css, /\.lib-body\.is-embed \.lib-drawer \{ display: none !important; \}/);
  assert.match(css, /\.lib-body\.is-embed #lib-menu-btn/);
  const start = read("library.mjs");
  assert.match(start, /classList\.toggle\("is-embed", embedded\)/);
  assert.match(start, /if \(!embedded\) connectDrawer\(\)/);
  assert.match(start, /EMBED_KEY/, "the choice survives a reader round trip inside the frame");
});

test("the library, and the workspace that opens it, work with no connection", () => {
  const worker = read("sw.js");
  assert.match(worker, /\.\/library/, "the library page is in the offline shell");
  assert.match(worker, /WORKSPACE_PATH/);
  assert.match(worker, /student-workspace/, "the workspace shell is kept for offline use");
  assert.match(worker, /workspaceResponse/);
  assert.ok(worker.includes("fire-counsel-shell-v83"), "a new shell version replaces the old one");
});
