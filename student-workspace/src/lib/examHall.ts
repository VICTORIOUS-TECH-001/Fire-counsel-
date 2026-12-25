import { FIRE_COUNSEL_URL } from './fireCounselSite.ts';
import { apiFetch } from './api.ts';
import type { ExamHallRecord, ExamRecord } from '../shared/types.ts';

/** URL to the already built-in Fire Counsel Examination Hall. */
export function examHallCreateUrl(): string {
  const base = FIRE_COUNSEL_URL || '';
  return `${base}/examiner.html?create=1&from=student`;
}

export function examHallHomeUrl(): string {
  const base = FIRE_COUNSEL_URL || '';
  return `${base}/examiner.html?from=student`;
}

export function examHallExamUrl(hallExamId: string): string {
  const base = FIRE_COUNSEL_URL || '';
  return `${base}/examiner.html?exam_id=${encodeURIComponent(hallExamId)}&from=student`;
}

export function examHallResultUrl(sessionId?: string | null): string {
  const base = FIRE_COUNSEL_URL || '';
  return sessionId
    ? `${base}/exam-results.html?attempt=${encodeURIComponent(sessionId)}`
    : `${base}/exam-results.html`;
}

/** Open the already built-in Examination Hall's Create Examination view directly. */
export function openCreateExamInBuiltInHall(): void {
  if (typeof window !== 'undefined') {
    window.location.assign(examHallCreateUrl());
  }
}

/** Open an existing built-in Exam Hall examination directly. */
export function openBuiltInHallExam(hallExamId: string): void {
  if (typeof window !== 'undefined') {
    window.location.assign(examHallExamUrl(hallExamId));
  }
}

/**
 * Open ANY exam (either a workspace exam or a built-in Exam Hall exam) inside
 * the already built-in Examination Hall (examiner.html), syncing workspace
 * exams into the Exam Hall via Victorious AI if needed.
 */
export async function openExamInBuiltInHall(
  examOrId: string | ExamRecord,
  hallExams: ExamHallRecord[] = []
): Promise<void> {
  if (typeof examOrId === 'string') {
    const directHall = hallExams.find((h) => h.id === examOrId);
    if (directHall) {
      openBuiltInHallExam(directHall.id);
      return;
    }
    const linkedHall = hallExams.find((h) => h.workspace_exam_id === examOrId);
    if (linkedHall) {
      openBuiltInHallExam(linkedHall.id);
      return;
    }
    const res = await apiFetch<{ hallExamId?: string; examId?: string; hallUrl?: string }>(
      `/api/exams/${encodeURIComponent(examOrId)}/open-hall`,
      { method: 'POST', body: JSON.stringify({}) }
    );
    const hallId = res.hallExamId || res.examId;
    if (!hallId) throw new Error('Could not open this examination in the built-in Exam Hall.');
    openBuiltInHallExam(hallId);
    return;
  }

  const exam = examOrId;
  if (exam.hallExamId) {
    openBuiltInHallExam(exam.hallExamId);
    return;
  }
  const linkedHall = hallExams.find((h) => h.workspace_exam_id === exam.id);
  if (linkedHall) {
    openBuiltInHallExam(linkedHall.id);
    return;
  }
  const res = await apiFetch<{ hallExamId?: string; examId?: string }>(
    `/api/exams/${encodeURIComponent(exam.id)}/open-hall`,
    { method: 'POST', body: JSON.stringify({}) }
  );
  const hallId = res.hallExamId || res.examId;
  if (!hallId) throw new Error('Could not open this examination in the built-in Exam Hall.');
  openBuiltInHallExam(hallId);
}
