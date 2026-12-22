// A candidate who finishes early must not receive the marking guides, answer
// key or model answers while other candidates are still sitting the same paper.
// Aliases: `e` = exams, `s` = the reader's own exam_sessions row.
export const FEEDBACK_HELD_SQL = `EXISTS (
  SELECT 1 FROM exam_sessions other
   WHERE other.exam_id = e.id AND other.student_uid <> s.student_uid
     AND CASE WHEN e.synchronized
           THEN other.status IN ('instructions', 'selecting', 'in_progress') AND e.closes_at > NOW()
           ELSE other.status IN ('selecting', 'in_progress') AND other.deadline_at > NOW() END)`;

export const FEEDBACK_HELD_TEXT = "Your examiner's report is saved. It opens when every candidate has finished this examination, because it contains the marking guide and model answers.";

export function heldResultData(data) {
  const { question_marks: _marks, ...rest } = data && typeof data === "object" ? data : {};
  return rest;
}
