import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Calendar,
  Play,
  CheckCircle2,
  Scale,
  ArrowRight,
  ArrowLeft,
  X,
  AlertTriangle,
  Search,
  Upload,
  Check,
  Sparkles,
  FileText,
  BookOpen,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import {
  examHallCreateUrl,
  examHallExamUrl,
  examHallHomeUrl,
  examHallResultUrl,
} from '../lib/examHall.ts';
import type {
  ExamHallRecord,
  ExamQuestion,
  ExamRecord,
  KnowledgeSource,
  MarkingMode,
  SourceCoveragePreview,
  SourceSelectionInput,
  SourceType,
  SubjectRecord,
  SystemHealthStatus,
} from '../shared/types.ts';

interface ExamCentrePageProps {
  exams: ExamRecord[];
  hallExams?: ExamHallRecord[];
  subjects: SubjectRecord[];
  sources: KnowledgeSource[];
  health: SystemHealthStatus | null;
  wizardOpen: boolean;
  initialPreselectedSource: KnowledgeSource | null;
  openingExamId?: string | null;
  onOpenWizard: () => void;
  onCloseWizard: () => void;
  onRefreshExams: () => Promise<void>;
  onStartExam: (examId: string) => void;
  onViewResults: (attemptId: string) => void;
}

const SOURCE_FILTERS: Array<{ id: 'all' | SourceType; label: string }> = [
  { id: 'all', label: 'Search everything' },
  { id: 'topic', label: 'Topics' },
  { id: 'case', label: 'Cases' },
  { id: 'statute_section', label: 'Legislation' },
  { id: 'document', label: 'Documents' },
];

const QUESTION_FORMATS = [
  { id: 'essay', label: 'Essay' },
  { id: 'problem', label: 'Problem question' },
  { id: 'case_analysis', label: 'Case analysis' },
  { id: 'statutory_interpretation', label: 'Statutory interpretation' },
  { id: 'comparison', label: 'Comparison' },
  { id: 'short_answer', label: 'Short answer' },
  { id: 'multiple_choice', label: 'Multiple choice' },
];

const CASE_FOCUS_OPTIONS = [
  'Full case analysis',
  'Material facts & issues',
  'Ratio decidendi & holding',
  'Obiter dicta & judicial reasoning',
  'Application to a new problem',
  'Comparison with another authority',
];

