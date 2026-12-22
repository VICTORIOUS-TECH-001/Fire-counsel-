import { test, expect, stubAuth, student } from "./fixtures.mjs";

// The student registration form (six required fields) and the plan badge are
// part of the Student Administration Suite. These checks pin the structure the
// student flow depends on; submission behaviour is covered by backend tests.
test.describe("student registration form", () => {
  test("profile page carries the six registration fields and the plan badge", async ({ page }) => {
    await stubAuth(page, { user: student });
    await page.goto("./study.html#profile");
    const card = page.locator("#student-registration-card");
    await expect(card).toBeVisible();
    await expect(card.locator("#registration-level")).toHaveCount(1);
    await expect(card.locator("#registration-institution")).toHaveCount(1);
    await expect(card.locator("#registration-username")).toHaveCount(1);
    await expect(card.locator("#registration-phone")).toHaveCount(1);
    await expect(card.locator("#registration-state")).toHaveCount(1);
    await expect(card.locator("#registration-lga")).toHaveCount(1);
    // Unlisted institution and LGA are requests, never free creation.
    await expect(card.locator("#registration-institution-request-wrap")).toBeHidden();
    await expect(card.locator("#registration-lga-request-wrap")).toBeHidden();
    await expect(page.locator("#student-plan-badge")).toHaveCount(1);
    // The registration copy never claims endorsement.
    await expect(card).toContainText("never grants or implies institutional endorsement");
  });
});
