// Fire Counsel Library, readers for file types that need no page or engine:
// old Word files (.doc), Rich Text (.rtf) and tables (.csv). Pure functions,
// so they are tested with real files outside a browser.

// --- Word 97-2003 (.doc) ----------------------------------------------------------

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffa; // this and above are markers, not sectors

/** Opens the small file system ("compound file") that old Office files are. */
function openCompoundFile(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (CFB_SIGNATURE.some((byte, index) => bytes[index] !== byte)) throw new Error("Not an old Word file");
  const sectorSize = 1 << view.getUint16(0x1e, true);
  const miniSize = 1 << view.getUint16(0x20, true);
  const cutoff = view.getUint32(0x38, true);
  const sectorAt = (sector) => (sector + 1) * sectorSize;
  const perSector = sectorSize / 4;
  const u32 = (offset) => (offset + 4 <= bytes.length ? view.getUint32(offset, true) : 0xffffffff);

  const fatSectors = [];
  for (let index = 0; index < 109; index += 1) fatSectors.push(u32(0x4c + index * 4));
  for (let sector = u32(0x44), guard = 0; sector < END_OF_CHAIN && guard < 1000; guard += 1) {
    for (let index = 0; index < perSector - 1; index += 1) fatSectors.push(u32(sectorAt(sector) + index * 4));
    sector = u32(sectorAt(sector) + (perSector - 1) * 4);
  }
  const fat = fatSectors.filter((sector) => sector < END_OF_CHAIN).flatMap((sector) => Array.from({ length: perSector }, (_, index) => u32(sectorAt(sector) + index * 4)));

  const readChain = (first, table, size, at, source, length) => {
    const parts = [];
    let total = 0;
    const seen = new Set();
    for (let sector = first; sector < END_OF_CHAIN && !seen.has(sector) && total < (length ?? Infinity); sector = table[sector] ?? 0xffffffff) {
      seen.add(sector);
      const part = source.subarray(at(sector), at(sector) + size);
      parts.push(part);
      total += part.length;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return length === undefined ? out : out.subarray(0, length);
  };
  const directory = readChain(u32(0x30), fat, sectorSize, sectorAt, bytes);
  const entries = new Map();
  let root = null;
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    const entry = new DataView(directory.buffer, directory.byteOffset + offset, 128);
    const length = entry.getUint16(0x40, true);
    if (!length || length > 64) continue;
    const name = new TextDecoder("utf-16le").decode(directory.subarray(offset, offset + length - 2));
    const item = { start: entry.getUint32(0x74, true), size: entry.getUint32(0x78, true) };
    if (entry.getUint8(0x42) === 5) root = item;
    else if (!entries.has(name)) entries.set(name, item);
  }
  const miniFatBytes = readChain(u32(0x3c), fat, sectorSize, sectorAt, bytes);
  const miniFat = Array.from({ length: miniFatBytes.length >> 2 }, (_, index) => new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset).getUint32(index * 4, true));
  const miniStream = root ? readChain(root.start, fat, sectorSize, sectorAt, bytes, root.size) : new Uint8Array();
  return (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    return entry.size < cutoff
      ? readChain(entry.start, miniFat, miniSize, (sector) => sector * miniSize, miniStream, entry.size)
      : readChain(entry.start, fat, sectorSize, sectorAt, bytes, entry.size);
  };
}

/** Text of a Word 95-2003 document: the body, then its footnotes. */
export function docToText(buffer) {
  const stream = openCompoundFile(buffer);
  const word = stream("WordDocument");
  if (!word) throw new Error("This file has no Word document in it");
  const view = new DataView(word.buffer, word.byteOffset, word.byteLength);
  const flags = view.getUint16(0x0a, true);
  if (flags & 0x0100) throw new Error("This Word file is locked with a password");
  const latin = new TextDecoder("windows-1252");
  if (view.getUint16(0x02, true) < 0xc1) { // Word 6 and 95 keep the text in one piece
    return cleanWordText(latin.decode(word.subarray(view.getUint32(0x18, true), view.getUint32(0x1c, true))));
  }
  const table = stream(flags & 0x0200 ? "1Table" : "0Table");
  if (!table) throw new Error("This Word file is damaged");
  const wanted = view.getUint32(0x4c, true) + view.getUint32(0x50, true); // body and footnotes
  const tableView = new DataView(table.buffer, table.byteOffset, table.byteLength);
  let at = view.getUint32(0x1a2, true);
  while (table[at] === 1) at += 3 + tableView.getUint16(at + 1, true);
  if (table[at] !== 2) throw new Error("This Word file is damaged");
  const size = tableView.getUint32(at + 1, true);
  const pieces = (size - 4) / 12;
  const base = at + 5;
  const utf16 = new TextDecoder("utf-16le");
  let text = "";
  for (let index = 0; index < pieces && text.length < wanted; index += 1) {
    const length = tableView.getUint32(base + (index + 1) * 4, true) - tableView.getUint32(base + index * 4, true);
    const position = tableView.getUint32(base + (pieces + 1) * 4 + index * 8 + 2, true);
    const start = position & 0x3fffffff;
    text += position & 0x40000000 ? latin.decode(word.subarray(start / 2, start / 2 + length)) : utf16.decode(word.subarray(start, start + length * 2));
  }
  return cleanWordText(text.slice(0, wanted));
}