export const ExamCentrePage: React.FC<ExamCentrePageProps> = ({
  exams,
  hallExams = [],
  subjects,
  sources,
  health: _health,
  wizardOpen,
  initialPreselectedSource,
  openingExamId = null,
  onOpenWizard,
  onCloseWizard,
  onRefreshExams,
  onStartExam,
  onViewResults,
}) => {
  const { copy, workspace } = useWorkspaceConfig();
  const [statusFilter, setStatusFilter] = useState<'all' | 'upcoming' | 'in_progress' | 'results_ready'>('all');
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // 6-Step Wizard State
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [title, setTitle] = useState('');
  const [courseMode, setCourseMode] = useState<'preset' | 'custom'>('preset');
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? 'contract-law');
  const [customCourseName, setCustomCourseName] = useState('');
  const [customCourseCode, setCustomCourseCode] = useState('');
  const [academicLevel, setAcademicLevel] = useState('200 Level');
  const [jurisdiction, setJurisdiction] = useState('Nigeria');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState(copy.examDefaultInstructions);
  const [passMark, setPassMark] = useState(workspace.defaultPassMark);

  // Step 2 — Database Content & Custom Topics
  const [sourceFilterTab, setSourceFilterTab] = useState<'all' | SourceType>('topic');
  const [sourceQuery, setSourceQuery] = useState('');
  const [selections, setSelections] = useState<SourceSelectionInput[]>([]);
  const [customTopics, setCustomTopics] = useState('');
  const [customAuthorities, setCustomAuthorities] = useState('');
  const [customStudyNotes, setCustomStudyNotes] = useState('');
  const [caseFocus, setCaseFocus] = useState('Full case analysis');
  const [coverage, setCoverage] = useState<SourceCoveragePreview | null>(null);

  // Step 3 — Question Settings
  const [questionCount, setQuestionCount] = useState(3);
  const [totalMarks, setTotalMarks] = useState(100);
  const [durationMinutes, setDurationMinutes] = useState(workspace.defaultExamDurationMinutes);
  const [difficulty, setDifficulty] = useState<'introductory' | 'intermediate' | 'advanced' | 'mixed'>('intermediate');
  const [formats, setFormats] = useState<string[]>(['problem', 'essay']);
  const [allowHints, setAllowHints] = useState(false);
  const [freeNavigation, setFreeNavigation] = useState(true);

  // Step 4 — Marking Source
  const [markingMode, setMarkingMode] = useState<MarkingMode>('database');
  const [customRubricText, setCustomRubricText] = useState('');
  const [customRubricFilename, setCustomRubricFilename] = useState<string | null>(null);

  // Step 5 — Schedule
  const [scheduleMode, setScheduleMode] = useState<'immediate' | 'scheduled'>('immediate');
  const [scheduledStart, setScheduledStart] = useState(() => {
    const d = new Date(Date.now() + 3600_000);
    return d.toISOString().slice(0, 16);
  });

  // Step 6 — Generated Paper & Rubric Preview/Edit
  const [createdExam, setCreatedExam] = useState<ExamRecord | null>(null);
  const [editableQuestions, setEditableQuestions] = useState<ExamQuestion[]>([]);
  const [previewTab, setPreviewTab] = useState<'paper' | 'rubric'>('paper');
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPreselectedSource && wizardOpen) {
      setSubjectId(initialPreselectedSource.subjectId);
      setSelections([
        {
          sourceId: initialPreselectedSource.id,
          sourceType: initialPreselectedSource.sourceType,
          label: initialPreselectedSource.title,
        },
      ]);
      const subjName = subjects.find((s) => s.id === initialPreselectedSource.subjectId)?.name ?? 'Law';
      setTitle(`${subjName} — ${initialPreselectedSource.title}`);
      setStep(2);
    }
  }, [initialPreselectedSource, wizardOpen, subjects]);

  useEffect(() => {
    if (!wizardOpen || selections.length === 0) {
      setCoverage(null);
      return;
    }
    let active = true;
    void apiFetch<{ preview: SourceCoveragePreview }>('/api/student-workspace/exam-sources/coverage', {
      method: 'POST',
      body: JSON.stringify({ selections }),
    })
      .then((res) => {
        if (active) setCoverage(res.preview);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selections, wizardOpen]);

  const availableSourcesForStep2 = useMemo(() => {
    const q = sourceQuery.trim().toLowerCase();
    return sources.filter((s) => {
      if (sourceFilterTab !== 'all' && courseMode !== 'custom' && s.subjectId !== subjectId) return false;
      if (sourceFilterTab !== 'all' && s.sourceType !== sourceFilterTab) return false;
      if (q) {
        const hay = `${s.title} ${s.citation ?? ''} ${s.contentSummary} ${s.keywords.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sources, subjectId, courseMode, sourceFilterTab, sourceQuery]);

  const upcomingCount = exams.filter((e) => e.status === 'scheduled' || e.status === 'open').length;
  const inProgressCount = exams.filter((e) => e.status === 'in_progress' || e.latestAttempt?.status === 'in_progress').length;
  const resultsReadyCount = exams.filter((e) => e.status === 'results_ready' || e.latestAttempt?.status === 'results_ready').length;

  const filteredExams = exams.filter((e) => {
    if (statusFilter === 'upcoming') return e.status === 'scheduled' || e.status === 'open';
    if (statusFilter === 'in_progress') return e.status === 'in_progress' || e.latestAttempt?.status === 'in_progress';
    if (statusFilter === 'results_ready') return e.status === 'results_ready' || e.latestAttempt?.status === 'results_ready';
    return true;
  });

  function toggleSelection(src: KnowledgeSource) {
    setSelections((prev) => {
      const exists = prev.some((p) => p.sourceId === src.id);
      if (exists) return prev.filter((p) => p.sourceId !== src.id);
      return [
        ...prev,
        {
          sourceId: src.id,
          sourceType: src.sourceType,
          label: src.title,
          assessmentFocus: src.sourceType === 'case' ? caseFocus : undefined,
        },
      ];
    });
  }

  // Students own their exam records: an examination (with its takes), a
  // single take, or the whole history can be deleted at any time. The server
  // decides scope — a hall host deleting a paper removes every take on it,
  // while an invited candidate deleting the same card removes only their take.
  async function handleDeleteHallExam(hall: ExamHallRecord) {
    const message = hall.is_host
      ? `Delete "${hall.title}"? This removes the examination and every student's take on it. This cannot be undone.`
      : `Delete your take of "${hall.title}"? The examination itself stays for its setter. This cannot be undone.`;
    if (!window.confirm(message)) return;
    setDeletingKey(`hall-${hall.id}`);
    setDeleteError(null);
    try {
      await apiFetch(`/api/v1/exams/${hall.id}`, { method: 'DELETE' });
      await onRefreshExams();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete that examination. Please try again.');
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleDeleteWorkspaceExam(exam: ExamRecord) {
    if (!window.confirm(`Delete "${exam.title}" and all its takes? This cannot be undone.`)) return;
    setDeletingKey(`ws-${exam.id}`);
    setDeleteError(null);
    try {
      await apiFetch(`/api/student-workspace/exams/${exam.id}`, { method: 'DELETE' });
      await onRefreshExams();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete that examination. Please try again.');
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleDeleteTake(attemptId: string, examTitle: string) {
    if (!window.confirm(`Delete your take of "${examTitle}"? Your answers and result for it will be removed. This cannot be undone.`)) return;
    setDeletingKey(`take-${attemptId}`);
    setDeleteError(null);
    try {
      await apiFetch(`/api/student-workspace/exam-attempts/${attemptId}`, { method: 'DELETE' });
      await onRefreshExams();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete that take. Please try again.');
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleClearExamHistory() {
    if (
      !window.confirm(
        'Delete ALL your examination history? Every examination you set and every take you made, in the workspace and the Exam Hall, will be removed. This cannot be undone.'
      )
    ) return;
    setDeletingKey('history');
    setDeleteError(null);
    try {
      await apiFetch('/api/student-workspace/exams/history', { method: 'DELETE' });
      await apiFetch('/api/v1/exams/mine/history', { method: 'DELETE' });
      await onRefreshExams();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not clear your exam history. Please try again.');
    } finally {
      setDeletingKey(null);
    }
  }

  function resetWizard() {
    setStep(1);
    setTitle('');
    setCourseMode('preset');
    setCustomCourseName('');
    setCustomCourseCode('');
    setDescription('');
    setInstructions(copy.examDefaultInstructions);
    setPassMark(workspace.defaultPassMark);
    setDurationMinutes(workspace.defaultExamDurationMinutes);
    setSelections([]);
    setCustomTopics('');
    setCustomAuthorities('');
    setCustomStudyNotes('');
    setCreatedExam(null);
    setEditableQuestions([]);
    setWizardError(null);
    setCustomRubricText('');
    setCustomRubricFilename(null);
  }

  async function handleGenerateExam() {
    setWizardError(null);
    setWizardBusy(true);
    try {
      const subjName =
        courseMode === 'custom' && customCourseName.trim()
          ? customCourseName.trim()
          : subjects.find((s) => s.id === subjectId)?.name ?? 'Law';
      const topicHint = customTopics.trim() || selections[0]?.label || 'Practice Examination';
      const resolvedTitle = title.trim() || `${subjName} — ${topicHint}`;
      const createRes = await apiFetch<{ exam: ExamRecord }>('/api/exams', {
        method: 'POST',
        body: JSON.stringify({
          title: resolvedTitle,
          subjectId,
          customCourseName: courseMode === 'custom' ? customCourseName.trim() : undefined,
          customCourseCode: courseMode === 'custom' ? customCourseCode.trim() : undefined,
          customTopics: customTopics.trim() || undefined,
          customAuthorities: customAuthorities.trim() || undefined,
          customStudyNotes: customStudyNotes.trim() || undefined,
          academicLevel,
          jurisdiction,
          description: description.trim(),
          instructions,
          durationMinutes,
          totalMarks,
          passMark,
          difficulty,
          questionFormats: formats.length ? formats : ['essay'],
          markingMode,
          customRubricText: customRubricText.trim() || null,
          customRubricFilename,
          aiProviderPreference: 'victorious',
          allowHints,
          freeNavigation,
          selections,
        }),
      });

      const genRes = await apiFetch<{ exam: ExamRecord }>(
        `/api/exams/${createRes.exam.id}/generate`,
        {
          method: 'POST',
          body: JSON.stringify({
            questionCount,
            assessmentFocus: selections.some((s) => s.sourceType === 'case') ? caseFocus : undefined,
          }),
        }
      );

      setCreatedExam(genRes.exam);
      setEditableQuestions(genRes.exam.questions);
      setStep(6);
      await onRefreshExams();
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Failed to generate examination paper');
    } finally {
      setWizardBusy(false);
    }
  }

  async function handlePublishAndAction(action: 'save_draft' | 'schedule' | 'start_now') {
    if (!createdExam) return;
    setWizardBusy(true);
    setWizardError(null);
    try {
      const res = await apiFetch<{ exam: ExamRecord }>(`/api/exams/${createdExam.id}/paper`, {
        method: 'PUT',
        body: JSON.stringify({
          title: createdExam.title,
          questions: editableQuestions,
          publishImmediate: action === 'start_now',
          scheduledStart: action === 'schedule' ? new Date(scheduledStart).toISOString() : undefined,
        }),
      });
      await onRefreshExams();
      onCloseWizard();
      resetWizard();
      if (action === 'start_now') {
        onStartExam(res.exam.id);
      }
    } catch (err) {
      setWizardError(err instanceof Error ? err.message : 'Failed to save examination');
    } finally {
      setWizardBusy(false);
    }
  }

  async function handleRubricFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCustomRubricFilename(file.name);
    const txt = await file.text().catch(() => '');
    if (txt.trim().length > 10) {
      setCustomRubricText(txt.slice(0, 12000));
    }
  }

  const hasCaseSelected = selections.some((s) => s.sourceType === 'case');
  const workspaceIdsInHall = new Set(hallExams.map((h) => h.workspace_exam_id).filter(Boolean));
  const standaloneHallExams = hallExams.filter((h) => !h.workspace_exam_id || !exams.some((e) => e.id === h.workspace_exam_id));
  const standaloneWorkspaceExams = exams.filter((e) => !workspaceIdsInHall.has(e.id) || !hallExams.some((h) => h.workspace_exam_id === e.id));

  type UnifiedExamItem =
    | { kind: 'hall'; id: string; hall: ExamHallRecord }
    | { kind: 'workspace'; id: string; exam: ExamRecord; linkedHall?: ExamHallRecord };

  const allUnifiedItems: UnifiedExamItem[] = [
    ...standaloneHallExams.map((hall) => ({ kind: 'hall' as const, id: hall.id, hall })),
    ...standaloneWorkspaceExams.map((exam) => ({
      kind: 'workspace' as const,
      id: exam.id,
      exam,
      linkedHall: hallExams.find((h) => h.workspace_exam_id === exam.id),
    })),
  ];

  const hallUpcomingCount = standaloneHallExams.filter((h) => !['marked', 'submitted', 'expired', 'cancelled'].includes(String(h.session_status || h.status || ''))).length;
  const hallInProgressCount = standaloneHallExams.filter((h) => ['in_progress', 'selecting'].includes(String(h.session_status || h.status || ''))).length;
  const hallResultsCount = standaloneHallExams.filter((h) => ['marked', 'submitted'].includes(String(h.session_status || h.status || ''))).length;

  const filteredUnifiedItems = allUnifiedItems.filter((item) => {
    if (statusFilter === 'all') return true;
    if (item.kind === 'hall') {
      const st = String(item.hall.session_status || item.hall.status || '');
      if (statusFilter === 'in_progress') return ['in_progress', 'selecting'].includes(st);
      if (statusFilter === 'results_ready') return ['marked', 'submitted'].includes(st);
      return !['marked', 'submitted', 'expired', 'cancelled'].includes(st);
    }
    const attempt = item.exam.latestAttempt;
    if (statusFilter === 'in_progress') return attempt?.status === 'in_progress' || item.exam.status === 'in_progress';
    if (statusFilter === 'results_ready') return attempt?.status === 'results_ready' || item.exam.status === 'results_ready';
    return item.exam.status === 'scheduled' || item.exam.status === 'open' || item.exam.status === 'draft' || item.exam.status === 'awaiting_approval';
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
            {copy.examCentreHeading}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {copy.examCentreSubtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={examHallCreateUrl()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-5 py-3 text-sm font-semibold text-[#171721] transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Create examination in Exam Hall</span>
          </a>
          <button
            type="button"
            onClick={() => { resetWizard(); onOpenWizard(); }}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-4 py-3 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-4 h-4" />
            <span>Create from Library Sources</span>
          </button>
          {(exams.length > 0 || hallExams.length > 0) && (
            <button
              type="button"
              disabled={deletingKey === 'history'}
              onClick={() => void handleClearExamHistory()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-600 dark:text-red-400 disabled:opacity-50 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              <span>{deletingKey === 'history' ? 'Clearing…' : 'Clear exam history'}</span>
            </button>
          )}
        </div>
      </div>

      {deleteError && (
        <p role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {deleteError}
        </p>
      )}

      {/* Built-in Examination Hall Bridge Card */}
      <div className="rounded-2xl border border-[#FF8C1A]/40 bg-gradient-to-r from-[#FF8C1A]/15 via-[#FF8C1A]/[0.07] to-transparent p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#FF8C1A] dark:text-[#FF8C1A]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Built-in Examination Hall · Victorious AI Does All the Work</span>
          </div>
          <h2 className="font-display text-base sm:text-lg font-semibold text-neutral-900 dark:text-white">
            Every exam opens directly in Fire Counsel&apos;s built-in voice-guided Examination Hall
          </h2>
          <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300">
            Create a custom Nigerian law exam or open any scheduled paper — Victorious AI creates the questions, transcribes handwritten pages, and marks every answer.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={examHallCreateUrl()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-bold text-[#171721] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Exam in Hall</span>
          </a>
          <a
            href={examHallHomeUrl()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-white/[0.04] px-4 py-2.5 text-xs font-semibold text-neutral-800 dark:text-neutral-100 whitespace-nowrap"
          >
            <span>Open Exam Hall</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* 3 Status KPI Cards */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'upcoming' ? 'all' : 'upcoming')}
          className={`text-left rounded-2xl border p-4 transition-colors ${
            statusFilter === 'upcoming'
              ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
              : 'border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile'
          }`}
        >
          <Calendar className="w-5 h-5 text-[#FF8C1A] mb-2" />
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Upcoming</div>
          <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white mt-0.5">
            {upcomingCount + hallUpcomingCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'in_progress' ? 'all' : 'in_progress')}
          className={`text-left rounded-2xl border p-4 transition-colors ${
            statusFilter === 'in_progress'
              ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
              : 'border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile'
          }`}
        >
          <Play className="w-5 h-5 text-amber-500 mb-2" />
          <div className="text-xs text-neutral-500 dark:text-neutral-400">In progress</div>
          <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white mt-0.5">
            {inProgressCount + hallInProgressCount}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'results_ready' ? 'all' : 'results_ready')}
          className={`text-left rounded-2xl border p-4 transition-colors ${
            statusFilter === 'results_ready'
              ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
              : 'border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile'
          }`}
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-500 mb-2" />
          <div className="text-xs text-neutral-500 dark:text-neutral-400">Results ready</div>
          <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white mt-0.5">
            {resultsReadyCount + hallResultsCount}
          </div>
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {[
          { id: 'all', label: 'All Examinations' },
          { id: 'upcoming', label: 'Upcoming & Open' },
          { id: 'in_progress', label: 'In Progress' },
          { id: 'results_ready', label: 'Results Ready' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setStatusFilter(f.id as any)}
            className={`px-3.5 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
              statusFilter === f.id
                ? 'bg-[#FF8C1A] text-[#171721]'
                : 'bg-white dark:bg-[#14151A] border border-neutral-200 dark:border-white/[0.08] text-neutral-600 dark:text-neutral-300'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Examination Cards List */}
      <div className="space-y-3">
        {filteredUnifiedItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] p-10 text-center">
            <Scale className="w-8 h-8 text-neutral-400 mx-auto mb-3" />
            <h3 className="text-base font-semibold text-neutral-900 dark:text-white">No examinations in this view</h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 mb-4">
              Create a new examination right inside the built-in Examination Hall — Victorious AI builds the questions, transcribes handwritten scripts, and marks every answer.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <a
                href={examHallCreateUrl()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721]"
              >
                <Plus className="w-4 h-4" />
                <span>Create Exam in Exam Hall</span>
              </a>
              <button
                type="button"
                onClick={() => { resetWizard(); onOpenWizard(); }}
                className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-white/15 px-4 py-2.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
              >
                <BookOpen className="w-4 h-4" />
                <span>Create from Library Sources</span>
              </button>
            </div>
          </div>
        ) : (
          filteredUnifiedItems.map((item) => {
            if (item.kind === 'hall') {
              const h = item.hall;
              const st = String(h.session_status || h.status || 'ready');
              const isMarked = st === 'marked' || st === 'submitted';
              const isInProgress = st === 'in_progress' || st === 'selecting';
              return (
                <div
                  key={`hall-${h.id}`}
                  className="rounded-2xl border border-[#FF8C1A]/30 bg-white dark:bg-[#14151A] glass-tile p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#FF8C1A]/15 border border-[#FF8C1A]/30 flex items-center justify-center shrink-0">
                      <Scale className="w-5 h-5 text-[#FF8C1A]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mb-0.5">
                        <span className="font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">Built-in Exam Hall</span>
                        <span aria-hidden="true">·</span>
                        <span>{h.course || 'Law'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{st.replaceAll('_', ' ')}</span>
                        <span aria-hidden="true">·</span>
                        <span>Victorious AI</span>
                      </div>
                      <h3 className="text-base font-semibold text-neutral-900 dark:text-white truncate">
                        {h.title}
                      </h3>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular">
                        <span>{h.question_count || 1} questions</span>
                        <span aria-hidden="true">·</span>
                        <span>{h.total_marks} marks</span>
                        <span aria-hidden="true">·</span>
                        <span>{h.duration_minutes || 60} mins</span>
                        {h.score != null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              Score {h.score} / {h.total_marks}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    {isMarked && h.session_id && (
                      <a
                        href={examHallResultUrl(h.session_id)}
                        className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
                      >
                        <span>View Marked Script</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <a
                      href={examHallExamUrl(h.id)}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721] whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{isMarked ? 'Open in Exam Hall' : isInProgress ? 'Resume in Exam Hall' : 'Enter Exam Hall'}</span>
                    </a>
                    <button
                      type="button"
                      disabled={deletingKey === `hall-${h.id}`}
                      onClick={() => void handleDeleteHallExam(h)}
                      title={h.is_host ? 'Delete this examination' : 'Delete my take'}
                      aria-label={h.is_host ? `Delete ${h.title}` : `Delete my take of ${h.title}`}
                      className="inline-flex items-center justify-center rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-red-600 dark:text-red-400 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            }

            const ex = item.exam;
            const linkedHall = item.linkedHall;
            const attempt = ex.latestAttempt;
            const isResultReady = attempt?.status === 'results_ready' || ex.status === 'results_ready';
            const isInProgress = attempt?.status === 'in_progress' || ex.status === 'in_progress' || linkedHall?.session_status === 'in_progress';
            const isOpening = openingExamId === ex.id;
            return (
              <div
                key={`ws-${ex.id}`}
                className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-neutral-100 dark:bg-white/[0.05] border border-neutral-200 dark:border-white/10 flex items-center justify-center shrink-0">
                    <Scale className="w-5 h-5 text-[#FF8C1A]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mb-0.5">
                      <span className="font-medium text-neutral-700 dark:text-neutral-200">{ex.subjectName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{ex.status.replace('_', ' ')}</span>
                      <span aria-hidden="true">·</span>
                      <span>Built-in Exam Hall · Victorious AI</span>
                    </div>
                    <h3 className="text-base font-semibold text-neutral-900 dark:text-white truncate">
                      {ex.title}
                    </h3>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-tabular">
                      <span>{ex.questions.length || 5} questions</span>
                      <span aria-hidden="true">·</span>
                      <span>{ex.totalMarks} marks</span>
                      <span aria-hidden="true">·</span>
                      <span>{ex.durationMinutes} mins</span>
                      <span aria-hidden="true">·</span>
                      <span>{ex.selections.length} sources</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  {isResultReady && attempt && (
                    <button
                      type="button"
                      onClick={() => onViewResults(attempt.id)}
                      className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap"
                    >
                      <span>View Results ({attempt.percentage ?? 0}%)</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isOpening}
                    onClick={() => onStartExam(ex.id)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-4 py-2.5 text-xs font-semibold text-[#171721] whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{isOpening ? 'Opening Exam Hall…' : isInProgress ? 'Resume in Exam Hall' : 'Open in Exam Hall'}</span>
                  </button>
                  {attempt && (
                    <button
                      type="button"
                      disabled={deletingKey === `take-${attempt.id}`}
                      onClick={() => void handleDeleteTake(attempt.id, ex.title)}
                      title="Delete this take"
                      aria-label={`Delete my take of ${ex.title}`}
                      className="inline-flex items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-amber-600 dark:text-amber-400 disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={deletingKey === `ws-${ex.id}`}
                    onClick={() => void handleDeleteWorkspaceExam(ex)}
                    title="Delete this examination"
                    aria-label={`Delete ${ex.title}`}
                    className="inline-flex items-center justify-center rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-red-600 dark:text-red-400 disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* 6-Step Create Examination Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-4">
          <div className="w-full max-w-3xl max-h-[94vh] flex flex-col rounded-2xl bg-white dark:bg-[#121318] border border-neutral-200 dark:border-white/10 shadow-2xl overflow-hidden">
            {/* Wizard Top Bar */}
            <div className="px-5 py-4 border-b border-neutral-200 dark:border-white/[0.08] flex items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Create Examination
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Step {step} of 6 ·{' '}
                  {step === 1 && 'Examination Details'}
                  {step === 2 && 'Select Database Content'}
                  {step === 3 && 'Question Settings'}
                  {step === 4 && 'Marking Source'}
                  {step === 5 && 'Schedule & Rules'}
                  {step === 6 && 'Preview Paper & Rubric'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => { onCloseWizard(); }}
                className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                aria-label="Close wizard"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Stepper Progress */}
            <div className="px-5 py-3 border-b border-neutral-200 dark:border-white/[0.06] bg-neutral-50 dark:bg-[#0E0F13]">
              <div className="grid grid-cols-6 gap-2">
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <div key={n} className="flex items-center gap-2">
                    <div
                      className={`w-6 h-6 rounded-full text-xs font-mono-tabular font-semibold flex items-center justify-center shrink-0 ${
                        step > n
                          ? 'bg-emerald-500 text-white'
                          : step === n
                          ? 'bg-[#FF8C1A] text-[#171721]'
                          : 'bg-neutral-200 dark:bg-white/10 text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {step > n ? <Check className="w-3.5 h-3.5" /> : n}
                    </div>
                    <div
                      className={`h-0.5 flex-1 rounded-full ${
                        step > n ? 'bg-emerald-500' : 'bg-neutral-200 dark:bg-white/10'
                      }`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Wizard Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              {wizardError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{wizardError}</span>
                </div>
              )}

              {/* STEP 1 */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                        Course / Subject
                      </label>
                      <div className="inline-flex rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-100 dark:bg-[#0B0B0D] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setCourseMode('preset')}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                            courseMode === 'preset'
                              ? 'bg-[#FF8C1A] text-[#171721]'
                              : 'text-neutral-600 dark:text-neutral-400'
                          }`}
                        >
                          Saved Course
                        </button>
                        <button
                          type="button"
                          onClick={() => setCourseMode('custom')}
                          className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                            courseMode === 'custom'
                              ? 'bg-[#FF8C1A] text-[#171721]'
                              : 'text-neutral-600 dark:text-neutral-400'
                          }`}
                        >
                          Write Custom Course
                        </button>
                      </div>
                    </div>

                    {courseMode === 'preset' ? (
                      <select
                        value={subjectId}
                        onChange={(e) => setSubjectId(e.target.value)}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
                      >
                        {subjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.code})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2">
                          <input
                            type="text"
                            value={customCourseName}
                            onChange={(e) => setCustomCourseName(e.target.value)}
                            placeholder="Write course name (e.g., Land Law II, Oil & Gas Law, Equity & Trusts)"
                            className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
                          />
                        </div>
                        <div>
                          <input
                            type="text"
                            value={customCourseCode}
                            onChange={(e) => setCustomCourseCode(e.target.value)}
                            placeholder="Course code (e.g., LAW 302)"
                            className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Examination Title
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g., Land Law — Customary Tenancy & Statutory Rights Practice Exam"
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Academic Level
                      </label>
                      <input
                        type="text"
                        value={academicLevel}
                        onChange={(e) => setAcademicLevel(e.target.value)}
                        placeholder="e.g., 300 Level, NLS Bar Part II"
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Jurisdiction
                      </label>
                      <input
                        type="text"
                        value={jurisdiction}
                        onChange={(e) => setJurisdiction(e.target.value)}
                        placeholder="e.g., Nigeria, England & Wales"
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Pass Mark
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={totalMarks}
                        value={passMark}
                        onChange={(e) => setPassMark(Number(e.target.value))}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Description / Examination Focus (Optional)
                    </label>
                    <input
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="e.g., First semester mock test focusing on problem scenarios and Supreme Court decisions"
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Candidate Instructions
                    </label>
                    <textarea
                      rows={3}
                      value={instructions}
                      onChange={(e) => setInstructions(e.target.value)}
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              {/* STEP 2 — CUSTOM TOPICS & DATABASE CONTENT */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#FF8C1A]/30 bg-[#FF8C1A]/[0.06] p-4 space-y-3">
                    <div>
                      <h3 className="text-xs font-semibold text-neutral-900 dark:text-white">
                        Write Your Own Topics, Authorities & Syllabus Notes
                      </h3>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Enter custom topic names, cases, statutory sections, or study notes directly—or combine them with sources below.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                        Topic Name(s)
                      </label>
                      <input
                        type="text"
                        value={customTopics}
                        onChange={(e) => setCustomTopics(e.target.value)}
                        placeholder="e.g., Statutory Right of Occupancy, Revocation & Compensation under the Land Use Act"
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                        Cases, Statutes & Specific Authorities (Optional)
                      </label>
                      <input
                        type="text"
                        value={customAuthorities}
                        onChange={(e) => setCustomAuthorities(e.target.value)}
                        placeholder="e.g., Savannah Bank v Ajilo; Ogunleye v Oni; ss. 1, 5, 22, 28 Land Use Act 1978"
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                        Study Notes / Custom Syllabus Scope (Optional)
                      </label>
                      <textarea
                        rows={3}
                        value={customStudyNotes}
                        onChange={(e) => setCustomStudyNotes(e.target.value)}
                        placeholder="Paste key doctrines, lecturer emphasis points, or syllabus paragraphs to examine..."
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="pt-1">
                    <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-2">
                      Or Add Library Sources {courseMode === 'custom' ? '(Showing all courses when custom course selected)' : ''}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {SOURCE_FILTERS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSourceFilterTab(t.id)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                            sourceFilterTab === t.id
                              ? 'bg-[#FF8C1A] text-[#171721]'
                              : 'bg-neutral-100 dark:bg-white/[0.06] text-neutral-700 dark:text-neutral-300'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={sourceQuery}
                      onChange={(e) => setSourceQuery(e.target.value)}
                      placeholder="Filter database topics, cases, statutory sections, or notes..."
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] pl-10 pr-4 py-2 text-sm text-neutral-900 dark:text-white"
                    />
                  </div>

                  <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                    {availableSourcesForStep2.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 p-5 text-center text-xs text-neutral-500">
                        No matching sources in this filter. Try "Search everything" or upload personal notes in Library.
                      </div>
                    ) : (
                      availableSourcesForStep2.map((src) => {
                        const checked = selections.some((s) => s.sourceId === src.id);
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() => toggleSelection(src)}
                            className={`w-full text-left rounded-xl border p-3 flex items-start justify-between gap-3 transition-colors ${
                              checked
                                ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                                : 'border-neutral-200 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-[#181920]'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5">
                                <span className="capitalize font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                                  {src.sourceType.replace('_', ' ')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{src.coverageCompleteness === 'full' ? 'Full text' : 'Partial record'}</span>
                                {src.citation && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono-tabular">{src.citation}</span>
                                  </>
                                )}
                              </div>
                              <div className="text-sm font-semibold text-neutral-900 dark:text-white mt-0.5">
                                {src.title}
                              </div>
                            </div>
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 ${
                                checked
                                  ? 'bg-[#FF8C1A] text-[#171721]'
                                  : 'bg-white dark:bg-white/10 text-neutral-700 dark:text-neutral-200'
                              }`}
                            >
                              {checked ? 'Selected' : 'Add'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Case-only assessment focus selector */}
                  {hasCaseSelected && (
                    <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#171820] p-3.5">
                      <label className="block text-xs font-semibold text-neutral-800 dark:text-neutral-200 mb-1.5">
                        Case Assessment Focus
                      </label>
                      <select
                        value={caseFocus}
                        onChange={(e) => setCaseFocus(e.target.value)}
                        className="w-full rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                      >
                        {CASE_FOCUS_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Selected Sources & Live Source Coverage Meter */}
                  {selections.length > 0 && (
                    <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#16171E] p-4 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {selections.map((sel) => (
                          <span
                            key={sel.sourceId}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-white/[0.06] border border-neutral-200 dark:border-white/10 px-2.5 py-1 text-xs text-neutral-800 dark:text-neutral-200"
                          >
                            <span className="truncate max-w-[200px]">{sel.label}</span>
                            <button
                              type="button"
                              onClick={() => setSelections((prev) => prev.filter((p) => p.sourceId !== sel.sourceId))}
                              className="text-neutral-400 hover:text-red-500"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>

                      {coverage && (
                        <div className="pt-2 border-t border-neutral-200 dark:border-white/[0.06]">
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                              Source Coverage ({coverage.totalPassages} indexed records)
                            </span>
                            <span className="font-mono-tabular font-bold text-[#FF8C1A] dark:text-[#FF8C1A]">
                              {coverage.coveragePercent}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                coverage.coveragePercent >= 80
                                  ? 'bg-[#FF8C1A]'
                                  : coverage.coveragePercent >= 50
                                  ? 'bg-amber-500'
                                  : 'bg-red-500'
                              }`}
                              style={{ width: `${coverage.coveragePercent}%` }}
                            />
                          </div>
                          {coverage.warnings.map((w, i) => (
                            <p key={i} className="text-[11px] text-amber-600 dark:text-amber-300 mt-1.5 flex items-start gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>{w}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 3 — QUESTION SETTINGS */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Number of Questions
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={questionCount}
                        onChange={(e) => setQuestionCount(Number(e.target.value))}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Total Marks
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={400}
                        value={totalMarks}
                        onChange={(e) => setTotalMarks(Number(e.target.value))}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Duration (Minutes)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={300}
                        value={durationMinutes}
                        onChange={(e) => setDurationMinutes(Number(e.target.value))}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                      Difficulty
                    </label>
                    <select
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value as any)}
                      className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
                    >
                      <option value="introductory">Introductory</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                      <option value="mixed">Mixed</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-2">
                      Question Formats
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {QUESTION_FORMATS.map((fmt) => {
                        const active = formats.includes(fmt.id);
                        return (
                          <button
                            key={fmt.id}
                            type="button"
                            onClick={() =>
                              setFormats((prev) =>
                                prev.includes(fmt.id) ? prev.filter((x) => x !== fmt.id) : [...prev, fmt.id]
                              )
                            }
                            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                              active
                                ? 'border-[#FF8C1A] bg-[#FF8C1A]/15 text-[#FF8C1A] dark:text-[#FF8C1A]'
                                : 'border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300'
                            }`}
                          >
                            {fmt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300">
                      <input
                        type="checkbox"
                        checked={freeNavigation}
                        onChange={(e) => setFreeNavigation(e.target.checked)}
                        className="accent-[#FF8C1A]"
                      />
                      Allow free navigation between questions
                    </label>
                    <label className="flex items-center gap-2.5 text-xs text-neutral-700 dark:text-neutral-300">
                      <input
                        type="checkbox"
                        checked={allowHints}
                        onChange={(e) => setAllowHints(e.target.checked)}
                        className="accent-[#FF8C1A]"
                      />
                      Allow authority hints during practice
                    </label>
                  </div>
                </div>
              )}

              {/* STEP 4 — MARKING SOURCE */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="space-y-2.5">
                    {[
                      {
                        id: 'database' as MarkingMode,
                        title: 'Use Fire Counsel database (Default)',
                        desc: 'Retrieve indexed legal authorities and construct a source-referenced rubric.',
                      },
                      {
                        id: 'user_rubric' as MarkingMode,
                        title: 'Upload my own marking scheme / model answer',
                        desc: 'Preserve your lecturer’s rubric, point allocation, or competency grid.',
                      },
                      {
                        id: 'combined' as MarkingMode,
                        title: 'Combined: My marking scheme + Fire Counsel sources',
                        desc: 'Use your rubric as primary instruction backed by verified database authorities.',
                      },
                      {
                        id: 'ai_drafted' as MarkingMode,
                        title: 'AI-drafted rubric from database, then let me approve it',
                        desc: 'Inspect and adjust every criterion and mark before publishing.',
                      },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setMarkingMode(opt.id)}
                        className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                          markingMode === opt.id
                            ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                            : 'border-neutral-200 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-[#171820]'
                        }`}
                      >
                        <div className="text-sm font-semibold text-neutral-900 dark:text-white">{opt.title}</div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">{opt.desc}</div>
                      </button>
                    ))}
                  </div>

                  {(markingMode === 'user_rubric' || markingMode === 'combined') && (
                    <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#16171E] p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          Marking Scheme / Model Answer
                        </label>
                        <input
                          type="file"
                          accept=".txt,.md,.csv"
                          onChange={handleRubricFile}
                          className="text-xs text-neutral-500 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-[#FF8C1A]/15 file:text-[#FF8C1A] file:font-semibold"
                        />
                      </div>
                      {customRubricFilename && (
                        <div className="text-xs text-emerald-500">Loaded file: {customRubricFilename}</div>
                      )}
                      <textarea
                        rows={4}
                        value={customRubricText}
                        onChange={(e) => setCustomRubricText(e.target.value)}
                        placeholder="Paste lecturer marking guide, expected legal points, or point allocation..."
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3.5 py-2 text-xs text-neutral-900 dark:text-white"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5 — SCHEDULE */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setScheduleMode('immediate')}
                      className={`text-left rounded-xl border p-4 ${
                        scheduleMode === 'immediate'
                          ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                          : 'border-neutral-200 dark:border-white/10'
                      }`}
                    >
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white">Start Immediately</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                        Open paper as soon as you review and approve the questions and rubric.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleMode('scheduled')}
                      className={`text-left rounded-xl border p-4 ${
                        scheduleMode === 'scheduled'
                          ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                          : 'border-neutral-200 dark:border-white/10'
                      }`}
                    >
                      <div className="text-sm font-semibold text-neutral-900 dark:text-white">Schedule Date & Time</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                        Set an official future start window with server-enforced deadline.
                      </div>
                    </button>
                  </div>

                  {scheduleMode === 'scheduled' && (
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1.5">
                        Scheduled Start Time
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduledStart}
                        onChange={(e) => setScheduledStart(e.target.value)}
                        className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0B0D] px-3.5 py-2.5 text-sm font-mono-tabular text-neutral-900 dark:text-white"
                      />
                    </div>
                  )}

                  <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#171820] p-4 space-y-2 text-xs">
                    <div className="font-semibold text-neutral-900 dark:text-white">Summary Before Generation</div>
                    <div className="text-neutral-600 dark:text-neutral-300">
                      Course:{' '}
                      {courseMode === 'custom' && customCourseName.trim()
                        ? `${customCourseName.trim()}${customCourseCode.trim() ? ` (${customCourseCode.trim()})` : ''}`
                        : subjects.find((s) => s.id === subjectId)?.name ?? 'Law'}
                    </div>
                    {customTopics.trim() && (
                      <div className="text-neutral-600 dark:text-neutral-300">
                        Custom Topics: {customTopics.trim()}
                      </div>
                    )}
                    {customAuthorities.trim() && (
                      <div className="text-neutral-600 dark:text-neutral-300">
                        Custom Authorities: {customAuthorities.trim()}
                      </div>
                    )}
                    {selections.length > 0 && (
                      <div className="text-neutral-600 dark:text-neutral-300">
                        Library Sources: {selections.map((s) => s.label).join(', ')}
                      </div>
                    )}
                    <div className="text-neutral-600 dark:text-neutral-300 font-mono-tabular">
                      {questionCount} questions · {totalMarks} marks · {durationMinutes} minutes · {difficulty}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 6 — PREVIEW & EDIT PAPER + RUBRIC */}
              {step === 6 && createdExam && (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex gap-1.5 p-1 rounded-xl bg-neutral-100 dark:bg-white/5">
                      <button
                        type="button"
                        onClick={() => setPreviewTab('paper')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          previewTab === 'paper'
                            ? 'bg-white dark:bg-[#1E2026] text-neutral-900 dark:text-white shadow-sm'
                            : 'text-neutral-500'
                        }`}
                      >
                        Question Paper ({editableQuestions.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewTab('rubric')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                          previewTab === 'rubric'
                            ? 'bg-white dark:bg-[#1E2026] text-neutral-900 dark:text-white shadow-sm'
                            : 'text-neutral-500'
                        }`}
                      >
                        Marking Rubric
                      </button>
                    </div>
                  </div>

                  {createdExam.coverageWarnings && createdExam.coverageWarnings.length > 0 && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
                      {createdExam.coverageWarnings.join(' ')}
                    </div>
                  )}

                  {previewTab === 'paper' ? (
                    <div className="space-y-3">
                      {editableQuestions.map((q, idx) => (
                        <div
                          key={q.id}
                          className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#171820] p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                              Question {idx + 1} · {q.questionType.replace('_', ' ')}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="text-neutral-500">Marks:</span>
                              <input
                                type="number"
                                value={q.marks}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setEditableQuestions((prev) =>
                                    prev.map((item, i) => (i === idx ? { ...item, marks: val } : item))
                                  );
                                }}
                                className="w-16 rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-2 py-1 text-xs font-mono-tabular text-neutral-900 dark:text-white"
                              />
                            </div>
                          </div>
                          <textarea
                            rows={3}
                            value={q.questionText}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditableQuestions((prev) =>
                                prev.map((item, i) => (i === idx ? { ...item, questionText: val } : item))
                              );
                            }}
                            className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3 py-2 text-sm text-neutral-900 dark:text-white"
                          />
                          <div className="text-[11px] text-neutral-500 font-mono-tabular">
                            Grounded sources: {q.sourceReferences.join(', ')}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {editableQuestions.map((q, idx) => (
                        <div
                          key={q.id}
                          className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#171820] p-4 space-y-3"
                        >
                          <div className="text-xs font-semibold text-neutral-900 dark:text-white">
                            Rubric for Question {idx + 1} ({q.marks} marks)
                          </div>
                          <textarea
                            rows={3}
                            value={q.rubric?.modelAnswerOutline ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditableQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx && item.rubric
                                    ? { ...item, rubric: { ...item.rubric, modelAnswerOutline: val } }
                                    : item
                                )
                              );
                            }}
                            className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#0B0B0D] px-3 py-2 text-xs text-neutral-800 dark:text-neutral-200"
                          />
                          <div className="space-y-1.5">
                            {(q.rubric?.criteria ?? []).map((crit, cIdx) => (
                              <div
                                key={cIdx}
                                className="flex items-center justify-between text-xs bg-white dark:bg-[#0B0B0D] rounded-lg px-3 py-2 border border-neutral-200 dark:border-white/[0.06]"
                              >
                                <span className="text-neutral-800 dark:text-neutral-200">{crit.criterion}</span>
                                <span className="font-mono-tabular font-semibold text-[#FF8C1A]">
                                  {crit.maxMarks} marks
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Wizard Footer */}
            <div className="px-5 py-4 border-t border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#0E0F13] flex items-center justify-between gap-3">
              {step > 1 && step < 6 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s - 1) as any)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 px-4 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              ) : (
                <div />
              )}

              {step < 5 && (
                <button
                  type="button"
                  disabled={
                    (step === 1 && courseMode === 'custom' && customCourseName.trim().length < 2) ||
                    (step === 2 &&
                      selections.length === 0 &&
                      customTopics.trim().length === 0 &&
                      customStudyNotes.trim().length < 10)
                  }
                  onClick={() => setStep((s) => (s + 1) as any)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-40 px-5 py-2.5 text-xs font-semibold text-[#171721]"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              {step === 5 && (
                <button
                  type="button"
                  disabled={wizardBusy}
                  onClick={handleGenerateExam}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-50 px-5 py-2.5 text-xs font-semibold text-[#171721]"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{wizardBusy ? 'Generating Grounded Paper...' : 'Generate exam paper'}</span>
                </button>
              )}

              {step === 6 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={wizardBusy}
                    onClick={() => handlePublishAndAction('save_draft')}
                    className="rounded-xl border border-neutral-200 dark:border-white/15 px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                  >
                    Save Draft
                  </button>
                  {scheduleMode === 'scheduled' && (
                    <button
                      type="button"
                      disabled={wizardBusy}
                      onClick={() => handlePublishAndAction('schedule')}
                      className="rounded-xl border border-[#FF8C1A] bg-[#FF8C1A]/15 px-4 py-2 text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]"
                    >
                      Schedule Exam
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={wizardBusy}
                    onClick={() => handlePublishAndAction('start_now')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Approve &amp; Open in Exam Hall</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
