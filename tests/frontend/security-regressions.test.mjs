import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { renderMarkdown } from "../../ai-markdown.mjs";
import { resolveGateAccess } from "../../auth-gate.mjs";
import { validateSiteContent, validateStudentPage } from "../../firebase/content-schema.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("renderMarkdown preserves balanced-paren links, underscores, TESTED inside URLs, code entities and caps blockquote depth", () => {
  const md = [
    "See [Donoghue_TESTED](https://en.wikipedia.org/wiki/Donoghue_v_Stevenson_(1932)) and https://example.org/foo_bar_TESTED_(1990).",
    "Code: `a & b <script> &amp;`",
    "Null: \u00000\u0000 stays safe.",
    `${"> ".repeat(35)}deep quote`
  ].join("\n\n");
  const html = renderMarkdown(md);
  assert.match(html, /href="https:\/\/en\.wikipedia\.org\/wiki\/Donoghue_v_Stevenson_\(1932\)"/);
  assert.match(html, /href="https:\/\/example\.org\/foo_bar_TESTED_\(1990\)"/);
  assert.doesNotMatch(html, /href="[^"]*<(?:em|span)/, "emphasis/TESTED never corrupts href attributes");
  assert.ok(html.includes("<code>a &amp; b &lt;script&gt; &amp;amp;</code>"), "inline code is escaped once, not double-escaped");
  assert.doesNotMatch(html, /<script>/);
  assert.ok(html.includes("Null: 0 stays safe."), "NUL bytes are stripped before placeholder substitution");
  const depth = (html.match(/<blockquote>/g) || []).length;
  assert.equal(depth, 12, "blockquote recursion is capped at 12 levels");
});

test("firebase content schema blocks protocol-relative URLs, credentialed URLs, path traversal and fake UUID /media/ paths", () => {
  const base = JSON.parse(readFileSync(path.join(ROOT, "data/site-content.json"), "utf8"));
  assert.equal(validateSiteContent(base).ok, true);

  const protoRel = structuredClone(base);
  protoRel.navigation[0].href = "//evil.example/phish";
  assert.equal(validateSiteContent(protoRel).ok, false);

  const credUrl = structuredClone(base);
  credUrl.navigation[0].href = "https://user:pass@evil.example/page";
  assert.equal(validateSiteContent(credUrl).ok, false);

  const traversal = structuredClone(base);
  traversal.brand.markImage = "./assets/images/../../secret.png";
  assert.equal(validateSiteContent(traversal).ok, false);

  const fakeUuid = structuredClone(base);
  fakeUuid.brand.markImage = `/media/${"-".repeat(36)}.png`;
  assert.equal(validateSiteContent(fakeUuid).ok, false);

  const validUuid = structuredClone(base);
  validUuid.brand.markImage = "/media/123e4567-e89b-42d3-a456-426614174000.png";
  assert.equal(validateSiteContent(validUuid).ok, true);

  const badPage = validateStudentPage({
    displayName: "Ada",
    headline: "LLB",
    bio: "Notes",
    links: [{ label: "Site", url: "https://admin:secret@evil.example" }],
    focusAreas: ["Tort"],
    published: true
  });
  assert.equal(badPage.ok, false);
});

test("retired local-study workspace config and blue-background assets are permanently removed", () => {
  for (const removed of ["study.html", "workspace.css", "styles.css", "app.js", "workspace.mjs", "workspace-config.mjs", "admin-workspace.mjs", "study-materials.mjs", "student-profile.mjs", "assets/images/workspace-hero.jpg", "assets/images/workspace-quote.jpg"]) {
    assert.equal(existsSync(path.join(ROOT, removed)), false, `${removed} must stay removed`);
  }
});

test("auth gate keeps AI studio locked offline even when a past Google marker exists", () => {
  assert.equal(resolveGateAccess({ user: null, authReady: false, hadSession: true, allowOffline: false }), "locked");
  assert.equal(resolveGateAccess({ user: null, authReady: false, hadSession: true, allowOffline: true }), "offline-unlocked");
});

test("public-files.json lists only existing files and excludes private/example files", () => {
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "public-files.json"), "utf8"));
  assert.ok(Array.isArray(manifest.files) && manifest.files.length > 0);
  for (const rel of manifest.files) {
    assert.ok(existsSync(path.join(ROOT, rel)), `listed file exists: ${rel}`);
  }
  assert.equal(manifest.files.includes("public-files.json"), false);
  assert.equal(manifest.files.includes("firebase/firebase-config.example.mjs"), false);
  assert.equal(new Set(manifest.files).size, manifest.files.length, "no duplicate entries in public-files.json");
});

test("every local module imported by a served file is itself served", () => {
  // Regression: ai-markdown.mjs (and every admin panel) imports
  // admin-escape.mjs, but that file was missing from the allowlist. The
  // production server 404s unlisted files, so the whole ai-studio module
  // graph failed to load on ai.html: setMode() never ran, every mode's
  // composer options stayed visible over the normal chat box, and the
  // "Checking sign-in…" status never cleared. A served file must never
  // statically (or dynamically) import a local file the server will not send.
  const manifest = JSON.parse(readFileSync(path.join(ROOT, "public-files.json"), "utf8"));
  const served = new Set(manifest.files);
  const resolveSpecifier = (fromFile, specifier) => specifier.startsWith("/")
    ? path.posix.normalize(specifier.slice(1))
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  const seen = new Set();
  const queue = manifest.files.filter((file) => /\.(?:js|mjs)$/.test(file));
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(path.join(ROOT, file), "utf8");
    for (const match of source.matchAll(/(?:\bimport\b[^'"]*?\bfrom\s*|\bexport\b[^'"]*?\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g)) {
      const specifier = match[1];
      if (!specifier.startsWith(".") && !specifier.startsWith("/")) continue;
      const target = resolveSpecifier(file, specifier);
      assert.ok(served.has(target), `${file} imports ${specifier} (${target}), which public-files.json does not serve`);
      if (!seen.has(target)) queue.push(target);
    }
  }
  assert.ok(served.has("admin-escape.mjs"), "the shared escapeHTML module behind ai-markdown.mjs is served");
});
