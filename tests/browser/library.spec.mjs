import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test, expect, expectNoHorizontalOverflow, stubAuth, student } from "./fixtures.mjs";

const backend = createRequire(new URL("../../backend/package.json", import.meta.url));

// --- Files to add -----------------------------------------------------------------------------

async function pdfFile(pages) {
  const { PDFDocument, StandardFonts } = backend("pdf-lib");
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const text of pages) pdf.addPage([595, 842]).drawText(text, { x: 40, y: 780, size: 14, font });
  return Buffer.from(await pdf.save());
}
/** A PDF whose pages are pictures, as a scanner makes them. */
async function scanFile(pictures) {
  const { PDFDocument } = backend("pdf-lib");
  const pdf = await PDFDocument.create();
  for (const picture of pictures) pdf.addPage([600, 300]).drawImage(await pdf.embedPng(picture), { x: 0, y: 0, width: 600, height: 300 });
  return Buffer.from(await pdf.save());
}
async function docxFile(paragraphs) {
  const { Document, HeadingLevel, Packer, Paragraph, TextRun } = backend("docx");
  return Packer.toBuffer(new Document({ creator: "Ada Obi", sections: [{ children: paragraphs.map((text) => (text.startsWith("# ") ? new Paragraph({ text: text.slice(2), heading: HeadingLevel.HEADING_1 }) : new Paragraph({ children: [new TextRun({ text, bold: text.startsWith("Bold") })] }))) }] }));
}
function zipFile(entries) {
  const zip = new (backend("jszip"))();
  for (const [name, body] of Object.entries(entries)) zip.file(name, body);
  return zip.generateAsync({ type: "nodebuffer" });
}
const epubFile = () => zipFile({
  "META-INF/container.xml": '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
  "OEBPS/content.opf": '<package xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:creator>Sagay</dc:creator></metadata><manifest><item id="b" href="two.xhtml"/><item id="a" href="one.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
  "OEBPS/one.xhtml": '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Hidden title</title></head><body><h1>Offer</h1><p>An offer is a promise.</p><script>window.hacked = true</script></body></html>',
  "OEBPS/two.xhtml": '<html xmlns="http://www.w3.org/1999/xhtml"><body><p onclick="window.hacked = true">Acceptance&nbsp;must be final.</p></body></html>',
});
const odtFile = () => zipFile({ "content.xml": '<office:document-content xmlns:office="urn:o" xmlns:text="urn:t"><office:body><office:text><text:h text:outline-level="1">Terms</text:h><text:p>A condition goes<text:s/>to the root.</text:p></office:text></office:body></office:document-content>' });
const pptxFile = () => {
  const slide = (...lines) => `<p:sld xmlns:p="urn:p" xmlns:a="urn:a">${lines.map((line) => `<a:p><a:r><a:t>${line}</a:t></a:r></a:p>`).join("")}</p:sld>`;
  return zipFile({
    "ppt/presentation.xml": '<p:presentation xmlns:p="urn:p" xmlns:r="urn:r"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>',
    "ppt/_rels/presentation.xml.rels": '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>',
    "ppt/slides/slide1.xml": slide("Damages", "Hadley v Baxendale"), "ppt/slides/slide2.xml": slide("Breach", "Four kinds of breach"),
  });
};
const xlsxFile = () => zipFile({
  "xl/workbook.xml": '<workbook xmlns:r="urn:r"><sheets><sheet name="Cases" sheetId="1" r:id="rId1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
  "xl/sharedStrings.xml": "<sst><si><t>Case</t></si><si><t>Year</t></si><si><t>Carlill</t></si></sst>",
  "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1893</v></c></row></sheetData></worksheet>',
});
const picture = async (page, lines) => {
  const blank = await page.context().newPage();
  await blank.setViewportSize({ width: 1200, height: 600 });
  await blank.setContent(`<body style="margin:40px;font:44px/1.5 serif;background:#fff;color:#000">${lines.map((line) => `<p style="margin:0 0 40px">${line}</p>`).join("")}`);
  const image = await blank.screenshot();
  await blank.close();
  return image;
};

// --- The page -------------------------------------------------------------------------------------

// The Library opens only for a signed-in student.
test.beforeEach(({ page }) => stubAuth(page, { user: student }));

