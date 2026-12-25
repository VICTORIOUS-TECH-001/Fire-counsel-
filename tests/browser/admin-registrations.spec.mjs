import { test, expect, json, stubAuth, admin } from "./fixtures.mjs";
import { startRegistrationAdminApi } from "./real-api.mjs";

let api;
test.beforeEach(async ({ page }) => {
  api = await startRegistrationAdminApi();
  await api.seedStudent();
  await api.seedStudent({ uid: "bola", email: "bola@example.invalid", fullName: "Bola Ade", complete: false, studentId: null });
  await stubAuth(page, { user: admin });
  await api.connect(page);
  // The studio's own admin check, answered here rather than by a live Firebase.
  await page.route("**/api/v1/admin/me", route => json(route, { data: { admin: true } }));
});
test.afterEach(async () => { await api.close(); });

// The studio talks to many admin APIs; only the registrations route is real here,
// so every other admin call answers "not configured" instead of hanging.
async function openRegistrations(page) {
  await page.route("**/api/v1/admin/**", route => {
    const url = route.request().url();
    if (url.includes("/api/v1/admin/registrations") || url.includes("/api/v1/admin/me")) return route.fallback();
    return json(route, { error: "Not part of this test.", code: "NOT_CONFIGURED" }, 503);
  });
  await page.goto("/admin.html");
  await expect(page.locator("#admin-auth-status")).toHaveAttribute("data-state", "verified");
  await page.locator('[data-panel="registrations"]').click();
  await expect(page.locator("#panel-registrations")).toBeVisible();
}

test("a completed student registration reaches the administrator's studio", async ({ page }) => {
  await openRegistrations(page);
  await expect(page.locator("#registrations-status")).toContainText("stored in Neon");
  await expect(page.locator("#registrations-total")).toHaveText("2");
  await expect(page.locator("#registrations-completed")).toHaveText("1");
  await expect(page.locator("#registrations-incomplete")).toHaveText("1");

  const ada = page.locator("#registrations-rows tr").filter({ hasText: "Ada Obi" });
  await expect(ada).toContainText("FC-2026-AB12CD34");
  await expect(ada).toContainText("REGISTERED");
  await expect(ada).toContainText("+2348031234567");
  const bola = page.locator("#registrations-rows tr").filter({ hasText: "Bola Ade" });
  await expect(bola).toContainText("NOT FINISHED");
  await expect(bola).toContainText("missing");
});

test("the administrator filters, searches and opens one registration record", async ({ page }) => {
  await openRegistrations(page);
  await page.locator("#registrations-filter").selectOption("complete");
  await expect(page.locator("#registrations-rows tr")).toHaveCount(1);
  await expect(page.locator("#registrations-rows")).toContainText("Ada Obi");

  await page.locator("#registrations-filter").selectOption("incomplete");
  await expect(page.locator("#registrations-rows tr")).toHaveCount(1);
  await expect(page.locator("#registrations-rows")).toContainText("Bola Ade");

  await page.locator("#registrations-filter").selectOption("all");
  await page.locator("#registrations-search").fill("Bola");
  await expect(page.locator("#registrations-rows tr")).toHaveCount(1);

  await page.locator("#registrations-search").fill("");
  const ada = page.locator("#registrations-rows tr").filter({ hasText: "Ada Obi" });
  await ada.getByRole("button", { name: "Open" }).click();
  await expect(page.locator("#registrations-detail")).toBeVisible();
  await expect(page.locator("#registrations-detail-fields")).toContainText("Public Law");
  await expect(page.locator("#registrations-detail-fields")).toContainText("2026/2027");
  await expect(page.locator("#registrations-detail-missing")).toContainText("Every required field is filled in.");
});

test("a registration the server refuses is reported, never invented", async ({ page }) => {
  await page.route("**/api/v1/admin/registrations**", route => json(route, { error: "Neon is not configured on this server.", code: "DATABASE_NOT_CONFIGURED" }, 503));
  await openRegistrations(page);
  await expect(page.locator("#registrations-status")).toContainText("Neon is not configured");
  await expect(page.locator("#registrations-rows")).toContainText("No student matches this filter");
});
