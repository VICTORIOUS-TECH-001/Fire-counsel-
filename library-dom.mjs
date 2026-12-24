// Fire Counsel Library — page helpers shared by the shelf and the reader:
// icons, sheets, menus, messages, cleaned document HTML and passage ranges.
import { compact, escapeHtml, expandOffset } from "./library-core.mjs";

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** el("button", { class: "x", onclick }, "text", child) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === "html") node.innerHTML = value; // only markup written in these modules
    else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

const ICONS = {
  menu: "M4 6h16M4 12h16M4 18h16", back: "M15 5l-7 7 7 7", close: "M6 6l12 12M18 6L6 18", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5",
  more: "M12 5.5v.01M12 12v.01M12 18.5v.01", plus: "M12 5v14M5 12h14", star: "M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9L3.5 9.8l5.9-.8z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5.5l3.5 2", done: "M2 13l4.5 4.5L16 7M11.5 16l1.5 1.5L22.5 7", shelf: "M5 4v16M9 4v16M13 4v16M4 20h16M16.5 5l3.5 14.5",
  book: "M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2zM12 6.5v14", repeat: "M4 11V8a2 2 0 0 1 2-2h13M16 3l3 3-3 3M20 13v3a2 2 0 0 1-2 2H5M8 21l-3-3 3-3",
  person: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6.5 8-6.5s8 2.5 8 6.5", layers: "M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5", trash: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6",
  gear: "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1",
  bookmark: "M6 3.5h12V21l-6-4.5L6 21z", type: "M3 19l5.5-14L14 19M5 14.5h7M15.5 19l3-7.5 3 7.5M16.5 16.5h4", contents: "M4 6h.01M8 6h12M4 12h.01M8 12h12M4 18h.01M8 18h12",
  file: "M14 2.5H7a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-12zM14 2.5v5h5M8.5 12h7M8.5 16h4.5", folder: "M3 6.5a2 2 0 0 1 2-2h4l2.5 3H19a2 2 0 0 1 2 2V17.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  resume: "M4 9.5a8.5 8.5 0 1 1-.5 3M3.5 4.5v5h5M12 7.5V12l3 2", share: "M18 8a2.7 2.7 0 1 0 0-5.4A2.7 2.7 0 0 0 18 8zM6 14.7a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM18 21.4a2.7 2.7 0 1 0 0-5.4 2.7 2.7 0 0 0 0 5.4zM8.4 13.3l7.2 4M15.6 6.7l-7.2 4",
  play: "M7 4.5v15l12-7.5z", pause: "M8 5v14M16 5v14", next: "M5 5l9 7-9 7zM18 5v14", previous: "M19 5l-9 7 9 7zM6 5v14", bolt: "M13 2.5L4.5 14H11l-1 7.5L18.5 10H12z", spark: "M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9zM19 16v5M16.5 18.5h5",
  cards: "M4 8h12v12H4zM8 4h12v12", listen: "M4 15v-3a8 8 0 0 1 16 0v3M4 14.5h3.5V21H5a1 1 0 0 1-1-1zM20 14.5h-3.5V21H19a1 1 0 0 0 1-1z", sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4",
  down: "M6 9l6 6 6-6", up: "M6 15l6-6 6 6", right: "M9 5l7 7-7 7", lock: "M3 6v12M21 6v12M7 12h10M9.5 9.5L7 12l2.5 2.5M14.5 9.5L17 12l-2.5 2.5", minus: "M5 12h14", home: "M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z", news: "M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M7.5 9h6M7.5 12.5h6M7.5 16h4",
  cap: "M12 5l10 4.5L12 14 2 9.5zM6 11.5V17c2 1.5 4 2 6 2s4-.5 6-2v-5.5", flame: "M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-1.8.7-3 1.7-4 .2 1.5 1 2.3 1.8 2.5C10 8.5 10.5 5.5 12 3z", login: "M14 4h5v16h-5M4 12h10M10.5 8.5L14 12l-3.5 3.5",
  marker: "M4 20h6M13.5 5.5l5 5L10 19H6v-4zM11.5 7.5l5 5", underline: "M7 4v7a5 5 0 0 0 10 0V4M5 20h14", note: "M5 4h14v11l-5 5H5zM14 20v-5h5", copy: "M9 9h11v11H9zM15 9V4H4v11h5", help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.5v.01", image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5v.01", edit: "M4 20l1-4L16 5l3 3L8 19z", info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5v.01", save: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14",
};
const FILLED = new Set(["play", "next", "previous"]);
export function icon(name) {
  return `<svg class="lib-icon${FILLED.has(name) ? " is-filled" : name === "more" ? " is-dots" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
}
/** Fills every <i data-icon="…"> of the page's own markup. */
export function drawIcons(root = document) {
  for (const place of $$("[data-icon]", root)) {
    place.outerHTML = icon(place.dataset.icon);
  }
}
export function iconButton(name, label, onclick, props = {}) {
  return el("button", { type: "button", class: "lib-icon-btn", "aria-label": label, title: label, html: icon(name), onclick, ...props });
}

// --- Messages, sheets, menus ----------------------------------------------------------

export function toast(message, { action, onaction, time = 4200 } = {}) {
  $(".lib-toast")?.remove();
  const box = el("div", { class: "lib-toast", role: "status" }, el("span", {}, message));
  if (action) box.append(el("button", { type: "button", onclick: () => { box.remove(); onaction(); } }, action));
  document.body.append(box);
  setTimeout(() => box.remove(), action ? time + 3000 : time);
}

const openSheets = [];
/**
 * A panel from the bottom of a phone, or the middle of a wide screen. The back
 * button and Escape close it. Returns { sheet, body, close }.
 */
export function openSheet(title, { label = title, className = "", onclose, wide = false } = {}) {
  $(".lib-toast")?.remove(); // it would cover the buttons at the bottom
  const opener = document.activeElement;
  const body = el("div", { class: "lib-sheet-body" });
  const heading = el("h2", { tabindex: "-1" }, title);
  const sheet = el("section", { class: `lib-sheet ${wide ? "is-wide" : ""} ${className}`, role: "dialog", "aria-modal": "true", "aria-label": label },
    el("header", {}, heading, iconButton("close", "Close", () => close())), body);
  const shade = el("div", { class: "lib-shade", onclick: (event) => { if (event.target === shade) close(); } }, sheet);
  const close = () => {
    if (!shade.isConnected) return;
    shade.remove();
    openSheets.splice(openSheets.indexOf(close), 1);
    onclose?.();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  };
  sheet.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    const stops = $$("a[href], button:not([disabled]), input, select, textarea", sheet).filter((node) => node.offsetParent);
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    if (document.activeElement === edge || (event.shiftKey && document.activeElement === heading)) { event.preventDefault(); (event.shiftKey ? stops.at(-1) : stops[0])?.focus(); }
  });
  document.body.append(shade);
  openSheets.push(close);
  heading.focus({ preventScroll: true });
  return { sheet, body, close };
}
export const closeTopSheet = () => { const close = openSheets.at(-1); close?.(); return Boolean(close); };
document.addEventListener("keydown", (event) => { if (event.key === "Escape" && closeTopSheet()) event.stopImmediatePropagation(); });

/** A list of choices. Each item: { icon, label, detail, active, danger, href, run }. */
export function openMenu(title, items) {
  const { body, close } = openSheet(title, { className: "is-menu" });
  body.append(...items.filter(Boolean).map((item) => el(item.href ? "a" : "button", {
    ...(item.href ? { href: item.href, ...(item.download ? { download: item.download } : {}) } : { type: "button" }),
    class: `lib-menu-item ${item.active ? "is-active" : ""} ${item.danger ? "is-danger" : ""}`,
    ...(item.active === undefined ? {} : { "aria-pressed": String(Boolean(item.active)) }),
    html: `${item.icon ? icon(item.icon) : ""}<span>${escapeHtml(item.label)}${item.detail ? `<small>${escapeHtml(item.detail)}</small>` : ""}</span>`,
    onclick: () => { close(); item.run?.(); },
  })));
  return close;
}
/** Asks for a line or a paragraph of text. Resolves to "" when it is closed. */
export function askText(title, { value = "", label = title, button = "Save", long = false, quote = "" } = {}) {
  return new Promise((resolve) => {
    let answer = "";
    const { body, close } = openSheet(title, { onclose: () => resolve(answer) });
    const input = el(long ? "textarea" : "input", { class: "lib-field", "aria-label": label, maxlength: long ? 5000 : 300, ...(long ? { rows: 5 } : { type: "text" }) });
    input.value = value;
    body.append(...(quote ? [el("blockquote", { class: "lib-quote" }, quote)] : []), el("form", {
      onsubmit: (event) => { event.preventDefault(); answer = input.value.trim(); close(); },
    }, input, el("button", { class: "lib-btn is-primary", type: "submit" }, button)));
    input.focus();
    input.select();
  });
}
export function askConfirm(title, message, button) {
  return new Promise((resolve) => {
    let answer = false;
    const { body, close } = openSheet(title, { onclose: () => resolve(answer) });
    body.append(el("p", {}, message), el("div", { class: "lib-row" },
      el("button", { class: "lib-btn is-danger", type: "button", onclick: () => { answer = true; close(); } }, button),
      el("button", { class: "lib-btn", type: "button", onclick: () => close() }, "Cancel")));
  });
}

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = el("a", { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

// --- Document HTML -------------------------------------------------------------------------

const names = (list) => new Set(list.split(" "));
const DROPPED = names("script style head title noscript template iframe object embed form button input select textarea svg math video audio canvas link meta");
const INLINE = { b: "strong", strong: "strong", i: "em", em: "em", cite: "em", dfn: "em", u: "u", ins: "u", s: "s", del: "s", sub: "sub", sup: "sup", code: "code", kbd: "code", samp: "code", small: "small", mark: "em", a: "a", br: "br", img: "img" };
const BLOCK = names("p h1 h2 h3 h4 h5 h6 ul ol li blockquote pre table thead tbody tfoot tr td th hr figure figcaption caption");
const HOLDS_TEXT = names("li td th blockquote figcaption caption"); // loose words need no <p> in these

/**
 * Rebuilds a document's HTML from an allowlist, so a downloaded book cannot run
 * code, load anything or change the page around it. `image(source)` returns a
 * data: address for a picture, or "".
 */
export function cleanHtml(root, image = (source) => (/^data:image\/(png|jpe?g|gif|webp|bmp|avif);/i.test(source) ? source : "")) {
  const out = document.createDocumentFragment();
  const inline = (node, target) => {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) { target.append(node.nodeValue); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const name = node.localName.toLowerCase();
    if (DROPPED.has(name)) return;
    const tag = INLINE[name];
    if (tag === "img") {
      const source = image(node.getAttribute("src") || node.getAttribute("href") || node.getAttribute("xlink:href") || "");
      if (source) target.append(el("img", { src: source, alt: node.getAttribute("alt") || "", loading: "lazy" }));
      return;
    }
    const copy = tag ? document.createElement(tag) : target;
    if (tag === "a") {
      const href = node.getAttribute("href") || "";
      if (/^https?:\/\//i.test(href)) { copy.href = href; copy.target = "_blank"; copy.rel = "noopener noreferrer"; }
    }
    node.childNodes.forEach((child) => inline(child, copy));
    if (copy !== target) target.append(copy);
  };
  const flow = (source, target, loose) => {
    let paragraph = null;
    const close = () => {
      if (paragraph && !paragraph.textContent.trim() && !paragraph.querySelector("img")) paragraph.remove();
      paragraph = null;
    };
    for (const child of source.childNodes) {
      const name = child.nodeType === Node.ELEMENT_NODE ? child.localName.toLowerCase() : "";
      if (DROPPED.has(name)) continue;
      if (BLOCK.has(name)) {
        close();
        const copy = document.createElement(name);
        for (const span of ["colspan", "rowspan"]) if (/^\d{1,2}$/.test(child.getAttribute(span) || "")) copy.setAttribute(span, child.getAttribute(span));
        if (name === "hr") target.append(copy);
        else {
          if (/^(p|h\d|pre)$/.test(name)) child.childNodes.forEach((part) => inline(part, copy));
          else flow(child, copy, HOLDS_TEXT.has(name));
          if (copy.textContent.trim() || copy.querySelector("img") || /^t[dh]$/.test(name)) target.append(copy);
        }
      } else if (name && !(name in INLINE) && name !== "span" && name !== "font") {
        close();
        flow(child, target, loose); // div, section, body … only group things
      } else {
        const text = child.nodeType === Node.TEXT_NODE || child.nodeType === Node.CDATA_SECTION_NODE;
        if (!name && !text) continue;
        if (loose) { inline(child, target); continue; }
        if (!paragraph) {
          if (text && !child.nodeValue.trim()) continue;
          paragraph = document.createElement("p");
          target.append(paragraph);
        }
        inline(child, paragraph);
      }
    }
    close();
  };
  flow(root, out, false);
  return out;
}
/** The same HTML as a string. The parser never runs scripts or loads pictures. */
export function parseHtml(source, type = "text/html") {
  return new DOMParser().parseFromString(source, type);
}

// --- Passages ---------------------------------------------------------------------------------

const BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,td,th,figcaption,caption,.ocr-line";
/** Every paragraph-like piece of text under `root`, in order: { el, text }. */
export function textBlocks(root) {
  const blocks = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const last = blocks.at(-1);
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.localName === "br" && last) last.text += "\n"; // the words around it are apart
      continue;
    }
    const owner = node.parentElement?.closest(BLOCKS) || root;
    if (last?.el === owner) last.text += node.data;
    else if (node.data.trim()) blocks.push({ el: owner, text: node.data });
  }
  return blocks;
}

/** Maps a place in the compact text of `root` back to the words on the screen. */
export class TextIndex {
  constructor(root) {
    this.nodes = [];
    this.starts = [];
    const parts = [];
    let length = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = compact(node.data);
      if (!text) continue;
      this.nodes.push(node);
      this.starts.push(length);
      parts.push(text);
      length += text.length;
    }
    this.text = parts.join("");
  }

  #find(offset) {
    let low = 0;
    let high = this.starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= offset) low = middle; else high = middle - 1;
    }
    return low;
  }

  range(start, length) {
    if (!this.nodes.length || start < 0 || !length) return null;
    const first = this.#find(start);
    const last = this.#find(start + length - 1);
    const range = document.createRange();
    range.setStart(this.nodes[first], expandOffset(this.nodes[first].data, start - this.starts[first]));
    range.setEnd(this.nodes[last], expandOffset(this.nodes[last].data, start + length - 1 - this.starts[last]) + 1);
    return range;
  }

  /** Compact position of a DOM position, such as the start of a selection. */
  offsetOf(node, offset) {
    const point = document.createRange();
    point.setStart(node, offset);
    point.collapse(true);
    let low = 0;
    let high = this.nodes.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (point.comparePoint(this.nodes[middle], this.nodes[middle].data.length) < 0) low = middle + 1; else high = middle;
    }
    if (low >= this.nodes.length) return this.text.length;
    const within = this.nodes[low] === node ? compact(node.data.slice(0, offset)).length : 0;
    return this.starts[low] + within;
  }
}

/** Colours a set of ranges without touching the document (CSS Custom Highlights). */
export function paint(name, ranges) {
  if (!globalThis.CSS?.highlights) return;
  if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
  else CSS.highlights.delete(name);
}
