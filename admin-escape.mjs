// Shared HTML-escaping utility for admin UI and other frontend modules.
// Centralizes the implementation to prevent drift across files.
export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;"
}[ch]));
