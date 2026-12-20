// Server-owned exam templates. Institution matches are authored by an admin;
// students never supply format rules or marks in their request payloads.
export const DEFAULT_EXAM_FORMAT = Object.freeze({
  format_key: "default",
  institution_name: "Fire Counsel examination",
  institution_match: ".*", 
  question_count: 5,
  answer_count: 3,
  duration_seconds: 7200,
  required_question_number: 1,
  required_question_marks: 24,
  other_question_marks: 23,
  instructions: "Answer Question 1 and any TWO other questions. Each of Questions 2–5 carries 23 marks; Question 1 carries 24 marks. The examination lasts two hours."
});

const formatRow = row => ({
  format_key: row.format_key,
  institution_name: row.institution_name,
  institution_match: row.institution_match,
  question_count: Number(row.question_count),
  answer_count: Number(row.answer_count),
  duration_seconds: Number(row.duration_seconds),
  required_question_number: row.required_question_number == null ? null : Number(row.required_question_number),
  required_question_marks: Number(row.required_question_marks),
  other_question_marks: Number(row.other_question_marks),
  instructions: String(row.instructions || "Answer all required questions.")
});

export async function listExamFormats(db) {
  const { rows } = await db.query(`SELECT format_key, institution_name, institution_match, question_count, answer_count,
                                          duration_seconds, required_question_number, required_question_marks,
                                          other_question_marks, instructions, enabled, updated_at
                                     FROM exam_formats ORDER BY format_key`);
  return rows;
}

export async function resolveExamFormat(db, institution = "") {
  let rows;
  try {
    ({ rows } = await db.query(`SELECT format_key, institution_name, institution_match, question_count, answer_count,
                                      duration_seconds, required_question_number, required_question_marks,
                                      other_question_marks, instructions
                                 FROM exam_formats WHERE enabled IS TRUE ORDER BY (format_key = 'default'), format_key`));
  } catch (error) {
    // A not-yet-migrated local preview can still generate question sets. The
    // production create/launch routes fail closed until migration 007 exists.
    if (error?.code === "42P01") return { ...DEFAULT_EXAM_FORMAT };
    throw error;
  }
  const normalized = String(institution || "").trim();
  for (const row of rows) {
    if (row.format_key === "default") continue;
    try {
      if (new RegExp(String(row.institution_match), "i").test(normalized)) return formatRow(row);
    } catch {
      // An invalid administrator-authored match is skipped, never interpreted
      // as a student-controlled expression.
    }
  }
  const fallback = rows.find(row => row.format_key === "default");
  return fallback ? formatRow(fallback) : { ...DEFAULT_EXAM_FORMAT };
}

/** Apply the student's chosen total time to a resolved institution format. */
export function formatWithRequestedDuration(format, requestedMinutes) {
  const minutes = Number(requestedMinutes);
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 360) return format;
  const instruction = `Time allowed: ${minutes} minutes.`;
  const instructions = String(format.instructions || "").replace(/\b(?:the examination lasts|time allowed:?)\s*[^.]*\.?/gi, "").trim();
  return {
    ...format,
    duration_seconds: minutes * 60,
    instructions: [instructions, instruction].filter(Boolean).join(" ")
  };
}

export function examFormatView(format) {
  return {
    format_key: format.format_key,
    institution_name: format.institution_name,
    question_count: format.question_count,
    answer_count: format.answer_count,
    duration_seconds: format.duration_seconds,
    required_question_number: format.required_question_number,
    required_question_marks: format.required_question_marks,
    other_question_marks: format.other_question_marks,
    total_marks: format.required_question_number == null
      ? format.other_question_marks * format.answer_count
      : format.required_question_marks + format.other_question_marks * (format.answer_count - 1),
    instructions: format.instructions
  };
}

export function validateExamFormat(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("A format object is required.");
  const integer = (key, min, max) => {
    const value = Number(raw[key]);
    if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${key} must be an integer from ${min} to ${max}.`);
    return value;
  };
  const format_key = String(raw.format_key || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,80}$/.test(format_key)) throw new Error("format_key is invalid.");
  const institution_name = String(raw.institution_name || "").trim();
  const institution_match = String(raw.institution_match || "").trim();
  const instructions = String(raw.instructions || "").trim();
  if (!institution_name || institution_name.length > 160) throw new Error("institution_name is required (maximum 160 characters).");
  if (!institution_match || institution_match.length > 200) throw new Error("institution_match is required (maximum 200 characters).");
  try { new RegExp(institution_match, "i"); } catch { throw new Error("institution_match must be a valid regular expression."); }
  if (!instructions || instructions.length > 2000) throw new Error("instructions is required (maximum 2000 characters).");
  const question_count = integer("question_count", 2, 30);
  const answer_count = integer("answer_count", 1, question_count);
  const duration_seconds = integer("duration_seconds", 120, 64800);
  const required_question_number = raw.required_question_number == null || raw.required_question_number === ""
    ? null : integer("required_question_number", 1, question_count);
  const required_question_marks = integer("required_question_marks", 1, 100);
  const other_question_marks = integer("other_question_marks", 1, 100);
  if (required_question_number !== null && answer_count < 1) throw new Error("A required question needs at least one answer slot.");
  return { format_key, institution_name, institution_match, question_count, answer_count, duration_seconds,
    required_question_number, required_question_marks, other_question_marks, instructions };
}
