import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = (path) => readFileSync(resolve(root, path), "utf8");

test("long-form public card and FAQ copy is justified for balanced mobile reading", () => {
  const css = read("public-pages.css");
  const rule = css.match(/\.public-card p,\s*\.faq-item p\s*\{([^}]*)\}/);
  assert.ok(rule, "the content card and FAQ paragraph selectors share the text alignment rule");
  assert.match(rule[1], /text-align:\s*justify;/);
  assert.match(rule[1], /text-justify:\s*inter-word;/);

  const homepage = read("index.html");
  assert.match(homepage, /<h3>Is Fire Counsel Ai a law firm or affiliated with FIRE \(fire\.org\)\?<\/h3>\s*<p>No\. Fire Counsel Ai is an educational technology platform/,
    "the homepage FAQ copy shown in the mobile reference uses the justified rule");
});
