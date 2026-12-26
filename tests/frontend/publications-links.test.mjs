import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("homepage navigation and footer data lead to Publications, not Learning", () => {
  const data = JSON.parse(read("data/site-content.json"));
  const labels = data.navigation.map((item) => item.label);
  assert.ok(labels.includes("Publications"), "nav has Publications");
  assert.ok(!labels.includes("Learning"), "nav no longer has Learning");
  assert.equal(data.navigation.find((item) => item.label === "Publications").href, "./publications");
  const explore = data.footer.columns.find((column) => column.title === "Explore");
  assert.ok(explore.items.some((item) => item.label === "Publications" && item.href === "./publications"));
});

test("site.js keeps the Publications link even when published content is stale", () => {
  const source = read("site.js");
  assert.match(source, /function ensurePublicationsLink/);
  assert.match(source, /ensurePublicationsLink\(homepageLinks\(data\.navigation\)\)/);
  assert.match(source, /String\(column\.title \|\| ""\)\.toLowerCase\(\) === "explore"/);
});

test("every page has a Publications link in its footer or static navigation", () => {
  // Pages with a real footer.
  for (const page of ["index.html", "features.html", "ai.html", "examiner.html", "exam-results.html", "sas.html", "admin.html"]) {
    assert.match(read(page), /href="\.?\/publications"/, `${page} links to Publications`);
  }
  // The homepage keeps a static nav fallback (site.js re-renders it from JSON).
  assert.match(read("index.html"), /<a href="\.\/publications">Publications<\/a>/);
  // Pages that gained a footer keep it after their last in-app footer.
  for (const page of ["ai.html", "examiner.html", "exam-results.html"]) {
    assert.match(read(page), /<footer class="fc-page-footer">[\s\S]*?<a href="\.?\/?publications">Publications<\/a>/, `${page} footer`);
  }
});

test("admin Publications list offers one-tap Publish/Unpublish status actions", () => {
  const source = read("admin-publications.mjs");
  // Draft/archived rows get Publish; published rows get View + Unpublish.
  assert.match(source, /data-publish-publication=/);
  assert.match(source, /data-unpublish-publication=/);
  // The buttons re-send the listed article unchanged with only the status flipped.
  assert.match(source, /payloadFromArticle\(article, publish \? "published" : "draft"\)/);
  assert.match(source, /data-publish-publication\], \[data-unpublish-publication\]/);
});