const ready = (page) => expect(page.locator("body[data-ready]")).toBeAttached();
const card = (page, title) => page.locator(".lib-card").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
async function addFile(page, name, buffer, title = name.replace(/\.\w+$/, "")) {
  await page.goto("/library.html");
  await ready(page);
  await page.locator("#file-input").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  await expect(card(page, title)).toBeVisible();
  await expect(page.locator(".lib-toast")).toContainText(`Added ${title}`);
}
async function open(page, title) {
  await page.goto("/library.html");
  await card(page, title).getByRole("heading").getByRole("link").click();
  await ready(page);
  await expect(page.locator("#reader-title")).toHaveText(title);
}
const words = (page) => page.locator("#paper [data-page] > *");
/** Selects words as a finger or mouse does. */
async function select(page, text, within = "#paper") {
  await page.evaluate(([needle, selector]) => {
    const walker = document.createTreeWalker(document.querySelector(selector), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.data.indexOf(needle);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at); range.setEnd(node, at + needle.length);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      return;
    }
    throw new Error(`"${needle}" is not on the page`);
  }, [text, within]);
  await expect(page.locator("#selection-bar")).toBeVisible();
}
/** The words that are marked on the page (CSS highlights are not elements). */
const painted = (page, name) => page.evaluate((key) => [...(CSS.highlights.get(key) || [])].map(String).join(""), name);
/** A field of a stored document, read from IndexedDB and not from the page. */
const stored = (page, title, field) => page.evaluate(([name, key]) => new Promise((resolve) => {
  const request = indexedDB.open("fire-counsel-library");
  request.onsuccess = () => {
    const all = request.result.transaction("documents").objectStore("documents").getAll();
    all.onsuccess = () => { request.result.close(); resolve(all.result.find((doc) => doc.title === name)?.[key] ?? null); };
  };
}), [title, field]);

test("the library shows sample documents and opens them in the reader", async ({ page }) => {
  await page.goto("/library.html");
  await expect(page.locator(".lib-hero h2")).toHaveText("Fire Counsel Library");
  await expect(page.locator(".lib-card")).toHaveCount(2); // stored in IndexedDB on the first visit
  await expect(page.locator("#library-count")).toHaveText("2 Documents");
  await page.locator(".lib-card h2 a").first().click();
  await expect(page).toHaveURL(/view=reader&doc=/);
  await expect(page.locator("#reader-view")).toBeVisible();
  await expect(page.locator("#reader-title")).not.toBeEmpty();
  await expect(words(page).first()).toBeVisible();
  // Text size 12, as asked, in points: 16 pixels.
  await expect(page.locator("#paper [data-page] p").first()).toHaveCSS("font-size", "16px");
  await page.getByRole("link", { name: "Back to the library" }).click();
  await expect(page.locator(".lib-card")).toHaveCount(2);
});

test("the reader without a document explains how to pick one and has no Admin link", async ({ page }) => {
  await page.goto("/library.html?view=reader");
  await expect(page.locator("#reader-title")).toHaveText("reader.to");
  await expect(page.locator("#paper")).toContainText("Choose a document");
  await expect(page.locator("a[href*='admin.html']")).toHaveCount(0);
  await page.getByRole("link", { name: "Go to the library" }).click();
  await expect(page.locator("#library-view")).toBeVisible();
});

