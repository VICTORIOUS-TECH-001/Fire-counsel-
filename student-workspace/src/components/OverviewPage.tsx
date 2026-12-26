import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  Users,
  BookOpen,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Home,
  ListChecks,
  Play,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Trophy,
  Zap,
  Flame,
  RefreshCw,
  Scale,
  Sparkles,
  Brain,
  Feather,
  ShieldCheck,
  UserCheck,
  Layers,
} from 'lucide-react';
import { FireCounselLogo } from './FireCounselLogo.tsx';
import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type {
  ExamAttempt,
  ExamHallRecord,
  ExamRecord,
  NotificationRecord,
  ReadingGroup,
  StudyOverview,
  UserProfile,
  WorkspaceTab,
} from '../shared/types.ts';

export interface UnifiedDashboardStats {
  flashcardsDue: number;
  flashcardsTotal: number;
  flashcardDecks: number;
  authorDrafts: number;
  studyTasksOpen: number;
  socialPosts: number;
  socialGroups: number;
  aiMemoryCount: number;
  examHallCount?: number;
  aiProvider: string;
  announcements?: Array<{ id: string; title: string; body: string; createdAt: string }>;
}

/** Consistency tracker shown inside the student dashboard card ("Every Week"). */
type ConsistencyPeriod = 'week' | 'month' | 'term';

const CONSISTENCY_PERIODS: Array<{
  id: ConsistencyPeriod;
  heading: string;
  label: string;
  note: string;
  days: number;
}> = [
  { id: 'week', heading: 'Every Week', label: 'This Week', note: 'Stay consistent. Excel more.', days: 7 },
  { id: 'month', heading: 'Every Month', label: 'This Month', note: 'Small daily wins compound into first-class results.', days: 30 },
  { id: 'term', heading: 'Every Term', label: 'This Term', note: 'Your whole semester of steady revision, measured.', days: 120 },
];

const CONSISTENCY_PERIOD_KEY = 'fc-student-dashboard-period';

function readStoredPeriod(): ConsistencyPeriod {
  if (typeof window === 'undefined') return 'week';
  const saved = window.localStorage.getItem(CONSISTENCY_PERIOD_KEY);
  return CONSISTENCY_PERIODS.some((p) => p.id === saved) ? (saved as ConsistencyPeriod) : 'week';
}

interface OverviewPageProps {
  user: UserProfile;
  registrationCompleted?: boolean;
  exams: ExamRecord[];
  hallExams?: ExamHallRecord[];
  attempts: ExamAttempt[];
  groups: ReadingGroup[];
  notifications: NotificationRecord[];
  study: StudyOverview;
  dashboardStats: UnifiedDashboardStats | null;
  onNavigate: (tab: WorkspaceTab) => void;
  onOpenCreateExam: () => void;
  onStartOrResumeExam: (examId: string) => void;
  onViewAttemptResult: (attemptId: string) => void;
  onOpenGroup: (groupId: string) => void;
}

