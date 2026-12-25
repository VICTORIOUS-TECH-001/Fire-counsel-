// The public Case Portal: the static page, its manifest entries, the one
// stylesheet shared with the server-rendered pages, and the promise that a
// visitor can read a case without any sign-in code loading.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const manifest = JSON.parse(read("public-files.json"));
const SITE = "https://fire-counsel-2.onrender.com";

test("the portal page is in the public allowlist and /cases resolves to it", () => {
  for (const file of ["cases.html", "cases.css", "cases.mjs", "data/case-samples.json"]) {
    assert.ok(manifest.files.includes(file), `${file} is served publicly`);
  }
  assert.ok(manifest.files.includes("admin-cases.mjs"), "the admin module is served to the studio");
  assert.equal(manifest.redirects["/cases"], "/cases.html");
  assert.equal(manifest.redirects["/cases/"], "/cases.html");
});

test("cases.html is a public, indexable page with its own metadata", () => {
  const html = read("cases.html");
  assert.match(html, /<title>Case Portal — Nigerian and Commonwealth case law \| Fire Counsel Ai<\/title>/);
  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/cases">`), "canonical points at /cases");
  assert.ok(html.includes('<meta name="robots" content="index, follow, max-image-preview:large">'), "explicitly indexable");
  assert.ok(html.includes(`<meta property="og:image" content="${SITE}/assets/images/pexels-law-judge.jpg">`), "social image on the primary host");
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /Free to read · No sign-in/);
  assert.match(html, /<link rel="stylesheet" href="\.\/cases\.css">/);
});

test("the portal never loads the sign-in client: reading a case needs no account", () => {
  const html = read("cases.html");
  const script = read("cases.mjs");
  assert.doesNotMatch(html, /firebase\/auth-client|firebase\/client|auth-gate/i);
  assert.doesNotMatch(script, /auth-client|getIdToken|Authorization/);
  assert.match(script, /\/api\/v1\/public\/cases/);
});

test("the portal keeps its search form working and its headings in order", () => {
  const html = read("cases.html");
  assert.match(html, /<form class="case-search" id="case-search" method="get"/);
  assert.match(html, /<h1>Case <span>Search<\/span><\/h1>/);
  assert.match(html, /<h2 id="case-results-title">Search Results<\/h2>/);
  for (const tab of ["Search Cases", "Search by Citation", "Search by Topic", "Advanced Search"]) {
    assert.ok(html.includes(tab), `the ${tab} tab is present`);
  }
});

test("sitemap and llms.txt announce the case portal", () => {
  assert.ok(read("sitemap.xml").includes(`<loc>${SITE}/cases</loc>`));
  assert.ok(read("llms.txt").includes(`${SITE}/cases`));
  assert.match(read("llms.txt"), /Case Portal/);
});

test("the homepage and features page link to the public case portal", () => {
  assert.ok(read("index.html").includes('href="./cases"'));
  assert.ok(read("features.html").includes('href="./cases"'));
  assert.ok(read("ai.html").includes('href="./cases"'));
});

test("every page the studio shows for cases has an accessible form", () => {
  const admin = read("admin.html");
  assert.ok(admin.includes('data-panel="cases"'), "the Cases tab exists");
  assert.ok(admin.includes('id="panel-cases"'), "the Cases panel exists");
  assert.ok(admin.includes('src="./admin-cases.mjs"'), "the module is loaded");
  for (const id of ["cc-name", "cc-citation", "cc-court", "cc-summary", "cc-facts", "cc-issues", "cc-decision", "cc-ratio", "cc-pdf", "cc-seo-title", "cc-meta-description"]) {
    assert.ok(admin.includes(`id="${id}"`), `the form has ${id}`);
  }
  assert.match(admin, /Automatically|automatically/, "the PDF text extraction is explained");
});
