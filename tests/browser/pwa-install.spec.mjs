import { expect, test } from "./fixtures.mjs";

// The branded "Install Fire Counsel Ai?" sheet: shows on the home screen
// when Chromium offers the install prompt, uses our own flame logo, calls
// the deferred prompt from Install, snoozes on Cancel, and — the owner's
// rule — never shows again once the app has been installed.

async function dispatchInstallPrompt(page, outcome = "accepted") {
  return page.evaluate(expectedOutcome => {
    let promptCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = () => { promptCalls++; };
    event.userChoice = Promise.resolve({ outcome: expectedOutcome });
    window.dispatchEvent(event);
    return promptCalls;
  }, outcome);
}

test.beforeEach(async ({ page }) => {
  // Clear any installed/dismissed marker once per test tab — but not on
  // the reloads inside a test, which are precisely what must remember it.
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("fc-pwa-test-cleared")) {
        localStorage.removeItem("fire-counsel-pwa-installed-v1");
        localStorage.removeItem("fire-counsel-pwa-dismissed-v1");
        sessionStorage.setItem("fc-pwa-test-cleared", "1");
      }
    } catch { /* storage unavailable in this context */ }
  });
});

test("home screen shows the branded install sheet with our own logo and installs through it", async ({ page }) => {
  await page.goto("/");
  const sheet = page.locator("#fc-pwa-install");
  await expect(sheet).toBeHidden();

  await page.evaluate(() => {
    window.__promptCalls = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    event.prompt = () => { window.__promptCalls++; };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });

  await expect(sheet).toBeVisible();
  await expect(page.locator("#fc-pwa-title")).toHaveText("Install Fire Counsel Ai?");
  await expect(page.locator("#fc-pwa-desc")).toContainText("This will install the Fire Counsel Ai app on your device.");
  await expect(page.locator(".fc-pwa-name")).toContainText("Fire");
  await expect(page.locator(".fc-pwa-name")).toContainText("Counsel Ai");
  await expect(page.locator(".fc-pwa-tagline")).toHaveText("Study Smart. Succeed More.");
  await expect(page.locator(".fc-pwa-logo img")).toHaveAttribute("src", /assets\/fire-counsel-512\.png$/);
  await expect(page.locator(".fc-pwa-logo img")).toBeVisible();

  await page.locator(".fc-pwa-install").click();
  await expect.poll(() => page.evaluate(() => window.__promptCalls)).toBe(1);
  await expect(sheet).toBeHidden();
});

test("cancelling the sheet hides it and snoozes it for later visits", async ({ page }) => {
  await page.goto("/");
  await dispatchInstallPrompt(page, "dismissed");
  const sheet = page.locator("#fc-pwa-install");
  await expect(sheet).toBeVisible();

  await page.locator(".fc-pwa-cancel").click();
  await expect(sheet).toBeHidden();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fire-counsel-pwa-dismissed-v1"))).not.toBeNull();

  await page.reload();
  await dispatchInstallPrompt(page, "accepted");
  await expect(sheet).toBeHidden();
});

test("once installed, the sheet stops permanently", async ({ page }) => {
  await page.goto("/");
  await dispatchInstallPrompt(page, "accepted");
  const sheet = page.locator("#fc-pwa-install");
  await expect(sheet).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
  await expect(sheet).toBeHidden();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("fire-counsel-pwa-installed-v1"))).toBe("1");

  // Even a forced re-show and a fresh install prompt stay hidden now.
  await page.evaluate(() => window.FireCounselPWA.showInstallPrompt({ force: true }));
  await expect(sheet).toBeHidden();
  await page.reload();
  await dispatchInstallPrompt(page, "accepted");
  await expect(sheet).toBeHidden();
});