export const OverviewPage: React.FC<OverviewPageProps> = ({
  user,
  registrationCompleted = true,
  exams,
  hallExams = [],
  attempts,
  groups,
  notifications,
  study,
  dashboardStats,
  onNavigate,
  onOpenCreateExam,
  onStartOrResumeExam,
  onViewAttemptResult,
  onOpenGroup,
}) => {
  const { copy } = useWorkspaceConfig();
  const upcomingExams = exams.filter((e) => e.status === 'scheduled' || e.status === 'open');
  const hallUpcoming = hallExams.filter((h) => !h.workspace_exam_id && !['marked', 'expired', 'cancelled'].includes(String(h.session_status || h.status || '')));
  const mergedUpcoming = [
    ...hallUpcoming.map((h) => ({
      id: h.id,
      title: h.title,
      subtitle: `${h.course || 'Law'} · Exam Hall`,
      dateLabel: h.created_at ? new Date(h.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Open now',
      durationMinutes: h.duration_minutes || 60,
      inProgress: ['in_progress', 'selecting'].includes(String(h.session_status || h.status || '')),
      isHall: true,
    })),
    ...upcomingExams.map((ex) => ({
      id: ex.id,
      title: ex.title,
      subtitle: `${ex.selections.length || 1} source(s) · Victorious AI`,
      dateLabel: ex.scheduledStart ? new Date(ex.scheduledStart).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Open now',
      durationMinutes: ex.durationMinutes,
      inProgress: ex.status === 'in_progress',
      isHall: true,
    })),
  ];
  const inProgressCount =
    attempts.filter((a) => a.status === 'in_progress').length +
    hallExams.filter((h) => ['in_progress', 'selecting'].includes(String(h.session_status || h.status || ''))).length;
  const completedAttempts = attempts.filter((a) => a.status === 'results_ready' || a.status === 'reviewed');
  const completedHallCount = hallExams.filter((h) => ['marked', 'submitted'].includes(String(h.session_status || h.status || ''))).length;

  const byCourse = new Map<string, number[]>();
  for (const m of study.mastery) byCourse.set(m.course || m.topic, [...(byCourse.get(m.course || m.topic) ?? []), m.score]);
  const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  const subjectStats = [...byCourse].map(([name, scores]) => ({ id: name, name, pct: mean(scores) })).slice(0, 5);
  const overallPct = subjectStats.length ? mean(subjectStats.map((s) => s.pct)) : 0;
  const ringRadius = 42;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (overallPct / 100) * ringCirc;
  const baseUrl = FIRE_COUNSEL_URL || '';
  const createExamHallHref = `${baseUrl}/examiner.html?create=1&from=student`;
  const examHallHref = `${baseUrl}/examiner.html?from=student`;

  const flashcardsDue = dashboardStats?.flashcardsDue ?? study.reviewLoad.due;
  const authorDraftsCount = dashboardStats?.authorDrafts ?? 0;
  const aiMemoryCount = dashboardStats?.aiMemoryCount ?? study.memory.length;

  // "Every Week" consistency tracker — real activity read from the student's own records.
  const [period, setPeriod] = useState<ConsistencyPeriod>(readStoredPeriod);
  const [periodOpen, setPeriodOpen] = useState(false);
  const periodRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    window.localStorage.setItem(CONSISTENCY_PERIOD_KEY, period);
  }, [period]);

  useEffect(() => {
    if (!periodOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (periodRef.current && !periodRef.current.contains(event.target as Node)) setPeriodOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPeriodOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [periodOpen]);

  const activePeriod = CONSISTENCY_PERIODS.find((p) => p.id === period) ?? CONSISTENCY_PERIODS[0];
  const windowStartMs = Date.now() - activePeriod.days * 86_400_000;
  const inWindow = (value?: string | null) => {
    if (!value) return false;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) && ms >= windowStartMs;
  };
  const activeDayKeys = new Set<string>();
  const collectDay = (value?: string | null) => {
    if (!inWindow(value)) return;
    activeDayKeys.add(String(value).slice(0, 10));
  };
  attempts.forEach((a) => {
    collectDay(a.startedAt);
    collectDay(a.submittedAt);
    a.answers?.forEach((ans) => collectDay(ans.savedAt));
  });
  hallExams.forEach((h) => {
    collectDay(h.created_at);
    collectDay(h.submitted_at);
  });
  notifications.forEach((n) => collectDay(n.createdAt));
  const daysActive = activeDayKeys.size;
  const consistencyPct = Math.min(100, Math.round((daysActive / activePeriod.days) * 100));
  const examsSubmittedInWindow =
    attempts.filter((a) => inWindow(a.submittedAt)).length +
    hallExams.filter((h) => inWindow(h.submitted_at)).length;
  const tasksOpenInWindow = study.tasks.filter((t) => !t.done && (inWindow(t.dueOn) || !t.dueOn)).length;
  const cardsDueInWindow =
    activePeriod.id === 'week'
      ? flashcardsDue
      : (dashboardStats?.flashcardsTotal ?? study.reviewLoad.total);

  const quickLaunch: Array<{
    key: string;
    title: string;
    subtitle: string;
    Icon: React.ComponentType<{ className?: string }>;
    href?: string;
    onClick?: () => void;
  }> = [
    {
      key: 'ai-tutor',
      title: 'Fire Counsel Ai Tutor',
      subtitle: 'Ask Nigerian law questions',
      Icon: Sparkles,
      href: `${baseUrl}/ai.html`,
    },
    {
      key: 'flashcards',
      title: 'AI Flashcards',
      subtitle: flashcardsDue > 0 ? `${flashcardsDue} due · Generate & spaced-revise` : 'Generate & spaced-revise',
      Icon: Layers,
      onClick: () => onNavigate('flashcards'),
    },
    {
      key: 'author-studio',
      title: 'AI Legal Author Studio',
      subtitle: authorDraftsCount > 0 ? `${authorDraftsCount} drafts · 8 author personas` : '8 author personas',
      Icon: Feather,
      onClick: () => onNavigate('authors'),
    },
    {
      key: 'exam-hall',
      title: 'Create Exam in Exam Hall',
      subtitle: 'Built & marked by Victorious AI',
      Icon: FileText,
      href: createExamHallHref,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Student Dashboard Card — Fire Counsel neon black + flame orange */}
      <section className="relative rounded-[26px] border-2 border-[#FF8C1A]/45 bg-white dark:border-[#FF8C1A] dark:bg-[#07070A] p-5 sm:p-7 space-y-6 shadow-[0_10px_34px_-16px_rgba(255,140,26,0.45)] dark:shadow-[0_0_58px_-12px_rgba(255,140,26,0.55),inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-44 rounded-t-[24px] bg-[radial-gradient(120%_100%_at_50%_0%,rgba(255,140,26,0.16),transparent_70%)]"
        />

        <div className="relative space-y-5">
          <span className="inline-flex items-center gap-2 self-start rounded-full border border-[#FF8C1A]/60 bg-[#FF8C1A]/10 px-3.5 py-1.5 text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.12em] text-[#C2410C] dark:text-[#FF8C1A]">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            Fire Counsel Student Dashboard
          </span>

          <div className="space-y-2">
            <h1 className="font-display text-[28px] sm:text-4xl font-semibold leading-tight tracking-tight text-neutral-900 dark:text-white text-balance">
              {copy.overviewGreetingPrefix} <span className="text-[#FF8C1A]">{user.fullName}</span>
            </h1>
            <p className="text-sm sm:text-base text-neutral-600 dark:text-neutral-400 max-w-2xl">
              {[user.academicLevel, user.faculty, user.institution].filter(Boolean).join(' · ') || copy.overviewSubtitle}
            </p>
          </div>

          {/* Consistency tracker with period selector */}
          <div
            ref={periodRef}
            className="relative rounded-2xl border border-[#FF8C1A]/55 bg-[#FF8C1A]/[0.07] dark:bg-[#FF8C1A]/[0.06] p-3.5 sm:p-4 grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-center gap-x-2.5 sm:gap-x-3.5 gap-y-0.5 shadow-[0_0_26px_-14px_rgba(255,140,26,0.7)]"
          >
            <div className="row-span-2 self-center flex items-center justify-center w-9 h-9 shrink-0 text-[#FF8C1A]">
              <Calendar className="w-6 h-6" strokeWidth={2.2} />
            </div>
            <div className="row-span-2 self-stretch w-px bg-[#FF8C1A]/30" aria-hidden="true" />
            <div className="row-start-1 col-start-3 min-w-0 text-base sm:text-lg font-bold text-neutral-900 dark:text-white leading-tight">
              {activePeriod.heading}
            </div>
            <div className="row-start-2 col-start-3 col-span-2 min-w-0 text-[11px] sm:text-xs text-neutral-600 dark:text-neutral-400 leading-snug">
              {activePeriod.note}
            </div>
            <button
              type="button"
              onClick={() => setPeriodOpen((open) => !open)}
              id="fc-period-trigger"
              aria-expanded={periodOpen}
              aria-controls="fc-period-panel"
              aria-haspopup="true"
              className="row-start-1 col-start-4 self-center justify-self-end inline-flex items-center gap-1.5 rounded-full border border-[#FF8C1A]/70 bg-[#FF8C1A]/15 hover:bg-[#FF8C1A]/25 px-2.5 sm:px-3 py-1.5 text-[11px] font-bold text-[#C2410C] dark:text-[#FF8C1A] transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{activePeriod.label}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${periodOpen ? 'rotate-180' : ''}`} />
            </button>

            {periodOpen && (
              <div
                id="fc-period-panel"
                role="group"
                aria-labelledby="fc-period-trigger"
                className="absolute right-0 top-[calc(100%+8px)] z-20 w-[min(20rem,calc(100vw-3rem))] rounded-2xl border border-neutral-200 dark:border-[#FF8C1A]/25 bg-white dark:bg-[#0C0D12] p-4 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)]"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  <CalendarDays className="w-4 h-4 text-[#FF8C1A]" />
                  {daysActive} of {activePeriod.days} days active
                </div>
                <div className="mt-2 h-2 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full bg-[#FF8C1A]" style={{ width: `${consistencyPct}%` }} />
                </div>

                <dl className="mt-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400">
                      <Layers className="w-3.5 h-3.5 text-[#FF8C1A]" /> Flashcards in view
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-neutral-900 dark:text-white">{cardsDueInWindow}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Exams submitted
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-neutral-900 dark:text-white">{examsSubmittedInWindow}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400">
                      <ListChecks className="w-3.5 h-3.5 text-[#FF8C1A]" /> Open study tasks
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-neutral-900 dark:text-white">{tasksOpenInWindow}</dd>
                  </div>
                </dl>

                <div className="mt-3.5 grid grid-cols-3 gap-1.5">
                  {CONSISTENCY_PERIODS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        setPeriod(option.id);
                        setPeriodOpen(false);
                      }}
                      aria-pressed={option.id === period}
                      className={`rounded-xl border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                        option.id === period
                          ? 'border-[#FF8C1A] bg-[#FF8C1A]/15 text-[#C2410C] dark:text-[#FF8C1A]'
                          : 'border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/50'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setPeriodOpen(false);
                    onNavigate('coach');
                  }}
                  className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF8C1A] px-3 py-2 text-[11px] font-bold text-[#171721] transition-opacity hover:opacity-90"
                >
                  <Brain className="w-3.5 h-3.5" />
                  <span>Open Study Coach</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-col items-stretch gap-3">
            <a
              href={`${baseUrl}/ai.html`}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#FFA22B] via-[#FF8C1A] to-[#F97316] px-6 py-3.5 text-base font-bold text-[#171721] transition-shadow shadow-[0_10px_30px_-10px_rgba(255,140,26,0.8)] hover:shadow-[0_14px_38px_-10px_rgba(255,140,26,0.95)]"
            >
              <Sparkles className="w-5 h-5" />
              <span>Open Fire Counsel Ai</span>
              <ArrowUpRight className="w-5 h-5" />
            </a>
            <a
              href={`${baseUrl}/index.html`}
              className="self-start inline-flex items-center gap-2 rounded-2xl border border-neutral-200 dark:border-white/10 bg-neutral-100 dark:bg-[#14151A] hover:border-[#FF8C1A]/60 px-5 py-3 text-sm font-bold text-neutral-900 dark:text-white transition-colors"
            >
              <Home className="w-4 h-4 text-[#FF8C1A]" />
              <span>Fire Counsel Home</span>
            </a>
          </div>

          {/* Quick launch list */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {quickLaunch.map((item) => {
              const Icon = item.Icon;
              const inner = (
                <>
                  <div className="flex w-11 h-11 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm sm:text-[15px] font-bold text-neutral-900 dark:text-white leading-snug">
                      {item.title}
                    </div>
                    <div className="text-xs sm:text-[13px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                      {item.subtitle}
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-neutral-400 dark:text-neutral-500 group-hover:text-[#FF8C1A] shrink-0" />
                </>
              );
              const tileClass =
                'group flex items-center gap-3.5 rounded-2xl border border-neutral-200 dark:border-white/[0.09] bg-neutral-50 dark:bg-white/[0.035] hover:border-[#FF8C1A]/70 dark:hover:border-[#FF8C1A]/70 px-4 py-3.5 text-left transition-colors';

              return item.href ? (
                <a key={item.key} href={item.href} className={tileClass}>
                  {inner}
                </a>
              ) : (
                <button key={item.key} type="button" onClick={item.onClick} className={tileClass}>
                  {inner}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-neutral-200 dark:border-[#FF8C1A]/15 pt-3.5">
            <span className="inline-flex items-center gap-2 text-[10px] sm:text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
              </span>
              Victorious AI Active · Neon Memory On
            </span>
            {user.studentNumber && registrationCompleted && (
              <span className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono-tabular text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                <UserCheck className="w-3.5 h-3.5 text-[#FF8C1A]" />
                {user.studentNumber}
              </span>
            )}
          </div>
        </div>
      </section>

      {!registrationCompleted && (
        <section className="rounded-2xl border border-[#FF8C1A]/50 bg-gradient-to-r from-[#FF8C1A]/15 via-[#FF8C1A]/10 to-transparent p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#FF8C1A]/20 text-[#FF8C1A] flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-white">
                Complete Your Fire Counsel Student Profile
              </h2>
              <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 mt-0.5">
                Add your institution, level, and learning preferences to issue your Fire Counsel Student ID and unlock full Library &amp; AI memory personalisation.
              </p>
            </div>
          </div>
          <a
            href={`${baseUrl}/complete-profile.html?next=student-workspace`}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-bold text-[#171721] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Complete Profile</span>
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </section>
      )}

      {/* Unified Fire Counsel Hub — 8 Cards */}
      <section aria-label="Fire Counsel Platform Hub" className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Study Coach & Memory', desc: `${aiMemoryCount} facts saved in Neon`, icon: Brain, action: () => onNavigate('coach') },
          { label: 'Law Library', desc: 'Cases, statutes & uploads', icon: BookOpen, action: () => onNavigate('library') },
          { label: 'Official Publications', desc: 'Legal articles & notes', icon: Scale, action: () => { window.location.href = `${baseUrl}/publications`; } },
          { label: 'Built-in Exam Hall', desc: 'Create & sit exams with Victorious AI', icon: FileText, action: () => { window.location.href = `${baseUrl}/examiner.html?create=1&from=student`; } },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className="flex items-start gap-3 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] hover:border-[#FF8C1A]/60 p-4 text-left transition-colors"
            >
              <div className="w-9 h-9 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-white truncate">{item.label}</div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">{item.desc}</div>
              </div>
            </button>
          );
        })}
      </section>

      {/* Fire Counsel Social — Direct Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-[#FF8C1A]/40 bg-[#0B0B0D] text-white">
        <img
          src="./src/assets/images/fire-counsel-justice-bg.png"
          alt=""
          aria-hidden
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-[78%_center] opacity-90 pointer-events-none"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/92 via-black/72 to-black/15 pointer-events-none" aria-hidden />
        <div className="relative p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
          <FireCounselLogo className="w-14 h-14 shrink-0 drop-shadow-[0_2px_10px_rgba(255,140,26,0.45)]" />
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#FF8C1A]">Fire Counsel Social</p>
            <h2 className="font-display text-xl sm:text-2xl font-semibold mt-1">
              Your real student community — clean, verified, in Fire Counsel orange
            </h2>
            <p className="text-sm text-white/75 mt-1 leading-relaxed max-w-xl">
              Share legal insights, write with Victorious AI, join real Study Circles, and message fellow law students with your Fire Counsel account.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={`${baseUrl}/social.html`}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-5 py-3 text-sm font-bold text-[#171721] transition-colors"
            >
              <Flame className="w-4 h-4" />
              <span>Open Fire Counsel Social</span>
              <ArrowUpRight className="w-4 h-4" />
            </a>
            <button
              type="button"
              onClick={() => onNavigate('social')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/25 hover:bg-white/10 px-4 py-3 text-xs font-semibold text-white transition-colors"
            >
              <span>Inside Workspace</span>
            </button>
          </div>
        </div>
      </section>

      {/* Official Announcements (real admin posts only, if any) */}
      {dashboardStats?.announcements && dashboardStats.announcements.length > 0 && (
        <section className="rounded-2xl border border-[#FF8C1A]/35 bg-[#FF8C1A]/[0.06] p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#FF8C1A]" />
              Official Fire Counsel Announcements
            </h2>
            <a href={`${baseUrl}/social.html`} className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">
              View in Social →
            </a>
          </div>
          <div className="space-y-2">
            {dashboardStats.announcements.slice(0, 2).map((a) => (
              <div key={a.id} className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-3.5">
                <div className="text-sm font-semibold text-neutral-900 dark:text-white">{a.title}</div>
                <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-1 line-clamp-2">{a.body}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Column (8 cols) */}
        <div className="xl:col-span-8 space-y-6">
          {/* Examination Centre Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="flex items-center gap-2.5">
                <Scale className="w-5 h-5 text-[#FF8C1A]" />
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  {copy.examCentreHeading}
                </h2>
              </div>
              <div className="flex items-center gap-3 min-w-0">
                <a
                  href={createExamHallHref}
                  className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline whitespace-nowrap"
                >
                  + Create in Exam Hall
                </a>
                <button
                  type="button"
                  onClick={() => onNavigate('exams')}
                  className="text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#FF8C1A] dark:hover:text-[#FF8C1A] flex items-center gap-1 whitespace-nowrap"
                >
                  <span>View All</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] glass-tile-inner p-3.5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">
                    {mergedUpcoming.length}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Upcoming</div>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] glass-tile-inner p-3.5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
                  <Play className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">
                    {inProgressCount}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">In Progress</div>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#191B21] glass-tile-inner p-3.5 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">
                    {completedAttempts.length + completedHallCount}
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Completed</div>
                </div>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-3">
                Upcoming Examinations · Built-in Exam Hall
              </h3>
              {mergedUpcoming.length === 0 ? (
                <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 p-5 text-center">
                  <p className="text-sm text-neutral-600 dark:text-neutral-400 mb-3">
                    No scheduled examinations yet. Create a Nigerian law examination right inside the built-in Examination Hall — Victorious AI builds and marks the entire paper.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <a
                      href={createExamHallHref}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]"
                    >
                      <span>Create Exam in Exam Hall</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                    <a
                      href={examHallHref}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 px-3.5 py-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                    >
                      <span>Open Exam Hall</span>
                    </a>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-white/[0.06] rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-[#181920]">
                  {mergedUpcoming.slice(0, 4).map((ex) => (
                    <div
                      key={ex.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-white dark:bg-white/[0.05] border border-neutral-200 dark:border-white/10 flex items-center justify-center shrink-0 mt-0.5">
                          <Scale className="w-4 h-4 text-neutral-500 dark:text-neutral-300" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-neutral-900 dark:text-white truncate">
                            {ex.title}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{ex.subtitle}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{ex.dateLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{ex.durationMinutes} mins</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onStartOrResumeExam(ex.id)}
                        className="self-start sm:self-center inline-flex items-center gap-1.5 rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>{ex.inProgress ? 'Resume in Exam Hall' : 'Open in Exam Hall'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {(study.reviewLoad.due > 0 || study.recommendations.length > 0) && (
            <button
              type="button"
              onClick={() => onNavigate('coach')}
              className="w-full text-left rounded-2xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 px-5 py-4 flex items-center justify-between gap-3"
            >
              <span className="text-sm text-neutral-900 dark:text-white">
                <strong>Next for you: </strong>
                {study.recommendations[0]?.title ?? `${study.reviewLoad.due} flashcards are due for review`}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0 text-[#FF8C1A]" />
            </button>
          )}

          {/* Learning Progress Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-5">
              <div className="flex items-center gap-2.5">
                <BarChart3 className="w-5 h-5 text-[#FF8C1A]" />
                <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  {copy.learningProgressHeading}
                </h2>
              </div>
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {copy.learningProgressSubtext}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
              <div className="md:col-span-3 flex flex-col items-center justify-center">
                <div className="relative w-28 h-28 flex items-center justify-center">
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
                      stroke="#FF8C1A"
                      strokeWidth="9"
                      strokeLinecap="round"
                      fill="none"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white">
                      {subjectStats.length ? `${overallPct}%` : '–'}
                    </span>
                  </div>
                </div>
                <span className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Overall Mastery</span>
              </div>

              <div className="md:col-span-6 space-y-3.5">
                {subjectStats.length === 0 && (
                  <p className="text-sm text-neutral-600 dark:text-neutral-400">
                    Your subject mastery builds automatically in Neon after your first marked exam or flashcard review.
                  </p>
                )}
                {subjectStats.map((subj, idx) => (
                  <div key={subj.id}>
                    <div className="flex items-center justify-between text-xs font-medium mb-1.5">
                      <span className="text-neutral-800 dark:text-neutral-200">{subj.name}</span>
                      <span className="font-mono-tabular text-neutral-600 dark:text-neutral-300">{subj.pct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${idx === 0 ? 'bg-[#FF8C1A]' : 'bg-neutral-500 dark:bg-neutral-400'}`}
                        style={{ width: `${subj.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="md:col-span-3 flex flex-col items-center text-center md:border-l border-neutral-200 dark:border-white/[0.08] md:pl-5">
                <div className="w-10 h-10 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center mb-2">
                  <Trophy className="w-5 h-5" />
                </div>
                <div className="text-sm font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">{copy.motivationHeading}</div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 mb-3">
                  {copy.motivationBody}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('coach')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 hover:border-[#FF8C1A]/50 px-3.5 py-2 text-xs font-medium text-neutral-800 dark:text-neutral-200 whitespace-nowrap"
                >
                  <span>Open Study Coach</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Column (4 cols) */}
        <div className="xl:col-span-4 space-y-6">
          {/* Unified Fire Counsel Profile Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#FF8C1A]" />
                <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  Unified Fire Counsel Profile
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-xs font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline"
              >
                Edit
              </button>
            </div>
            <div className="space-y-1.5 text-xs text-neutral-600 dark:text-neutral-300">
              <div className="font-semibold text-sm text-neutral-900 dark:text-white">{user.fullName}</div>
              <div className="font-mono-tabular text-neutral-500 dark:text-neutral-400">{user.email}</div>
              <div>{[user.academicLevel, user.institution].filter(Boolean).join(' · ') || 'Complete your Fire Counsel student profile'}</div>
              {user.studentNumber && (
                <div className="font-mono-tabular text-[#FF8C1A] dark:text-[#FF8C1A]">ID: {user.studentNumber}</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <a
                href={`${baseUrl}/complete-profile.html`}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 hover:border-[#FF8C1A]/60 px-3 py-2 text-xs font-semibold text-neutral-800 dark:text-neutral-100"
              >
                <span>Student Profile</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => onNavigate('coach')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3 py-2 text-xs font-semibold text-[#171721]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Memory ({aiMemoryCount})</span>
              </button>
            </div>
          </section>

          {/* Reading Groups Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FF8C1A]" />
                <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  {copy.readingGroupsHeading}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('groups')}
                className="text-xs font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline flex items-center gap-1 whitespace-nowrap"
              >
                <span>View All</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#181920] glass-tile-inner overflow-hidden flex items-stretch">
              <img
                src="./src/assets/images/reading_group_books_1797122510453.jpg"
                alt="Law reports stack"
                referrerPolicy="no-referrer"
                className="w-24 sm:w-28 object-cover shrink-0"
              />
              <div className="p-3.5 flex flex-col justify-between min-w-0">
                <div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-white">
                    {groups.length > 0 ? groups[0].name : 'Join a Reading Group'}
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-2">
                    Discuss authorities, share verified notes, and revise together.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => (groups[0] ? onOpenGroup(groups[0].id) : onNavigate('groups'))}
                  className="mt-3 self-start inline-flex items-center gap-1.5 rounded-lg border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <span>{groups[0] ? 'Open Group' : 'Find Groups'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
          </section>

          {/* Recent Activity */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Zap className="w-4 h-4 text-[#FF8C1A]" />
                <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  {copy.recentActivityHeading}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                className="text-xs font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline flex items-center gap-1 whitespace-nowrap"
              >
                <span>View All</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>

            <div className="space-y-3">
              {completedAttempts.slice(0, 1).map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => onViewAttemptResult(att.id)}
                  className="w-full text-left flex items-start gap-3 rounded-xl p-2 hover:bg-neutral-50 dark:hover:bg-white/[0.03] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0 mt-0.5">
                    <CheckCircle2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate">
                      Completed: {att.examTitle}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 font-mono-tabular">
                      Score: {att.percentage ?? 0}% · View marking breakdown
                    </div>
                  </div>
                </button>
              ))}

              {notifications.slice(0, 3).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => onNavigate('notifications')}
                  className="w-full text-left flex items-start gap-3 rounded-xl p-2 hover:bg-neutral-50 dark:hover:bg-white/[0.03] transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-neutral-900 dark:text-white line-clamp-1">
                      {n.title}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 line-clamp-1">
                      {n.body}
                    </div>
                  </div>
                </button>
              ))}

              {completedAttempts.length === 0 && notifications.length === 0 && (
                <p className="text-xs text-neutral-500 dark:text-neutral-400 py-2">
                  Your graded exams, flashcard milestones, and announcements will appear here.
                </p>
              )}
            </div>
          </section>

          {/* Stay Updated Card */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  {copy.stayUpdatedHeading}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  {copy.stayUpdatedBody}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721] transition-colors"
            >
              <Bell className="w-4 h-4" />
              <span>{copy.stayUpdatedButton}</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};
