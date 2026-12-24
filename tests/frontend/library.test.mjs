import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  chunkText, epubChapterPaths, estimateProgress, exportLibraryPayload, extractiveAnswer,
  filterDocuments, formatFromName, makeCloze, makeFlashcardsFromText, orpIndex, paragraphsFromText,
  planLibraryRestore, readingStatus, readingTimeMinutes, renderMarkdown, sha256Hex, splitAtOrp, splitSentences,
} from "../../library-core.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("library core: formats, reading status and progress", () => {
  assert.equal(formatFromName("Case.pdf"), "pdf");
  assert.equal(formatFromName("Notes.MD"), "md");
  assert.equal(formatFromName("image.png"), "unknown");
  assert.equal(readingStatus(0, null), "unread");
  assert.equal(readingStatus(0.4, Date.now()), "reading");
  assert.equal(readingStatus(0.97, Date.now()), "finished");
  assert.equal(estimateProgress(50, 200, 100), 0.5);
  assert.equal(estimateProgress(0, 100, 100), 0);
  assert.equal(readingTimeMinutes("word ".repeat(400)), 2);
});

test("library core: filtering, trash, collections and sorting", () => {
  const docs = [
    { id: "a", title: "Alpha", format: "pdf", addedAt: 3, progress: 0, lastOpenedAt: null, deletedAt: null, collectionIds: ["c1"], size: 10 },
    { id: "b", title: "Beta", format: "txt", addedAt: 2, progress: 0.5, lastOpenedAt: 5, deletedAt: null, collectionIds: [], size: 20 },
    { id: "c", title: "Gamma", format: "pdf", addedAt: 1, progress: 1, lastOpenedAt: 4, deletedAt: null, collectionIds: ["c1"], size: 5 },
    { id: "d", title: "Delta", format: "md", addedAt: 4, progress: 0, lastOpenedAt: null, deletedAt: 9, collectionIds: [], size: 1 },
  ];
  assert.deepEqual(filterDocuments(docs, { status: "active" }).map((d) => d.id), ["a", "b", "c"]);
  assert.deepEqual(filterDocuments(docs, { status: "trash" }).map((d) => d.id), ["d"]);
  assert.deepEqual(filterDocuments(docs, { status: "reading" }).map((d) => d.id), ["b"]);
  assert.deepEqual(filterDocuments(docs, { format: "pdf", sort: "title" }).map((d) => d.id), ["a", "c"]);
  assert.deepEqual(filterDocuments(docs, { collection: "c1" }).map((d) => d.id), ["a", "c"]);
});

test("library core: ORP, sentences and grounded Ask AI", () => {
  assert.equal(orpIndex("a"), 0);
  assert.equal(orpIndex("reader"), 2);
  assert.deepEqual(splitAtOrp("reader"), { before: "re", pivot: "a", after: "der" });
  const text = "The court held that a contract requires consideration. A defendant may challenge jurisdiction. The judgment sets out the ratio of the decision in full detail.";
  assert.equal(splitSentences(text).length, 3);
  const { answer, citations, found } = extractiveAnswer(text, "what does a contract require");
  assert.equal(found, true);
  assert.match(answer, /consideration/);
  assert.equal(citations[0].n, 1);
  assert.equal(extractiveAnswer(text, "quantum physics telescope").found, false);
  assert.ok(chunkText(text, 40).length > 1);
});

test("library core: flashcards, markdown safety and paragraph splitting", () => {
  const cards = makeFlashcardsFromText("A contract requires offer and acceptance from both parties involved. The court examined the evidence presented at trial.", 5);
  assert.ok(cards.length >= 1);
  assert.match(cards[0].front, /____/);
  const html = renderMarkdown("# Heading\n\nText with **bold** and <script>alert(1)</script>");
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.doesNotMatch(html, /<script>/);
  assert.deepEqual(paragraphsFromText("First page\fSecond page", "pdf"), ["First page", "Second page"]);
});