test("on a phone the menu opens, closes and changes the list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/library.html");
  await ready(page);
  const menu = page.locator("#lib-menu");
  await expect(menu).not.toBeInViewport();
  await page.locator("#lib-menu-btn").click();
  await expect(menu).toBeInViewport();
  await expect(menu.locator("a[href='./publications']")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeInViewport();
  await page.locator("#lib-menu-btn").click();
  await expect(menu.locator("[data-section], #open-settings")).toHaveText(["Active Reading", "My Legal Library", "Saved Materials", "Reading Queue", "Completed Reading", "Contributors", "My Folders", "File Types", "Recently Deleted", "Library Preferences"]);
  await menu.getByRole("link", { name: "Saved Materials" }).click();
  await expect(menu).not.toBeInViewport();
  await expect(page.locator("#shelf-title")).toContainText("Saved Materials");
  await expect(page.locator("#library-empty")).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test("the shelf has saved materials, search, folders and recently deleted documents", async ({ page }) => {
  await addFile(page, "torts.txt", Buffer.from("Donoghue v Stevenson and the snail in the ginger beer."));
  await expect(page.locator(".lib-card h2").first()).toHaveText("torts"); // newest first
  await page.locator("#shelf-sort").click();
  await page.getByRole("dialog").getByRole("button", { name: "Title A to Z" }).click();
  await expect(page.locator("#shelf-sort")).toContainText("Title A to Z");
  await expect(page.locator(".lib-card h2").last()).toHaveText(/^Welcome/);

  const save = page.getByRole("button", { name: "Save torts" });
  await save.click();
  await expect(save).toHaveAttribute("aria-pressed", "true");
  const section = (name) => page.locator("#lib-menu").getByRole("link", { name });
  await section("Saved Materials").click();
  await expect(page.locator(".lib-card h2")).toHaveText(["torts"]);

  await page.locator("#shelf-search").click();
  await page.locator("#search-input").fill("ginger");
  await expect(page.locator(".lib-card h2")).toHaveText(["torts"]); // found inside the text
  await page.locator("#search-input").fill("photosynthesis");
  await expect(page.locator("#library-empty")).toContainText("photosynthesis");

  // What has no button on the card is behind the three dots.
  const more = async (action) => {
    await page.getByRole("button", { name: "More for torts" }).click();
    await page.getByRole("dialog").getByRole("button", { name: action }).click();
  };
  await section("My Legal Library").click();
  await more("Add to Reading Queue");
  await section("Reading Queue").click();
  await expect(page.locator(".lib-card h2")).toHaveText(["torts"]);
  await more("Mark as completed");
  await section("Completed Reading").click();
  await expect(page.locator(".lib-card h2")).toHaveText(["torts"]);
  await more("My Folders");
  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByRole("dialog", { name: "New folder" }).getByRole("textbox").fill("Year two");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await section("My Folders").click();
  await page.getByRole("button", { name: /Year two/ }).click();
  await expect(page.locator(".lib-card h2")).toHaveText(["torts"]);

  await more("Delete");
  await section("Recently Deleted").click();
  await page.getByRole("button", { name: "Restore" }).click();
  await section("My Legal Library").click();
  await expect(card(page, "torts")).toBeVisible();
});

test("Share hands over the document, or saves a copy where the browser cannot share", async ({ page }) => {
  await page.addInitScript(() => { navigator.canShare = () => !window.noSharing; navigator.share = async ({ files, title }) => { window.shared = [title, files[0].name, await files[0].text()]; }; });
  await addFile(page, "torts.txt", Buffer.from("The snail in the bottle."));
  const share = page.getByRole("button", { name: "Share torts" });
  await share.click();
  await expect.poll(() => page.evaluate(() => window.shared)).toEqual(["torts", "torts.txt", "The snail in the bottle."]);
  await page.evaluate(() => { window.noSharing = true; });
  const [download] = await Promise.all([page.waitForEvent("download"), share.click()]);
  expect(download.suggestedFilename()).toBe("torts.txt");
});

test("a static copy without /vendor reads files with the engines from the CDN", async ({ page }) => {
  const engine = (file) => readFileSync(new URL(`../../backend/node_modules/${file}`, import.meta.url));
  const script = (file) => (route) => route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" }, body: engine(file) });
  await page.route("**/vendor/**", (route) => route.fulfill({ status: 404, contentType: "text/html", body: "Not found" }));
  const cdn = (path, file) => page.context().route(`https://cdn.jsdelivr.net/npm/${path}`, script(file));
  await cdn("mammoth@*/mammoth.browser.min.js", "mammoth/mammoth.browser.min.js");
  await cdn("jszip@*/dist/jszip.min.js", "jszip/dist/jszip.min.js");
  await cdn("pdfjs-dist@*/legacy/build/pdf.min.mjs", "pdfjs-dist/legacy/build/pdf.min.mjs");
  await cdn("pdfjs-dist@*/legacy/build/pdf.worker.min.mjs", "pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  await addFile(page, "static.docx", await docxFile(["From a static copy."]));
  await expect(page.locator(".lib-toast")).toHaveText(/^Added static(Open)?$/);
  await addFile(page, "static-pdf.pdf", await pdfFile(["From a static copy."]));
  await open(page, "static-pdf");
  await expect(words(page)).toHaveText(["From a static copy."]);
});

// These run against the Express server itself: its Content Security Policy is
// what used to block the engines, and the preview server on 8081 does not send one.
test.describe("on the production server", () => {
  test.use({ baseURL: "http://127.0.0.1:4001" });

  test("reads PDF, Word, EPUB, PowerPoint, Excel, OpenDocument, RTF, CSV and web pages", async ({ page }) => {
    test.setTimeout(90_000);
    const files = [
      ["contract.pdf", await pdfFile(["Consideration must be sufficient.", "Second page."]), ["Consideration must be sufficient.", "Second page."]],
      ["notes.docx", await docxFile(["# Offer", "Bold point.", "The second point."]), ["Offer", "Bold point.", "The second point."]],
      ["book.epub", await epubFile(), ["Offer", "An offer is a promise.", "Acceptance must be final."]],
      ["slides.pptx", await pptxFile(), ["Breach", "Four kinds of breach", "Damages", "Hadley v Baxendale"]],
      ["terms.odt", await odtFile(), ["Terms", "A condition goes to the root."]],
      ["memo.rtf", Buffer.from("{\\rtf1\\ansi{\\fonttbl{\\f0 Times;}}First line.\\par The client\\'92s claim.\\par}"), ["First line.", "The client’s claim."]],
      ["page.html", Buffer.from("<title>x</title><style>p{}</style><h1>Bail</h1><p>Bail is a right.</p><script>window.hacked = true</script><img src=x onerror='window.hacked = true'>"), ["Bail", "Bail is a right."]],
    ];
    for (const [name, buffer, expected] of files) {
      const title = name.replace(/\.\w+$/, "");
      await addFile(page, name, buffer);
      await open(page, title);
      await expect.poll(async () => (await words(page).allTextContents()).map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean), { message: name }).toEqual(expected);
    }
    for (const [name, buffer] of [["cases.xlsx", await xlsxFile()], ["list.csv", Buffer.from('Case,Year\n"Carlill",1893\n')]]) {
      await addFile(page, name, buffer);
      await open(page, name.replace(/\.\w+$/, ""));
      await expect(page.locator("#paper tr")).toHaveText([/Case\s*Year/, /Carlill\s*1893/]);
    }
    expect(await page.evaluate(() => window.hacked)).toBeUndefined();
    await page.goto("/library.html");
    await expect(card(page, "notes")).toContainText("Ada Obi");
    await expect(card(page, "book")).toContainText("Sagay");
    // The same file is not added twice, and a file with nothing to read is refused.
    await page.locator("#file-input").setInputFiles({ name: "again.csv", mimeType: "text/csv", buffer: Buffer.from('Case,Year\n"Carlill",1893\n') });
    await expect(page.locator(".lib-toast")).toContainText("Already in your library");
    await page.locator("#file-input").setInputFiles({ name: "tool.exe", mimeType: "application/octet-stream", buffer: Buffer.from([77, 90, 0, 0, 1, 2, 3, 0]) });
    await expect(page.locator(".lib-toast")).toContainText("no text or pages");
  });

  test("shows the printed pages of a PDF and marks the same words in both views", async ({ page }) => {
    await addFile(page, "statute.pdf", await pdfFile(["Section 1 applies to every contract.", "Section 2 repeals the old Act."]));
    await open(page, "statute");
    await select(page, "every contract");
    await page.locator("#selection-bar [data-action=highlight]").click();
    await expect.poll(() => painted(page, "fc-orange")).toBe("every contract");
    await page.locator("[data-view=page]").click();
    await expect(page.locator(".lib-pdf-page")).toHaveCount(2);
    await expect.poll(() => page.locator(".lib-pdf-page").first().evaluate((canvas) =>
      canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((value, index) => index % 4 === 0 && value < 80))).toBe(true);
    await expect.poll(() => painted(page, "fc-orange")).toBe("every contract");
    await page.locator("#pager").fill("2");
    await expect(page.locator("#pager-label")).toHaveText("2 of 2");
    await page.locator("[data-view=text]").click();
    await expect(words(page)).toHaveText(["Section 1 applies to every contract.", "Section 2 repeals the old Act."]);
  });

  test("reads the words in a photo and in a scanned PDF", async ({ page }) => {
    test.setTimeout(120_000);
    const photo = await picture(page, ["The court dismissed the appeal.", "Costs follow the event."]);
    await addFile(page, "photo.png", photo);
    await open(page, "photo");
    await expect(page.locator(".lib-picture")).toHaveCount(1); // the picture itself, while its words are read
    await expect(page.locator(".lib-toast")).toContainText("The words have been read", { timeout: 60_000 });
    await page.getByRole("button", { name: "Show the text" }).click();
    await expect(words(page)).toHaveText(["The court dismissed the appeal.", "Costs follow the event."]);

    await addFile(page, "scan.pdf", await scanFile([photo, await picture(page, ["Leave to appeal is refused."])]));
    await open(page, "scan");
    await expect.poll(() => stored(page, "scan", "text"), { timeout: 60_000 }).toMatch(/^The court dismissed the appeal\.\s+Costs follow the event\.\fLeave to appeal is refused\.$/);
    // The words are kept: the library can search them and nothing is read twice.
    await page.goto("/library.html");
    await page.locator("#shelf-search").click();
    await page.locator("#search-input").fill("leave to appeal");
    await expect(page.locator(".lib-card h2")).toHaveText(["scan"]);
  });

  test("says when a file could not be read, then reads it when it is opened", async ({ page }) => {
    await page.route("**/vendor/**", (route) => route.abort("internetdisconnected"));
    await addFile(page, "offline.docx", await docxFile(["Saved while offline."]));
    await expect(page.locator(".lib-toast")).toContainText("its text could not be read");
    await page.unroute("**/vendor/**");
    await open(page, "offline");
    await expect(words(page)).toHaveText(["Saved while offline."]);
  });

  test("goes on where each document was left", async ({ page }) => {
    const long = Array.from({ length: 160 }, (_, index) => `Paragraph ${index + 1} of a long judgment about offer and acceptance.`).join("\n\n");
    await addFile(page, "judgment.txt", Buffer.from(long));
    await open(page, "judgment");
    const paragraph = (number) => page.locator("#paper p", { hasText: `Paragraph ${number} of` });
    await paragraph(80).evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + scrollY - document.querySelector("#reader-top").offsetHeight - 10));
    await expect.poll(() => stored(page, "judgment", "progress")).toBeGreaterThan(0.45);
    await page.goto("/library.html?section=reading");
    await expect(card(page, "judgment").locator(".lib-track")).toHaveAttribute("aria-label", /^(4[5-9]|5\d)% read$/);
    await open(page, "judgment");
    await expect(paragraph(80)).toBeInViewport();
    await expect(paragraph(40)).not.toBeInViewport();

    // The end of the text finishes it, and going back does not undo that.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => stored(page, "judgment", "finishedAt")).toBeGreaterThan(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.goto("/library.html?section=finished");
    await expect(card(page, "judgment")).toBeVisible();
  });

  test("finds words, lists headings, changes the letters and answers from the document", async ({ page }) => {
    const text = `# Offer\n\nAn offer is a promise to be bound.\n\n${"Filler sentence about nothing at all.\n\n".repeat(60)}# Revocation\n\nAn offer may be revoked at any time before acceptance.`;
    await addFile(page, "guide.md", Buffer.from(text));
    await open(page, "guide");
    await page.locator("#find-open").click();
    await page.locator("#find-input").fill("an  OFFER");
    await expect(page.locator("#find-count")).toHaveText("1 of 2");
    await page.locator("#find-next").click();
    await expect(page.locator("#find-count")).toHaveText("2 of 2");
    await expect(page.locator("#paper p").last()).toBeInViewport();
    await page.locator("#find-close").click();

    await page.locator("#open-contents").click();
    await expect(page.locator(".lib-contents li")).toHaveCount(2);
    await page.locator(".lib-contents").getByRole("button", { name: /Offer/ }).click();
    await expect(page.getByRole("heading", { name: "Offer", exact: true })).toBeInViewport();

    await page.locator("#open-display").click();
    await expect(page.locator("#text-size")).toHaveText("12");
    await page.getByRole("button", { name: "Larger text" }).click();
    await page.getByRole("button", { name: "Sepia" }).click();
    await page.keyboard.press("Escape");
    await page.reload();
    await ready(page);
    await expect(page.locator("body")).toHaveAttribute("data-theme", "sepia");
    await expect(page.locator("#paper p").first()).toHaveCSS("font-size", "17.3333px");

    await page.locator("#open-ask").click();
    await page.locator("#ask-input").fill("When can an offer be revoked?");
    await page.locator("#ask-submit").click();
    await expect(page.locator("#ask-answer .lib-passage").first()).toContainText("An offer may be revoked at any time before acceptance.[s1]");
    await expect(page.locator("#ask-answer a")).toHaveAttribute("href", /^\.\/ai\.html\?q=When%20can%20an%20offer%20be%20revoked/);
    await page.locator("#ask-input").fill("quantum telescope");
    await page.locator("#ask-submit").click();
    await expect(page.locator("#ask-answer")).toContainText("does not say anything about that");
    await page.keyboard.press("Escape");

    await page.locator("#open-study").click();
    await page.locator("#flashcards-generate").click();
    await expect(page.locator("#flashcard-front")).toContainText("____");
    await page.getByRole("button", { name: "Show the answer" }).click();
    await expect(page.locator("#flashcard-back")).toBeVisible();
    await page.keyboard.press("Escape");

    await page.locator("#open-rsvp").click();
    // Speed reading shows phrases, and starts at the top of what is on the screen.
    const phrase = page.locator("#rsvp-phrase");
    const first = await phrase.textContent();
    await page.locator("#rsvp-start").click();
    await expect(phrase).not.toHaveText(first);
    await expect(phrase).toHaveText(/^\S+(?: \S+){1,4}$/);
  });

  test("a backup brings back text, notes, highlights and progress, and keeps stored files", async ({ page }) => {
    await addFile(page, "case.txt", Buffer.from("The court held that acceptance must be communicated."));
    await addFile(page, "statute.pdf", await pdfFile(["Section 1 applies to every contract."]));
    await open(page, "case");
    await select(page, "court");
    await page.locator("#selection-bar [data-colour=blue]").click();
    await page.locator("#selection-bar [data-action=highlight]").click();
    await expect.poll(() => painted(page, "fc-blue")).toBe("court");
    await select(page, "acceptance");
    await page.locator("#selection-bar [data-action=note]").click();
    await page.getByRole("dialog").getByRole("textbox").fill("Compare the postal rule");
    await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
    await page.locator("#open-marks").click();
    await expect(page.getByRole("dialog")).toContainText("Compare the postal rule");

    await page.goto("/library.html");
    await ready(page);
    await page.locator("#open-settings").click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#backup-export").click()]);
    const backup = readFileSync(await download.path());
    await page.keyboard.press("Escape");

    await page.getByRole("button", { name: "More for case" }).click();
    await page.getByRole("button", { name: /^Delete/ }).click();
    await page.locator("#lib-menu [data-section=trash]").click();
    await card(page, "case").getByRole("button", { name: "Delete for good" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
    await expect(card(page, "case")).toHaveCount(0);

    await page.locator("#backup-input").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backup });
    await expect(page.locator(".lib-toast")).toContainText("Backup imported");
    await open(page, "case");
    await expect.poll(() => painted(page, "fc-blue")).toBe("court");
    await page.locator("#open-marks").click();
    await expect(page.getByRole("dialog")).toContainText("Compare the postal rule");

    // The PDF was never deleted, so its original pages must still be there.
    await open(page, "statute");
    await page.locator("[data-view=page]").click();
    await expect(page.locator(".lib-pdf-page")).toHaveCount(1);
  });

  // The real voice is a 108 MB download, so the worker is replaced: it keeps empty
  // files under the right names and answers each sentence with half a second of silence.
  const voiceWorker = (starts, { answers = Infinity } = {}) => (route) => route.fulfill({
    contentType: "text/javascript", headers: { "cross-origin-embedder-policy": "require-corp" },
    body: `import { KOKORO_BYTES, KOKORO_CACHE, KOKORO_FILES } from "./library-kokoro.mjs";
      const log = new BroadcastChannel("spoken");
      let made = 0;
      onmessage = async ({ data }) => {
        if (data.type === "speak") {
          log.postMessage(data.voice + ": " + data.text);
          made += 1;
          // A slow phone answers only the first sentences: the rest wait their turn.
          if (made > ${Number(answers)}) return;
          postMessage({ type: "audio", id: data.id, samples: new Float32Array(12000), ms: 50 });
        }
        if (data.type !== "load") return;
        log.postMessage("threads " + data.threads);
        const cache = await caches.open(KOKORO_CACHE);
        const url = KOKORO_FILES.engine.url;
        if (!await cache.match(url)) {
          postMessage({ type: "progress", loaded: 46e6 });
          await new Promise((resolve) => setTimeout(resolve, 600));
          for (const file of [...KOKORO_FILES.model, KOKORO_FILES.engine, ...KOKORO_FILES.voices]) await cache.put(file.url, new Response(""));
        }
        postMessage({ type: "progress", loaded: KOKORO_BYTES, starting: true });
        if ((${starts})(data)) postMessage({ type: "ready" });
      };`,
  });
  const hearWorker = (page) => page.addInitScript(() => { window.spoken = []; new BroadcastChannel("spoken").onmessage = ({ data }) => window.spoken.push(data); });
  const heard = (page) => page.evaluate(() => window.spoken);
  // The same log also holds what the engine was asked and what it made
  // ("threads 4", "bf_emma: …"); the device voice's sentences are the rest.
  const spokenByDevice = async (page) => (await page.evaluate(() => window.spoken))
    .filter((line) => !line.startsWith("threads ") && !/^bf_[a-z0-9]+: /.test(line));

  test("Kokoro is downloaded once, reads aloud, follows the text and keeps its place", async ({ page }) => {
    await hearWorker(page);
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => true));
    await addFile(page, "speech.txt", Buffer.from("First sentence here. Second sentence here. Third sentence here. Fourth sentence here."));
    await card(page, "speech").getByRole("link", { name: "Listen to speech" }).click();
    const box = page.locator(".lib-download");
    await expect(box).toContainText("108 MB once");
    await page.getByRole("button", { name: /Emma/ }).click();
    await expect(box).toContainText("46 of 108 MB");
    await expect(box).toContainText("The voices are ready");
    await page.getByRole("button", { name: "Start listening" }).click();
    await expect(page.locator("#player-text")).toHaveText("Second sentence here.", { timeout: 15_000 });
    await expect.poll(() => painted(page, "fc-spoken")).toBe("Second sentence here.");
    await page.locator("#player-play").click();
    await expect(page.locator("#player-play")).toHaveAttribute("aria-label", "Play");
    expect((await heard(page)).filter((line) => !line.startsWith("threads"))[0]).toBe("bf_emma: First sentence here.");
    await page.locator("#player-next").click();
    const place = await stored(page, "speech", "listen");
    expect(place.at).toBeGreaterThan(0);

    // Closing the page keeps the place and the voice; nothing is asked again. What was
    // spoken before is kept too, so it plays although this time the engine never starts.
    await page.unroute("**/library-voice-worker.mjs");
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => false));
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await expect(page.locator("#player-text")).toHaveText(/^(Second|Third) sentence here\.$/, { timeout: 15_000 });
    await expect(page.locator("#player-voice")).toContainText("Emma");
    await expect(page.locator("#player-text")).toHaveText("Finished", { timeout: 15_000 });
    expect((await heard(page)).filter((line) => !line.startsWith("threads"))).toEqual([]);

    // A document that is deleted for good leaves no speech behind.
    await page.goto("/library.html");
    await page.getByRole("button", { name: "More for speech" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
    await page.locator("#lib-menu [data-section=trash]").click();
    await card(page, "speech").getByRole("button", { name: "Delete for good" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Delete/ }).click();
    await expect.poll(() => page.evaluate(() => caches.has("fire-counsel-speech-v1"))).toBe(false);
  });

  test("the whole document is saved as one audio file from the Listen sheet", async ({ page }) => {
    await hearWorker(page);
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => true));
    await addFile(page, "speech.txt", Buffer.from("First sentence here. Second sentence here. Third sentence here."));
    await card(page, "speech").getByRole("link", { name: "Listen to speech" }).click();
    await page.getByRole("button", { name: /Emma/ }).click();
    await expect(page.locator(".lib-download")).toContainText("The voices are ready");

    // The sheet turns the open document into one MP3 with the voice just
    // chosen. Making it takes minutes on a real document, and a phone only
    // starts a download from a fresh tap, so saving is its own step.
    const sheet = page.getByRole("dialog");
    await expect(sheet).toContainText("Save as audio");
    await sheet.getByRole("button", { name: "Make audio file" }).click();
    const save = sheet.getByRole("button", { name: "Save speech.mp3" });
    await expect(save).toBeVisible({ timeout: 15_000 });
    const finished = page.waitForEvent("download");
    await save.click();
    const download = await finished;
    expect(download.suggestedFilename()).toBe("speech.mp3");
    const mp3 = readFileSync(await download.path());
    expect(mp3[0]).toBe(0xff, "an MP3 frame starts with the sync byte");
    expect(mp3[1] & 0xe0).toBe(0xe0, "and carries its seven sync bits");
    expect(mp3.length).toBeGreaterThan(500, "three sentences of real audio, compressed");
    await expect(page.locator(".lib-toast")).toContainText("Audio file saved");
    // The button comes back for another file, and every sentence was made once.
    await expect(sheet.getByRole("button", { name: "Make audio file" })).toBeVisible();
    expect((await heard(page)).filter((line) => !line.startsWith("threads"))).toEqual([
      "bf_emma: First sentence here.",
      "bf_emma: Second sentence here.",
      "bf_emma: Third sentence here.",
    ]);
  });

  test("a voice download that breaks off goes on from where it was", async ({ page }) => {
    const asked = [];
    await page.context().route(/cdn\.jsdelivr\.net|huggingface\.co/, (route) => {
      const part = Number(route.request().url().match(/part(\d)\.bin$/)?.[1] ?? 9);
      asked.push(part);
      const headers = { "access-control-allow-origin": "*", "cross-origin-resource-policy": "cross-origin" };
      return route.fulfill(part < 2 ? { headers, body: Buffer.alloc(17825792) } : { status: 404, headers, body: "" });
    });
    await addFile(page, "speech.txt", Buffer.from("First sentence here."));
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await page.getByRole("button", { name: "Download (108 MB)" }).click();
    await expect(page.locator(".lib-download")).toContainText("The download stopped", { timeout: 20_000 });
    // The engine and two parts of the model are here, also after the page was closed.
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await expect(page.locator(".lib-download")).toContainText("Finish the voice download");
    // The engine and two model parts are kept, so only the rest is left: the
    // name carries that figure, whatever it is after a change of file sizes.
    await page.getByRole("button", { name: /^Download \(\d+ MB\)$/ }).click();
    await expect(page.locator(".lib-download")).toContainText("The download stopped", { timeout: 20_000 });
    expect(asked.filter((part) => part < 2)).toEqual([0, 1]);
  });

  test("sentences waiting their turn are not taken for a dead engine", async ({ page }) => {
    // Listen prepares six sentences ahead. On a phone the one being made runs
    // past any flat allowance, and the queue behind it used to be called dead
    // at the same moment the first was asked for: Kokoro was restarted with one
    // core, the sentence being waited on was thrown away, and the reading
    // stopped with "Making the next sentence…" on screen.
    await page.clock.install();
    await page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 }));
    await hearWorker(page);
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => true, { answers: 1 }));
    await addFile(page, "slow.txt", Buffer.from("One sentence here. Two sentence here. Three sentence here. Four sentence here. Five sentence here. Six sentence here."));
    await card(page, "slow").getByRole("link", { name: "Listen to slow" }).click();
    await page.getByRole("button", { name: /Emma/ }).click();
    await expect(page.locator(".lib-download")).toContainText("The voices are ready");
    await page.getByRole("button", { name: "Start listening" }).click();
    await expect(page.locator("#player-text")).toHaveText(/^[A-Z]\w+ sentence here\.$/);

    // Six sentences were prepared; the ones behind the first wait their turn.
    // (Fifty seconds: past the old flat allowance, short of the minute after
    // which the device voice takes over.)
    await page.clock.runFor(50_000);
    expect((await heard(page)).filter((line) => line.startsWith("threads")), "the engine was not restarted").toEqual(["threads 4"]);
    // The words being waited on stay on screen, with the count underneath.
    await expect(page.locator("#player-text")).toHaveText(/^[A-Z]\w+ sentence here\.$/);
    await expect(page.locator("#player-hint")).toContainText("Making the next sentence");
    await page.clock.runFor(3_000);
    await expect(page.locator("#player-hint")).toContainText("seconds");
  });

  test("a Kokoro voice that says nothing for a minute hands the reading to the device voice", async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], cancel() {}, resume() {}, speak(utterance) { window.spoken.push(utterance.text); } } });
    });
    await hearWorker(page);
    // The engine starts and then says nothing: no sentence ever arrives.
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => true, { answers: 0 }));
    await addFile(page, "silent.txt", Buffer.from("First sentence here. Second sentence here."));
    await card(page, "silent").getByRole("link", { name: "Listen to silent" }).click();
    await page.getByRole("button", { name: /Emma/ }).click();
    await expect(page.locator(".lib-download")).toContainText("The voices are ready");
    await page.getByRole("button", { name: "Start listening" }).click();
    await expect(page.locator("#player-voice")).toContainText("Emma");

    // A minute of silence is not a slow phone, it is a voice that is not coming.
    await page.clock.runFor(61_000);
    await expect(page.locator("#player-voice")).toContainText("Device voice");
    await expect.poll(() => spokenByDevice(page)).toEqual(["First sentence here."]);
    await expect(page.locator(".lib-toast")).toContainText("Kokoro did not start in a minute");
  });

  test("holding a word and choosing Read from here starts the player at that word", async ({ page }) => {
    await page.addInitScript(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], cancel() {}, resume() {}, speak(utterance) { window.spoken.push(utterance.text); } } });
    });
    await addFile(page, "hold.txt", Buffer.from("First sentence here.\n\nSecond sentence here.\n\nThird sentence here."));
    await open(page, "hold");
    // The device voice needs no download, so the words start at once.
    await page.locator("#open-listen").click();
    await page.getByRole("dialog").getByRole("button", { name: /Device voice/ }).click();
    await page.keyboard.press("Escape");
    // Choosing the voice started reading the page from its first words; only
    // what the bar reads from now on is interesting.
    await page.evaluate(() => { window.spoken = []; });

    // Holding the second paragraph: the browser's own selection opens the bar.
    const second = page.locator("#paper .lib-text-page p").nth(1);
    await expect(second).toContainText("Second sentence here.");
    await second.evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const bar = page.locator("#selection-bar");
    await expect(bar).toBeVisible();
    await bar.locator("[data-action=read]").click();

    // The player opens on the words under the finger and reads on from there.
    await expect(page.locator("#player")).toBeVisible();
    await expect(page.locator("#player-text")).toHaveText("Second sentence here.");
    await expect.poll(() => page.evaluate(() => window.spoken)).toEqual(["Second sentence here."]);
  });

  test("a voice engine that says nothing is started again with one thread, then handed over", async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => Object.defineProperty(navigator, "hardwareConcurrency", { get: () => 8 }));
    // A device voice that is there and says what it is given, so the handover
    // at the end can be seen as well as read about.
    await page.addInitScript(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], cancel() {}, resume() {}, speak(utterance) { window.spoken.push(utterance.text); } } });
    });
    await hearWorker(page);
    await page.route("**/library-voice-worker.mjs", voiceWorker((data) => data.threads === 1));
    await addFile(page, "speech.txt", Buffer.from("First sentence here. Second sentence here."));
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await page.locator("#voice-download").click();
    const box = page.locator(".lib-download");
    await expect(box).toContainText("Starting…");
    await page.clock.runFor(10_000);
    await expect(box).toContainText(/Starting, \d+ seconds/);
    await page.clock.runFor(32_000);
    await expect(box).toContainText("The voices are ready");
    expect(await heard(page)).toEqual(["threads 4", "threads 1"]);

    // It is remembered, so the next visit does not wait for nothing.
    await page.unroute("**/library-voice-worker.mjs");
    await page.route("**/library-voice-worker.mjs", voiceWorker(() => false));
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await page.getByRole("button", { name: "Start listening" }).click();
    await expect(page.locator("#player-text")).toHaveText(/Starting the voice/);
    await expect.poll(() => heard(page)).toEqual(["threads 1"]);
    // A minute of an engine that never starts: the reading is not left waiting
    // for it, the device voice takes over where it stands.
    await page.clock.runFor(61_000);
    await expect(page.locator("#player-voice")).toHaveText("Device voice");
    // The same log the engine's requests go into; only speech is interesting.
    await expect.poll(() => spokenByDevice(page)).toEqual(["First sentence here."]);
    await expect(page.locator(".lib-toast")).toContainText("Kokoro did not start in a minute");
    await expect(page.locator("#player-text")).toHaveText("First sentence here.");
  });

  test("listens with the device voice when Kokoro cannot be downloaded", async ({ page }) => {
    await page.addInitScript(() => {
      window.spoken = [];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], cancel() {}, speak(utterance) { window.spoken.push(utterance.text); } } });
    });
    // The fixture blocks every other site, so the real worker cannot get the voice.
    await addFile(page, "speech.txt", Buffer.from("First sentence here. Second sentence here."));
    await open(page, "speech");
    await page.locator("#open-listen").click();
    await page.getByRole("button", { name: /Heart/ }).click();
    await expect(page.locator(".lib-download")).toContainText("Downloading the voices");
    await page.getByRole("dialog").getByRole("button", { name: /Device voice/ }).click();
    await expect.poll(() => page.evaluate(() => window.spoken)).toEqual(["First sentence here."]);
    await expect(page.locator("#player-text")).toHaveText("First sentence here.");
  });

  test("a shared reader address opens the document stored in this browser", async ({ page }) => {
    await addFile(page, "linked.txt", Buffer.from("Opened from its own address."));
    const href = await card(page, "linked").locator("h2 a").getAttribute("href");
    await page.goto(`/reader/${new URL(href, page.url()).searchParams.get("doc")}`);
    await expect(words(page)).toHaveText(["Opened from its own address."]);
    await page.goto("/reader/not-here");
    await expect(page.locator("#paper")).toContainText("not in the library of this browser");
  });
});
