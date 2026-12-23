import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  chunkText, estimateProgress, extractiveAnswer, filterDocuments, formatFromName,
  makeFlashcardsFromText, orpIndex, paragraphsFromText, readingStatus,
  readingTimeMinutes, renderMarkdown, sha256Hex, splitAtOrp, splitSentences,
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
