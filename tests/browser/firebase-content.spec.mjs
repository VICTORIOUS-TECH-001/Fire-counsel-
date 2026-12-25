import { readFileSync } from "node:fs";
import { test, expect, stubAuth, stubFirestore, admin, json, catalog } from "./fixtures.mjs";

const bundled = JSON.parse(readFileSync(new URL("../../data/site-content.json", import.meta.url), "utf8"));

async function adminApi(page, { published = bundled, draft = null, archiveStatus = 200, archiveReadStatus = 200 } = {}) {
  const writes = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/v1/admin/site/firebase") return route.fallback();
    if (path === "/api/health") return json(route, { ok: true, status: "ok" });
    if (path === "/api/v1/admin/health") return json(route, { ok: true, status: "ok", database: "connected" });
    if (path.endsWith("/database/catalog")) return json(route, { data: catalog });
    if (path === "/api/v1/admin/site" && request.method() === "GET") return archiveReadStatus !== 200
      ? json(route, { error: "Synthetic Neon archive-read outage", code: "SITE_SCHEMA_NOT_READY" }, archiveReadStatus)
      : json(route, { data: {
        published: { content: published, updated_at: "2026-11-01T10:00:00Z" },
        draft: draft && { content: draft, updated_at: "2026-11-02T10:00:00Z" }, versions: []
      } });
    if (path === "/api/v1/admin/site/publish" || path === "/api/v1/admin/site/draft") {
      writes.push({ path, body: request.postDataJSON(), firebaseWrites: await page.evaluate(() => window.__firestore.writes.length) });
      return path.endsWith("/publish") && archiveStatus !== 200
        ? json(route, { error: "Synthetic Neon archive outage", code: "SITE_SAVE_FAILED" }, archiveStatus)
        : json(route, { data: { saved: true } });
    }
    return json(route, { user: { ...admin, role: "admin" } });
  });
  return writes;
}

test("the homepage renders a Firestore publish with required metadata instead of discarding it", async ({ page }) => {
  const content = { ...bundled, brand: { ...bundled.brand, name: "Published Firebase Brand" } };
  await stubFirestore(page, { content });
  await page.goto("/");
  await expect(page.locator("#brand-name")).toHaveText("Published Firebase Brand");
  await expect(page.locator("#learning-cards > *")).toHaveCount(4);
  await expect(page.locator("#home h1")).toHaveText("Fire Counsel Ai");
  expect(await page.evaluate(() => window.__firestore.document.updatedBy)).toBe("synthetic-admin");
});

test("admin claim/server publish failures never reach Neon, and archive failure never reports a live publish as rolled back", async ({ page }) => {
  await stubAuth(page, { user: admin });
  await stubFirestore(page, { content: bundled });
  const writes = await adminApi(page, { archiveStatus: 503 });
  page.on("dialog", dialog => dialog.accept());
  await page.goto("/admin.html");
  await expect(page.locator("#admin-auth-status")).toHaveAttribute("data-state", "verified");
  await page.locator("[data-panel=content]").click();
  await expect(page.locator("#editor-status")).toContainText("Live content loaded from Firebase");
  const content = { ...bundled, brand: { ...bundled.brand, name: "Firebase survives archive outage" } };
  await page.locator("#json-editor").fill(JSON.stringify(content));

  await page.evaluate(() => { window.__firestore.adminClaim = false; });
  await page.locator("#publish-site").click();
  await expect(page.locator("#editor-status")).toContainText("no server-issued admin claim");
  expect(writes).toEqual([]);
  expect(await page.evaluate(() => window.__firestore.writes.length)).toBe(0);

  await page.evaluate(() => { window.__firestore.adminClaim = true; window.__firestore.failWrites = "permission-denied"; });
  await page.locator("#publish-site").click();
  await expect(page.locator("#editor-status")).toContainText("matching Firebase project");
  expect(writes).toEqual([]);

  await page.evaluate(() => { window.__firestore.failWrites = null; });
  await page.locator("#publish-site").click();
  await expect(page.locator("#editor-status")).toContainText("Live on Firebase now");
  await expect(page.locator("#editor-status")).toContainText("Synthetic Neon archive outage");
  await expect(page.locator("#editor-status")).not.toContainText("nothing went live");
  expect(writes).toHaveLength(1);
  expect(writes[0].firebaseWrites).toBe(1);
  expect(await page.evaluate(() => window.__firestore.document.brand.name)).toBe(content.brand.name);
});

test("an unconfirmed API reply never claims rollback or archives uncertain homepage writes", async ({ page }) => {
  await stubAuth(page, { user: admin });
  await stubFirestore(page, { content: bundled });
  const archives = await adminApi(page);
  page.on("dialog", dialog => dialog.accept());
  await page.goto("/admin.html");
  await expect(page.locator("#admin-auth-status")).toHaveAttribute("data-state", "verified");
  await page.locator("[data-panel=content]").click();
  await expect(page.locator("#editor-status")).toContainText("Live content loaded from Firebase");
  await page.evaluate(() => { window.__firestore.unconfirmedReply = true; });
  await page.locator("#json-editor").fill(JSON.stringify({ ...bundled, brand: { ...bundled.brand, name: "Committed but not acknowledged" } }));
  await page.locator("#publish-site").click();
  await expect(page.locator("#editor-status")).toContainText("publishing was not confirmed");
  await expect(page.locator("#editor-status")).not.toContainText("nothing went live");
  expect(await page.evaluate(() => window.__firestore.document.brand.name)).toBe("Committed but not acknowledged");
  expect(archives).toEqual([]);
});

test("a late pre-initialization fallback cannot overwrite a newer Firebase load", async ({ page }) => {
  const live = { ...bundled, brand: { ...bundled.brand, name: "Latest live brand" } };
  await stubAuth(page, { user: admin });
  await stubFirestore(page, { content: live });
  await adminApi(page);
  let releaseClient, releaseFallback, fallbackStarted;
  const clientGate = new Promise(resolve => { releaseClient = resolve; });
  const fallbackGate = new Promise(resolve => { releaseFallback = resolve; });
  const fallbackRequest = new Promise(resolve => { fallbackStarted = resolve; });
  await page.route("**/firebase/firestore-client.mjs", async route => { await clientGate; await route.fallback(); });
  await page.route("**/data/site-content.json", async route => { fallbackStarted(); await fallbackGate; return json(route, { ...bundled, brand: { ...bundled.brand, name: "Stale fallback" } }); });
  await page.goto("/admin.html");
  releaseFallback();
  await fallbackRequest;
  releaseClient();
  await expect(page.locator("#admin-auth-status")).toHaveAttribute("data-state", "verified");
  await page.locator("[data-panel=content]").click();
  await expect(page.locator("#json-editor")).toHaveValue(/Latest live brand/);
});
