import React, { useEffect, useRef, useState } from 'react';
import {
  Clock,
  ChevronLeft,
  ChevronRight,
  Flag,
  Lock,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  FileImage,
  ShieldAlert,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { ExamAttempt, ExamRecord } from '../shared/types.ts';

interface ExamPlayerPageProps {
  exam: ExamRecord;
  onExit: () => void;
  onResultsReady: (attemptId: string) => void;
}

export const ExamPlayerPage: React.FC<ExamPlayerPageProps> = ({ exam, onExit, onResultsReady }) => {
  const [attempt, setAttempt] = useState<ExamAttempt | null>(exam.latestAttempt ?? null);
  const [phase, setPhase] = useState<'rules' | 'active' | 'submitting' | 'grading_error'>(() =>
    exam.latestAttempt?.status === 'in_progress' ? 'active' : 'rules'
  );
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState<Record<string, { text: string; flagged: boolean; revision: number }>>({});
  const [unsyncedQuestions, setUnsyncedQuestions] = useState<Record<string, boolean>>({});
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(exam.durationMinutes * 60);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const saveTimerRef = useRef<number | null>(null);
  const autoSubmittedRef = useRef(false);

  // Hydrate initial answers when attempt loads
  useEffect(() => {
    if (!attempt) return;
    const init: Record<string, { text: string; flagged: boolean; revision: number }> = {};
    for (const q of exam.questions) {
      const existing = attempt.answers.find((a) => a.questionId === q.id);
      init[q.id] = {
        text: existing?.answerText ?? '',
        flagged: existing?.flaggedForReview ?? false,
        revision: existing?.answerRevision ?? 1,
      };
    }
    setAnswersMap(init);
  }, [attempt?.id]);

  // Server-authoritative countdown timer
  useEffect(() => {
    if (phase !== 'active' || !attempt?.deadlineAt) return;
    const deadlineMs = new Date(attempt.deadlineAt).getTime();

    const tick = () => {
      const diffSec = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(diffSec);
      if (diffSec === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmitExamination();
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [phase, attempt?.deadlineAt]);

  // Re-sync unsynced local edits on reconnection
  useEffect(() => {
    const onOnline = () => {
      if (!attempt) return;
      Object.entries(unsyncedQuestions).forEach(([qId, dirty]) => {
        if (dirty && answersMap[qId]) {
          void persistAnswer(attempt.id, qId, answersMap[qId]);
        }
      });
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [attempt, unsyncedQuestions, answersMap]);

  async function handleConfirmStart() {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ attempt: ExamAttempt }>(`/api/exams/${exam.id}/attempts`, {
        method: 'POST',
      });
      setAttempt(res.attempt);
      setPhase('active');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start examination');
    }
  }

  async function persistAnswer(
    attemptId: string,
    questionId: string,
    state: { text: string; flagged: boolean; revision: number }
  ) {
    try {
      const res = await apiFetch<{ answer: { savedAt: string; answerRevision: number } }>(
        `/api/exam-attempts/${attemptId}/answers/${questionId}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            answerText: state.text,
            flaggedForReview: state.flagged,
            revision: state.revision,
          }),
        }
      );
      setUnsyncedQuestions((prev) => ({ ...prev, [questionId]: false }));
      setLastSavedAt(new Date(res.answer.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    } catch {
      setUnsyncedQuestions((prev) => ({ ...prev, [questionId]: true }));
    }
  }

  function handleAnswerChange(questionId: string, text: string) {
    const prev = answersMap[questionId] ?? { text: '', flagged: false, revision: 1 };
    const next = { ...prev, text, revision: prev.revision + 1 };
    setAnswersMap((m) => ({ ...m, [questionId]: next }));
    setUnsyncedQuestions((u) => ({ ...u, [questionId]: true }));

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    if (attempt) {
      saveTimerRef.current = window.setTimeout(() => {
        void persistAnswer(attempt.id, questionId, next);
      }, 650);
    }
  }

  function handleToggleFlag(questionId: string) {
    const prev = answersMap[questionId] ?? { text: '', flagged: false, revision: 1 };
    const next = { ...prev, flagged: !prev.flagged, revision: prev.revision + 1 };
    setAnswersMap((m) => ({ ...m, [questionId]: next }));
    if (attempt) void persistAnswer(attempt.id, questionId, next);
  }

  async function handleFileUpload(questionId: string, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !attempt) return;
    if (file.size > 4_800_000) {
      setErrorMsg('Script upload exceeds 4.8 MB limit.');
      return;
    }
    setUploadingFile(true);
    setErrorMsg(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('File read failed'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ file: ExamAttempt['files'][number] }>(`/api/exam-attempts/${attempt.id}/files`, {
        method: 'POST',
        body: JSON.stringify({
          questionId,
          filename: file.name,
          mimeType: file.type || 'image/png',
          sizeBytes: file.size,
          dataUrl,
        }),
      });
      setAttempt((prev) => (prev ? { ...prev, files: [...prev.files, res.file] } : prev));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach handwritten script');
    } finally {
      setUploadingFile(false);
    }
  }

  async function handleSubmitExamination() {
    if (!attempt) return;
    setConfirmSubmitOpen(false);
    setPhase('submitting');
    setErrorMsg(null);

    // Flush any pending unsynced answers first
    for (const [qId, dirty] of Object.entries(unsyncedQuestions)) {
      if (dirty && answersMap[qId]) {
        await persistAnswer(attempt.id, qId, answersMap[qId]);
      }
    }

    try {
      const res = await apiFetch<{ attempt: ExamAttempt; gradingError?: string }>(
        `/api/exam-attempts/${attempt.id}/submit`,
        { method: 'POST' }
      );
      if (res.attempt.status === 'grading_failed' || res.gradingError) {
        setAttempt(res.attempt);
        setErrorMsg(res.gradingError || res.attempt.gradingError || 'Marking failed. You can retry safely without losing your answers.');
        setPhase('grading_error');
        return;
      }
      onResultsReady(res.attempt.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission encountered an error.');
      setPhase('grading_error');
    }
  }

  async function handleRetryGrading() {
    if (!attempt) return;
    setPhase('submitting');
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ attempt: ExamAttempt }>(`/api/exam-attempts/${attempt.id}/regrade`, {
        method: 'POST',
      });
      onResultsReady(res.attempt.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Retry failed');
      setPhase('grading_error');
    }
  }

  const formatTimer = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  };

  if (phase === 'rules') {
    return (
      <div className="max-w-2xl mx-auto rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-6 sm:p-8 space-y-6">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>Back to Examination Centre</span>
        </button>

        <div>
          <div className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] uppercase tracking-wider">
            {exam.subjectName} · {exam.academicLevel}
          </div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white mt-1">
            {exam.title}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-300 mt-2">{exam.instructions}</p>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] p-3">
            <div className="font-mono-tabular text-lg font-bold text-neutral-900 dark:text-white">{exam.questions.length}</div>
            <div className="text-[11px] text-neutral-500">Questions</div>
          </div>
          <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] p-3">
            <div className="font-mono-tabular text-lg font-bold text-neutral-900 dark:text-white">{exam.totalMarks}</div>
            <div className="text-[11px] text-neutral-500">Total Marks</div>
          </div>
          <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] p-3">
            <div className="font-mono-tabular text-lg font-bold text-neutral-900 dark:text-white">{exam.durationMinutes}m</div>
            <div className="text-[11px] text-neutral-500">Duration</div>
          </div>
        </div>

        <ul className="space-y-2 text-xs text-neutral-600 dark:text-neutral-300 border-t border-neutral-200 dark:border-white/[0.08] pt-4">
          <li>1. Server time controls the examination countdown and persists across page refreshes.</li>
          <li>2. Answers autosave continuously; handwritten pages can be uploaded per question for transcription.</li>
          <li>3. Once submitted, your script is frozen and marked against the locked examination rubric.</li>
        </ul>

        {errorMsg && (
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">{errorMsg}</div>
        )}

        <button
          type="button"
          onClick={handleConfirmStart}
          className="w-full rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] py-3 text-sm font-semibold text-[#171721] transition-colors"
        >
          Confirm & Start Examination
        </button>
      </div>
    );
  }

  if (phase === 'submitting') {
    return (
      <div className="max-w-lg mx-auto rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-8 text-center space-y-4">
        <Loader2 className="w-10 h-10 text-[#FF8C1A] animate-spin mx-auto" />
        <h2 className="font-display text-xl font-semibold text-neutral-900 dark:text-white">
          Marking Your Script
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          Your submission has been frozen. Transcribing any handwritten attachments and evaluating each answer against the frozen rubric and Fire Counsel authorities...
        </p>
      </div>
    );
  }

  if (phase === 'grading_error') {
    return (
      <div className="max-w-lg mx-auto rounded-2xl border border-red-500/30 bg-white dark:bg-[#14151A] p-8 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="font-display text-xl font-semibold text-neutral-900 dark:text-white">
          Submission Saved — Marking Needs Retry
        </h2>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Your answers are safely preserved in the database. {errorMsg}
        </p>
        <div className="flex justify-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="rounded-xl border border-neutral-200 dark:border-white/10 px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
          >
            Back to Exams
          </button>
          <button
            type="button"
            onClick={handleRetryGrading}
            className="rounded-xl bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]"
          >
            Retry Marking Now
          </button>
        </div>
      </div>
    );
  }

  const activeQuestion = exam.questions[currentIdx];
  const currentAnswer = activeQuestion ? answersMap[activeQuestion.id] ?? { text: '', flagged: false, revision: 1 } : null;
  const questionFiles = attempt?.files.filter((f) => f.questionId === activeQuestion?.id) ?? [];
  const hasAnyUnsynced = Object.values(unsyncedQuestions).some(Boolean);

  return (
    <div className="max-w-4xl mx-auto space-y-5">
      {/* Sticky Exam Top Bar */}
      <div className="sticky top-14 lg:top-16 z-20 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white/95 dark:bg-[#14151A]/95 backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
            aria-label="Leave exam view"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate">{exam.title}</div>
            <div className="text-[11px] text-neutral-500 truncate">{exam.subjectName}</div>
          </div>
        </div>

        <div className="flex items-center gap-2 font-mono-tabular text-sm font-bold text-[#FF8C1A] dark:text-[#FF8C1A] bg-[#FF8C1A]/10 border border-[#FF8C1A]/30 px-3 py-1.5 rounded-xl shrink-0">
          <Clock className="w-4 h-4" />
          <span>{formatTimer(remainingSeconds)}</span>
        </div>
      </div>

      {/* Question Navigator */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {exam.questions.map((q, idx) => {
            const state = answersMap[q.id];
            const answered = Boolean(state?.text.trim()) || (attempt?.files.some((f) => f.questionId === q.id) ?? false);
            return (
              <button
                key={q.id}
                type="button"
                disabled={!exam.freeNavigation && idx !== currentIdx}
                onClick={() => setCurrentIdx(idx)}
                className={`min-w-[38px] h-9 px-2.5 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors flex items-center justify-center gap-1 ${
                  idx === currentIdx
                    ? 'border-[#FF8C1A] bg-[#FF8C1A] text-[#171721]'
                    : answered
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                    : 'border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                <span>Q{idx + 1}</span>
                {state?.flagged && <Flag className="w-3 h-3 text-amber-400" />}
              </button>
            );
          })}
        </div>

        <div className="text-xs flex items-center gap-1.5">
          {hasAnyUnsynced ? (
            <span className="text-amber-500 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Saving changes...</span>
            </span>
          ) : (
            <span className="text-emerald-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Autosaved {lastSavedAt ? `· ${lastSavedAt}` : ''}</span>
            </span>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">{errorMsg}</div>
      )}

      {/* Active Question & Answer Editor */}
      {activeQuestion && currentAnswer && (
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-neutral-900 dark:text-white">
              Question {currentIdx + 1} of {exam.questions.length}
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono-tabular text-xs font-semibold text-neutral-500 dark:text-neutral-300">
                ({activeQuestion.marks} marks)
              </span>
              <button
                type="button"
                onClick={() => handleToggleFlag(activeQuestion.id)}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium border ${
                  currentAnswer.flagged
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-500'
                    : 'border-neutral-200 dark:border-white/10 text-neutral-500'
                }`}
              >
                <Flag className="w-3.5 h-3.5" />
                <span>{currentAnswer.flagged ? 'Flagged' : 'Flag'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E11] border border-neutral-200 dark:border-white/[0.06] p-4 text-sm sm:text-base text-neutral-900 dark:text-neutral-100 leading-relaxed">
            {activeQuestion.questionText}
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Your Typed Answer
            </label>
            <textarea
              rows={9}
              value={currentAnswer.text}
              onChange={(e) => handleAnswerChange(activeQuestion.id, e.target.value)}
              placeholder="Write your legal analysis here (state the issue, applicable rule/statute, judicial authorities, application to the facts, and conclusion)..."
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] p-4 text-sm text-neutral-900 dark:text-white leading-relaxed focus:outline-none focus:border-[#FF8C1A]"
            />
          </div>

          {/* Handwritten Script Upload */}
          <div className="rounded-xl border border-dashed border-neutral-300 dark:border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                Handwritten Answer / Script Capture (Optional)
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Take a clear photo of each page. The writing is read and marked with your typed answer.
              </div>
            </div>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-neutral-50 dark:bg-white/[0.04] hover:border-[#FF8C1A]/50 px-3.5 py-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              <span>{uploadingFile ? 'Uploading...' : 'Attach Script'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => handleFileUpload(activeQuestion.id, e)}
                className="hidden"
              />
            </label>
          </div>

          {questionFiles.length > 0 && (
            <div className="space-y-2">
              {questionFiles.map((f) => (
                <div
                  key={f.id}
                  className="flex items-center justify-between rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#191B21] px-3.5 py-2.5 text-xs"
                >
                  <span className="flex items-center gap-2 text-neutral-800 dark:text-neutral-200">
                    <FileImage className="w-4 h-4 text-[#FF8C1A]" />
                    <span>{f.filename}</span>
                  </span>
                  <span className="font-mono-tabular text-neutral-500">{Math.round(f.sizeBytes / 1024)} KB</span>
                </div>
              ))}
            </div>
          )}

          {/* Bottom Action Row */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2 border-t border-neutral-200 dark:border-white/[0.08]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 disabled:opacity-40 px-4 py-2.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                disabled={currentIdx >= exam.questions.length - 1}
                onClick={() => setCurrentIdx((i) => Math.min(exam.questions.length - 1, i + 1))}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-40 px-4 py-2.5 text-xs font-semibold text-[#171721]"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#FF8C1A]/50 bg-[#181920] hover:bg-[#FF8C1A] text-[#F4F3F0] hover:text-[#171721] px-5 py-2.5 text-xs font-semibold transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Submit Examination</span>
            </button>
          </div>
        </div>
      )}

      {/* Submit Confirmation Modal */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14151A] border border-neutral-200 dark:border-white/10 p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
              Submit Examination?
            </h3>
            <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
              Submitting locks your answers permanently and queues rubric-based marking. You will be taken directly to the Marking Centre once grading completes.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="rounded-xl border border-neutral-200 dark:border-white/10 px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
              >
                Review Answers
              </button>
              <button
                type="button"
                onClick={handleSubmitExamination}
                className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]"
              >
                Confirm & Submit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