function cleanWordText(raw) {
  let text = "";
  let hidden = 0; // inside a field code such as HYPERLINK "…", whose result follows \x14
  const fields = [];
  for (const char of raw) {
    if (char === "\x13") { fields.push(true); hidden += 1; }
    else if (char === "\x14" || char === "\x15") {
      if (fields.at(-1)) { hidden -= 1; fields[fields.length - 1] = false; }
      if (char === "\x15") fields.pop();
    } else if (!hidden) text += char;
  }
  return text
    .replace(/\x07\x07/g, "\n\n").replace(/\x07/g, "\t").replace(/[\r\f\x0e]/g, "\n\n").replace(/\x0b/g, "\n")
    .replace(/\x1e/g, "-").replace(/\xa0/g, " ").replace(/[\x00-\x08\x0c-\x1f]/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// --- Rich Text (.rtf) ------------------------------------------------------------------

const RTF_SKIPPED = new Set("fonttbl colortbl stylesheet info pict object header headerl headerr headerf footer footerl footerr footerf listtable listoverridetable revtbl rsidtbl generator themedata colorschememapping latentstyles datastore xmlnstbl filetbl fldinst".split(" "));
const RTF_SYMBOLS = { par: "\n\n", sect: "\n\n", page: "\n\n", row: "\n\n", line: "\n", tab: "\t", cell: "\t", emdash: "\u2014", endash: "\u2013", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", bullet: "•", emspace: " ", enspace: " " };

export function rtfToText(source) {
  const input = String(source || "");
  if (!input.startsWith("{\\rtf")) throw new Error("Not a Rich Text file");
  const latin = new TextDecoder("windows-1252");
  const stack = [];
  let group = { skip: false, unicode: 1 };
  let ignore = 0; // characters that repeat a \u letter for old readers
  let out = "";
  const add = (text) => {
    if (group.skip) return;
    if (ignore > 0) { ignore -= 1; return; }
    out += text;
  };
  const token = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  for (let match = token.exec(input); match; match = token.exec(input)) {
    const [, word, number, hex, symbol, brace, plain] = match;
    if (brace === "{") { stack.push(group); group = { ...group }; ignore = 0; }
    else if (brace === "}") { group = stack.pop() || group; ignore = 0; }
    else if (word) {
      if (RTF_SKIPPED.has(word)) group.skip = true;
      else if (word === "bin") token.lastIndex += Number(number) || 0;
      else if (word === "uc") group.unicode = Number(number) || 0;
      else if (word === "u") {
        ignore = 0;
        add(String.fromCharCode(Number(number) < 0 ? Number(number) + 65536 : Number(number)));
        ignore = group.unicode;
      } else if (Object.hasOwn(RTF_SYMBOLS, word)) add(RTF_SYMBOLS[word]);
    } else if (hex) add(latin.decode(Uint8Array.of(parseInt(hex, 16))));
    else if (symbol === "*") group.skip = true;
    else if (symbol) add({ "~": " ", "_": "-", "-": "", "\n": "\n\n", "\r": "\n\n" }[symbol] ?? symbol);
    else if (plain) {
      const skipped = group.skip ? 0 : Math.min(ignore, plain.length);
      ignore -= skipped;
      if (!group.skip) out += plain.slice(skipped);
    }
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

// --- Tables (.csv, .tsv) ------------------------------------------------------------------

export function parseCsv(source) {
  const text = String(source || "").replace(/^\ufeff/, "");
  const first = text.split(/\r?\n/, 1)[0];
  const separator = [",", ";", "\t"].map((char) => ({ char, count: first.split(char).length })).sort((a, b) => b.count - a.count)[0].char;
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index += 1; }
      else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === separator) { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((cells) => cells.some((value) => value.trim()));
}
