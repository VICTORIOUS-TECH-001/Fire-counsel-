import { test, expect, expectNoHorizontalOverflow, stubAuth, stubFirestore, student, admin, json, rowId, catalog } from "./fixtures.mjs";

async function finishReply(page, response) {
  await response.finished();
  // Let response.json() continuations and the resulting UI update finish before
  // asserting that a delayed reply did not restore previous-session content.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

test("public homepage renders its single hero, case desk action and mobile navigation", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#home h1")).toHaveText("Fire Counsel Ai");
  await expect(page.locator("#home a")).toHaveCount(2);
  await expect(page.locator("#hero-slides, #hero-count, #slide-next")).toHaveCount(0);
  await expect(page.locator("#learning-cards > *")).toHaveCount(4);
  await expect(page.locator("#case-cta")).toHaveText("Open case desk ↗");
  await expect(page.locator("#case-cta")).toHaveAttribute("href", "./ai.html?mode=case");
  await expect(page.locator("#articles, #resources, #privacy-note")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("#nav-toggle").click();
  await expect(page.locator("#nav-toggle")).toHaveAttribute("aria-expanded", "true");
  await page.locator("#main-nav-links a[href='./publications']").click();
  await expect(page).toHaveURL(/\/publications$/); // Publications replaces the old #learning anchor, so the click navigates
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("retired local-study page returns 404 while private pages stay gated when signed out", async ({ page }) => {
  const res = await page.goto("/study.html");
  expect(res.status()).toBe(404);
  await stubAuth(page, { user: null });
  await page.goto("/ai.html");
  await expect(page.locator("#auth-gate")).toBeVisible();
  await expect(page.locator("#auth-gate-signin")).toHaveAttribute("href", "./auth.html?next=ai.html");
  await expect(page.locator("#ai-workspace")).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoHorizontalOverflow(page);
});

test("a saved password session cannot open private app pages or enable auth continuation", async ({ page }) => {
  await stubAuth(page, { user: { ...student, signInProvider: "password" } });
  for (const path of ["/ai.html", "/examiner.html"]) {
    await page.goto(path);
    await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "locked");
    await expect(page.locator("#auth-gate-signin")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("fire-counsel-auth-gate-v2"))).toBeNull();
  }
  await page.goto("/auth.html");
  await expect(page.locator("#auth-message")).toContainText("did not sign in with Google");
  await expect(page.locator("#google-signin-button")).toBeVisible();
  await expect(page.locator("#signed-in-panel")).toBeHidden();
  await expect(page.locator("#continue-button")).toBeHidden();
});

test("a delayed Google-session check cannot unlock an app page after sign-out", async ({ page }) => {
  await stubAuth(page);
  for (const path of ["/ai.html", "/examiner.html"]) {
    await page.goto(path);
    await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "locked");
    await page.evaluate(user => {
      window.__auth.pendingGoogleChecks = [];
      window.__auth.checkGoogleSession = () => new Promise(resolve => { window.__auth.pendingGoogleChecks.push(resolve); });
      window.__auth.setUser(user);
    }, student);
    await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "pending");
    await page.evaluate(() => window.__auth.setUser(null));
    await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "locked");
    await page.evaluate(() => window.__auth.pendingGoogleChecks.forEach(resolve => resolve(true)));
    await expect(page.locator("body")).toHaveAttribute("data-auth-gate", "locked");
    expect(await page.evaluate(() => localStorage.getItem("fire-counsel-auth-gate-v2"))).toBeNull();
  }
});

// Keep imports referenced so eslint passes cleanly on this regression spec.
void finishReply; void stubFirestore; void admin; void json; void rowId; void catalog;
