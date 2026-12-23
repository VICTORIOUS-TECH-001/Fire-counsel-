import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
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

const backend = createRequire(new URL("../../backend/package.json", import.meta.url));

async function pdfFile(pages) {
  const { PDFDocument, StandardFonts } = backend("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) pdf.addPage([595, 842]).drawText(text, { x: 40, y: 780, size: 14, font });
  return Buffer.from(await pdf.save());
}
async function docxFile(paragraphs) {
  const { Document, Packer, Paragraph } = backend("docx");
  return Packer.toBuffer(new Document({ sections: [{ children: paragraphs.map((text) => new Paragraph(text)) }] }));
}
async function epubFile() {
  const zip = new (backend("jszip"))();
  zip.file("META-INF/container.xml", '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
  zip.file("OEBPS/content.opf", '<package><manifest><item id="b" href="two.xhtml"/><item id="a" href="one.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>');
  zip.file("OEBPS/one.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hidden title</title></head><body><h1>Offer</h1><p>An offer is a promise.</p></body></html>');
  zip.file("OEBPS/two.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Acceptance&nbsp;must be final.</p></body></html>');
  return zip.generateAsync({ type: "nodebuffer" });
}
const card = (page, title) => page.locator(".lib-card").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const paragraphs = (page) => page.locator("#paper p").allTextContents();

test("a static copy without /vendor reads files with the engines from the CDN", async ({ page }) => {
  const engine = (file) => readFileSync(new URL(`../../backend/node_modules/${file}`, import.meta.url));
  const script = (file) => (route) => route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: engine(file) });
  await page.route("**/vendor/**", (route) => route.fulfill({ status: 404, contentType: "text/html", body: "Not found" }));
  await page.context().route("https://cdn.jsdelivr.net/npm/jszip@*/dist/jszip.min.js", script("jszip/dist/jszip.min.js"));
  await page.context().route("https://cdn.jsdelivr.net/npm/pdfjs-dist@*/build/pdf.min.mjs", script("pdfjs-dist/legacy/build/pdf.min.mjs"));
  await page.context().route("https://cdn.jsdelivr.net/npm/pdfjs-dist@*/build/pdf.worker.min.mjs", script("pdfjs-dist/legacy/build/pdf.worker.min.mjs"));
  for (const [name, buffer] of [["static.docx", await docxFile(["From a static copy."])], ["static-pdf.pdf", await pdfFile(["From a static copy."])]]) {
    const title = name.replace(/\.\w+$/, "");
    await page.goto("/library.html");
    await expect(page.locator(".lib-card").first()).toBeVisible();
    await page.locator("#file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
    await expect(page.locator(".lib-toast")).toHaveText(`Added ${title}`);
  }
});

// These run against the Express server itself: its Content Security Policy is
// what used to block the PDF, EPUB and Word engines, and the preview server on
// 8081 does not send one.
test.describe("on the production server", () => {
  test.use({ baseURL: "http://127.0.0.1:4001" });

  async function open(page, title) {
    await page.goto("/library.html");
    await card(page, title).getByRole("link", { name: "Open in reader.to" }).click();
    await expect(page.locator("#reader-title")).toHaveText(title);
  }
  async function importFile(page, name, buffer) {
    await page.goto("/library.html");
    await expect(page.locator(".lib-card").first()).toBeVisible();
    await page.locator("#file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
    await expect(card(page, name.replace(/\.\w+$/, ""))).toBeVisible();
  }

  test("imports the text of PDF, Word and EPUB files, one paragraph at a time", async ({ page }) => {
    await importFile(page, "contract.pdf", await pdfFile(["Consideration must be sufficient.", "Second page."]));
    await expect(page.locator(".lib-toast")).toHaveText("Added contract");
    await open(page, "contract");
    expect(await paragraphs(page)).toEqual(["Consideration must be sufficient.", "Second page."]);

    // Pages mode draws the page itself, not a blank sheet.
    await page.locator("#pages-mode").check();
    await expect(page.locator(".lib-pdf-page")).toHaveCount(2);
    await expect.poll(() => page.locator(".lib-pdf-page").first().evaluate((canvas) =>
      canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 0 && value < 80))).toBe(true);

    await importFile(page, "notes.docx", await docxFile(["The first point.", "The second point."]));
    await open(page, "notes");
    expect(await paragraphs(page)).toEqual(["The first point.", "The second point."]);

    await importFile(page, "book.epub", await epubFile());
    await open(page, "book");
    expect(await paragraphs(page)).toEqual(["Offer", "An offer is a promise.", "Acceptance must be final."]);
  });

  test("says when a file could not be read, then reads it on the next visit", async ({ page }) => {
    await page.route("**/vendor/jszip/**", (route) => route.abort("internetdisconnected"));
    await importFile(page, "offline.docx", await docxFile(["Saved while offline."]));
    await expect(page.locator(".lib-toast")).toContainText("its text could not be read");
    await page.unroute("**/vendor/jszip/**");
    await open(page, "offline");
    expect(await paragraphs(page)).toEqual(["Saved while offline."]);
    await page.goto("/library.html");
    await expect(card(page, "offline")).toContainText("min read");
  });

  /** Waits until IndexedDB, not just the page, holds at least this progress. */
  const saved = (page, progress) => expect.poll(() => page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.open("fire-counsel-library");
    request.onsuccess = () => {
      const all = request.result.transaction("documents").objectStore("documents").getAll();
      all.onsuccess = () => { request.result.close(); resolve(Math.max(...all.result.map((doc) => doc.progress || 0))); };
    };
  }))).toBeGreaterThanOrEqual(progress);

  test("remembers how far each document was read", async ({ page }) => {
    const long = Array.from({ length: 120 }, (_, index) => `Paragraph ${index + 1} of a long judgment about offer and acceptance.`).join("\n\n");
    await importFile(page, "judgment.txt", Buffer.from(long));
    await open(page, "judgment");
    await expect(page.locator("#paper p")).toHaveCount(120);
    await page.locator("#paper p").nth(60).evaluate((node) => node.scrollIntoView({ block: "end" }));
    await saved(page, 0.4);
    await page.goto("/library.html");
    await expect(card(page, "judgment").locator(".lib-status")).toHaveText("reading");
    const width = await card(page, "judgment").locator(".lib-progress i").evaluate((bar) => parseInt(bar.style.width, 10));
    expect(width).toBeGreaterThan(40);
    expect(width).toBeLessThan(65);

    // Reaching the end of the text finishes it, and going back does not undo that.
    await open(page, "judgment");
    await page.locator("#paper p").last().evaluate((node) => node.scrollIntoView({ block: "end" }));
    await saved(page, 0.95);
    await page.goto("/library.html");
    await expect(card(page, "judgment").locator(".lib-status")).toHaveText("finished");
  });

  test("a backup brings back text, notes, highlights and progress, and keeps stored files", async ({ page }) => {
    await importFile(page, "case.txt", Buffer.from("The court held that acceptance must be communicated."));
    await importFile(page, "statute.pdf", await pdfFile(["Section 1 applies to every contract."]));
    await open(page, "case");
    await page.locator("#paper p").first().evaluate((node) => {
      const range = document.createRange();
      range.setStart(node.firstChild, 4); range.setEnd(node.firstChild, 9);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    await page.locator("#selection-bar [data-action=highlight]").click();
    await expect(page.locator("#paper mark")).toHaveText("court");
    page.once("dialog", (dialog) => dialog.accept("Compare the postal rule"));
    await page.locator("#note-add").click();
    await expect(page.locator("#reader-items")).toContainText("Compare the postal rule");

    await page.goto("/library.html");
    await expect(card(page, "case")).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#backup-export").click()]);
    const backup = readFileSync(await download.path());

    await card(page, "case").getByRole("button", { name: "Trash" }).click();
    await page.locator("#status-chips [data-status=trash]").click();
    page.once("dialog", (dialog) => dialog.accept());
    await card(page, "case").getByRole("button", { name: "Delete permanently" }).click();
    await expect(card(page, "case")).toHaveCount(0);

    await page.locator("#backup-input").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backup });
    await expect(page.locator(".lib-toast")).toContainText("Backup imported");
    await open(page, "case");
    await expect(page.locator("#paper mark")).toHaveText("court");
    await expect(page.locator("#reader-items")).toContainText("Compare the postal rule");

    // The PDF was never deleted, so its original pages must still be there.
    await open(page, "statute");
    await page.locator("#pages-mode").check();
    await expect(page.locator(".lib-pdf-page")).toHaveCount(1);
  });

  test("Listen goes on from where it was paused, also after the page was closed", async ({ page }) => {
    // Headless browsers have no voices: the test ends each sentence itself.
    await page.addInitScript(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      let current = null;
      const end = () => { const ended = current; current = null; ended?.onend(); };
      window.finishSentence = end;
      Object.defineProperty(window, "speechSynthesis", { value: { speak(utterance) { current = utterance; window.spoken.push(utterance.text); }, cancel: end } });
    });
    const spoken = () => page.evaluate(() => window.spoken);
    const finish = () => page.evaluate(() => window.finishSentence());
    const place = (value) => expect.poll(() => page.evaluate(() => new Promise((resolve) => {
      const request = indexedDB.open("fire-counsel-library");
      request.onsuccess = () => {
        const all = request.result.transaction("documents").objectStore("documents").getAll();
        all.onsuccess = () => { request.result.close(); resolve(all.result.find((doc) => doc.title === "speech").listenAt); };
      };
    }))).toBe(value);
    const play = page.locator("#listen-play");
    await importFile(page, "speech.txt", Buffer.from("First sentence. Second sentence. Third sentence."));
    await open(page, "speech");
    await play.click();
    await finish();
    await play.click(); // pause in the middle of the second sentence
    await expect(play).toHaveText("▶ Listen");
    await play.click();
    expect(await spoken()).toEqual(["First sentence.", "Second sentence.", "Second sentence."]);
    await finish();
    await place(2);

    await open(page, "speech");
    await play.click();
    expect(await spoken()).toEqual(["Third sentence."]);
    await finish(); // the end: the next time starts over
    await expect(play).toHaveText("▶ Listen");
    await play.click();
    await finish();
    await page.locator("#listen-stop").click();
    await play.click();
    expect(await spoken()).toEqual(["Third sentence.", "First sentence.", "Second sentence.", "First sentence."]);
  });

  test("a shared reader address opens the document stored in this browser", async ({ page }) => {
    await importFile(page, "linked.txt", Buffer.from("Opened from its own address."));
    const href = await card(page, "linked").getByRole("link", { name: "Open in reader.to" }).getAttribute("href");
    await page.goto(`/reader/${new URL(href, page.url()).searchParams.get("doc")}`);
    await expect(page.locator("#paper")).toHaveText("Opened from its own address.");
  });
});
