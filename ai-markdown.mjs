// Small, safe Markdown renderer for FIRE COUNSEL Ai answers.
// All text is HTML-escaped first; only http(s)/mailto links are kept and they
// open in a new tab without referrer. No raw HTML from the AI is ever inserted.

// escapeHTML lives in the shared module; it is imported here for local use and
// re-exported for backwards compatibility.
import { escapeHTML } from "./admin-escape.mjs";
export { escapeHTML } from "./admin-escape.mjs";

const MAX_BLOCKQUOTE_DEPTH = 12;

export function safeHref(raw) {
  try {
    const url = new URL(String(raw || "").replace(/&amp;/g, "&"));
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function formatTextStyles(value) {
  return value
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/\[\^([^\]\s]{1,24})\]/g, "<sup>[$1]</sup>")
    .replace(/\bTESTED\b:?[^<.;\n)]*/g, (match) => `<span class="ai-tested">${match}</span>`);
}

/** Matches [label](url) while permitting balanced parentheses inside url. */
function replaceMarkdownLinks(input, onLink) {
  let result = "";
  let i = 0;
  while (i < input.length) {
    if (input[i] !== "[") {
      result += input[i++];
      continue;
    }
    const closeBracket = input.indexOf("]", i + 1);
    if (closeBracket === -1 || input[closeBracket + 1] !== "(") {
      result += input[i++];
      continue;
    }
    const label = input.slice(i + 1, closeBracket);
    if (!label || label.includes("[")) {
      result += input[i++];
      continue;
    }
    let j = closeBracket + 2;
    let depth = 0;
    let valid = false;
    while (j < input.length) {
      const ch = input[j];
      if (/\s/.test(ch)) break;
      if (ch === "(") depth += 1;
      else if (ch === ")") {
        if (depth === 0) { valid = true; break; }
        depth -= 1;
      }
      j += 1;
    }
    if (!valid || j === closeBracket + 2) {
      result += input[i++];
      continue;
    }
    const href = input.slice(closeBracket + 2, j);
    result += onLink(label, href);
    i = j + 1;
  }
  return result;
}

/** Strips trailing punctuation from a bare URL while keeping balanced parens. */
function trimBareUrl(raw) {
  let url = raw;
  let trail = "";
  while (url.length) {
    const last = url.at(-1);
    if (/[.,;:!?\]]/.test(last)) {
      trail = last + trail;
      url = url.slice(0, -1);
    } else if (last === ")") {
      const opens = (url.match(/\(/g) || []).length;
      const closes = (url.match(/\)/g) || []).length;
      if (closes > opens) {
        trail = last + trail;
        url = url.slice(0, -1);
      } else {
        break;
      }
    } else {
      break;
    }
  }
  return [url, trail];
}

function inline(text) {
  const placeholders = [];
  const stash = (html) => `\u0000${placeholders.push(html) - 1}\u0000`;
  // Remove any literal NUL bytes first so user input can never forge a placeholder token.
  let out = escapeHTML(String(text ?? "").replace(/\u0000/g, ""));
  // Inline code spans are already HTML-escaped above; stash them before link/style passes.
  out = out.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));
  // Protect [label](url) links as placeholders before bare URLs, emphasis, or TESTED badges.
  out = replaceMarkdownLinks(out, (label, href) => {
    const safe = safeHref(href);
    const styledLabel = formatTextStyles(label);
    return safe ? stash(`<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${styledLabel}</a>`) : styledLabel;
  });
  // Protect bare URLs as placeholders so underscores/TESTED in URLs are never rewritten.
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<\u0000]+)/g, (all, lead, rawUrl) => {
    const [url, trail] = trimBareUrl(rawUrl);
    const safe = safeHref(url);
    return safe ? `${lead}${stash(`<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${url}</a>`)}${trail}` : all;
  });
  out = formatTextStyles(out);
  return out.replace(/\u0000(\d+)\u0000/g, (_, i) => placeholders[Number(i)] ?? "");
}

const isTableDivider = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());

export function renderMarkdown(markdown, blockquoteDepth = 0) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;
  const listStack = [];
  const closeLists = (depth = 0) => {
    while (listStack.length > depth) html.push(`</${listStack.pop().type}>`);
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { closeLists(); i += 1; continue; }
    const fence = line.match(/^\s*```/);
    if (fence) {
      closeLists();
      const body = [];
      i += 1;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      i += 1;
      html.push(`<pre><code>${escapeHTML(body.join("\n"))}</code></pre>`);
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeLists();
      const level = Math.min(heading[1].length + 1, 6);
      html.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { closeLists(); html.push("<hr>"); i += 1; continue; }
    if (line.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      closeLists();
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim()) rows.push(cells(lines[i++]));
      html.push(`<div class="ai-table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${head.map((_, c) => `<td>${inline(row[c] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
      continue;
    }
    if (/^\s*>/.test(line)) {
      closeLists();
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      if (blockquoteDepth < MAX_BLOCKQUOTE_DEPTH) {
        html.push(`<blockquote>${renderMarkdown(body.join("\n"), blockquoteDepth + 1)}</blockquote>`);
      } else {
        html.push(`<p>${body.map(inline).join("<br>")}</p>`);
      }
      continue;
    }
    const footnote = line.match(/^\[\^([^\]\s]{1,24})\]:\s*(.*)$/);
    if (footnote) {
      closeLists();
      html.push(`<p class="ai-footnote"><sup>[${escapeHTML(footnote[1])}]</sup> ${inline(footnote[2])}</p>`);
      i += 1;
      continue;
    }
    const item = line.match(/^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/);
    if (item) {
      const depth = Math.min(Math.floor(item[1].replace(/\t/g, "    ").length / 2), 4) + 1;
      const type = /\d/.test(item[2]) ? "ol" : "ul";
      while (listStack.length > depth) html.push(`</${listStack.pop().type}>`);
      if (listStack.length === depth && listStack[depth - 1].type !== type) html.push(`</${listStack.pop().type}>`);
      while (listStack.length < depth) {
        const start = type === "ol" ? Number.parseInt(item[2], 10) : 1;
        html.push(type === "ol" && start !== 1 ? `<ol start="${start}">` : `<${type}>`);
        listStack.push({ type });
      }
      const task = item[3].match(/^\[( |x|X)\]\s+(.*)$/);
      html.push(`<li>${task ? `${task[1] === " " ? "☐" : "☑"} ${inline(task[2])}` : inline(item[3])}</li>`);
      i += 1;
      continue;
    }
    closeLists();
    const paragraph = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*>|\s*```|\s*([-*+]|\d{1,3}[.)])\s)/.test(lines[i]) && !(lines[i].includes("|") && isTableDivider(lines[i + 1] || ""))) paragraph.push(lines[i++]);
    html.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
  }
  closeLists();
  return html.join("");
}
