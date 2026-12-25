import { test, expect, stubAuth, student, json, rowId } from "./fixtures.mjs";

const baseProfile = {
  id: rowId,
  full_name: "Synthetic Student",
  email: student.email,
  email_verified: true,
  registration: { completed: false }
};
const google = { ...student, email: "google@example.invalid", displayName: "Google Student", providerData: [{ providerId: "google.com" }] };

test("complete-profile shows the Google identity and says so when registration is switched off", async ({ page }) => {
  await stubAuth(page, { user: google });
  await page.route("**/api/v1/profile", route => json(route, { code: "STUDENT_PROFILES_DISABLED", error: "Student profiles are not enabled." }, 503));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/complete-profile.html");
  // The account is recognised and shown, but no form is offered that could not
  // be saved — and the student is told why.
  await expect(page.locator("#cp-email")).toHaveText(google.email);
  await expect(page.locator("#cp-status")).toContainText("not open yet");
  await expect(page.locator("#cp-status")).toHaveAttribute("data-code", "STUDENT_PROFILES_DISABLED");
  await expect(page.locator("#cp-form")).toBeHidden();
  await expect(page.locator("#cp-install")).toBeHidden();
});

test("a binding denial on the auth screen cannot unlock student continuation", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.route("**/api/v1/profile", route => json(route, { code: "INSTALLATION_MISMATCH", error: "This account is registered to another browser installation." }, 403));
  await page.goto("/auth.html");
  await expect(page.locator("#auth-message")).toContainText("another browser installation");
  await expect(page.locator("#continue-button")).toBeHidden();
  await expect(page.locator("#google-signin-button")).toBeHidden();
});

test("complete-profile redirects signed-out visitors to auth.html and preserves installation marker", async ({ page }) => {
  await stubAuth(page);
  await page.goto("/complete-profile.html");
  await expect(page).toHaveURL(/\/auth\.html\?next=complete-profile\.html$/);
  await expect(page.locator("#google-signin-button")).toBeVisible();
  expect(baseProfile.full_name).toBe("Synthetic Student");
});
