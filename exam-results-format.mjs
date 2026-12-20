const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function inlineMarkdown(value) {
  let html = escapeHtml(value);
  html = html.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/gi, (match, label, href) => {
    try {
      const url = new URL(href.replaceAll("&amp;", "&"));
      if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return label;
      return `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    } catch {
      return label;
    }
  });
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/(?<!\*)\*([^*\n]+?)\*{1,}(?=$|[\s.,;:!?)}\]])/g, "<em>$1</em>")
    // AI reports sometimes leave unmatched or extra emphasis delimiters, e.g.
    // *case name***. Render the text, never show these formatting leftovers.
    .replace(/\*+/g, "");
  return html;
}

const isRule = line => /^\s*(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line);
const heading = line => line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
const listItem = line => line.match(/^\s*(?:([-+*])\s+|(\d+)[.)]\s+)(.+)$/);

/** Render the small Markdown subset commonly returned by the examiner prompt. */
export function formatExaminerFeedback(markdown) {
  const lines = String(markdown ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    const title = heading(line);
    if (title) {
      const level = Math.min(title[1].length, 4);
      blocks.push(`<h${level}>${inlineMarkdown(title[2])}</h${level}>`);
      index += 1;
      continue;
    }
    if (isRule(line)) { blocks.push("<hr>"); index += 1; continue; }

    const item = listItem(line);
    if (item) {
      const ordered = Boolean(item[2]);
      const tag = ordered ? "ol" : "ul";
      const items = [];
      while (index < lines.length) {
        const next = listItem(lines[index]);
        if (!next || Boolean(next[2]) !== ordered) break;
        items.push(`<li>${inlineMarkdown(next[3])}</li>`);
        index += 1;
      }
      blocks.push(`<${tag}>${items.join("")}</${tag}>`);
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !heading(lines[index]) && !isRule(lines[index]) && !listItem(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push(`<p>${paragraph.map(inlineMarkdown).join("<br>")}</p>`);
  }

  return blocks.join("\n");
}