test("library core: every flashcard hides a word, whichever one is picked", (t) => {
  const sentence = "It is at the court of law that evidence is examined.";
  const words = sentence.split(" ").length;
  for (let step = 0; step < words; step += 1) {
    t.mock.method(Math, "random", () => step / words);
    assert.equal(makeCloze(sentence).split(" ").filter((word) => word === "____").length, 1, `pick ${step}`);
  }
  assert.equal(makeCloze("It is so."), null);
});

test("library core: SHA-256 duplicate fingerprint", async () => {
  const digest = await sha256Hex(new TextEncoder().encode("fire counsel"));
  assert.equal(digest.length, 64);
  assert.equal(digest, await sha256Hex(new TextEncoder().encode("fire counsel")));
  assert.notEqual(digest, await sha256Hex(new TextEncoder().encode("fire counsel!")));
});

test("library is allowlisted, linked from nav data and every footer", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["library.html", "library.css", "library.mjs", "library-core.mjs"]) {
    assert.ok(manifest.files.includes(file), `${file} is in public-files.json`);
  }
  assert.equal(manifest.redirects["/library"], "/library.html");
  assert.equal(manifest.redirects["/reader"], "/library.html?view=reader");

  const data = JSON.parse(read("data/site-content.json"));
  assert.equal(data.navigation.find((item) => item.label === "Library").href, "./library.html");
  const explore = data.footer.columns.find((column) => column.title === "Explore");
  assert.ok(explore.items.some((item) => item.label === "Library" && item.href === "./library.html"));

  const site = read("site.js");
  assert.match(site, /function ensureLibraryLink/);
  assert.match(site, /ensureLibraryLink\(ensurePublicationsLink\(homepageLinks\(data\.navigation\)\)\)/);

  for (const page of ["index.html", "study.html", "ai.html", "examiner.html", "exam-results.html", "sas.html", "auth.html", "student.html", "admin.html"]) {
    assert.match(read(page), /href="\.?\/?library\.html"/, `${page} links to the Library`);
  }
  assert.match(read("index.html"), /<a href="\.\/library\.html">Library<\/a>/);
});

test("library page is the reader.to destination and has no Admin link", () => {
  const page = read("library.html");
  assert.match(page, /view=reader/);
  assert.match(page, /reader\.to/);
  assert.match(page, /src="\.\/library\.mjs"/);
  assert.match(page, /library\.css/);
  assert.doesNotMatch(page, /admin\.html/);
  assert.match(page, /fire-counsel-flame\.png/);
  const app = read("library.mjs");
  assert.match(app, /indexedDB/);
  assert.match(app, /view=reader&doc=/);
  assert.match(app, /SHA-256|sha256Hex/);
});

test("library core: EPUB chapters follow the spine through the manifest", () => {
  const opf = `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf"><manifest>
    <item id="nav" href="nav.xhtml" properties="nav"/>
    <item href="text/chapter%202.xhtml" id="two"/><item id='one' href='text/one.xhtml#top'/><item id="up" href="../shared/end.xhtml"/>
  </manifest><spine toc="ncx"><itemref idref="one"/><itemref linear="no" idref="two"/><itemref idref="missing"/><itemref idref="up"/></spine></package>`;
  assert.deepEqual(epubChapterPaths(opf, "OEBPS/content.opf"), ["OEBPS/text/one.xhtml", "OEBPS/text/chapter 2.xhtml", "shared/end.xhtml"]);
  assert.deepEqual(epubChapterPaths('<opf:manifest><opf:item id="a" href="a.xhtml"/></opf:manifest><opf:spine><opf:itemref idref="a"/></opf:spine>', "content.opf"), ["a.xhtml"]);
  assert.deepEqual(epubChapterPaths("", "content.opf"), []);
});

