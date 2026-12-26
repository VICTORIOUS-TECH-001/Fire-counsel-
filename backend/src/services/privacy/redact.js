// Removes personal identifiers from text that leaves the server for a third
// party (for example a web-search query). It is deliberately conservative: it
// removes emails, phone numbers and Fire Counsel student IDs, and leaves
// ordinary study text, years and section numbers unchanged.

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const STUDENT_ID = /\bFC-\d{4}-[A-Z0-9]{4,12}\b/gi;
// Phone-like runs: optional +, then digits separated by spaces or hyphens.
const PHONE_CANDIDATE = /\+?\d(?:[\s-]?\d){8,17}/g;

export function redactPersonalData(value) {
  let text = String(value ?? "");
  text = text.replace(EMAIL, "[email removed]");
  text = text.replace(STUDENT_ID, "[student ID removed]");
  text = text.replace(PHONE_CANDIDATE, (match) => {
    const digits = match.replace(/\D/g, "");
    // Nigerian and international numbers have 10 to 15 digits. Years (4),
    // dates and exam codes fall outside this range and are kept.
    return digits.length >= 10 && digits.length <= 15 ? "[phone removed]" : match;
  });
  return text;
}
