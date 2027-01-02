import { useMemo, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  ArrowBigDown,
  ArrowBigUp,
  BookOpen,
  Bookmark,
  CheckCircle2,
  Compass,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  PenLine,
  Repeat2,
  Search,
  Share2,
  Sparkles,
  Users,
  Video,
} from 'lucide-react';
import {
  COMMUNITY_SPACES,
  FEATURED_STARTER_POSTS,
  getSpaceForTopic,
} from '../data/communitySpaces';
import { CURATED_STUDY_GUIDES, STARTER_FLASHCARDS } from '../data/studyDecks';
import {
  formatCompactCount,
  formatRelativeTime,
  getTutorAverageRating,
  type Question,
  type StudyMaterial,
  type TutorProfile,
  type VoteRecord,
} from '../types';

type FeedSort = 'for_you' | 'following' | 'top' | 'unanswered' | 'saved';

interface SocialFeedViewProps {
  user: User | null;
  questions: Question[];
  loadingQuestions: boolean;
  rankedTutors: TutorProfile[];
  studyMaterials: StudyMaterial[];
  studiedCount: number;
  masteredCardsCount: number;
  userVotes: Record<string, VoteRecord>;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  selectedTopic: string;
  onSelectTopic: (topic: string) => void;
  followedSpaces: string[];
  onToggleFollowSpace: (spaceId: string) => void;
  savedPostIds: string[];
  onToggleSavePost: (postId: string) => void;
  onOpenComposer: (mode: 'question' | 'post') => void;
  onOpenQuestion: (question: Question) => void;
  onVoteQuestion: (question: Question, value: 1 | -1) => Promise<void>;
  onRepostQuestion: (question: Question) => Promise<void>;
  onShareQuestion: (question: Question) => void;
  onStartTutorSession: (tutor: TutorProfile, callType: 'chat' | 'voice' | 'video', topic?: string) => void;
  onOpenExpertProfile: (tutorId: string) => void;
  onOpenTutors: () => void;
  onOpenSpaces: () => void;
  onOpenLibrary: () => void;
  onSeedSamples: () => Promise<void>;
  onSignIn: () => void;
}

