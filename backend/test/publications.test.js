import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import { createPublicationsRouter, createAdminPublicationsRouter, createPublicationPageHandlers } from "../src/routes/publications.js";
import { slugify, shareUrls, seoDefaults, sanitizeHtml, renderMarkdown } from "../src/services/publications/core.js";
import { uploadToSupabaseStorage, supabaseStorageConfig } from "../src/services/publications/storage.js";

let db;
let pool;

before(async () => {
  db = new PGlite();
  await db.exec(readFileSync(new URL("../migrations/021_publications.sql", import.meta.url), "utf8"));
  await db.exec(readFileSync(new URL("../migrations/022_seed_sample_publication.sql", import.meta.url), "utf8"));
  await db.exec("CREATE TABLE IF NOT EXISTS site_images (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), file_name text, mime_type text, size_bytes bigint, data bytea, uploaded_by text)");
  let tail = Promise.resolve();
  async function acquire() {
    let release;
    const previous = tail;
    tail = new Promise((resolve) => { release = resolve; });
    await previous;
    return release;
  }
  async function query(text, values = []) { return db.query(text, values); }
  pool = {
    async query(text, values) { const release = await acquire(); try { return await query(text, values); } finally { release(); } },
    async connect() { const release = await acquire(); return { query, release }; }
  };
});
after(async () => { await db?.close(); });

const ENV = { PUBLIC_BASE_URL: "https://example.test" };
const verify = (req, res, next) => {
  const token = req.get("Authorization")?.replace("Bearer ", "");
  if (token === "admin") { req.user = { uid: "admin-1", email: "admin@example.invalid", admin: true }; return next(); }
  return res.status(401).json({ error: "Authentication required." });
};

async function serve(t) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.use("/api/v1/publications", createPublicationsRouter({ poolProvider: () => pool, configured: () => true, env: ENV }));
  app.use("/api/v1/admin/publications", createAdminPublicationsRouter({ poolProvider: () => pool, verifyToken: verify, configured: () => true, env: ENV }));
  const pages = createPublicationPageHandlers({ poolProvider: () => pool, configured: () => true, env: ENV });
  app.get("/publications", pages.listing);
  app.get("/publications/:slug", pages.article);
  app.get("/sitemap.xml", pages.sitemap);
  app.get("/robots.txt", pages.robots);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

const article = (title = "Understanding the Doctrine of Judicial Precedent in Nigerian Law") => ({
  title, category: "Constitution", author_name: "Fire Counsel AI",
  excerpt: "What precedent means for Nigerian courts.", content_markdown: "## Precedent\n\nCourts follow binding decisions of higher courts.",
  primary_keyword: "judicial precedent Nigeria", status: "published"
});

test("slugify makes readable SEO slugs", () => {
  assert.equal(slugify("Understanding the Doctrine of Judicial Precedent in Nigerian Law!"), "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  assert.equal(slugify("  "), "article");
});

test("share URLs carry the canonical article URL", () => {
  const links = shareUrls({ title: "T", excerpt: "E", url: "https://example.test/publications/t" });
  assert.match(links.whatsapp, /wa\.me\/\?text=/);
  assert.match(decodeURIComponent(links.whatsapp), /Read here: https:\/\/example\.test\/publications\/t/);
  assert.match(links.x, /twitter\.com\/intent\/tweet/);
  assert.match(links.linkedin, /linkedin\.com\/sharing\/share-offsite/);
  assert.match(links.telegram, /t\.me\/share\/url/);
  assert.match(links.email, /^mailto:/);
});

test("sanitised Markdown strips scripts and event handlers", () => {
  const html = renderMarkdown("# Hello\n\n<script>alert(1)</script>\n\n[click](javascript:alert(1))");
  assert.doesNotMatch(html, /<script|javascript:/i);
  assert.match(html, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(sanitizeHtml('<p onclick="x()">hi</p>'), /onclick/);
});

test("SEO defaults generate title and description from content", () => {
  const { seoTitle, metaDescription } = seoDefaults({ title: "Valid Contract", excerpt: "", content_markdown: "Contracts need offer and acceptance." });
  assert.equal(seoTitle, "Valid Contract | Fire Counsel AI Publications");
  assert.match(metaDescription, /offer and acceptance/);
});

test("admin creates an article with a unique slug and the public API serves it", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const first = await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article()) })).json();
  assert.equal(first.data.slug, "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  assert.equal(first.canonical_url, "https://example.test/publications/understanding-the-doctrine-of-judicial-precedent-in-nigerian-law");
  const second = await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article()) })).json();
  assert.equal(second.data.slug, "understanding-the-doctrine-of-judicial-precedent-in-nigerian-law-2");
  const publicArticle = await fetch(`${base}/api/v1/publications/${first.data.slug}`);
  assert.equal(publicArticle.status, 200);
  const list = await (await fetch(`${base}/api/v1/publications`)).json();
  assert.equal(list.data.total, 3); // the two just created plus the seeded sample article
});

