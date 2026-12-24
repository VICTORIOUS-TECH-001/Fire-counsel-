// CSV files are opened in Excel or Google Sheets, which run a cell that starts
// with =, +, - or @ as a formula. Students choose their own names, so such a
// cell gets a leading apostrophe: it is then shown as plain text.
function cell(value) {
  let text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const toCsv = (header, rows) => [header, ...rows].map((row) => row.map(cell).join(",")).join("\n");