export function SocialFeedView({
  user,
  questions,
  loadingQuestions,
  rankedTutors,
  studyMaterials,
  studiedCount,
  masteredCardsCount,
  userVotes,
  searchQuery,
  onSearchChange,
  selectedTopic,
  onSelectTopic,
  followedSpaces,
  onToggleFollowSpace,
  savedPostIds,
  onToggleSavePost,
  onOpenComposer,
  onOpenQuestion,
  onVoteQuestion,
  onRepostQuestion,
  onShareQuestion,
  onStartTutorSession,
  onOpenExpertProfile,
  onOpenTutors,
  onOpenSpaces,
  onOpenLibrary,
  onSeedSamples,
  onSignIn,
}: SocialFeedViewProps) {
  const [sortMode, setSortMode] = useState<FeedSort>('for_you');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [seeding, setSeeding] = useState(false);

  // Merge real Firestore questions first; if none exist yet, show the rich editorial image posts
  const usingStarterFeed = questions.length === 0 && !loadingQuestions;
  const sourcePosts = useMemo(
    () => (questions.length > 0 ? questions : FEATURED_STARTER_POSTS),
    [questions]
  );

  const visiblePosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = [...sourcePosts];

    if (selectedTopic !== 'All') {
      list = list.filter((p) => p.topic.toLowerCase() === selectedTopic.toLowerCase());
    }

    if (sortMode === 'following') {
      list = list.filter((p) => followedSpaces.includes(getSpaceForTopic(p.topic).id));
    } else if (sortMode === 'saved') {
      list = list.filter((p) => savedPostIds.includes(p.id));
    } else if (sortMode === 'unanswered') {
      list = list.filter((p) => p.answerCount === 0);
    }

    if (q) {
      list = list.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.body.toLowerCase().includes(q) ||
          p.topic.toLowerCase().includes(q) ||
          p.authorName.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      );
    }

    if (sortMode === 'top') {
      list.sort((a, b) => b.voteCount - a.voteCount);
    } else if (!usingStarterFeed) {
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    }
    return list;
  }, [sourcePosts, selectedTopic, sortMode, followedSpaces, savedPostIds, searchQuery, usingStarterFeed]);

  const featuredTutors = useMemo(() => {
    const online = rankedTutors.filter((t) => t.onlineStatus === 'online' || t.onlineStatus === 'in_call');
    return (online.length > 0 ? online : rankedTutors).slice(0, 4);
  }, [rankedTutors]);

  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return { tutors: [] as TutorProfile[], materialsCount: 0, firstMaterialTitle: '' };
    const matchedTutors = rankedTutors
      .filter(
        (t) =>
          t.displayName.toLowerCase().includes(q) ||
          t.headline.toLowerCase().includes(q) ||
          t.topics.some((tp) => tp.toLowerCase().includes(q))
      )
      .slice(0, 3);
    const matchedMats = studyMaterials.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.summary.toLowerCase().includes(q) ||
        m.topic.toLowerCase().includes(q)
    );
    const matchedGuides = CURATED_STUDY_GUIDES.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q) ||
        g.topic.toLowerCase().includes(q)
    );
    return {
      tutors: matchedTutors,
      materialsCount: matchedMats.length + matchedGuides.length,
      firstMaterialTitle: matchedMats[0]?.title || matchedGuides[0]?.title || '',
    };
  }, [searchQuery, rankedTutors, studyMaterials]);

  async function handleSeed() {
    if (!user) {
      onSignIn();
      return;
    }
    setSeeding(true);
    try {
      await onSeedSamples();
    } finally {
      setSeeding(false);
    }
  }

  return (
    <div className="lg:flex lg:items-start lg:gap-6 justify-center">
      {/* Left Rail: Community Spaces (Desktop) */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-[120px] space-y-4">
        <div className="fc-card p-3 space-y-1">
          <div className="px-2 py-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--fc-text-secondary)]">Spaces</span>
            <button
              type="button"
              onClick={onOpenSpaces}
              className="text-[11px] font-medium text-[var(--fc-accent)] hover:underline"
            >
              Discover
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelectTopic('All');
              setSortMode('for_you');
            }}
            className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-sm font-medium transition-colors ${
              selectedTopic === 'All' && sortMode === 'for_you'
                ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                : 'text-[var(--fc-text-secondary)] hover:bg-[var(--fc-surface-elevated)] hover:text-[var(--fc-text)]'
            }`}
          >
            <span className="w-7 h-7 rounded-lg bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </span>
            <span className="truncate">All Feed</span>
          </button>

          {COMMUNITY_SPACES.map((space) => {
            const active = selectedTopic === space.topic;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => onSelectTopic(active ? 'All' : space.topic)}
                className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left transition-colors ${
                  active
                    ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                    : 'text-[var(--fc-text-secondary)] hover:bg-[var(--fc-surface-elevated)] hover:text-[var(--fc-text)]'
                }`}
              >
                <img
                  src={space.imageUrl}
                  alt={space.handle}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover shrink-0 border border-[var(--fc-border)]"
                />
                <span className="text-[13px] font-medium truncate">{space.handle}</span>
              </button>
            );
          })}
        </div>

        <div className="fc-card p-4 space-y-3 text-xs text-[var(--fc-text-muted)] leading-relaxed">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-[var(--fc-text)]">Study Hub</p>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-[11px] font-semibold text-[var(--fc-accent)] hover:underline"
            >
              Open
            </button>
          </div>
          <p>
            Browse tutor guides, IRAC checklists, and active-recall flashcards alongside community answers.
          </p>
          <button
            type="button"
            onClick={onOpenLibrary}
            className="fc-btn-secondary w-full h-9 text-xs inline-flex items-center justify-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            Study Library & Lab
          </button>
        </div>
      </aside>

      {/* Center Column: Quora + Reddit Social Feed */}
      <div className="flex-1 min-w-0 lg:max-w-[680px] space-y-3">
        {/* Mobile search input */}
        <div className="md:hidden relative px-3 sm:px-0">
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-6.5 sm:left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search questions, spaces, or topics..."
            className="fc-input w-full h-10 pl-10 pr-4 text-sm rounded-full"
          />
        </div>

        {/* Quora-style "What do you want to ask or share?" Prompt Bar */}
        <div className="fc-card sm:rounded-2xl rounded-none border-x-0 sm:border-x p-3.5 sm:p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full overflow-hidden bg-[var(--fc-surface-elevated)] border border-[var(--fc-border)] flex items-center justify-center shrink-0">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'You'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-[var(--fc-accent)]">
                  {(user?.displayName || 'F').slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onOpenComposer('question')}
              className="flex-1 h-10 px-4 rounded-full bg-[var(--fc-bg-secondary)] border border-[var(--fc-border)] text-left text-sm text-[var(--fc-text-muted)] hover:border-[var(--fc-accent-border)] transition-colors truncate"
            >
              What do you want to ask or share?
            </button>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[var(--fc-border)] pt-1">
            <button
              type="button"
              onClick={() => onOpenComposer('question')}
              className="h-9 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] transition-colors"
            >
              <HelpCircle className="w-4 h-4" />
              Ask
            </button>
            <button
              type="button"
              onClick={() => setSortMode('unanswered')}
              className="h-9 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] transition-colors"
            >
              <PenLine className="w-4 h-4" />
              Answer
            </button>
            <button
              type="button"
              onClick={() => onOpenComposer('post')}
              className="h-9 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] transition-colors"
            >
              <ImageIcon className="w-4 h-4" />
              Post photo
            </button>
          </div>
        </div>

        {/* Feed Sort Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto fc-scrollbar-hide px-3 sm:px-0 py-0.5">
          {(
            [
              { id: 'for_you', label: 'For you' },
              { id: 'following', label: 'Following' },
              { id: 'top', label: 'Top' },
              { id: 'unanswered', label: 'Unanswered' },
              { id: 'saved', label: `Saved${savedPostIds.length ? ` (${savedPostIds.length})` : ''}` },
            ] as { id: FeedSort; label: string }[]
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSortMode(item.id)}
              className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors border ${
                sortMode === item.id
                  ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                  : 'bg-[var(--fc-surface)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
          {selectedTopic !== 'All' && (
            <button
              type="button"
              onClick={() => onSelectTopic('All')}
              className="h-8 px-3 rounded-full text-xs font-medium bg-[var(--fc-surface-elevated)] border border-[var(--fc-border-strong)] text-[var(--fc-text)] whitespace-nowrap shrink-0"
            >
              {selectedTopic} ×
            </button>
          )}
        </div>

        {/* Quick Stories / Spaces Horizontal Strip on Mobile */}
        <div className="lg:hidden flex items-center gap-2.5 overflow-x-auto fc-scrollbar-hide px-3 sm:px-0 pb-1">
          {COMMUNITY_SPACES.map((space) => {
            const active = selectedTopic === space.topic;
            return (
              <button
                key={space.id}
                type="button"
                onClick={() => onSelectTopic(active ? 'All' : space.topic)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-20"
              >
                <div
                  className={`w-14 h-14 rounded-2xl overflow-hidden border-2 transition-colors ${
                    active ? 'border-[var(--fc-accent)]' : 'border-[var(--fc-border)]'
                  }`}
                >
                  <img
                    src={space.imageUrl}
                    alt={space.handle}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <span className="text-[11px] font-medium text-[var(--fc-text-secondary)] truncate w-full text-center">
                  {space.handle.replace('c/', '')}
                </span>
              </button>
            );
          })}
        </div>

        {/* Unified Global Search Matches (Tutors + Study Materials) */}
        {searchQuery.trim() && (searchMatches.tutors.length > 0 || searchMatches.materialsCount > 0) && (
          <div className="mx-3 sm:mx-0 fc-card p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--fc-text)]">
                Matches across Fire Counsel for “{searchQuery.trim()}”
              </span>
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="text-[var(--fc-text-muted)] hover:text-[var(--fc-text)]"
              >
                Clear
              </button>
            </div>

            {searchMatches.tutors.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {searchMatches.tutors.map((tutor) => (
                  <button
                    key={tutor.tutorId}
                    type="button"
                    onClick={() => onOpenExpertProfile(tutor.tutorId)}
                    className="fc-card-elevated p-2.5 text-left hover:border-[var(--fc-accent-border)] transition-colors space-y-0.5"
                  >
                    <p className="text-xs font-semibold text-[var(--fc-text)] truncate">
                      {tutor.displayName}
                    </p>
                    <p className="text-[11px] text-[var(--fc-text-secondary)] truncate">
                      {tutor.headline}
                    </p>
                    <p className="text-[10px] text-[var(--fc-accent)] font-medium">
                      {tutor.onlineStatus === 'online' ? 'Online now · 1st call free' : 'View expert profile →'}
                    </p>
                  </button>
                ))}
              </div>
            )}

            {searchMatches.materialsCount > 0 && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="w-full fc-card-elevated px-3 py-2 flex items-center justify-between gap-2 text-xs hover:border-[var(--fc-accent-border)] transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <BookOpen className="w-3.5 h-3.5 text-[var(--fc-accent)] shrink-0" />
                  <span className="truncate text-[var(--fc-text)]">
                    {searchMatches.materialsCount} matching study {searchMatches.materialsCount === 1 ? 'guide' : 'guides'}
                    {searchMatches.firstMaterialTitle ? `: ${searchMatches.firstMaterialTitle}` : ''}
                  </span>
                </span>
                <span className="text-[var(--fc-accent)] font-semibold shrink-0">Open Library →</span>
              </button>
            )}
          </div>
        )}

        {/* Notice banner when showing curated preview feed before first post is saved */}
        {usingStarterFeed && (
          <div className="mx-3 sm:mx-0 px-4 py-3 rounded-xl border border-[var(--fc-accent-border)] bg-[var(--fc-accent-soft)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[var(--fc-text)] font-medium">
              Previewing featured community posts — sign in to vote, answer, upload photos, or save them to your live feed.
            </span>
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeed()}
              className="fc-btn-primary h-8 px-3 rounded-full text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Sparkles className="w-3 h-3" />
              {seeding ? 'Saving...' : 'Save feed to database'}
            </button>
          </div>
        )}

        {/* Posts Stream */}
        {loadingQuestions ? (
          <div className="fc-card p-10 text-center text-sm text-[var(--fc-text-secondary)]">
            Loading community feed...
          </div>
        ) : visiblePosts.length === 0 ? (
          <div className="fc-card p-10 text-center space-y-3 mx-3 sm:mx-0">
            <p className="text-base font-semibold text-[var(--fc-text)]">No posts here yet</p>
            <p className="text-sm text-[var(--fc-text-secondary)] max-w-sm mx-auto">
              {sortMode === 'following'
                ? 'Join a few topic spaces to see tailored posts in your Following tab.'
                : sortMode === 'saved'
                  ? 'Tap the bookmark icon on any post to save it for exam revision.'
                  : 'Try clearing your filter or publish the first question with a photo.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenComposer('question')}
              className="fc-btn-primary h-10 px-5 rounded-full text-sm"
            >
              Ask a question
            </button>
          </div>
        ) : (
          <div className="space-y-2.5 sm:space-y-3">
            {visiblePosts.map((post) => {
              const space = getSpaceForTopic(post.topic);
              const isJoined = followedSpaces.includes(space.id);
              const isSaved = savedPostIds.includes(post.id);
              const isExpanded = Boolean(expandedIds[post.id]);
              const isLong = post.body.length > 190;
              const myVote = user ? (userVotes[`question_${post.id}_${user.uid}`]?.value ?? 0) : 0;
              const timeLabel = post.isFeaturedStarter
                ? 'Featured'
                : formatRelativeTime(post.createdAt);

              return (
                <article
                  key={post.id}
                  className="fc-card sm:rounded-2xl rounded-none border-x-0 sm:border-x overflow-hidden"
                >
                  {/* Post Header (Reddit + Quora blend) */}
                  <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => onSelectTopic(space.topic)}
                        className="w-9 h-9 rounded-full overflow-hidden border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] shrink-0"
                      >
                        <img
                          src={post.authorPhoto || space.imageUrl}
                          alt={post.authorName}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[13px]">
                          <button
                            type="button"
                            onClick={() => onSelectTopic(space.topic)}
                            className="font-semibold text-[var(--fc-text)] hover:text-[var(--fc-accent)] truncate"
                          >
                            {space.handle}
                          </button>
                          <span className="text-[var(--fc-text-muted)]" aria-hidden="true">·</span>
                          <span className="text-xs text-[var(--fc-text-muted)] whitespace-nowrap">
                            {timeLabel}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--fc-text-secondary)] truncate">
                          Posted by {post.authorName}
                          {post.acceptedAnswerId ? ' · Resolved' : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleFollowSpace(space.id)}
                      className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        isJoined
                          ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)] border border-[var(--fc-accent-border)]'
                          : 'bg-[var(--fc-surface-elevated)] text-[var(--fc-text)] border border-[var(--fc-border)] hover:border-[var(--fc-accent-border)]'
                      }`}
                    >
                      {isJoined ? 'Joined' : 'Join'}
                    </button>
                  </div>

                  {/* Title & Body */}
                  <div className="px-4 pb-3 space-y-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenQuestion(post)}
                      className="text-left block w-full group focus-visible:outline-none"
                    >
                      <h2 className="text-[17px] sm:text-[18px] font-bold leading-snug text-[var(--fc-text)] group-hover:text-[var(--fc-accent)] transition-colors">
                        {post.title}
                      </h2>
                    </button>

                    <p className="text-[14.5px] leading-[1.6] text-[var(--fc-text-secondary)] whitespace-pre-wrap break-words">
                      {isLong && !isExpanded ? `${post.body.slice(0, 190).trimEnd()}... ` : `${post.body} `}
                      {isLong && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                          }
                          className="text-[var(--fc-accent)] font-medium hover:underline"
                        >
                          {isExpanded ? 'Show less' : 'Read more'}
                        </button>
                      )}
                    </p>
                  </div>

                  {/* Full-Width Edge-to-Edge Social Media Image */}
                  {post.imageUrl && (
                    <button
                      type="button"
                      onClick={() => onOpenQuestion(post)}
                      className="block w-full bg-[var(--fc-bg-secondary)] overflow-hidden aspect-[16/9]"
                    >
                      <img
                        src={post.imageUrl}
                        alt={post.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover hover:scale-[1.015] transition-transform duration-300"
                      />
                    </button>
                  )}

                  {/* Quora + Reddit Bottom Social Action Bar */}
                  <div className="px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto fc-scrollbar-hide">
                      {/* Combined Upvote/Downvote Pill */}
                      <div className="inline-flex items-center rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] overflow-hidden h-9 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onVoteQuestion(post, 1)}
                          aria-label="Upvote post"
                          className={`h-full px-3 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors ${
                            myVote === 1
                              ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                              : 'text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface)]'
                          }`}
                        >
                          <ArrowBigUp className={`w-[18px] h-[18px] ${myVote === 1 ? 'fill-current' : ''}`} />
                          <span className="hidden xs:inline">Upvote</span>
                          <span className="fc-mono">{formatCompactCount(post.voteCount)}</span>
                        </button>
                        <div className="w-px h-4 bg-[var(--fc-border)]" />
                        <button
                          type="button"
                          onClick={() => void onVoteQuestion(post, -1)}
                          aria-label="Downvote post"
                          className={`h-full px-2.5 inline-flex items-center justify-center transition-colors ${
                            myVote === -1
                              ? 'bg-[var(--fc-red-soft)] text-[var(--fc-red)]'
                              : 'text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface)]'
                          }`}
                        >
                          <ArrowBigDown className={`w-[18px] h-[18px] ${myVote === -1 ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      {/* Comments / Answers Pill */}
                      <button
                        type="button"
                        onClick={() => onOpenQuestion(post)}
                        className="h-9 px-3 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-xs font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] inline-flex items-center gap-1.5 shrink-0"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span className="fc-mono">{formatCompactCount(post.answerCount)}</span>
                      </button>

                      {/* Repost Pill */}
                      <button
                        type="button"
                        onClick={() => void onRepostQuestion(post)}
                        aria-label="Repost"
                        className="h-9 px-3 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-xs font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Repeat2 className="w-4 h-4" />
                        <span className="fc-mono">{formatCompactCount(post.repostCount || 0)}</span>
                      </button>

                      {/* Share Pill */}
                      <button
                        type="button"
                        onClick={() => onShareQuestion(post)}
                        aria-label="Share post"
                        className="h-9 px-3 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] text-xs font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Share</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleSavePost(post.id)}
                      aria-label={isSaved ? 'Remove bookmark' : 'Bookmark post'}
                      className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                        isSaved
                          ? 'text-[var(--fc-accent)] bg-[var(--fc-accent-soft)]'
                          : 'text-[var(--fc-text-muted)] hover:text-[var(--fc-text)] hover:bg-[var(--fc-surface-elevated)]'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  {post.acceptedAnswerId && (
                    <div className="px-4 pb-3 flex items-center gap-1.5 text-xs font-medium text-[var(--fc-green)]">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Community verified answer attached
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Rail: Ranked Online Tutors (Desktop) */}
      <aside className="hidden lg:block w-80 shrink-0 sticky top-[120px] space-y-4">
        <div className="fc-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-[var(--fc-text)]">Ranked Tutors Live</h2>
              <p className="text-[11px] text-[var(--fc-text-muted)]">
                Online availability · attending students
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTutors}
              className="text-xs font-semibold text-[var(--fc-accent)] hover:underline"
            >
              See all
            </button>
          </div>

          {featuredTutors.length === 0 ? (
            <div className="py-6 text-center space-y-3 border-t border-[var(--fc-border)]">
              <Users className="w-6 h-6 mx-auto text-[var(--fc-text-muted)]" />
              <p className="text-xs text-[var(--fc-text-secondary)]">
                No tutors listed yet. Publish your Tutor Studio profile to rank #1.
              </p>
              <button
                type="button"
                onClick={onOpenTutors}
                className="fc-btn-secondary h-9 px-4 rounded-full text-xs"
              >
                Explore tutors
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--fc-border)]">
              {featuredTutors.map((tutor, idx) => {
                const avg = getTutorAverageRating(tutor);
                const isOnline = tutor.onlineStatus === 'online';
                return (
                  <div key={tutor.tutorId} className="py-3 first:pt-1 last:pb-0 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenExpertProfile(tutor.tutorId)}
                      className="flex items-center gap-2.5 w-full text-left group"
                    >
                      <span className="fc-mono text-xs font-bold text-[var(--fc-accent)] w-5 shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="w-9 h-9 rounded-full overflow-hidden border border-[var(--fc-border)] bg-[var(--fc-surface-elevated)] shrink-0">
                        {tutor.photoURL ? (
                          <img
                            src={tutor.photoURL}
                            alt={tutor.displayName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="w-full h-full flex items-center justify-center text-xs font-bold text-[var(--fc-accent)]">
                            {tutor.displayName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-xs font-semibold text-[var(--fc-text)] group-hover:text-[var(--fc-accent)] truncate">
                            {tutor.displayName}
                          </p>
                          <span
                            className={`text-[10px] font-semibold ${
                              isOnline ? 'text-[var(--fc-green)]' : 'text-[var(--fc-text-muted)]'
                            }`}
                          >
                            {isOnline ? 'Online' : tutor.onlineStatus === 'in_call' ? 'In call' : 'Offline'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--fc-text-muted)] fc-mono truncate">
                          {tutor.subscribersCount || 0} subs · {avg > 0 ? `${avg.toFixed(1)}★` : 'New'} · 1st call free
                        </p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 pl-7">
                      <button
                        type="button"
                        onClick={() => onOpenExpertProfile(tutor.tutorId)}
                        className="fc-btn-secondary h-8 px-3 rounded-full text-[11px] flex-1"
                      >
                        View profile
                      </button>
                      <button
                        type="button"
                        onClick={() => onStartTutorSession(tutor, 'video', tutor.topics[0])}
                        className="fc-btn-primary h-8 px-3 rounded-full text-[11px] inline-flex items-center gap-1"
                      >
                        <Video className="w-3 h-3" />
                        Call
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="fc-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--fc-text)] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[var(--fc-accent)]" />
              Your Study Progress
            </h2>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-semibold text-[var(--fc-accent)] hover:underline"
            >
              Practice
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center bg-[var(--fc-surface-elevated)] p-2.5 rounded-xl border border-[var(--fc-border)]">
            <div>
              <p className="fc-mono text-sm font-bold text-[var(--fc-text)]">{savedPostIds.length}</p>
              <p className="text-[10px] text-[var(--fc-text-muted)]">Saved</p>
            </div>
            <div>
              <p className="fc-mono text-sm font-bold text-[var(--fc-green)]">{studiedCount}</p>
              <p className="text-[10px] text-[var(--fc-text-muted)]">Studied</p>
            </div>
            <div>
              <p className="fc-mono text-sm font-bold text-[var(--fc-accent)]">
                {masteredCardsCount}/{STARTER_FLASHCARDS.length}
              </p>
              <p className="text-[10px] text-[var(--fc-text-muted)]">Cards</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenLibrary}
            className="fc-btn-secondary w-full h-9 text-xs inline-flex items-center justify-center gap-1.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
            Drill flashcards & guides
          </button>
        </div>

        <div className="fc-card overflow-hidden">
          <div className="relative aspect-[16/9]">
            <img
              src={COMMUNITY_SPACES[3].imageUrl}
              alt="Live Fire Counsel tutor session"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
            <div className="absolute bottom-3 left-3.5 right-3.5 space-y-1">
              <p className="text-sm font-semibold text-white">Live Fire Counsel Coaching</p>
              <p className="text-[11px] text-white/80">
                Free first contact with verified tutors. Subscribe to study their guides and posts.
              </p>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
