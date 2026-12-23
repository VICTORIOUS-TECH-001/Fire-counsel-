import { test, expect, json } from "./fixtures.mjs";

const STUDENT = { firebase_uid: "stu-1", full_name: "Ada <b>Obi</b>", email: "ada@example.invalid", institution_request: "Coast University", account_status: "active", created_at: "2026-01-02T00:00:00Z" };
const PENDING = { firebase_uid: "stu/2", full_name: "Bola Ade", email: "bola@example.invalid", university_id: "u-1", institution_name: "University of Lagos", academic_level: "200 Level", joined_at: "2026-01-03T00:00:00Z" };

/** The signed-in suite, with every /api/v1/sas reply made here. */
async function openSuite(page, { scope = "platform", replies = {} } = {}) {
  const calls = [];
  await page.route("**/firebase/auth-client.mjs", (route) => route.fulfill({ contentType: "text/javascript", body: `
    export const firebaseAuth = { currentUser: { uid: "admin" } };
    export const onAuthStateChanged = (_auth, callback) => queueMicrotask(() => callback(firebaseAuth.currentUser));
    export const getApiAuthorizationHeader = async () => ({ Authorization: "Bearer synthetic" });` }));
  await page.route("**/api/v1/sas/**", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/api/v1/sas", "");
    calls.push({ method: route.request().method(), path, query: Object.fromEntries(url.searchParams), body: route.request().postDataJSON() });
    if (replies[path]) return replies[path](route);
    const students = { total: 1, completed_profiles: 0, incomplete_profiles: 1, profile_completion_rate: 0, active_students: 0, suspended_accounts: 0, new_today: 0, new_this_month: 1 };
    return json(route, { data: {
      "/overview": { scope, students, plans: { active_premium: 0, expired_premium: 0, free: 1 }, institutions: { total: 1, active: 1, pending: 0, verified: 1, by_state: [] }, premium: {}, registration_growth: [], by_level: [], by_institution: [] },
      "/students": { students: [STUDENT], total: 1, limit: 25, offset: 0 },
      "/institutions": { institutions: [], total: 0, limit: 25, offset: 0 },
      "/registrations/memberships": [PENDING],
      "/premium/stats": {}
    }[path] ?? [] });
  });
  await page.goto("./sas.html");
  await expect(page.locator("#sas-app")).toBeVisible();
  return calls;
}
const section = (page, name) => page.locator(`[data-sas="${name}"]`).first().evaluate((tab) => tab.click());

test("an administrator confirms who belongs to an institution", async ({ page }) => {
  let waiting = [PENDING];
  const calls = await openSuite(page, { replies: {
    "/registrations/memberships": (route) => json(route, { data: waiting }),
    "/students/stu%2F2/membership": (route) => { waiting = []; return json(route, { data: {} }); }
  } });
  await section(page, "registration");
  const row = page.locator("#sas-member-table tbody tr");
  await expect(row).toContainText("University of Lagos");
  await row.getByRole("button", { name: "Confirm" }).click();
  await expect(row).toHaveText("No memberships are waiting.");
  expect(calls.find((call) => call.method === "POST").body).toEqual({ university_id: "u-1", status: "active" });
});

test("an institution administrator sees who is waiting, without buttons they may not use", async ({ page }) => {
  await openSuite(page, { scope: "institution" });
  await section(page, "registration");
  await expect(page.locator("#sas-member-table tbody tr")).toContainText("Bola Ade");
  await expect(page.locator("#sas-member-table button")).toHaveCount(0);
});

test("the export follows the filters, and a failed export is a message, not a file", async ({ page }) => {
  const downloads = [];
  page.on("download", (download) => downloads.push(download.suggestedFilename()));
  let fail = true;
  const calls = await openSuite(page, { replies: { "/students/export": (route) => fail
    ? json(route, { error: "The server could not complete that request." }, 500)
    : route.fulfill({ contentType: "text/csv", body: "full_name\nAda" }) } });
  await section(page, "students");
  await expect(page.locator("#sas-stu-table tbody tr")).toContainText("Ada <b>Obi</b>");
  await expect(page.locator("#sas-stu-table tbody em")).toHaveText("(requested: Coast University)");
  await page.locator("#sas-stu-plan").selectOption("premium");
  await page.locator("#sas-stu-export").click();
  await expect(page.locator(".sas-toast")).toHaveText("The server could not complete that request.");
  expect(downloads).toEqual([]);
  fail = false;
  await page.locator("#sas-stu-export").click();
  await expect.poll(() => downloads).toEqual(["fire-counsel-students.csv"]);
  expect(calls.filter((call) => call.path === "/students/export").at(-1).query.plan).toBe("premium");
});

test("the Premium section searches with its own search box", async ({ page }) => {
  const calls = await openSuite(page);
  await section(page, "premium");
  await page.locator("#sas-prem-q").fill("ada");
  await expect.poll(() => calls.filter((call) => call.path === "/students").at(-1)?.query.q).toBe("ada");
});
