import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, AlertCircle } from 'lucide-react';
import { ApiError, apiFetch, getStudentDashboardNextUrl, loadCurrentStudentProfile, redirectToCompleteRegistration, redirectToMainFireCounselSignIn, signOutOfFireCounsel } from './lib/api.ts';
import { subscribeToFireCounselAuth } from './lib/firebase.ts';
import { FIRE_COUNSEL_URL } from './lib/fireCounselSite.ts';
import { openExamHallHome, openExamInBuiltInHall } from './lib/examHall.ts';
import { WorkspaceConfigProvider } from './lib/workspaceConfig.tsx';
import type {
  DirectSharedMaterial,
  ExamAttempt,
  ExamHallRecord,
  ExamRecord,
  KnowledgeSource,
  NotificationPreferences,
  NotificationRecord,
  PublicWorkspaceConfig,
  ReadingGroup,
  StudyOverview,
  SubjectRecord,
  SystemHealthStatus,
  UserProfile,
  WorkspaceTab,
} from './shared/types.ts';
import { OverviewPage, type UnifiedDashboardStats } from './components/OverviewPage.tsx';
import FlashcardsApp from './flashcards/App.tsx';
import { ErrorBoundary as FlashcardsErrorBoundary } from './flashcards/components/ErrorBoundary.tsx';
import { AuthorStudioPage } from './components/AuthorStudioPage.tsx';
import { WorkspaceShell } from './components/WorkspaceShell.tsx';
import { LibraryPage } from './components/LibraryPage.tsx';
import { ExamCentrePage } from './components/ExamCentrePage.tsx';
import { ExamPlayerPage } from './components/ExamPlayerPage.tsx';
import { ResultsMarkingPage } from './components/ResultsMarkingPage.tsx';
import { SchedulePage } from './components/SchedulePage.tsx';
import { ReadingGroupsPage } from './components/ReadingGroupsPage.tsx';
import { SharedWithMePage } from './components/SharedWithMePage.tsx';
import { NotificationsPage } from './components/NotificationsPage.tsx';
import { StudyCoachPage } from './components/StudyCoachPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { SocialPage } from './components/social/SocialPage.tsx';
import { SocialErrorBoundary } from './components/social/SocialErrorBoundary.tsx';

const VALID_TABS = new Set<WorkspaceTab>([
  'overview',
  'flashcards',
  'authors',
  'social',
  'library',
  'exams',
  'schedule',
  'results',
  'coach',
  'groups',
  'shared',
  'notifications',
  'settings',
]);

function isAdminStudioRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '');
  return path.endsWith('/admin-studio') || path.endsWith('/admin');
}

function initialTabFromUrl(): WorkspaceTab {
  if (typeof window === 'undefined') return 'overview';
  const q = new URLSearchParams(window.location.search);
  const raw = (q.get('tab') || q.get('view') || '').trim() as WorkspaceTab;
  if (VALID_TABS.has(raw)) return raw;
  return 'overview';
}

