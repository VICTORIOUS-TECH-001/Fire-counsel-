// The Library is one shelf. The student workspace shows the real library page
// (library.html) inside the tab, and a case saved in the Case Portal is a real
// document in that same local library, readable without a connection.
import { test, expect, stubAuth, student, json } from "./fixtures.mjs";

const CASE = {
  id: "11111111-1111-4111-8111-111111111111",
  slug: "storer-v-manchester-city-council-1974",
  case_name: "Storer v Manchester City Council",
  citation: "[1974] 3 All ER 824",
  court: "Court of Appeal",
  jurisdiction: "United Kingdom",
  year: 1974,
  subject_area: "Contract",
  summary: "A signed agreement can conclude a contract without a later exchange.",
  material_facts: "The council sent a simple agreement for sale for signature.",
  legal_issues: "Was a contract concluded by signing and returning the agreement?",
  decision: "The appeal was dismissed.",
  ratio_decidendi: "The parties' outward words and acts determine whether they agreed.",
  obiter_dicta: "A blank administrative date did not defeat this bargain.",
  full_text: "Full judgment text available to students offline.",
  topics: ["Contract"],
  keywords: ["offer", "acceptance"],
  bench: "Lord Denning MR",
  portal_status: "published",
  verification_status: "verified",
  views: 4,
  file_path: `/case-files/${"storer-v-manchester-city-council-1974"}.pdf`,
  offline_pdf_url: "/cases/files/storer-v-manchester-city-council-1974.pdf",
};

async function stubPublishedCases(page) {
  await page.route("**/api/v1/public/cases**", route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/v1/public/cases") {
      return json(route, {
        data: { cases: [CASE], total: 1, page: 1, limit: 48, sample: false, facets: { courts: [], topics: [], years: [] }, filters: {}, base_url: "http://127.0.0.1:8081" },
      });
    }
    return json(route, { data: { case: CASE, related: [] } });
  });
}

const libraryDocuments = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open("fire-counsel-library");
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const all = request.result.transaction("documents").objectStore("documents").getAll();
    all.onsuccess = () => { request.result.close(); resolve(all.result); };
  };
}));

test("the workspace Library tab shows the real library without a second menu", async ({ page }) => {
  await stubAuth(page, { user: student });
  await page.goto("/library.html?embed=1");
  await expect(page.locator("body[data-ready]")).toBeAttached();
  await expect(page.locator("body")).toHaveClass(/is-embed/);
  await expect(page.locator("#lib-menu")).toBeHidden();
  await expect(page.locator("#lib-menu-btn")).toBeHidden();
  await expect(page.locator("#shelf-hero")).toBeVisible();
  await expect(page.locator(".lib-card").first()).toBeVisible();
  // The workspace search box hands its words to the library's own search.
  await page.goto("/library.html?embed=1&q=case");
  await expect(page.locator("body[data-ready]")).toBeAttached();
  await expect(page.locator("#search-input")).toHaveValue("case");
});

test("a case saved in the Case Portal is a document in the library, and it opens from local storage", async ({ page, context }) => {
  await stubAuth(page, { user: student });
  await stubPublishedCases(page);
  await context.route("**/cases/files/*.pdf", route => route.fulfill({ status: 404, body: "" }));

  await page.goto("/cases/");
  await page.getByRole("button", { name: /^Save Storer v Manchester City Council$/ }).first().click();
  await expect(page.getByText(/Saved to your study list and Library/)).toBeVisible();

  const stored = await libraryDocuments(page);
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({
    id: "case-storer-v-manchester-city-council-1974",
    title: "Storer v Manchester City Council",
    format: "md",
    textRead: true,
    savedFrom: "case-portal",
  });
  expect(stored[0].text).toContain("## Ratio decidendi");
  expect(stored[0].text).toContain("outward words and acts");
  // Saved on purpose: a starred material in the shelf, in the reading queue.
  expect(stored[0].favoriteAt).toBeTruthy();

  await page.goto("/library.html");
  await expect(page.locator("body[data-ready]")).toBeAttached();
  const card = page.locator(".lib-card").filter({ has: page.getByRole("heading", { name: "Storer v Manchester City Council", exact: true }) });
  await expect(card).toBeVisible();
  await card.getByRole("heading").getByRole("link").click();
  await expect(page.locator("#reader-title")).toHaveText("Storer v Manchester City Council");
  await expect(page.locator("#paper")).toContainText("outward words and acts");
  await expect(page.locator("#paper")).toContainText("Full judgment text available to students offline.");

  // Un-saving takes it out of the shelf without destroying what was written in it.
  await page.goto("/cases/");
  await page.getByRole("button", { name: /^Remove Storer v Manchester City Council from saved$/ }).first().click();
  await expect.poll(async () => (await libraryDocuments(page))[0]?.deletedAt ?? null).not.toBeNull();
});
