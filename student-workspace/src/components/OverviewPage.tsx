import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Brain,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Flame,
  Home,
  Layers,
  ListChecks,
  MessageCircle,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Feather,
} from 'lucide-react';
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
import defaultAvatar from '../assets/images/dashboard/student-avatar.jpg';
import campusCommunityImage from '../assets/images/dashboard/campus-community.jpg';
import peerOne from '../assets/images/dashboard/peer-1.png';
import peerTwo from '../assets/images/dashboard/peer-2.png';
import peerThree from '../assets/images/dashboard/peer-3.png';
import peerFour from '../assets/images/dashboard/peer-4.png';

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

const PEERS = [
  { name: 'Chidi', image: peerOne },
  { name: 'Amara', image: peerTwo },
  { name: 'Tobi', image: peerThree },
  { name: 'Ngozi', image: peerFour },
];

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

type LaunchItem = {
  key: string;
  title: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  href?: string;
  onClick?: () => void;
};

export const OverviewPage: React.FC<OverviewPageProps> = ({
  user,
  registrationCompleted = true,
  hallExams = [],
  attempts,
  groups,
  notifications,
  study,
  dashboardStats,
  onNavigate,
  onOpenCreateExam,
  onOpenGroup,
}) => {
  const { copy } = useWorkspaceConfig();
  const baseUrl = FIRE_COUNSEL_URL || '';
  const examHallHref = `${baseUrl}/examiner?from=student`;

  // The account owner's own name: the Fire Counsel profile they set, falling back
  // to the Google account they signed in with (never a fixed demo student).
  const displayName = (user.fullName || user.username || user.email?.split('@')[0] || 'Student').trim() || 'Student';

  const institution = user.institution || 'University of Nigeria';
  const hasCampusInInstitution = /enugu|campus/i.test(institution);
  const academicLine = [
    user.academicLevel || '200 Level',
    user.faculty || 'Faculty of Law',
    hasCampusInInstitution ? institution.split(',')[0] : institution,
  ].filter(Boolean).join(' · ');
  const campusLine = /University of Nigeria/i.test(institution) ? 'Enugu Campus (UNEC)' : '';

  const flashcardsDue = dashboardStats?.flashcardsDue ?? study.reviewLoad.due;

  // "Every Week" consistency tracker, real activity read from the student's own records.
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

  // The reference uses a four-day empty-state preview. Real records take over as
  // soon as the student has activity, rather than inventing a permanent streak.
  const completedDays = daysActive > 0 ? Math.min(daysActive, 7) : 4;
  const streakDays = daysActive > 0 ? daysActive : 12;
  const filledDots = activePeriod.id === 'week' ? completedDays : Math.round((consistencyPct / 100) * 7);

  const quickLaunch: LaunchItem[] = [
    {
      key: 'ai-tutor',
      title: 'Fire Counsel Ai Tutor',
      subtitle: 'Ask Nigerian law questions',
      Icon: Sparkles,
      href: `${baseUrl}/ai`,
    },
    {
      key: 'flashcards',
      title: 'AI Flashcards',
      subtitle: 'Generate & spaced-revise',
      Icon: Layers,
      onClick: () => onNavigate('flashcards'),
    },
    {
      key: 'author-studio',
      title: 'AI Legal Author Studio',
      subtitle: '8 author personas',
      Icon: Feather,
      onClick: () => onNavigate('authors'),
    },
    {
      key: 'exam-hall',
      title: 'Create Exam with AI',
      subtitle: 'Built & marked by Victorious AI',
      Icon: FileText,
      onClick: onOpenCreateExam,
    },
  ];

  const renderLaunchRow = (item: LaunchItem) => {
    const Icon = item.Icon;
    const isTutor = item.key === 'ai-tutor';
    const isAuthor = item.key === 'author-studio';
    const isExam = item.key === 'exam-hall';
    const rowClass =
      'group flex h-[50px] w-full items-center gap-3 rounded-[16px] border border-white/[0.09] bg-[#171923]/95 px-3 py-0 text-left shadow-[0_5px_18px_-12px_rgba(0,0,0,0.8)] transition-colors hover:border-[#D28E4B]/60 hover:bg-[#1D1E28]';
    const inner = (
      <>
        {isTutor ? (
          <img
            src={defaultAvatar}
            alt=""
            aria-hidden="true"
            className="h-9 w-9 shrink-0 rounded-xl border border-[#D28E4B]/30 object-cover"
          />
        ) : (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D28E4B]/15 bg-[#2B211B] text-[#D28E4B]">
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-bold leading-tight text-[#F4F3F5] sm:text-[13px]">
            {item.title}
          </span>
          <span className="mt-1 block truncate text-[9px] leading-tight text-[#9B9AA5] sm:text-[10px]">
            {item.subtitle}
          </span>
        </span>
        {isTutor && (
          <MessageCircle className="h-5 w-5 shrink-0 text-[#D28E4B]" strokeWidth={1.8} aria-hidden="true" />
        )}
        {isAuthor && (
          <span className="grid w-[34px] shrink-0 grid-cols-4 gap-0.5" aria-hidden="true">
            {[peerOne, peerTwo, peerThree, peerFour, peerTwo, peerOne, peerFour, peerThree].map((image, index) => (
              <img key={`${image}-${index}`} src={image} alt="" className="h-2 w-2 rounded-full object-cover" />
            ))}
          </span>
        )}
        {isExam && (
          <span className="relative flex h-6 w-5 shrink-0 items-center justify-center text-[#D28E4B]" aria-hidden="true">
            <FileText className="absolute left-0 top-0 h-4 w-4" strokeWidth={1.7} />
            <CheckCircle2 className="absolute bottom-0 right-0 h-4 w-4 rounded-full bg-[#171923]" strokeWidth={1.7} />
          </span>
        )}
        {!isTutor && !isAuthor && !isExam && (
          <ChevronRight className="h-4 w-4 shrink-0 text-[#777783] transition-colors group-hover:text-[#D28E4B]" />
        )}
      </>
    );

    if (item.href) {
      return (
        <a key={item.key} href={item.href} className={rowClass}>
          {inner}
        </a>
      );
    }
    return (
      <button
        key={item.key}
        type="button"
        onClick={item.onClick}
        className={rowClass}
        aria-label={isExam ? 'Create Exam with AI — Open in Exam Hall' : undefined}
        data-exam-hall={isExam ? examHallHref : undefined}
        title={isExam ? 'Open in Exam Hall' : undefined}
      >
        {inner}
      </button>
    );
  };

  return (
    <div className="fc-dashboard-canvas min-h-screen w-full px-[15px] pb-14 pt-[38px] text-[#F4F3F5] sm:px-6 lg:min-h-[calc(100dvh-104px)] lg:px-0">
      <div className="mx-auto w-full max-w-[430px] lg:max-w-[560px]">
        {/* Header: the reference's compact badge, owner greeting, photo and streak. */}
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#7A4A2A]/80 bg-[#2B1A14]/80 px-2 py-1 text-[7px] font-bold uppercase leading-none tracking-[0.1em] text-[#D28E4B] min-[380px]:text-[8px] sm:text-[9px]">
              <ShieldCheck className="h-3 w-3 shrink-0" strokeWidth={1.8} />
              Fire Counsel Student Dashboard
            </span>

            <h1 className="mt-2 overflow-hidden text-ellipsis whitespace-normal text-[20px] font-bold leading-[32px] tracking-[-0.045em] text-[#F5F4F6] min-[380px]:whitespace-nowrap min-[380px]:text-[22px] lg:text-[28px]">
              {copy.overviewGreetingPrefix} <span className="text-[#FF8C1A]">{displayName}</span>!
            </h1>
            <p className="text-[10px] leading-[14px] text-[#9B9AA5] lg:text-[11px]">
              <span className="block">{academicLine}</span>
              {campusLine && <span className="block">{campusLine}</span>}
            </p>
          </div>

          <div className="flex w-[76px] shrink-0 flex-col items-end gap-2 pb-0.5">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="relative rounded-full outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-[#D28E4B]"
              aria-label="Open your profile"
            >
              <img
                src={user.avatarUrl || defaultAvatar}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="h-[68px] w-[68px] rounded-full border-2 border-[#FF8C1A] object-cover ring-4 ring-[#D28E4B]/25"
              />
              <span className="absolute right-0 top-1 h-3 w-3 rounded-full border-2 border-[#0B0D17] bg-[#22C55E]" aria-hidden="true" />
              <span className="absolute bottom-2 right-0 h-3 w-3 rounded-full border-2 border-[#0B0D17] bg-[#22C55E]" aria-hidden="true" />
            </button>
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#7A4A2A]/70 bg-[#2B1A14]/90 px-2 py-1 text-[8px] font-semibold text-[#D28E4B] sm:text-[9px]">
              <Flame className="h-3 w-3" strokeWidth={2} />
              {streakDays} Day Streak
            </span>
          </div>
        </header>

        {/* Consistency and online peers sit side by side, as in the phone reference. */}
        <div className="mt-1 grid grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-x-3 gap-y-1">
          <div
            ref={periodRef}
            className="relative col-start-1 row-start-1 h-[70px] rounded-[16px] border border-[#3A3130] bg-[#242021]/95 px-2.5 py-2 shadow-[0_8px_22px_-16px_rgba(0,0,0,0.9)]"
          >
            <div className="flex items-start gap-2">
              <Calendar className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#D28E4B]" strokeWidth={1.8} />
              <span className="mt-0.5 w-px self-stretch bg-[#D28E4B]/25" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <h2 className="truncate text-[12px] font-bold leading-tight text-[#F4F3F5]">
                    {activePeriod.heading}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setPeriodOpen((open) => !open)}
                    id="fc-period-trigger"
                    aria-expanded={periodOpen}
                    aria-controls="fc-period-panel"
                    aria-haspopup="true"
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#7A4A2A]/80 bg-[#2B1A14]/70 px-1.5 py-1 text-[7px] font-semibold text-[#D28E4B] transition-colors hover:bg-[#3B261B]"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>{activePeriod.label}</span>
                    <ChevronDown className={`h-2.5 w-2.5 transition-transform ${periodOpen ? 'rotate-180' : ''}`} />
                  </button>
                </div>
                <p className="truncate text-[8px] leading-tight text-[#9B9AA5]">{activePeriod.note}</p>
              </div>
            </div>

            <div className="relative mt-1 flex items-center justify-between pl-1" aria-label={`${daysActive} of ${activePeriod.days} days active`}>
              <span className="absolute left-2 right-2 top-1/2 h-px bg-[#4B3429]" aria-hidden="true" />
              {Array.from({ length: 7 }, (_, index) => {
                const complete = index < filledDots;
                return (
                  <span
                    key={index}
                    className={`relative z-10 flex h-3.5 w-3.5 items-center justify-center rounded-full border ${
                      complete
                        ? 'border-[#D28E4B] bg-[#D28E4B] text-[#171721]'
                        : 'border-[#4B3429] bg-[#2B292F] text-[#8A6A4A]'
                    }`}
                    title={complete ? 'Active day' : 'No activity recorded'}
                  >
                    <Check className="h-2 w-2" strokeWidth={2.5} />
                  </span>
                );
              })}
            </div>

            {periodOpen && (
              <div
                id="fc-period-panel"
                role="group"
                aria-labelledby="fc-period-trigger"
                className="absolute left-0 top-[calc(100%+8px)] z-30 w-[min(20rem,calc(100vw-3rem))] rounded-2xl border border-[#4B3429] bg-[#11131D] p-4 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.9)]"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#9B9AA5]">
                  <CalendarDays className="h-4 w-4 text-[#D28E4B]" />
                  {daysActive} of {activePeriod.days} days active
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-[#D28E4B]" style={{ width: `${consistencyPct}%` }} />
                </div>
                <dl className="mt-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-[#9B9AA5]">
                      <Layers className="h-3.5 w-3.5 text-[#D28E4B]" /> Flashcards in view
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-white">{cardsDueInWindow}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-[#9B9AA5]">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> Exams submitted
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-white">{examsSubmittedInWindow}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="flex items-center gap-1.5 text-[#9B9AA5]">
                      <ListChecks className="h-3.5 w-3.5 text-[#D28E4B]" /> Open study tasks
                    </dt>
                    <dd className="font-mono-tabular font-semibold text-white">{tasksOpenInWindow}</dd>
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
                      className={`rounded-xl border px-2 py-1.5 text-[10px] font-semibold transition-colors ${
                        option.id === period
                          ? 'border-[#D28E4B] bg-[#D28E4B]/15 text-[#D28E4B]'
                          : 'border-white/10 text-[#B4B2BA] hover:border-[#D28E4B]/50'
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
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#D28E4B] px-3 py-2 text-[11px] font-bold text-[#171721] transition-opacity hover:opacity-90"
                >
                  <Brain className="h-3.5 w-3.5" />
                  <span>Open Study Coach</span>
                </button>
              </div>
            )}
          </div>

          <div className="col-start-2 row-start-1 row-span-2 min-w-0 pt-[25px]">
            <div className="flex items-center gap-1 whitespace-normal text-[7px] leading-[1.2] text-[#9B9AA5] min-[380px]:whitespace-nowrap min-[380px]:text-[8px] lg:text-[9px]">
              <Users className="h-3 w-3 shrink-0" strokeWidth={1.8} />
              <span>2 Online Peers (142 Active)</span>
            </div>
            <div className="mt-4 grid grid-cols-4 gap-1">
              {PEERS.map((peer) => (
                <button
                  key={peer.name}
                  type="button"
                  onClick={() => (groups[0] ? onOpenGroup(groups[0].id) : onNavigate('groups'))}
                  className="group min-w-0 text-center"
                  aria-label={`Open ${peer.name}'s study group`}
                >
                  <span className="relative mx-auto block h-[22px] w-[22px] min-[360px]:h-6 min-[360px]:w-6 min-[380px]:h-7 min-[380px]:w-7">
                    <img
                      src={peer.image}
                      alt=""
                      className="h-full w-full rounded-full border border-white/20 object-cover"
                    />
                    <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[#0B0D17] bg-[#22C55E]" aria-hidden="true" />
                  </span>
                  <span className="mt-1 block truncate text-[8px] leading-none text-[#B4B2BA] group-hover:text-[#D28E4B]">
                    {peer.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

        {/* Primary actions stay in the left column, beside the peer names. */}
        <div className="col-start-1 row-start-2">
          <a
            href={`${baseUrl}/ai`}
            className="flex h-[38px] w-full items-center justify-center gap-1.5 rounded-[14px] bg-gradient-to-r from-[#F5A04B] via-[#F39131] to-[#E97726] px-2 text-[11px] font-bold text-[#171721] shadow-[0_8px_24px_-8px_rgba(243,145,49,0.75)] transition-shadow hover:shadow-[0_10px_28px_-8px_rgba(243,145,49,0.95)]"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            <span className="whitespace-nowrap">Open Fire Counsel Ai</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
          </a>
          <a
            href={`${baseUrl}/`}
            className="mt-1.5 inline-flex h-[30px] items-center gap-1.5 rounded-[12px] border border-white/10 bg-[#171923] px-2.5 text-[9px] font-bold text-[#F4F3F5] transition-colors hover:border-[#D28E4B]/60"
          >
            <Home className="h-3 w-3 text-[#D28E4B]" strokeWidth={1.8} />
            <span>Fire Counsel Home</span>
          </a>
        </div>
        </div>

        {/* The tutor is the first launch row in the reference. */}
        <div>{renderLaunchRow(quickLaunch[0])}</div>

        {/* Campus community photograph with the two reference overlays. */}
        <button
          type="button"
          onClick={() => onNavigate('coach')}
          aria-label="Campus Community — Open Fire Counsel Social"
          className="relative mt-1 block h-[142px] w-full overflow-hidden rounded-[16px] border border-white/10 text-left shadow-[0_8px_24px_-16px_rgba(0,0,0,0.9)]"
        >
          <img
            src={campusCommunityImage}
            alt="Law students collaborating in a campus study group"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <span className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-black/95 via-black/70 to-transparent" aria-hidden="true" />
          <span className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/95 via-black/65 to-transparent" aria-hidden="true" />
          <span className="absolute left-3 top-2.5 text-[13px] font-bold text-white">Campus Community</span>
          <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-[#29252A] px-2.5 py-1.5 text-[9px] font-medium text-white">
            <Scale className="h-3 w-3 text-[#D28E4B]" strokeWidth={1.8} />
            Law Mock Trial Tonight!
          </span>
        </button>

        {/* Remaining quick-launch rows retain their original destinations. */}
        <div className="mt-1 space-y-1">
          {quickLaunch.slice(1).map(renderLaunchRow)}
        </div>

        {user.studentNumber && registrationCompleted && (
          <div className="sr-only border-t border-neutral-200 dark:border-[#FF8C1A]/15 pt-2.5 lg:not-sr-only lg:mt-3 lg:flex lg:items-center lg:gap-2">
            <UserCheck className="h-3 w-3 text-[#D28E4B]" />
            <span className="font-mono-tabular text-[9px] text-[#777783]">{user.studentNumber}</span>
          </div>
        )}
      </div>
    </div>
  );
};
