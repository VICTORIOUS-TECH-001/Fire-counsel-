import { test, expect, stubAuth, student } from "./fixtures.mjs";

// The student registration form is served directly on /complete-profile.html
// inside Fire Counsel.
test.describe("student registration form", () => {
  test("complete-profile page carries the structured registration fields and verified email", async ({ page }) => {
    await stubAuth(page, { user: student });
    await page.goto("./complete-profile.html");
    await expect(page.locator("#cp-full-name")).toHaveCount(1);
    await expect(page.locator("#cp-institution")).toHaveCount(1);
    await expect(page.locator("#cp-phone")).toHaveCount(1);
    await expect(page.locator("#cp-state")).toHaveCount(1);
    await expect(page.locator("#cp-lga")).toHaveCount(1);
    // The Google address is filled in by the page and cannot be edited, and the
    // verified tag sits beside it.
    await expect(page.locator("#cp-email-field")).toHaveValue(student.email);
    await expect(page.locator("#cp-email-field")).toHaveAttribute("readonly", "");
    await expect(page.locator(".cp-control-locked .cp-verified-tag")).toHaveText("Verified");
    await expect(page.locator("#cp-verified")).toContainText("Google account");
  });
});
