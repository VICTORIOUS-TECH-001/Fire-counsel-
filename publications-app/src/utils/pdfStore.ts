// PDF preview helpers for the Publications portal. PDF files are never stored
// in this browser: they live in R2 and are served by the Fire Counsel admin,
// or linked via an external URL. What remains here is pure, in-memory plumbing:
// file-size formatting and a one-page sample-PDF generator so the reader can
// preview/print the demo seed edition without any local storage.

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) {
      if (line) lines.push(line.trim());
      line = w;
    } else {
      line = (line + ' ' + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines;
}

/**
 * Generates a valid single-page PDF document Blob in memory for demonstration PDF publications
 * so readers can immediately preview, print, or download a real PDF file.
 */
export function buildSamplePdfBlob(title: string, author: string, bodyText: string): Blob {
  const safeTitle = escapePdfText(title);
  const safeAuthor = escapePdfText(author);
  const lines = wrapText(bodyText, 82).slice(0, 32);

  let content = `BT\n/F1 10 Tf\n54 745 Td\n(FIRE COUNSEL PUBLICATIONS  |  LEGAL BRIEF & PDF MONOGRAPH) Tj\n`;
  content += `/F1 16 Tf\n0 -28 Td\n(${safeTitle.slice(0, 62)}) Tj\n`;
  if (safeTitle.length > 62) {
    content += `0 -20 Td\n(${safeTitle.slice(62, 124)}) Tj\n`;
  }
  content += `/F1 11 Tf\n0 -22 Td\n(Author: ${safeAuthor}) Tj\n`;
  content += `0 -18 Td\n(----------------------------------------------------------------------------) Tj\n`;
  content += `/F1 11 Tf\n0 -24 Td\n`;

  for (const ln of lines) {
    content += `(${escapePdfText(ln)}) Tj\n0 -16 Td\n`;
  }

  content += `ET\n`;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman >>\nendobj\n',
    `5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;

  return new Blob([pdf], { type: 'application/pdf' });
}
