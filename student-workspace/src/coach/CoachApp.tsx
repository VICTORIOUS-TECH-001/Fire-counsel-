/**
 * Fire Counsel Study Coach / Tutor community inside the Student Workspace.
 * Exact UI and CSS ported from the Fire Counsel Study Coach app; uses the
 * shared student Firebase session (no separate sign-in or auth gate), Neon
 * PostgreSQL for metadata and Cloudflare R2 for uploads.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  acceptAnswer,
  cancelTutorSubscription,
  castVote,
  createAnswer,
  createQuestion,
  ensureUserProfile,
  fetchAllStudyMaterials,
  fetchAllTutorApplications,
  fetchAnswers,
  fetchMySubscriptions,
  fetchMyTutorApplication,
  fetchQuestions,
  fetchTutors,
  fetchUserPayments,
  fetchUserSessions,
  fetchUserVotes,
  getMe,
  repostQuestion,
  seedSampleCommunityData,
  setTutorOnlineStatus,
  startCoachingSession,
  submitTutorApplication,
  subscribeToTutor,
  updateUserProfile,
} from './lib/coachApi.ts';
import { realtime } from './lib/realtime.ts';
import type { FlashcardItem } from './data/studyDecks.ts';
import {
  rankTutors,
  type Answer,
  type CallType,
  type CoachUser,
  type CoachingSession,
  type OnlineStatus,
  type PaymentRecord,
  type Question,
  type StudyMaterial,
  type Subscription,
  type TutorApplication,
  type TutorProfile,
  type UserPrivate,
  type UserRole,
  type VoteRecord,
} from './types';
import { Header, type AppSection } from './components/Header';
import { SocialFeedView } from './components/SocialFeedView';
import { SpacesView } from './components/SpacesView';
import { StudyHubView } from './components/StudyHubView';
import { CreatePostModal } from './components/CreatePostModal';
import { QuestionDetailView } from './components/QuestionDetailView';
import { TutorsDirectoryView } from './components/TutorsDirectoryView';
import { ExpertProfileView } from './components/ExpertProfileView';
import { AdminConsoleView } from './components/AdminConsoleView';
import { SessionWorkspace } from './components/SessionWorkspace';
import { ProfileView } from './components/ProfileView';

export interface CoachAppProps {
  user: CoachUser | null;
  isAdmin: boolean;
  onExitCoach: () => void;
}

export function CoachApp({ user, isAdmin: sessionAdmin, onExitCoach }: CoachAppProps) {
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('fc-theme');
      if (saved === 'light') return false;
      if (saved === 'dark') return true;
      return window.localStorage.getItem('fc-student-theme') !== 'light';
    } catch {
      return true;
    }
  });

  const [section, setSection] = useState<AppSection>('feed');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('All');

  const [followedSpaces, setFollowedSpaces] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-followed-spaces');
      return raw ? (JSON.parse(raw) as string[]) : ['contract', 'moot'];
    } catch {
      return ['contract', 'moot'];
    }
  });

  const [savedPostIds, setSavedPostIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-saved-posts');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [bookmarkedMaterialIds, setBookmarkedMaterialIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-bookmarked-materials');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [studiedMaterialIds, setStudiedMaterialIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-studied-materials');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [masteredCardIds, setMasteredCardIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-mastered-cards');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [customCards, setCustomCards] = useState<FlashcardItem[]>(() => {
    try {
      const raw = window.localStorage.getItem('fc-custom-cards');
      return raw ? (JSON.parse(raw) as FlashcardItem[]) : [];
    } catch {
      return [];
    }
  });

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerMode, setComposerMode] = useState<'question' | 'post'>('question');
  const [profile, setProfile] = useState<UserPrivate | null>(null);

  const [questions, setQuestions] = useState<Question[]>([]);
  const [loadingQuestions, setLoadingQuestions] = useState(true);
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [starterDetail, setStarterDetail] = useState<Question | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [loadingAnswers, setLoadingAnswers] = useState(false);

  const [tutors, setTutors] = useState<TutorProfile[]>([]);
  const [loadingTutors, setLoadingTutors] = useState(true);
  const [studyMaterials, setStudyMaterials] = useState<StudyMaterial[]>([]);
  const [loadingMaterials, setLoadingMaterials] = useState(true);
  const [livePresence, setLivePresence] = useState<Record<string, OnlineStatus>>({});
  const [selectedTutorId, setSelectedTutorId] = useState<string | null>(null);
  const [selectedTutorApp, setSelectedTutorApp] = useState<TutorApplication | null>(null);

  const [mySubscriptions, setMySubscriptions] = useState<Subscription[]>([]);
  const [sessions, setSessions] = useState<CoachingSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [userVotes, setUserVotes] = useState<Record<string, VoteRecord>>({});

  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const showNotice = useCallback((text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setNotice({ text, tone });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 3400);
  }, []);

  // No separate sign-in flow: a guest gets a neutral notice when attempting a write.
  const handleNeedAccount = useCallback(() => {
    showNotice('Sign in with your Fire Counsel account to use this feature.', 'info');
  }, [showNotice]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('fc-theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [isDark]);

  useEffect(() => {
    try { window.localStorage.setItem('fc-followed-spaces', JSON.stringify(followedSpaces)); } catch { /* ignore */ }
  }, [followedSpaces]);
  useEffect(() => {
    try { window.localStorage.setItem('fc-saved-posts', JSON.stringify(savedPostIds)); } catch { /* ignore */ }
  }, [savedPostIds]);
  useEffect(() => {
    try { window.localStorage.setItem('fc-bookmarked-materials', JSON.stringify(bookmarkedMaterialIds)); } catch { /* ignore */ }
  }, [bookmarkedMaterialIds]);
  useEffect(() => {
    try { window.localStorage.setItem('fc-studied-materials', JSON.stringify(studiedMaterialIds)); } catch { /* ignore */ }
  }, [studiedMaterialIds]);
  useEffect(() => {
    try { window.localStorage.setItem('fc-mastered-cards', JSON.stringify(masteredCardIds)); } catch { /* ignore */ }
  }, [masteredCardIds]);
  useEffect(() => {
    try { window.localStorage.setItem('fc-custom-cards', JSON.stringify(customCards)); } catch { /* ignore */ }
  }, [customCards]);

  useEffect(() => {
    realtime.connect();
    const unsub = realtime.subscribe((msg) => {
      if (msg.type === 'presence:snapshot' && Array.isArray(msg.tutors)) {
        const map: Record<string, OnlineStatus> = {};
        for (const t of msg.tutors as { tutorId?: string; status?: OnlineStatus }[]) {
          if (t.tutorId && t.status) map[t.tutorId] = t.status;
        }
        setLivePresence(map);
      }
    });
    return unsub;
  }, []);

  const refreshPublicData = useCallback(async () => {
    setLoadingQuestions(true);
    setLoadingTutors(true);
    setLoadingMaterials(true);
    try {
      const [qList, tList, mList] = await Promise.all([
        fetchQuestions(),
        fetchTutors(),
        fetchAllStudyMaterials(),
      ]);
      setQuestions(qList);
      setTutors(tList);
      setStudyMaterials(mList);
    } catch {
      showNotice('Could not refresh community data right now.', 'error');
    } finally {
      setLoadingQuestions(false);
      setLoadingTutors(false);
      setLoadingMaterials(false);
    }
  }, [showNotice]);

  const refreshUserData = useCallback(async () => {
    try {
      const data = await getMe();
      setProfile(data.profile);
      setSessions(data.sessions || []);
      setPayments(data.payments || []);
      setUserVotes(data.votes || {});
      setMySubscriptions(data.subscriptions || []);

      const params = new URLSearchParams(window.location.search);
      const sessionParam = params.get('session');
      if (sessionParam) {
        setSelectedSessionId(sessionParam);
        setSection('sessions');
      }
      if (data.profile.role === 'tutor') {
        realtime.identify(data.profile.uid, data.profile.displayName, data.profile.role);
      }
    } catch {
      // Guest browsing is allowed: public data still renders without account records.
    }
  }, []);

  useEffect(() => {
    void refreshPublicData();
    const params = new URLSearchParams(window.location.search);
    const sharedTutor = params.get('tutor');
    if (sharedTutor) setSelectedTutorId(sharedTutor);
  }, [refreshPublicData]);

  useEffect(() => {
    if (user) void refreshUserData();
    else {
      setProfile(null);
      setSessions([]);
      setPayments([]);
      setUserVotes({});
      setMySubscriptions([]);
      setSelectedSessionId(null);
    }
  }, [user, refreshUserData]);

  const rankedTutors = useMemo(
    () => rankTutors(tutors, livePresence),
    [tutors, livePresence]
  );

  const selectedTutor = useMemo(
    () => (selectedTutorId ? rankedTutors.find((t) => t.tutorId === selectedTutorId) || null : null),
    [rankedTutors, selectedTutorId]
  );

  const isAdmin = Boolean(sessionAdmin || user?.admin);

  useEffect(() => {
    if (!user || !selectedTutorId || (!isAdmin && user.uid !== selectedTutorId)) {
      setSelectedTutorApp(null);
      return;
    }
    fetchMyTutorApplication(selectedTutorId)
      .then((app) => setSelectedTutorApp(app))
      .catch(() => setSelectedTutorApp(null));
  }, [user, selectedTutorId, isAdmin]);

  const selectedQuestion = useMemo(
    () => starterDetail || questions.find((q) => q.id === selectedQuestionId) || null,
    [starterDetail, questions, selectedQuestionId]
  );

  const myTutorProfile = useMemo(
    () => (user ? rankedTutors.find((t) => t.tutorId === user.uid) || null : null),
    [rankedTutors, user]
  );

  const activeSessionCount = useMemo(
    () => sessions.filter((s) => s.status !== 'completed' && s.status !== 'cancelled').length,
    [sessions]
  );

  const effectiveDisplayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Member';
  const effectiveRole: UserRole = profile?.role || (myTutorProfile ? 'tutor' : 'student');

  function handleOpenComposer(mode: 'question' | 'post') {
    setComposerMode(mode);
    setComposerOpen(true);
  }

  function handleOpenExpertProfile(tutorId: string) {
    setSelectedQuestionId(null);
    setStarterDetail(null);
    setSelectedTutorId(tutorId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleOpenQuestion(question: Question) {
    setSelectedTutorId(null);
    if (question.isFeaturedStarter) {
      setStarterDetail(question);
      setSelectedQuestionId(null);
      setAnswers([]);
      return;
    }
    setStarterDetail(null);
    setSelectedQuestionId(question.id);
    setLoadingAnswers(true);
    try {
      setAnswers(await fetchAnswers(question.id));
    } catch {
      showNotice('Could not load answers for this post.', 'error');
    } finally {
      setLoadingAnswers(false);
    }
  }

  async function handleCreatePost(input: {
    topic: string;
    title: string;
    body: string;
    tags: string[];
    imageUrl: string;
  }) {
    if (!user) { handleNeedAccount(); return; }
    const id = await createQuestion(user, effectiveDisplayName, input);
    const updated = await fetchQuestions();
    setQuestions(updated);
    setSelectedTutorId(null);
    setSection('feed');
    setSelectedTopic('All');
    showNotice('Published to the Fire Counsel feed.', 'success');
    const created = updated.find((q) => q.id === id);
    if (created) await handleOpenQuestion(created);
  }

  async function handlePostAnswer(body: string, parentAnswerId = '') {
    if (!user) { handleNeedAccount(); return; }
    if (!selectedQuestion) return;
    if (selectedQuestion.isFeaturedStarter) {
      showNotice('Save the starter feed to the database first to reply on this thread.', 'info');
      return;
    }
    await createAnswer(user, effectiveDisplayName, effectiveRole, selectedQuestion, body, parentAnswerId);
    const [updatedAnswers, updatedQuestions] = await Promise.all([
      fetchAnswers(selectedQuestion.id),
      fetchQuestions(),
    ]);
    setAnswers(updatedAnswers);
    setQuestions(updatedQuestions);
    showNotice(parentAnswerId ? 'Reply posted.' : 'Answer posted.', 'success');
  }

  async function handleAcceptAnswer(answerId: string) {
    if (!user || !selectedQuestion || selectedQuestion.isFeaturedStarter) return;
    await acceptAnswer(selectedQuestion, answerId, selectedQuestion.acceptedAnswerId);
    const [updatedAnswers, updatedQuestions] = await Promise.all([
      fetchAnswers(selectedQuestion.id),
      fetchQuestions(),
    ]);
    setAnswers(updatedAnswers);
    setQuestions(updatedQuestions);
    showNotice('Accepted answer saved.', 'success');
  }

  async function handleVoteQuestion(question: Question, value: 1 | -1) {
    if (!user) { handleNeedAccount(); return; }
    if (question.isFeaturedStarter) {
      showNotice('Click "Save feed to database" to enable live voting on starter posts.', 'info');
      return;
    }
    const voteKey = `question_${question.id}_${user.uid}`;
    const current = (userVotes[voteKey]?.value ?? 0) as 1 | -1 | 0;
    const { nextVote, nextCount } = await castVote(
      user.uid, 'question', question.id, question.id, current, value, question.voteCount
    );
    setQuestions((prev) =>
      prev.map((q) => (q.id === question.id ? { ...q, voteCount: nextCount } : q))
    );
    setUserVotes((prev) => {
      const next = { ...prev };
      if (nextVote === 0) delete next[voteKey];
      else {
        next[voteKey] = {
          id: voteKey, userId: user.uid, targetType: 'question',
          targetId: question.id, questionId: question.id, value: nextVote,
        };
      }
      return next;
    });
  }

  async function handleRepostQuestion(question: Question) {
    if (!user) { handleNeedAccount(); return; }
    if (question.isFeaturedStarter) {
      showNotice('Click "Save feed to database" to repost starter posts.', 'info');
      return;
    }
    try {
      const nextCount = await repostQuestion(question.id, question.repostCount || 0);
      setQuestions((prev) =>
        prev.map((q) => (q.id === question.id ? { ...q, repostCount: nextCount } : q))
      );
      showNotice('Reposted to your community stream.', 'success');
    } catch {
      showNotice('Unable to repost right now.', 'error');
    }
  }

  function handleShareQuestion(question: Question) {
    const shareUrl = `${window.location.origin}${window.location.pathname}?post=${encodeURIComponent(question.id)}`;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      showNotice('Post link copied to clipboard.', 'success');
    }).catch(() => {
      showNotice('Link ready to share from your address bar.', 'info');
    });
  }

  function handleShareTutorProfile(tutor: TutorProfile) {
    const shareUrl = `${window.location.origin}${window.location.pathname}?tutor=${encodeURIComponent(tutor.tutorId)}`;
    navigator.clipboard?.writeText(shareUrl).then(() => {
      showNotice('Expert profile link copied to clipboard.', 'success');
    }).catch(() => {
      showNotice('Profile link ready to share.', 'info');
    });
  }

  async function handleVoteAnswer(answer: Answer, value: 1 | -1) {
    if (!user || !selectedQuestion || selectedQuestion.isFeaturedStarter) {
      if (!user) handleNeedAccount();
      return;
    }
    const voteKey = `answer_${answer.id}_${user.uid}`;
    const current = (userVotes[voteKey]?.value ?? 0) as 1 | -1 | 0;
    const { nextVote, nextCount } = await castVote(
      user.uid, 'answer', answer.id, selectedQuestion.id, current, value, answer.voteCount
    );
    setAnswers((prev) =>
      prev.map((a) => (a.id === answer.id ? { ...a, voteCount: nextCount } : a))
    );
    setUserVotes((prev) => {
      const next = { ...prev };
      if (nextVote === 0) delete next[voteKey];
      else {
        next[voteKey] = {
          id: voteKey, userId: user.uid, targetType: 'answer',
          targetId: answer.id, questionId: selectedQuestion.id, value: nextVote,
        };
      }
      return next;
    });
  }

  async function handleStartTutorSession(
    tutor: TutorProfile,
    callType: CallType,
    topic?: string,
    questionId?: string,
    questionTitle?: string
  ) {
    if (!user) { handleNeedAccount(); return; }
    if (tutor.tutorId === user.uid) {
      setSelectedTutorId(null);
      setSection('profile');
      return;
    }
    const existing = sessions.find(
      (s) => s.tutorId === tutor.tutorId && s.studentId === user.uid &&
        s.status !== 'completed' && s.status !== 'cancelled'
    );
    if (existing) {
      setSelectedSessionId(existing.id);
      setSelectedQuestionId(null);
      setStarterDetail(null);
      setSelectedTutorId(null);
      setSection('sessions');
      return;
    }
    try {
      const sessionId = await startCoachingSession(user, effectiveDisplayName, tutor, {
        topic: topic || tutor.topics[0] || 'General law knowledge',
        callType, questionId, questionTitle,
      });
      const [updatedSessions, updatedTutors] = await Promise.all([
        fetchUserSessions(user.uid),
        fetchTutors(),
      ]);
      setSessions(updatedSessions);
      setTutors(updatedTutors);
      setSelectedSessionId(sessionId);
      setSelectedQuestionId(null);
      setStarterDetail(null);
      setSelectedTutorId(null);
      setSection('sessions');
      showNotice(`Connected with ${tutor.displayName} (Free 1st contact).`, 'success');
    } catch {
      showNotice('Could not start session with this tutor.', 'error');
    }
  }

  async function handleSaveProfile(patch: {
    displayName: string;
    role: UserRole;
    institution: string;
    bio: string;
  }) {
    if (!user) return;
    await updateUserProfile(user.uid, { ...patch, photoURL: user.photoURL || '' });
    const updated = await ensureUserProfile(user);
    setProfile(updated);
    realtime.identify(user.uid, updated.displayName, updated.role);
    showNotice('Account profile updated.', 'success');
  }

  async function handleSubmitTutorApplication(input: {
    displayName: string;
    headline: string;
    bio: string;
    location: string;
    university: string;
    degreeSummary: string;
    gpaOrClass: string;
    barOrLicense: string;
    topics: string[];
    subscriptionFee: number;
    onlineStatus: OnlineStatus;
    cvUrl: string;
    cvFileName: string;
    transcriptUrl: string;
    transcriptFileName: string;
    qualificationDocUrl: string;
    qualificationDocName: string;
  }) {
    if (!user) return;
    await submitTutorApplication(user, input);
    realtime.updatePresence(user.uid, input.onlineStatus);
    setTutors(await fetchTutors());
    showNotice('Tutor application & credentials submitted for Admin review.', 'success');
  }

  async function handleChangeOnlineStatus(status: OnlineStatus) {
    if (!user) return;
    await setTutorOnlineStatus(user.uid, status);
    realtime.updatePresence(user.uid, status);
    setTutors((prev) =>
      prev.map((t) => (t.tutorId === user.uid ? { ...t, onlineStatus: status } : t))
    );
    showNotice(`Availability set to ${status.replace('_', ' ')}.`, 'success');
  }

  async function handleSeedSamples() {
    if (!user) { handleNeedAccount(); return; }
    await seedSampleCommunityData(user, effectiveDisplayName);
    setQuestions(await fetchQuestions());
    showNotice('Community feed saved to Fire Counsel.', 'success');
  }

  function handleNavigate(next: AppSection) {
    setSection(next);
    setSelectedQuestionId(null);
    setStarterDetail(null);
    setSelectedTutorId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function toggleFollowSpace(spaceId: string) {
    setFollowedSpaces((prev) =>
      prev.includes(spaceId) ? prev.filter((id) => id !== spaceId) : [...prev, spaceId]
    );
  }

  function toggleSavePost(postId: string) {
    setSavedPostIds((prev) => {
      const exists = prev.includes(postId);
      showNotice(exists ? 'Removed from saved posts.' : 'Saved for exam revision.', 'info');
      return exists ? prev.filter((id) => id !== postId) : [...prev, postId];
    });
  }

  function toggleBookmarkMaterial(id: string) {
    setBookmarkedMaterialIds((prev) => {
      const exists = prev.includes(id);
      showNotice(exists ? 'Removed study bookmark.' : 'Bookmarked to Study Library.', 'info');
      return exists ? prev.filter((x) => x !== id) : [...prev, id];
    });
  }

  function toggleStudiedMaterial(id: string) {
    setStudiedMaterialIds((prev) => {
      const exists = prev.includes(id);
      showNotice(exists ? 'Marked unread.' : 'Marked as studied!', exists ? 'info' : 'success');
      return exists ? prev.filter((x) => x !== id) : [...prev, id];
    });
  }

  return (
    <div className="min-h-screen fc-canvas-bg text-[var(--fc-text)] flex flex-col">
      <Header
        activeSection={section}
        onNavigate={handleNavigate}
        isDark={isDark}
        onToggleTheme={() => setIsDark((v) => !v)}
        user={user}
        isAdmin={isAdmin}
        onExitCoach={onExitCoach}
        onOpenComposer={handleOpenComposer}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeSessionCount={activeSessionCount}
      />

      <main
        className={`flex-1 w-full max-w-7xl mx-auto pt-4 pb-16 ${
          section === 'feed' && !selectedQuestion && !selectedTutor ? 'px-0 sm:px-4 lg:px-6' : 'px-4 sm:px-6'
        }`}
      >
        {selectedTutor ? (
          <ExpertProfileView
            tutor={selectedTutor}
            user={user}
            displayName={effectiveDisplayName}
            mySubscriptions={mySubscriptions}
            adminApplication={selectedTutorApp}
            onBack={() => setSelectedTutorId(null)}
            onSignIn={handleNeedAccount}
            onStartSession={(tutor, callType, topic) =>
              void handleStartTutorSession(tutor, callType, topic)
            }
            onSubscriptionChanged={async () => {
              const updatedTutors = await fetchTutors();
              setTutors(updatedTutors);
              if (user) setMySubscriptions(await fetchMySubscriptions(user.uid));
              showNotice('Subscription status updated.', 'success');
            }}
            onShareProfile={handleShareTutorProfile}
            onEditOwnProfile={() => {
              setSelectedTutorId(null);
              setSection('profile');
            }}
          />
        ) : selectedQuestion ? (
          <div className="px-4 sm:px-0">
            <QuestionDetailView
              question={selectedQuestion}
              answers={answers}
              loadingAnswers={loadingAnswers}
              user={user}
              rankedTutors={rankedTutors}
              userVotes={userVotes}
              onBack={() => {
                setSelectedQuestionId(null);
                setStarterDetail(null);
              }}
              onSignIn={handleNeedAccount}
              onVoteQuestion={(question, value) => void handleVoteQuestion(question, value)}
              onVoteAnswer={(answer, value) => void handleVoteAnswer(answer, value)}
              onPostAnswer={(body, parentAnswerId) => void handlePostAnswer(body, parentAnswerId)}
              onAcceptAnswer={(answerId) => void handleAcceptAnswer(answerId)}
              onStartTutorSession={(tutor, callType, topic, qId, qTitle) =>
                void handleStartTutorSession(tutor, callType, topic, qId, qTitle)
              }
              onOpenExpertProfile={handleOpenExpertProfile}
            />
          </div>
        ) : section === 'feed' ? (
          <SocialFeedView
            user={user}
            questions={questions}
            loadingQuestions={loadingQuestions}
            rankedTutors={rankedTutors}
            studyMaterials={studyMaterials}
            studiedCount={studiedMaterialIds.length}
            masteredCardsCount={masteredCardIds.length}
            userVotes={userVotes}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            selectedTopic={selectedTopic}
            onSelectTopic={setSelectedTopic}
            followedSpaces={followedSpaces}
            onToggleFollowSpace={toggleFollowSpace}
            savedPostIds={savedPostIds}
            onToggleSavePost={toggleSavePost}
            onOpenComposer={handleOpenComposer}
            onOpenQuestion={(q) => void handleOpenQuestion(q)}
            onVoteQuestion={(question, value) => void handleVoteQuestion(question, value)}
            onRepostQuestion={(question) => void handleRepostQuestion(question)}
            onShareQuestion={handleShareQuestion}
            onStartTutorSession={(tutor, callType, topic) =>
              void handleStartTutorSession(tutor, callType, topic)
            }
            onOpenExpertProfile={handleOpenExpertProfile}
            onOpenTutors={() => handleNavigate('tutors')}
            onOpenSpaces={() => handleNavigate('spaces')}
            onOpenLibrary={() => handleNavigate('library')}
            onSeedSamples={handleSeedSamples}
            onSignIn={handleNeedAccount}
          />
        ) : section === 'spaces' ? (
          <SpacesView
            followedSpaces={followedSpaces}
            questions={questions}
            onToggleFollow={toggleFollowSpace}
            onOpenSpaceFeed={(topic) => {
              setSelectedTopic(topic);
              setSection('feed');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenComposer={handleOpenComposer}
          />
        ) : section === 'library' ? (
          <StudyHubView
            user={user}
            materials={studyMaterials}
            loadingMaterials={loadingMaterials}
            tutors={rankedTutors}
            mySubscriptions={mySubscriptions}
            bookmarkedMaterialIds={bookmarkedMaterialIds}
            studiedMaterialIds={studiedMaterialIds}
            masteredCardIds={masteredCardIds}
            customCards={customCards}
            onToggleBookmarkMaterial={toggleBookmarkMaterial}
            onToggleStudiedMaterial={toggleStudiedMaterial}
            onUpdateMasteredCards={setMasteredCardIds}
            onAddCustomCard={(card) => {
              setCustomCards((prev) => [card, ...prev]);
              showNotice('Flashcard saved to your deck.', 'success');
            }}
            onDeleteCustomCard={(id) => {
              setCustomCards((prev) => prev.filter((c) => c.id !== id));
              showNotice('Custom flashcard deleted.', 'info');
            }}
            onOpenExpertProfile={handleOpenExpertProfile}
            onSignIn={handleNeedAccount}
          />
        ) : section === 'tutors' ? (
          <TutorsDirectoryView
            tutors={rankedTutors}
            loading={loadingTutors}
            user={user}
            mySubscriptions={mySubscriptions}
            onOpenExpertProfile={handleOpenExpertProfile}
            onStartSession={(tutor, callType, topic) =>
              void handleStartTutorSession(tutor, callType, topic)
            }
            onBecomeTutor={() => handleNavigate('profile')}
          />
        ) : section === 'sessions' ? (
          <SessionWorkspace
            user={user}
            displayName={effectiveDisplayName}
            sessions={sessions}
            selectedSessionId={selectedSessionId}
            onSelectSession={setSelectedSessionId}
            onSignIn={handleNeedAccount}
            onSessionsChanged={async () => {
              if (user) {
                const [s, p, t] = await Promise.all([
                  fetchUserSessions(user.uid),
                  fetchUserPayments(user.uid),
                  fetchTutors(),
                ]);
                setSessions(s);
                setPayments(p);
                setTutors(t);
              }
            }}
            onOpenTutors={() => handleNavigate('tutors')}
            onOpenExpertProfile={handleOpenExpertProfile}
          />
        ) : section === 'admin' ? (
          <AdminConsoleView
            user={user}
            tutors={rankedTutors}
            onDataUpdated={async () => {
              setTutors(await fetchTutors());
            }}
            onOpenExpertProfile={handleOpenExpertProfile}
          />
        ) : (
          <ProfileView
            user={user}
            profile={profile}
            myTutorProfile={myTutorProfile}
            payments={payments}
            mySubscriptions={mySubscriptions}
            onSignIn={handleNeedAccount}
            onSignOut={() => undefined}
            onSaveProfile={handleSaveProfile}
            onSubmitTutorApplication={handleSubmitTutorApplication}
            onChangeOnlineStatus={handleChangeOnlineStatus}
            onPreviewExpertProfile={handleOpenExpertProfile}
            onMaterialsChanged={async () => {
              const [tList, mList] = await Promise.all([fetchTutors(), fetchAllStudyMaterials()]);
              setTutors(tList);
              setStudyMaterials(mList);
            }}
          />
        )}
      </main>

      <CreatePostModal
        open={composerOpen}
        initialMode={composerMode}
        user={user}
        onClose={() => setComposerOpen(false)}
        onSignIn={handleNeedAccount}
        onSubmit={handleCreatePost}
      />

      {notice && (
        <div
          role="status"
          className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-medium shadow-lg backdrop-blur-md whitespace-nowrap ${
            notice.tone === 'success'
              ? 'bg-[var(--fc-surface)] border-[var(--fc-green)]/50 text-[var(--fc-green)]'
              : notice.tone === 'error'
                ? 'bg-[var(--fc-surface)] border-[var(--fc-red)]/50 text-[var(--fc-red)]'
                : 'bg-[var(--fc-surface)] border-[var(--fc-accent-border)] text-[var(--fc-text)]'
          }`}
        >
          {notice.text}
        </div>
      )}
    </div>
  );
}

export default CoachApp;
