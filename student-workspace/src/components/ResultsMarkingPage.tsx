import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Download,
  BookOpen,
  FileText,
  Sparkles,
  RefreshCw,
  ArrowRight,
  ChevronLeft,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';
import { examHallCreateUrl, examHallExamUrl, examHallResultUrl } from '../lib/examHall.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type { ExamAttempt, ExamHallRecord, ExamRecord, KnowledgeSource, StudyOverview } from '../shared/types.ts';

interface ResultsMarkingPageProps {
  attempts: ExamAttempt[];
  exams: ExamRecord[];
  hallExams?: ExamHallRecord[];
  sources: KnowledgeSource[];
  fireCounselResults: StudyOverview['fireCounselResults'];
  selectedAttemptId: string | null;
  onSelectAttempt: (attemptId: string | null) => void;
  onRefreshAttempts: () => Promise<void>;
  onPracticeFromSource: (source: KnowledgeSource) => void;
}

type ResultSubTab =
  | 'overview'
  | 'question_review'
  | 'recognised_script'
  | 'model_answers'
  | 'improvement_plan'
  | 'sources';

export const ResultsMarkingPage: React.FC<ResultsMarkingPageProps> = ({
  attempts,
  exams,
  hallExams = [],
  sources,
  fireCounselResults,
  selectedAttemptId,
  onSelectAttempt,
  onRefreshAttempts,
  onPracticeFromSource,
}) => {
  const { copy } = useWorkspaceConfig();
  const [subTab, setSubTab] = useState<ResultSubTab>('overview');
  const [regrading, setRegrading] = useState(false);

  const activeAttempt = useMemo(
    () => attempts.find((a) => a.id === selectedAttemptId) ?? attempts[0] ?? null,
    [attempts, selectedAttemptId]
  );

  const activeExam = useMemo(
    () => (activeAttempt ? exams.find((e) => e.id === activeAttempt.examId) ?? null : null),
    [exams, activeAttempt]
  );

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);

  // Lists leave the photos out; fetch them only when the script is opened.
  const [scriptPages, setScriptPages] = useState<Record<string, string>>({});
  const attemptId = activeAttempt?.id;
  const hasPhotos = Boolean(activeAttempt?.files.length);
  useEffect(() => {
    if (subTab !== 'recognised_script' || !attemptId || !hasPhotos) return;
    let current = true;
    void apiFetch<{ attempt: ExamAttempt }>(`/api/exam-attempts/${attemptId}`)
      .then((r) => current && setScriptPages(Object.fromEntries(r.attempt.files.map((f) => [f.id, f.dataUrl]))))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [subTab, attemptId, hasPhotos]);

  const [regradeError, setRegradeError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingTake, setDeletingTake] = useState(false);
  const markedHallExams = hallExams.filter((h) => h.score != null || h.session_status === 'marked');
  const mainSiteResults = (
    <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
            Built-in Exam Hall Results · Marked by Victorious AI
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            All examinations taken in the built-in Examination Hall are marked by Victorious AI and recorded in the Results Centre.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={examHallResultUrl()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-3.5 py-2 text-xs font-semibold transition-colors"
          >
            <span>Open Results Centre</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
          <a
            href={examHallCreateUrl()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3.5 py-2 text-xs font-semibold text-[#171721]"
          >
            <span>Create Exam in Hall</span>
          </a>
        </div>
      </div>
      {(markedHallExams.length > 0 || fireCounselResults.length > 0) ? (
        <ul className="divide-y divide-neutral-200 dark:divide-white/[0.08]">
          {markedHallExams.map((h) => (
            <li key={`mh-${h.id}`} className="flex items-center justify-between gap-3 py-2.5 text-sm text-neutral-900 dark:text-white">
              <a href={h.session_id ? examHallResultUrl(h.session_id) : examHallExamUrl(h.id)} className="min-w-0 hover:underline">
                {h.title}
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  {[h.course, h.submitted_at && new Date(h.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
                </span>
              </a>
              <span className="flex items-center gap-2.5">
                <span className="font-mono-tabular whitespace-nowrap font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                  {h.score == null ? 'Being marked' : `${h.score} / ${h.total_marks}`}
                </span>
                {h.session_id && (
                  <button
                    type="button"
                    onClick={() => void handleDeleteHallTake(h.session_id as string, h.title)}
                    title="Delete this take"
                    aria-label={`Delete my take of ${h.title}`}
                    className="inline-flex items-center justify-center rounded-lg border border-red-500/40 bg-red-500/10 p-1.5 text-red-600 dark:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            </li>
          ))}
          {fireCounselResults.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm text-neutral-900 dark:text-white">
              <a href={`${FIRE_COUNSEL_URL}/exam-results.html`} className="min-w-0 hover:underline">
                {r.title}
                <span className="block text-xs text-neutral-600 dark:text-neutral-400">
                  {[r.course, r.date && new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(' · ')}
                </span>
              </a>
              <span className="font-mono-tabular whitespace-nowrap">{r.score == null ? 'Being marked' : `${r.score} / ${r.totalMarks}`}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          No marked Exam Hall scripts yet — take an examination in the built-in Examination Hall to see your Victorious AI marking breakdown here.
        </p>
      )}
    </section>
  );

  async function handleRetryGrading() {
    if (!activeAttempt) return;
    setRegrading(true);
    setRegradeError(null);
    try {
      await apiFetch(`/api/exam-attempts/${activeAttempt.id}/regrade`, { method: 'POST' });
      await onRefreshAttempts();
    } catch (err) {
      setRegradeError(err instanceof Error ? err.message : 'Marking did not finish. Try again.');
    } finally {
      setRegrading(false);
    }
  }

  async function handleDeleteHallTake(sessionId: string, title: string) {
    if (!window.confirm(`Delete your take of "${title}"? Your answers and result for it will be removed. This cannot be undone.`)) return;
    setDeleteError(null);
    try {
      await apiFetch(`/api/v1/exam-results/${sessionId}`, { method: 'DELETE' });
      await onRefreshAttempts();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete that take. Please try again.');
    }
  }

  async function handleDeleteWorkspaceTake() {
    if (!activeAttempt) return;
    if (!window.confirm(`Delete your take of "${activeAttempt.examTitle}"? Your answers and result for it will be removed. This cannot be undone.`)) return;
    setDeletingTake(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/student-workspace/exam-attempts/${activeAttempt.id}`, { method: 'DELETE' });
      onSelectAttempt(null);
      await onRefreshAttempts();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete that take. Please try again.');
    } finally {
      setDeletingTake(false);
    }
  }

  async function handleExportPdf() {
    if (!activeAttempt || !activeExam) return;
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('Fire Counsel — Official Examination Result', 14, 18);
    doc.setFontSize(11);
    doc.text(`Examination: ${activeExam.title}`, 14, 28);
    doc.text(`Subject: ${activeAttempt.subjectName ?? activeExam.subjectName ?? 'Law'}`, 14, 35);
    doc.text(
      `Score: ${activeAttempt.totalAwardedMarks ?? 0} / ${activeAttempt.totalMaxMarks ?? activeExam.totalMarks} (${activeAttempt.percentage ?? 0}%) — ${activeAttempt.gradeLabel ?? ''}`,
      14,
      42
    );
    doc.text(`Submitted: ${activeAttempt.submittedAt ? new Date(activeAttempt.submittedAt).toLocaleString() : 'N/A'}`, 14, 49);

    let y = 62;
    activeExam.questions.forEach((q, idx) => {
      const res = activeAttempt.gradingResults.find((r) => r.questionId === q.id);
      if (y > 260) {
        doc.addPage();
        y = 20;
      }
      doc.setFontSize(11);
      doc.text(`Question ${idx + 1}: ${res?.awardedMarks ?? 0} / ${q.marks} marks`, 14, y);
      y += 6;
      doc.setFontSize(9);
      const lines = doc.splitTextToSize(res?.feedback.explanation ?? 'No feedback recorded.', 180);
      doc.text(lines, 14, y);
      y += lines.length * 4.5 + 6;
    });

    doc.save(`${activeExam.title.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}_result.pdf`);
  }

  if (!activeAttempt) {
    return (
      <div className="space-y-6">
      {mainSiteResults}
      <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] p-12 text-center">
        <FileText className="w-9 h-9 text-neutral-400 mx-auto mb-3" />
        <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
          No Marked Examinations Yet
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Complete an examination in the Examination Centre to inspect your criteria-level marking breakdown and remediation plan.
        </p>
      </div>
      </div>
    );
  }

  const pct = Math.round(activeAttempt.percentage ?? 0);
  const ringRadius = 44;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (pct / 100) * ringCirc;

  const recommendedSourceIds = new Set<string>();
  activeAttempt.gradingResults.forEach((r) => {
    if (r.awardedMarks < r.maximumMarks * 0.8) {
      r.feedback.citedAuthorities.forEach((id) => recommendedSourceIds.add(id));
    }
  });
  activeExam?.selections.forEach((sel) => recommendedSourceIds.add(sel.sourceId));
  const recommendedSources = Array.from(recommendedSourceIds)
    .map((id) => sourceMap.get(id))
    .filter((s): s is KnowledgeSource => Boolean(s));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
            {copy.resultsHeading}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {copy.resultsSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {attempts.length > 1 && (
            <select
              value={activeAttempt.id}
              onChange={(e) => onSelectAttempt(e.target.value)}
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] px-3 py-2 text-xs text-neutral-900 dark:text-white"
            >
              {attempts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.examTitle} ({a.percentage ?? 0}%)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#14151A] hover:border-[#FF8C1A]/50 px-3.5 py-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
          <button
            type="button"
            disabled={deletingTake}
            onClick={() => void handleDeleteWorkspaceTake()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-semibold text-red-600 dark:text-red-400 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{deletingTake ? 'Deleting…' : 'Delete this take'}</span>
          </button>
        </div>
      </div>

      {deleteError && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {deleteError}
        </p>
      )}

      {/* Top Summary Card */}
      <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-5">
            <div className="relative w-28 h-28 flex items-center justify-center shrink-0">
              <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100">
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  stroke="currentColor"
                  strokeWidth="9"
                  fill="none"
                  className="text-neutral-200 dark:text-white/10"
                />
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  stroke={activeAttempt.passed ? '#FF8C1A' : '#EF4444'}
                  strokeWidth="9"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-mono-tabular text-xl font-bold text-neutral-900 dark:text-white">
                  {activeAttempt.totalAwardedMarks ?? 0}
                  <span className="text-xs font-normal text-neutral-500">/{activeAttempt.totalMaxMarks ?? 100}</span>
                </span>
              </div>
            </div>

            <div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400">
                {activeAttempt.subjectName} · Submitted{' '}
                {activeAttempt.submittedAt ? new Date(activeAttempt.submittedAt).toLocaleDateString() : 'Draft'}
              </div>
              <h2 className="font-display text-xl font-semibold text-neutral-900 dark:text-white mt-0.5">
                {activeAttempt.examTitle}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                <span className="font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                  {activeAttempt.gradeLabel ?? 'Pending'}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${activeAttempt.passed ? 'text-emerald-500' : 'text-red-500'}`}>
                  {activeAttempt.passed ? 'Passed' : 'Below Pass Threshold'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-neutral-500">{pct}%</span>
              </div>
            </div>
          </div>

          {['grading_failed', 'submitted', 'grading'].includes(activeAttempt.status) && (
            <div className="space-y-2">
            <button
              type="button"
              disabled={regrading}
              onClick={handleRetryGrading}
              className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721]"
            >
              <RefreshCw className={`w-4 h-4 ${regrading ? 'animate-spin' : ''}`} />
              <span>{regrading ? 'Marking...' : 'Retry Marking'}</span>
            </button>
            {(regradeError ?? activeAttempt.gradingError) && <p role="alert" className="max-w-sm text-sm text-red-700 dark:text-red-300">{regradeError ?? activeAttempt.gradingError}</p>}
            </div>
          )}
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'question_review', label: 'Question Review' },
          { id: 'recognised_script', label: 'Recognised Script' },
          { id: 'model_answers', label: 'Model Answers' },
          { id: 'improvement_plan', label: 'Improvement Plan' },
          { id: 'sources', label: 'Sources' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as ResultSubTab)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === t.id
                ? 'bg-[#FF8C1A] text-[#171721]'
                : 'bg-white dark:bg-[#14151A] border border-neutral-200 dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {subTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-3">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Question Breakdown</h3>
            <div className="divide-y divide-neutral-200 dark:divide-white/[0.06]">
              {(activeExam?.questions ?? []).map((q, idx) => {
                const r = activeAttempt.gradingResults.find((gr) => gr.questionId === q.id);
                const ratio = r ? r.awardedMarks / q.marks : 0;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setSubTab('question_review')}
                    className="w-full py-3 flex items-center justify-between gap-4 text-left hover:bg-neutral-50 dark:hover:bg-white/[0.02] px-2 rounded-lg"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {ratio >= 0.7 ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                          Question {idx + 1}
                        </div>
                        <div className="text-[11px] text-neutral-500 truncate">{q.questionText}</div>
                      </div>
                    </div>
                    <div className="font-mono-tabular text-xs font-semibold text-neutral-900 dark:text-white shrink-0">
                      {r?.awardedMarks ?? 0} / {q.marks}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Examiner Feedback Summary</h3>
            {activeAttempt.gradingResults.map((r, i) => (
              <div key={r.id} className="rounded-xl bg-neutral-50 dark:bg-[#191B21] p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between font-semibold text-neutral-900 dark:text-white">
                  <span>Question {i + 1}</span>
                  <span className="font-mono-tabular text-[#FF8C1A]">
                    Confidence {Math.round(r.confidence * 100)}% {r.reviewRequired ? '· Review flagged' : ''}
                  </span>
                </div>
                <p className="text-neutral-600 dark:text-neutral-300 leading-relaxed">{r.feedback.explanation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'question_review' && (
        <div className="space-y-4">
          {(activeExam?.questions ?? []).map((q, idx) => {
            const ans = activeAttempt.answers.find((a) => a.questionId === q.id);
            const res = activeAttempt.gradingResults.find((r) => r.questionId === q.id);
            return (
              <div
                key={q.id}
                className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 sm:p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/[0.06] pb-3">
                  <div className="text-sm font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                    Question {idx + 1} · {q.questionType.replace('_', ' ')}
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono-tabular">
                    <span className="font-bold text-neutral-900 dark:text-white">
                      {res?.awardedMarks ?? 0} / {q.marks} marks
                    </span>
                    {res?.reviewRequired && (
                      <span className="text-amber-500 font-semibold">Flagged for review</span>
                    )}
                  </div>
                </div>

                <p className="text-sm text-neutral-900 dark:text-white font-medium">{q.questionText}</p>

                <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E11] border border-neutral-200 dark:border-white/[0.06] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500 mb-1">
                    Your Submitted Answer
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-line leading-relaxed">
                    {ans?.answerText || 'No typed answer submitted.'}
                  </p>
                </div>

                {res && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                        Criteria Allocation
                      </div>
                      {res.feedback.criteriaScores.map((cs, ci) => (
                        <div
                          key={ci}
                          className="rounded-xl border border-neutral-200 dark:border-white/[0.06] bg-neutral-50 dark:bg-[#191B21] p-3 text-xs"
                        >
                          <div className="flex justify-between font-semibold text-neutral-900 dark:text-white">
                            <span>{cs.criterion}</span>
                            <span className="font-mono-tabular text-[#FF8C1A]">
                              {cs.awarded}/{cs.maxMarks}
                            </span>
                          </div>
                          <p className="text-neutral-500 dark:text-neutral-400 mt-1">{cs.comment}</p>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-3 text-xs">
                      {res.feedback.strengths.length > 0 && (
                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3">
                          <div className="font-semibold text-emerald-600 dark:text-emerald-400 mb-1">What Was Correct</div>
                          <ul className="list-disc pl-4 space-y-1 text-neutral-700 dark:text-neutral-300">
                            {res.feedback.strengths.map((s, i) => <li key={i}>{s}</li>)}
                          </ul>
                        </div>
                      )}
                      {res.feedback.missingPoints.length > 0 && (
                        <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
                          <div className="font-semibold text-amber-600 dark:text-amber-400 mb-1">What Was Missing</div>
                          <ul className="list-disc pl-4 space-y-1 text-neutral-700 dark:text-neutral-300">
                            {res.feedback.missingPoints.map((m, i) => <li key={i}>{m}</li>)}
                          </ul>
                        </div>
                      )}
                      {res.feedback.flaggedCitations.length > 0 && (
                        <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3">
                          <div className="font-semibold text-red-500 mb-1">Unverified / Flagged Citations</div>
                          <p className="text-neutral-700 dark:text-neutral-300">{res.feedback.flaggedCitations.join(', ')}</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'recognised_script' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-6 space-y-4">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
            Handwritten Script & OCR Transcription
          </h3>
          {activeAttempt.files.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              This attempt used typed answers only — no handwritten script attachments were uploaded.
            </p>
          ) : (
            <div className="space-y-4">
              {activeAttempt.files.map((f) => (
                <div
                  key={f.id}
                  className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-neutral-200 dark:border-white/10 p-4"
                >
                  <div>
                    <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-2">
                      Original Page: {f.filename}
                    </div>
                    {f.mimeType.startsWith('image/') ? (
                      <img
                        src={scriptPages[f.id] || undefined}
                        alt={f.filename}
                        className="rounded-xl border border-neutral-200 dark:border-white/10 max-h-80 object-contain w-full bg-black/20"
                      />
                    ) : (
                      <div className="rounded-xl border border-neutral-200 dark:border-white/10 p-6 text-xs text-neutral-500">
                        PDF attachment ({Math.round(f.sizeBytes / 1024)} KB)
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">Recognised Text</span>
                      <span className="font-mono-tabular text-neutral-500">
                        Confidence: {f.transcriptionConfidence ? `${Math.round(f.transcriptionConfidence * 100)}%` : 'N/A'}
                        {f.lowConfidenceFlagged ? ' · Low confidence flagged' : ''}
                      </span>
                    </div>
                    <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E11] border border-neutral-200 dark:border-white/[0.06] p-3.5 text-xs text-neutral-800 dark:text-neutral-200 whitespace-pre-line">
                      {f.transcriptionText || 'Transcription not run.'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'model_answers' && (
        <div className="space-y-4">
          {(activeExam?.questions ?? []).map((q, idx) => {
            const res = activeAttempt.gradingResults.find((r) => r.questionId === q.id);
            return (
              <div
                key={q.id}
                className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 space-y-3"
              >
                <div className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                  Suggested model answer · Question {idx + 1}
                </div>
                <p className="text-sm font-medium text-neutral-900 dark:text-white">{q.questionText}</p>
                <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E11] border border-neutral-200 dark:border-white/[0.06] p-4 text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
                  {res?.feedback.suggestedModelAnswer || q.rubric?.modelAnswerOutline || 'Refer to approved source rubric.'}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {subTab === 'improvement_plan' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
              Recommended Study & Remediation Materials
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Targeted Fire Counsel database records linked to missed points in this examination.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recommendedSources.map((src) => (
              <div
                key={src.id}
                className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-[11px] font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] capitalize">
                    {src.sourceType.replace('_', ' ')} {src.citation ? `· ${src.citation}` : ''}
                  </div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-white mt-0.5">{src.title}</div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-2">{src.contentSummary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onPracticeFromSource(src)}
                  className="self-start inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline"
                >
                  <span>Generate Practice Drill</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'sources' && (
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-6 space-y-3">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">Frozen Source Snapshot</h3>
          <div className="space-y-2">
            {(activeExam?.selections ?? []).map((sel) => {
              const src = sourceMap.get(sel.sourceId);
              return (
                <div
                  key={sel.sourceId}
                  className="rounded-xl border border-neutral-200 dark:border-white/[0.06] bg-neutral-50 dark:bg-[#191B21] p-3.5"
                >
                  <div className="text-xs font-semibold text-neutral-900 dark:text-white">{sel.label}</div>
                  <div className="text-[11px] text-neutral-500 mt-0.5">
                    {sel.sourceType.replace('_', ' ')} {src?.citation ? `· ${src.citation}` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {mainSiteResults}
    </div>
  );
};