test("library core: a restored backup adds to the library and never removes a file", () => {
  const blob = { size: 10 };
  const local = {
    documents: [
      { id: "same", title: "Kept title", format: "pdf", hash: "h1", text: "local text", blob, progress: 0.2, lastOpenedAt: 50, deletedAt: null, collectionIds: ["c1"] },
      { id: "new-id", title: "Imported again", format: "pdf", hash: "h2", text: "", blob, progress: 0, lastOpenedAt: null, deletedAt: 5, collectionIds: [] },
    ],
    collections: [{ id: "c1", name: "Contract" }], notes: [{ id: "n1", docId: "same", text: "edited here" }], bookmarks: [], highlights: [], flashcards: [],
  };
  const backup = exportLibraryPayload({
    documents: [
      { id: "same", title: "Old title", format: "pdf", hash: "h1", text: "backup text", progress: 0.6, lastOpenedAt: 20, deletedAt: null, collectionIds: ["c2"] },
      { id: "old-id", title: "Re-imported", format: "pdf", hash: "h2", text: "saved text", progress: 0.4, lastOpenedAt: 20, deletedAt: null, collectionIds: [] },
      { id: "gone", title: "Deleted since", format: "txt", hash: "h3", text: "full text", progress: 0.5, lastOpenedAt: 20, deletedAt: null, collectionIds: [] },
      { id: "no-text", title: "Scan", format: "pdf", hash: "h4", text: "", progress: 0, lastOpenedAt: null, deletedAt: null, collectionIds: [] },
    ],
    collections: [{ id: "c1", name: "Contract" }, { id: "c2", name: "Torts" }],
    notes: [{ id: "n1", docId: "same", text: "older" }, { id: "n2", docId: "old-id", text: "follows its document" }, { id: "n3", docId: "no-text", text: "nowhere to go" }],
    bookmarks: [{ id: "b1", docId: "gone", label: "Position 50%" }],
    highlights: [{ id: "h1", docId: "same", quote: "local" }],
    flashcards: [{ id: "f1", docId: "gone", front: "Q", back: "A", again: 1 }],
  });
  const plan = planLibraryRestore(JSON.parse(JSON.stringify(backup)), local);
  const [same, reimported, gone] = plan.documents;
  assert.equal(plan.documents.length, 3);
  assert.equal(same.blob, blob, "the stored original file is kept");
  assert.deepEqual([same.title, same.text, same.progress, same.lastOpenedAt, same.collectionIds], ["Kept title", "local text", 0.6, 50, ["c1", "c2"]]);
  assert.deepEqual([reimported.id, reimported.blob, reimported.text, reimported.deletedAt], ["new-id", blob, "saved text", null]);
  assert.deepEqual([gone.id, gone.text, gone.progress, gone.blob], ["gone", "full text", 0.5, null]);
  assert.deepEqual(plan.collections.map((item) => item.id), ["c2"]);
  assert.deepEqual(plan.notes, [{ id: "n2", docId: "new-id", text: "follows its document" }], "a note edited here is not overwritten");
  assert.deepEqual([plan.bookmarks[0].docId, plan.highlights[0].docId, plan.flashcards[0].again], ["gone", "same", 1]);
  assert.equal(plan.skipped, 1);
});

test("library core: a hostile or foreign backup cannot inject markup through ids", () => {
  assert.throws(() => planLibraryRestore({ app: "something-else" }), /not a Fire Counsel Library backup/i);
  assert.throws(() => planLibraryRestore(null), /backup/i);
  const plan = planLibraryRestore({
    app: "fire-counsel-library",
    documents: [{ id: '"><img src=x onerror=alert(1)>', text: "x" }, null, 7, { id: "ok", text: "body", format: "<b>", progress: 9, collectionIds: ['"><b>'] }],
    collections: [{ id: '"><b>', name: "Bad" }], notes: "nope",
  }, {});
  assert.deepEqual(plan.documents.map(({ id, format, progress, collectionIds }) => ({ id, format, progress, collectionIds })), [{ id: "ok", format: "txt", progress: 1, collectionIds: [] }]);
  assert.deepEqual([plan.collections, plan.notes], [[], []]);
});

test("Cloudflare Pages build assembles a standalone library folder", async () => {
  const { execFileSync } = await import("node:child_process");
  execFileSync(process.execPath, ["tools/build-library-pages.mjs", "dist-library-test"], { stdio: "pipe" });
  try {
    assert.match(read("dist-library-test/_redirects"), /\/reader\/\*.*view=reader&doc=:splat/);
    assert.match(read("dist-library-test/library.html"), /Fire Counsel Library/);
  } finally {
    const { rmSync } = await import("node:fs");
    rmSync(new URL("../../dist-library-test", import.meta.url), { recursive: true, force: true });
  }
});
