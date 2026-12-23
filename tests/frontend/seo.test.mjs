import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "../..");
const read = path => readFileSync(resolve(root, path), "utf8");
const SITE = "https://fire-counsel-2.onrender.com";

test("robots.txt keeps the public site open, keeps data areas out, and points at the sitemap", () => {
  const robots = read("robots.txt");
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \//);
  for (const path of ["/api/", "/media/", "/vendor/"]) {
    assert.ok(robots.includes(`Disallow: ${path}`), `robots.txt disallows ${path}`);
  }
  assert.ok(robots.includes(`Sitemap: ${SITE}/sitemap.xml`), "robots.txt names the sitemap");
});

test("sitemap.xml lists only canonical, indexable pages on the primary host", () => {
  const sitemap = read("sitemap.xml");
  assert.match(sitemap, /<\?xml version="1\.0" encoding="UTF-8"\?>/);
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  assert.ok(locs.length >= 1, "sitemap lists the home page");
  for (const loc of locs) {
    assert.ok(loc.startsWith(`${SITE}/`), `${loc} is on the primary host`);
  }
  assert.ok(locs.includes(`${SITE}/`), "sitemap lists the home page URL");
  for (const page of ["admin.html", "sas.html", "auth.html", "study.html", "ai.html", "examiner.html", "exam-results.html", "student.html"]) {
    assert.ok(!locs.some(loc => loc.includes(page)), `sitemap never lists ${page}`);
  }
});

test("index.html carries a canonical link, social preview tags and WebSite structured data", () => {
  const html = read("index.html");
  assert.ok(html.includes(`<link rel="canonical" href="${SITE}/">`), "canonical link");
  assert.ok(html.includes(`<meta name="robots" content="index, follow">`), "explicit index,follow");
  assert.ok(html.includes(`<meta property="og:type" content="website">`), "og:type");
  assert.ok(html.includes(`<meta property="og:url" content="${SITE}/">`), "og:url");
  assert.ok(html.includes(`<meta property="og:image" content="${SITE}/assets/images/law-bg-dark.jpg">`), "og:image on the primary host");
  assert.ok(html.includes(`<meta name="twitter:card" content="summary_large_image">`), "twitter card");
  assert.ok(html.includes(`<meta name="google-site-verification" content="8dNP0LSOve9jkbBq5GEAJjQC7475fgqn6Y0K5FQn-jg">`),
    "the Google Search Console verification tag stays in place");
  const description = "All-in-one AI for law students: legal questions, case analysis, exam-ready notes, mnemonics and past-question practice.";
  assert.ok(html.includes(`<title>FIRE COUNSEL Ai</title>`), "the site name is the page title");
  assert.ok(html.includes(`<meta name="description" content="${description}">`), "the approved search snippet");
  assert.ok(html.includes(`<meta property="og:description" content="${description}">`), "og description matches the snippet");
  assert.ok(html.includes(`<meta name="twitter:description" content="${description}">`), "twitter description matches the snippet");
  const head = html.slice(0, html.indexOf("</head>"));
  for (const match of head.matchAll(/(?:href|content)="(https:\/\/[^"]+)"/g)) {
    assert.ok(match[1].startsWith(`${SITE}/`) || match[1].startsWith("https://schema.org"),
      `${match[1]} is either canonical-host or schema.org`);
  }
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ld, "JSON-LD block present");
  const data = JSON.parse(ld[1]);
  assert.equal(data["@type"], "WebSite");
  assert.equal(data.name, "FIRE COUNSEL Ai");
  assert.equal(data.url, `${SITE}/`);
  assert.equal(data.description, "It is your personal AI legal study companion. Understand complex legal principles, simplify difficult cases, test your knowledge, discover relevant authorities, and prepare confidently for your law theory examinations. Learn faster, think critically, and study with the intelligence you need to succeed.", "the about-site paragraph is what search engines read");
});

test("app screens stay out of search results with noindex meta tags", () => {
  for (const page of ["admin.html", "sas.html", "auth.html", "study.html", "ai.html", "examiner.html", "exam-results.html", "splash-preview.html"]) {
    assert.match(read(page), /<meta[^>]+name="robots"[^>]+content="noindex,nofollow"|<meta[^>]+content="noindex,nofollow"[^>]+name="robots"/,
      `${page} carries noindex,nofollow`);
  }
  assert.doesNotMatch(read("index.html"), /noindex/, "the home page is always indexable");
});

test("the public-files allowlist serves robots.txt, sitemap.xml and the IndexNow key", () => {
  const manifest = JSON.parse(read("public-files.json"));
  for (const file of ["robots.txt", "sitemap.xml"]) {
    assert.ok(manifest.files.includes(file), `public-files.json: ${file}`);
  }
  const keyFile = manifest.files.find(file => /^[0-9a-f]{8,128}\.txt$/.test(file));
  assert.ok(keyFile, "public-files.json lists the IndexNow key file");
  const key = keyFile.replace(/\.txt$/, "");
  assert.equal(read(keyFile).trim(), key, "the key file body is exactly the key");
});