test("changing a slug creates a permanent 301 and drafts stay private", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const created = (await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article("Old Title Here")) })).json()).data;
  const draft = await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify({ ...article("Secret Draft"), status: "draft" }) });
  assert.equal((await draft.json()).data.status, "draft");
  await fetch(`${base}/api/v1/publications/secret-draft`).then((r) => assert.equal(r.status, 404));
  await fetch(`${base}/api/v1/admin/publications/${created.id}`, { method: "PUT", headers, body: JSON.stringify({ ...article("New Title Here"), slug: "new-title-here" }) });
  const moved = await fetch(`${base}/api/v1/publications/old-title-here`, { redirect: "manual" });
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get("location"), "https://example.test/publications/new-title-here");
  const page = await fetch(`${base}/publications/new-title-here`);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<title>New Title Here/);
  assert.match(html, /og:type" content="article"/);
  assert.match(html, /BlogPosting/);
  assert.match(html, /data-share/);
  assert.equal((await fetch(`${base}/publications/does-not-exist`)).status, 404);
  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  assert.match(sitemap, /\/publications\/new-title-here/);
  assert.doesNotMatch(sitemap, /secret-draft/);
  const robots = await (await fetch(`${base}/robots.txt`)).text();
  assert.match(robots, /Sitemap: https:\/\/example\.test\/sitemap\.xml/);
  assert.doesNotMatch(robots, /Disallow: \/publications/);
});

test("share recording and delete remove the article everywhere", async (t) => {
  const base = await serve(t);
  const headers = { Authorization: "Bearer admin", "Content-Type": "application/json" };
  const created = (await (await fetch(`${base}/api/v1/admin/publications`, { method: "POST", headers, body: JSON.stringify(article("Delete Me")) })).json()).data;
  const share = await fetch(`${base}/api/v1/publications/delete-me/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ platform: "whatsapp" }) });
  assert.equal(share.status, 200);
  const analytics = await (await fetch(`${base}/api/v1/admin/publications/analytics`, { headers })).json();
  assert.ok(analytics.data.by_platform.some((row) => row.platform === "whatsapp"));
  await fetch(`${base}/api/v1/admin/publications/${created.id}`, { method: "DELETE", headers });
  assert.equal((await fetch(`${base}/api/v1/publications/delete-me`)).status, 404);
  assert.equal((await fetch(`${base}/publications/delete-me`)).status, 404);
});

test("non-admins cannot manage publications", async (t) => {
  const base = await serve(t);
  assert.equal((await fetch(`${base}/api/v1/admin/publications`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/admin/publications`, { headers: { Authorization: "Bearer student" } })).status, 401);
});

test("the seeded sample article is publicly readable and deletable", async (t) => {
  const base = await serve(t);
  const page = await fetch(`${base}/publications/sample-article-delete-me`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Sample Article — Delete Me/);
  const headers = { Authorization: "Bearer admin" };
  const listed = await (await fetch(`${base}/api/v1/admin/publications?q=sample-article`, { headers })).json();
  assert.equal(listed.data.articles.length, 1);
  await fetch(`${base}/api/v1/admin/publications/${listed.data.articles[0].id}`, { method: "DELETE", headers });
  assert.equal((await fetch(`${base}/publications/sample-article-delete-me`)).status, 404);
});

test("Supabase Storage upload builds a public URL from the service key", async () => {
  assert.equal(supabaseStorageConfig({ SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" }), null);
  let request;
  const url = await uploadToSupabaseStorage(Buffer.from("img"), "image/png", {
    env: { SUPABASE_URL: "https://proj.supabase.co/", SUPABASE_SERVICE_ROLE_KEY: "secret" },
    fetchImpl: async (u, opts) => { request = { u, opts }; return { ok: true }; }
  });
  assert.match(url, /https:\/\/proj\.supabase\.co\/storage\/v1\/object\/public\/publication-images\/.+\.png/);
  assert.equal(request.opts.headers.Authorization, "Bearer secret");
});
