import type { FlashcardDeck } from "../types";

function slugifyFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "fire-counsel-deck"
  );
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDeckAsJson(deck: FlashcardDeck): void {
  const payload = {
    title: deck.title,
    course: deck.course,
    summary: deck.summary,
    jurisdiction: deck.jurisdiction,
    difficulty: deck.difficulty,
    exportedAt: new Date().toISOString(),
    cards: deck.cards.map((c) => ({
      cardType: c.cardType,
      front: c.front,
      back: c.back,
      authority: c.authority,
      hint: c.hint,
      takeaway: c.takeaway,
    })),
  };
  triggerDownload(
    `${slugifyFilename(deck.title)}.json`,
    JSON.stringify(payload, null, 2),
    "application/json;charset=utf-8"
  );
}

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, " ");
  if (/[",]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function exportDeckAsCsv(deck: FlashcardDeck): void {
  const header = ["Type", "Front", "Back", "Authority", "Hint", "Takeaway"].join(",");
  const rows = deck.cards.map((c) =>
    [c.cardType, c.front, c.back, c.authority, c.hint, c.takeaway]
      .map(escapeCsvCell)
      .join(",")
  );
  triggerDownload(
    `${slugifyFilename(deck.title)}.csv`,
    [header, ...rows].join("\n"),
    "text/csv;charset=utf-8"
  );
}

export function exportDeckAsAnkiTsv(deck: FlashcardDeck): void {
  const cleanField = (s: string) => s.replace(/\t/g, " ").replace(/\r?\n/g, "<br>");
  const rows = deck.cards.map((c) => {
    const backParts = [c.back];
    if (c.authority) backParts.push(`Authority: ${c.authority}`);
    if (c.takeaway) backParts.push(`Key Takeaway: ${c.takeaway}`);
    const tags = [deck.course, c.cardType]
      .map((t) => t.replace(/\s+/g, "_"))
      .join(" ");
    return `${cleanField(c.front)}\t${cleanField(backParts.join("\n\n"))}\t${tags}`;
  });
  triggerDownload(
    `${slugifyFilename(deck.title)}-anki.txt`,
    rows.join("\n"),
    "text/tab-separated-values;charset=utf-8"
  );
}