export function App() {
  const [booting, setBooting] = useState(true);
  const [redirectingToSignIn, setRedirectingToSignIn] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [registrationCompleted, setRegistrationCompleted] = useState(true);
  const [config, setConfig] = useState<PublicWorkspaceConfig | null>(null);
  const [health, setHealth] = useState<SystemHealthStatus | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>(initialTabFromUrl);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = window.localStorage.getItem('fc-student-theme');
    if (saved) return saved === 'dark';
    return true; // Fire Counsel signature black + flame orange default
  });
  const [searchQuery, setSearchQuery] = useState('');

  // Workspace datasets (loaded from Fire Counsel's single Express + Neon backend)
  const [subjects, setSubjects] = useState<SubjectRecord[]>([]);
  const [sources, setSources] = useState<KnowledgeSource[]>([]);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const [hallExams, setHallExams] = useState<ExamHallRecord[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [groups, setGroups] = useState<ReadingGroup[]>([]);
  const [students, setStudents] = useState<UserProfile[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [sharedMaterials, setSharedMaterials] = useState<{ incoming: DirectSharedMaterial[]; outgoing: DirectSharedMaterial[] }>({
    incoming: [],
    outgoing: [],
  });
  const [study, setStudy] = useState<StudyOverview>({
    memoryKeys: [],
    memory: [],
    mastery: [],
    misconceptions: [],
    reviews: [],
    reviewLoad: { total: 0, due: 0, next7Days: 0 },
    recommendations: [],
    tasks: [],
    fireCounselResults: [],
    allowance: { premium: true, paused: false, features: [] },
  });
  const [dashboardStats, setDashboardStats] = useState<UnifiedDashboardStats | null>(null);

  // Cross-tab navigation state
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [examWizardOpen, setExamWizardOpen] = useState(false);
  const [preselectedSourceForExam, setPreselectedSourceForExam] = useState<KnowledgeSource | null>(null);
  const [openingExamId, setOpeningExamId] = useState<string | null>(null);
  const [hallLaunchError, setHallLaunchError] = useState<string | null>(null);
  const [focusedGroupId, setFocusedGroupId] = useState<string | null>(null);
  const [librarySearchFilter, setLibrarySearchFilter] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    window.localStorage.setItem('fc-student-theme', darkMode ? 'dark' : 'light');
  }, [darkMode]);

  const handleSelectTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'overview') url.searchParams.delete('tab');
      else url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', url.toString());
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openCreateExamWithSource = useCallback((source: KnowledgeSource | null = null) => {
    if (!source) {
      openExamHallHome();
      return;
    }
    setPreselectedSourceForExam(source);
    setExamWizardOpen(true);
    handleSelectTab('exams');
  }, [handleSelectTab]);

  const handleOpenExamInBuiltInHall = useCallback(async (examId: string) => {
    setHallLaunchError(null);
    setOpeningExamId(examId);
    try {
      await openExamInBuiltInHall(examId, hallExams);
    } catch (err) {
      setHallLaunchError(err instanceof Error ? err.message : 'Could not open this examination in the built-in Exam Hall.');
      setOpeningExamId(null);
    }
  }, [hallExams]);

  // Redirect legacy /student-workspace/admin-studio straight to Fire Counsel's unified Admin Studio.
  useEffect(() => {
    if (isAdminStudioRoute()) {
      window.location.replace(`${FIRE_COUNSEL_URL || ''}/admin`);
    }
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    const [
      cfgRes,
      healthRes,
      subjRes,
      srcRes,
      exRes,
      hallExRes,
      attRes,
      grpRes,
      stuRes,
      notifRes,
      prefRes,
      sharedRes,
      studyRes,
      dashRes,
    ] = await Promise.allSettled([
      apiFetch<PublicWorkspaceConfig>('/api/workspace-config'),
      apiFetch<SystemHealthStatus>('/api/health'),
      apiFetch<{ subjects: SubjectRecord[] }>('/api/subjects'),
      apiFetch<{ sources: KnowledgeSource[] }>('/api/student-workspace/exam-sources'),
      apiFetch<{ exams: ExamRecord[] }>('/api/exams'),
      apiFetch<{ data?: { exams?: ExamHallRecord[] }; exams?: ExamHallRecord[] }>('/api/v1/exams/mine'),
      apiFetch<{ attempts: ExamAttempt[] }>('/api/exam-attempts'),
      apiFetch<{ groups: ReadingGroup[] }>('/api/reading-groups'),
      apiFetch<{ students: UserProfile[] }>('/api/students'),
      apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications'),
      apiFetch<{ preferences: NotificationPreferences }>('/api/notification-preferences'),
      apiFetch<{ incoming: DirectSharedMaterial[]; outgoing: DirectSharedMaterial[] }>('/api/shared-materials'),
      apiFetch<StudyOverview>('/api/study'),
      apiFetch<UnifiedDashboardStats>('/api/v1/student/dashboard'),
    ]);

    if (cfgRes.status === 'fulfilled') setConfig(cfgRes.value);
    if (healthRes.status === 'fulfilled') setHealth(healthRes.value);
    if (subjRes.status === 'fulfilled') setSubjects(subjRes.value.subjects || []);
    if (srcRes.status === 'fulfilled') setSources(srcRes.value.sources || []);
    if (exRes.status === 'fulfilled') setExams(exRes.value.exams || []);
    if (hallExRes.status === 'fulfilled') {
      setHallExams(hallExRes.value?.data?.exams || hallExRes.value?.exams || []);
    }
    if (attRes.status === 'fulfilled') setAttempts(attRes.value.attempts || []);
    if (grpRes.status === 'fulfilled') setGroups(grpRes.value.groups || []);
    if (stuRes.status === 'fulfilled') setStudents(stuRes.value.students || []);
    if (notifRes.status === 'fulfilled') setNotifications(notifRes.value.notifications || []);
    if (prefRes.status === 'fulfilled') setPreferences(prefRes.value.preferences || null);
    if (sharedRes.status === 'fulfilled') setSharedMaterials(sharedRes.value);
    if (studyRes.status === 'fulfilled') setStudy(studyRes.value);
    if (dashRes.status === 'fulfilled') setDashboardStats(dashRes.value);
  }, []);

  const bootSignedInStudent = useCallback(async () => {
    setBooting(true);
    setBootError(null);
    try {
      const profileResult = await loadCurrentStudentProfile();
      setUser(profileResult.user);
      setRegistrationCompleted(profileResult.registrationCompleted);
      // A Google sign-in is not a registration: until the form is finished the
      // dashboard does not open at all.
      if (!profileResult.registrationCompleted) {
        redirectToCompleteRegistration();
        return;
      }
      await loadWorkspaceData();
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.code === 'PROFILE_NOT_CREATED')) {
        redirectToCompleteRegistration();
        return;
      }
      if (err instanceof ApiError && err.status === 401) {
        setRedirectingToSignIn(true);
        redirectToMainFireCounselSignIn();
        return;
      }
      setBootError(err instanceof Error ? err.message : 'Unable to load your Fire Counsel student dashboard right now.');
    } finally {
      setBooting(false);
    }
  }, [loadWorkspaceData]);

  // Single Fire Counsel Auth check - NO student-side auth gate!
  // Signed-in Fire Counsel students land directly on this dashboard; unauthenticated
  // visitors are routed smoothly to Fire Counsel's main /auth.html Google sign-in.
  useEffect(() => {
    if (isAdminStudioRoute()) return;
    const unsubscribe = subscribeToFireCounselAuth((fbUser) => {
      if (!fbUser) {
        setRedirectingToSignIn(true);
        setBooting(false);
        redirectToMainFireCounselSignIn();
        return;
      }
      setRedirectingToSignIn(false);
      void bootSignedInStudent();
    });
    return () => unsubscribe();
  }, [bootSignedInStudent]);

  const handleSearchSubmit = () => {
    const q = searchQuery.trim();
    if (!q) return;
    setLibrarySearchFilter(q);
    handleSelectTab('library');
  };

  const handleSignOut = () => {
    void signOutOfFireCounsel();
  };

  // Smooth redirect state (NOT a separate auth gate, sends straight to /auth.html Google sign-in).
  if (redirectingToSignIn || isAdminStudioRoute()) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#060608] text-neutral-200 p-6 text-center">
        <Loader2 className="w-8 h-8 text-[#FF8C1A] animate-spin" />
        <p className="font-display text-lg font-semibold text-white">
          {isAdminStudioRoute() ? 'Opening Fire Counsel Admin Studio…' : 'Opening Fire Counsel Google sign-in…'}
        </p>
        <p className="text-xs text-neutral-400 max-w-sm">
          Students sign in once with their Fire Counsel Google account and land straight on their student dashboard.
        </p>
        <a
          href={isAdminStudioRoute() ? `${FIRE_COUNSEL_URL || ''}/admin` : `${FIRE_COUNSEL_URL || ''}/auth?next=${encodeURIComponent(getStudentDashboardNextUrl())}`}
          className="mt-2 text-xs font-semibold text-[#FF8C1A] hover:underline"
        >
          Click here if you are not redirected automatically →
        </a>
      </main>
    );
  }

  if (booting) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center gap-3 bg-[#060608] text-neutral-200 p-6">
        <Loader2 className="w-8 h-8 text-[#FF8C1A] animate-spin" />
        <p className="text-sm text-neutral-300">Loading your Fire Counsel Student Dashboard…</p>
      </main>
    );
  }

  if (bootError && !user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#060608] text-white p-4">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 space-y-4 text-center">
          <div className="w-12 h-12 rounded-2xl bg-red-500/15 text-red-400 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h1 className="font-display text-lg font-semibold">Could not load your dashboard</h1>
          <p className="text-sm text-neutral-400">{bootError}</p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center">
            <button
              type="button"
              onClick={() => void bootSignedInStudent()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-bold text-[#171721]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
            <a
              href={`${FIRE_COUNSEL_URL || ''}/`}
              className="inline-flex items-center justify-center rounded-xl border border-white/15 px-4 py-2.5 text-xs font-semibold text-neutral-200"
            >
              Fire Counsel Home
            </a>
          </div>
        </div>
      </main>
    );
  }

  if (!user) return null;

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <WorkspaceConfigProvider config={config}>
      <WorkspaceShell
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        user={user}
        unreadCount={unreadCount}
        darkMode={darkMode}
        onToggleDark={() => setDarkMode((d) => !d)}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={handleSearchSubmit}
        onSignOut={handleSignOut}
      >
        {hallLaunchError && (
          <div role="alert" className="mb-4 rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
            <span>{hallLaunchError}</span>
            <button
              type="button"
              onClick={() => setHallLaunchError(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewPage
            user={user}
            registrationCompleted={registrationCompleted}
            exams={exams}
            hallExams={hallExams}
            attempts={attempts}
            groups={groups}
            notifications={notifications}
            study={study}
            dashboardStats={dashboardStats}
            onNavigate={handleSelectTab}
            onOpenCreateExam={() => openCreateExamWithSource(null)}
            onStartOrResumeExam={(examId) => void handleOpenExamInBuiltInHall(examId)}
            onViewAttemptResult={(attemptId) => {
              setActiveAttemptId(attemptId);
              handleSelectTab('results');
            }}
            onOpenGroup={(groupId) => {
              setFocusedGroupId(groupId);
              handleSelectTab('groups');
            }}
          />
        )}

        {activeTab === 'flashcards' && (
          <FlashcardsErrorBoundary>
            <FlashcardsApp />
          </FlashcardsErrorBoundary>
        )}

        {activeTab === 'authors' && <AuthorStudioPage />}

        {activeTab === 'social' && <SocialErrorBoundary><SocialPage user={user} /></SocialErrorBoundary>}

        {activeTab === 'library' && (
          <LibraryPage
            subjects={subjects}
            sources={sources}
            groups={groups}
            students={students}
            initialSearch={librarySearchFilter}
            onRefreshSources={async () => {
              const res = await apiFetch<{ sources: KnowledgeSource[] }>('/api/student-workspace/exam-sources');
              setSources(res.sources || []);
              const sh = await apiFetch<{ incoming: DirectSharedMaterial[]; outgoing: DirectSharedMaterial[] }>('/api/shared-materials').catch(() => null);
              if (sh) setSharedMaterials(sh);
            }}
            onCreateExamFromSource={(source) => openCreateExamWithSource(source)}
          />
        )}

        {activeTab === 'coach' && (
          <StudyCoachPage
            study={study}
            sources={sources}
            onRefresh={async () => {
              const updated = await apiFetch<StudyOverview>('/api/study');
              setStudy(updated);
              const dash = await apiFetch<UnifiedDashboardStats>('/api/v1/student/dashboard').catch(() => null);
              if (dash) setDashboardStats(dash);
            }}
            onPractise={() => openCreateExamWithSource(null)}
          />
        )}

        {activeTab === 'exams' && (
          <ExamCentrePage
            exams={exams}
            hallExams={hallExams}
            subjects={subjects}
            sources={sources}
            health={health}
            wizardOpen={examWizardOpen}
            initialPreselectedSource={preselectedSourceForExam}
            openingExamId={openingExamId}
            onOpenWizard={() => setExamWizardOpen(true)}
            onCloseWizard={() => {
              setExamWizardOpen(false);
              setPreselectedSourceForExam(null);
            }}
            onRefreshExams={async () => {
              const [exRes, hallExRes, attRes] = await Promise.allSettled([
                apiFetch<{ exams: ExamRecord[] }>('/api/exams'),
                apiFetch<{ data?: { exams?: ExamHallRecord[] }; exams?: ExamHallRecord[] }>('/api/v1/exams/mine'),
                apiFetch<{ attempts: ExamAttempt[] }>('/api/exam-attempts'),
              ]);
              if (exRes.status === 'fulfilled') setExams(exRes.value.exams || []);
              if (hallExRes.status === 'fulfilled') setHallExams(hallExRes.value?.data?.exams || hallExRes.value?.exams || []);
              if (attRes.status === 'fulfilled') setAttempts(attRes.value.attempts || []);
            }}
            onStartExam={(examId) => void handleOpenExamInBuiltInHall(examId)}
            onViewResults={(attemptId) => {
              setActiveAttemptId(attemptId);
              handleSelectTab('results');
            }}
          />
        )}

        {activeTab === 'results' && (
          <ResultsMarkingPage
            attempts={attempts}
            exams={exams}
            hallExams={hallExams}
            sources={sources}
            fireCounselResults={study.fireCounselResults}
            selectedAttemptId={activeAttemptId}
            onSelectAttempt={(attemptId) => setActiveAttemptId(attemptId)}
            onRefreshAttempts={async () => {
              const [attRes, studyRes, hallRes] = await Promise.all([
                apiFetch<{ attempts: ExamAttempt[] }>('/api/exam-attempts'),
                apiFetch<StudyOverview>('/api/study'),
                apiFetch<{ data?: { exams?: ExamHallRecord[] }; exams?: ExamHallRecord[] }>('/api/v1/exams/mine').catch(() => null),
              ]);
              setAttempts(attRes.attempts || []);
              setStudy(studyRes);
              if (hallRes) setHallExams(hallRes?.data?.exams || hallRes?.exams || []);
            }}
            onPracticeFromSource={(source) => openCreateExamWithSource(source)}
          />
        )}

        {activeTab === 'schedule' && (
          <SchedulePage
            exams={exams}
            hallExams={hallExams}
            tasks={study.tasks}
            onRefreshTasks={async () => setStudy(await apiFetch<StudyOverview>('/api/study'))}
            onStartExam={(examId) => void handleOpenExamInBuiltInHall(examId)}
            onCreateExam={() => openCreateExamWithSource(null)}
          />
        )}

        {activeTab === 'groups' && (
          <ReadingGroupsPage
            user={user}
            subjects={subjects}
            groups={groups}
            sources={sources}
            selectedGroupId={focusedGroupId}
            onSelectGroup={(groupId) => setFocusedGroupId(groupId)}
            onRefreshGroups={async () => {
              const res = await apiFetch<{ groups: ReadingGroup[] }>('/api/reading-groups');
              setGroups(res.groups || []);
            }}
            onOpenSourceInLibrary={() => handleSelectTab('library')}
            onCreateExamFromSource={(source) => openCreateExamWithSource(source)}
          />
        )}

        {activeTab === 'shared' && (
          <SharedWithMePage
            incoming={sharedMaterials.incoming}
            outgoing={sharedMaterials.outgoing}
            onRefresh={async () => {
              const res = await apiFetch<{ incoming: DirectSharedMaterial[]; outgoing: DirectSharedMaterial[] }>('/api/shared-materials');
              setSharedMaterials(res);
            }}
            onOpenLibrarySource={() => handleSelectTab('library')}
          />
        )}

        {activeTab === 'notifications' && (
          <NotificationsPage
            notifications={notifications}
            preferences={preferences}
            onRefresh={async () => {
              const [nRes, pRes] = await Promise.all([
                apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications'),
                apiFetch<{ preferences: NotificationPreferences }>('/api/notification-preferences'),
              ]);
              setNotifications(nRes.notifications || []);
              setPreferences(pRes.preferences || null);
            }}
            onOpenTarget={(n) => {
              if (n.type.includes('exam')) handleSelectTab('exams');
              else if (n.type.includes('group')) handleSelectTab('groups');
              else if (n.type.includes('social')) handleSelectTab('social');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsPage
            user={user}
            onUserUpdated={(updated) => setUser(updated)}
            onSignOut={handleSignOut}
          />
        )}
      </WorkspaceShell>
    </WorkspaceConfigProvider>
  );
}

export default App;
