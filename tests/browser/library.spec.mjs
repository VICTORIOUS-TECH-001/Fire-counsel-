import { test, expect } from "./fixtures.mjs";

test("Fire Counsel Library lists sample documents and opens them in reader.to", async ({ page }) => {
  await page.goto("/library.html");
  await expect(page.locator(".lib-hero h1")).toContainText("Fire Counsel");
  await expect(page.locator(".lib-hero h1")).toContainText("Library");
  // Sample documents are seeded on first visit, stored only in IndexedDB.
  await expect(page.locator(".lib-card")).toHaveCount(2);
  await expect(page.locator("#library-count")).toContainText("document(s)");
  await expect(page.locator(".lib-card").first().locator("a[href^='./library.html?view=reader']")).toContainText("Open in reader.to");

  await page.locator(".lib-card").first().locator("a[href^='./library.html?view=reader']").click();
  await expect(page).toHaveURL(/view=reader&doc=/);
  await expect(page.locator("#reader-view")).toBeVisible();
  await expect(page.locator("#reader-title")).not.toBeEmpty();
  await expect(page.locator("#paper")).not.toBeEmpty();
  await expect(page.locator(".lib-reader-tools a[href='./library.html']")).toBeVisible();
});

test("reader.to home explains how to pick a document and has no Admin link", async ({ page }) => {
  await page.goto("/library.html?view=reader");
  await expect(page.locator("#reader-title")).toHaveText("reader.to");
  await expect(page.locator("#paper")).toContainText("Pick a document");
  await expect(page.locator("a[href*='admin.html']")).toHaveCount(0);
  await expect(page.locator(".lib-header a[href='./library.html']")).toBeVisible();
});

test("library header menu opens and closes", async ({ page }) => {
  await page.goto("/library.html");
  const menu = page.locator("#lib-menu");
  await expect(menu).toBeHidden();
  await page.locator("#lib-menu-btn").click();
  await expect(menu).toBeVisible();
  await expect(page.locator("#lib-menu a[href='./publications']")).toBeVisible();
  await page.locator("#lib-menu-btn").click();
  await expect(menu).toBeHidden();
});
