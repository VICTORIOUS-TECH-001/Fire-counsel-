import React, { useEffect, useMemo, useState } from 'react';
import type { CoachUser as User } from '../types';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bookmark,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Shuffle,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  CURATED_STUDY_GUIDES,
  STARTER_FLASHCARDS,
  type CuratedStudyGuide,
  type FlashcardItem,
} from '../data/studyDecks';
import { fetchStudyMaterialContent } from '../lib/coachApi';
import {
  ADMIN_EMAIL,
  STUDY_TOPICS,
  formatRelativeTime,
  type StudyMaterial,
  type StudyMaterialBody,
  type Subscription,
  type TutorProfile,
} from '../types';

type HubMode = 'library' | 'flashcards';
type LibraryFilter = 'all' | 'unlocked' | 'bookmarked' | 'studied';

interface StudyHubViewProps {
  user: User | null;
  materials: StudyMaterial[];
  loadingMaterials: boolean;
  tutors: TutorProfile[];
  mySubscriptions: Subscription[];
  bookmarkedMaterialIds: string[];
  studiedMaterialIds: string[];
  masteredCardIds: string[];
  customCards: FlashcardItem[];
  onToggleBookmarkMaterial: (id: string) => void;
  onToggleStudiedMaterial: (id: string) => void;
  onUpdateMasteredCards: (next: string[]) => void;
  onAddCustomCard: (card: FlashcardItem) => void;
  onDeleteCustomCard: (id: string) => void;
  onOpenExpertProfile: (tutorId: string) => void;
  onSignIn: () => void;
}

export function StudyHubView({
  user,
  materials,
  loadingMaterials,
  tutors,
  mySubscriptions,
  bookmarkedMaterialIds,
  studiedMaterialIds,
  masteredCardIds,
  customCards,
  onToggleBookmarkMaterial,
  onToggleStudiedMaterial,
  onUpdateMasteredCards,
  onAddCustomCard,
  onDeleteCustomCard,
  onOpenExpertProfile,
  onSignIn,
}: StudyHubViewProps) {
  const [hubMode, setHubMode] = useState<HubMode>('library');
  const [search, setSearch] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('All');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>('all');

  // Study Material reader state
  const [openMaterialId, setOpenMaterialId] = useState<string | null>(null);
  const [materialBodies, setMaterialBodies] = useState<Record<string, StudyMaterialBody>>({});
  const [loadingBodyId, setLoadingBodyId] = useState<string | null>(null);
  const [readerError, setReaderError] = useState('');
  const [openGuideId, setOpenGuideId] = useState<string | null>(CURATED_STUDY_GUIDES[0].id);

  // Flashcard lab state
  const [cardTopic, setCardTopic] = useState('All');
  const [showUnmasteredOnly, setShowUnmasteredOnly] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [showCardForm, setShowCardForm] = useState(false);
  const [newTopic, setNewTopic] = useState<string>(STUDY_TOPICS[1]);
  const [newPrompt, setNewPrompt] = useState('');
  const [newAuthority, setNewAuthority] = useState('');
  const [newAnswer, setNewAnswer] = useState('');
  const [newTip, setNewTip] = useState('');

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const activeSubTutorIds = useMemo(
    () => new Set(mySubscriptions.filter((s) => s.status === 'active').map((s) => s.tutorId)),
    [mySubscriptions]
  );

  const tutorById = useMemo(() => {
    const map = new Map<string, TutorProfile>();
    for (const t of tutors) map.set(t.tutorId, t);
    return map;
  }, [tutors]);

  function isMaterialUnlocked(mat: StudyMaterial): boolean {
    if (!mat.isSubscriberOnly) return true;
    if (isAdmin) return true;
    if (user && mat.tutorId === user.uid) return true;
    return activeSubTutorIds.has(mat.tutorId);
  }

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return materials.filter((mat) => {
      if (selectedTopic !== 'All' && mat.topic.toLowerCase() !== selectedTopic.toLowerCase()) {
        return false;
      }
      if (libraryFilter === 'unlocked' && !isMaterialUnlocked(mat)) return false;
      if (libraryFilter === 'bookmarked' && !bookmarkedMaterialIds.includes(mat.id)) return false;
      if (libraryFilter === 'studied' && !studiedMaterialIds.includes(mat.id)) return false;
      if (!q) return true;
      return (
        mat.title.toLowerCase().includes(q) ||
        mat.summary.toLowerCase().includes(q) ||
        mat.topic.toLowerCase().includes(q) ||
        mat.tutorName.toLowerCase().includes(q)
      );
    });
  }, [materials, search, selectedTopic, libraryFilter, bookmarkedMaterialIds, studiedMaterialIds, activeSubTutorIds, user, isAdmin]);

  const filteredGuides = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CURATED_STUDY_GUIDES.filter((g) => {
      if (selectedTopic !== 'All' && g.topic.toLowerCase() !== selectedTopic.toLowerCase()) {
        return false;
      }
      if (libraryFilter === 'bookmarked' && !bookmarkedMaterialIds.includes(g.id)) return false;
      if (libraryFilter === 'studied' && !studiedMaterialIds.includes(g.id)) return false;
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.summary.toLowerCase().includes(q) ||
        g.topic.toLowerCase().includes(q)
      );
    });
  }, [search, selectedTopic, libraryFilter, bookmarkedMaterialIds, studiedMaterialIds]);

  const allFlashcards = useMemo(
    () => [...customCards, ...STARTER_FLASHCARDS],
    [customCards]
  );

  const deckCards = useMemo(() => {
    let list = allFlashcards.filter((c) => {
      if (cardTopic !== 'All' && c.topic.toLowerCase() !== cardTopic.toLowerCase()) return false;
      if (showUnmasteredOnly && masteredCardIds.includes(c.id)) return false;
      return true;
    });
    if (shuffleSeed > 0) {
      list = [...list];
      for (let i = list.length - 1; i > 0; i--) {
        const j = (i * 7 + shuffleSeed * 13) % (i + 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
    }
    return list;
  }, [allFlashcards, cardTopic, showUnmasteredOnly, masteredCardIds, shuffleSeed]);

  const safeCardIndex = deckCards.length > 0 ? Math.min(cardIndex, deckCards.length - 1) : 0;
  const activeCard = deckCards[safeCardIndex] || null;

  useEffect(() => {
    if (hubMode !== 'flashcards' || showCardForm) return;
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((v) => !v);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsFlipped(false);
        setCardIndex((prev) => (deckCards.length > 0 ? (prev + 1) % deckCards.length : 0));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsFlipped(false);
        setCardIndex((prev) =>
          deckCards.length > 0 ? (prev - 1 + deckCards.length) % deckCards.length : 0
        );
      } else if (e.key === '1' && activeCard) {
        gradeCard(activeCard.id, false);
      } else if (e.key === '2' && activeCard) {
        gradeCard(activeCard.id, true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hubMode, showCardForm, deckCards.length, activeCard]);

  async function handleOpenMaterial(mat: StudyMaterial) {
    setReaderError('');
    if (openMaterialId === mat.id) {
      setOpenMaterialId(null);
      return;
    }
    setOpenMaterialId(mat.id);
    if (!isMaterialUnlocked(mat) || materialBodies[mat.id]) return;

    setLoadingBodyId(mat.id);
    try {
      const body = await fetchStudyMaterialContent(mat.id);
      if (body) {
        setMaterialBodies((prev) => ({ ...prev, [mat.id]: body }));
      }
    } catch (err) {
      setReaderError(err instanceof Error ? err.message : 'Unable to load full study notes.');
    } finally {
      setLoadingBodyId(null);
    }
  }

  function downloadStudySheet(title: string, meta: string, content: string) {
    const blob = new Blob([`${title}\n${meta}\n${'='.repeat(48)}\n\n${content}\n`], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function gradeCard(cardId: string, mastered: boolean) {
    const exists = masteredCardIds.includes(cardId);
    if (mastered && !exists) {
      onUpdateMasteredCards([...masteredCardIds, cardId]);
    } else if (!mastered && exists) {
      onUpdateMasteredCards(masteredCardIds.filter((id) => id !== cardId));
    }
    setIsFlipped(false);
    if (deckCards.length > 1) {
      setCardIndex((prev) => (prev + 1) % deckCards.length);
    }
  }

  function handleCreateCard(e: React.FormEvent) {
    e.preventDefault();
    if (!newPrompt.trim() || !newAnswer.trim()) return;
    onAddCustomCard({
      id: `custom_${Date.now().toString(36)}`,
      topic: newTopic,
      prompt: newPrompt.trim(),
      authority: newAuthority.trim() || 'Personal Study Note',
      answer: newAnswer.trim(),
      examTip: newTip.trim() || 'Link directly to the problem facts during application.',
      isCustom: true,
    });
    setNewPrompt('');
    setNewAuthority('');
    setNewAnswer('');
    setNewTip('');
    setShowCardForm(false);
    setCardTopic('All');
    setCardIndex(0);
    setIsFlipped(false);
  }

  const masteredCount = allFlashcards.filter((c) => masteredCardIds.includes(c.id)).length;
  const masteryPct = allFlashcards.length > 0 ? Math.round((masteredCount / allFlashcards.length) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Compact Header & Mode Switch */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="fc-display text-3xl sm:text-4xl font-semibold text-[var(--fc-text)] text-balance">
            Study Library & Active Recall
          </h1>
          <p className="text-[15px] text-[var(--fc-text-secondary)] max-w-2xl">
            Browse verified tutor study guides across every subject, track reading progress, and drill landmark authorities with active-recall flashcards.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-2xl border border-[var(--fc-border)] bg-[var(--fc-surface)] shrink-0 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setHubMode('library')}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              hubMode === 'library'
                ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                : 'text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Study Library
          </button>
          <button
            type="button"
            onClick={() => setHubMode('flashcards')}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
              hubMode === 'flashcards'
                ? 'bg-[var(--fc-accent-soft)] text-[var(--fc-accent)]'
                : 'text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
            }`}
          >
            <Layers className="w-4 h-4" />
            Flashcard Lab
            <span className="fc-mono text-[11px] opacity-80">
              {masteredCount}/{allFlashcards.length}
            </span>
          </button>
        </div>
      </div>

      {/* Study Progress Summary Strip */}
      <div className="fc-card p-4 grid grid-cols-2 sm:grid-cols-4 gap-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--fc-border)]">
        <div className="pt-1 sm:pt-0 sm:pr-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Tutor Materials
          </p>
          <p className="fc-mono text-xl font-bold text-[var(--fc-text)] mt-0.5">
            {materials.length + CURATED_STUDY_GUIDES.length}
          </p>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Guides Studied
          </p>
          <p className="fc-mono text-xl font-bold text-[var(--fc-green)] mt-0.5">
            {studiedMaterialIds.length}
          </p>
        </div>
        <div className="pt-2 sm:pt-0 sm:px-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            Bookmarked
          </p>
          <p className="fc-mono text-xl font-bold text-[var(--fc-accent)] mt-0.5">
            {bookmarkedMaterialIds.length}
          </p>
        </div>
        <div className="pt-2 sm:pt-0 sm:pl-4">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
            <span>Deck Mastery</span>
            <span className="fc-mono text-[var(--fc-text)]">{masteryPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-[var(--fc-bg-secondary)] overflow-hidden mt-2">
            <div
              className="h-full bg-[var(--fc-accent)] transition-all duration-300"
              style={{ width: `${masteryPct}%` }}
            />
          </div>
        </div>
      </div>

      {hubMode === 'library' ? (
        <div className="space-y-5">
          {/* Library Filter Controls */}
          <div className="fc-card p-4 flex flex-col lg:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search case briefs, exam outlines, topics, or tutor names..."
                className="fc-input w-full h-11 pl-10 pr-4 text-sm"
              />
            </div>

            <select
              aria-label="Filter library by topic"
              value={selectedTopic}
              onChange={(e) => setSelectedTopic(e.target.value)}
              className="fc-input h-11 px-3.5 text-sm lg:w-52 cursor-pointer"
            >
              <option value="All">All subjects</option>
              {STUDY_TOPICS.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 overflow-x-auto fc-scrollbar-hide">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'unlocked', label: 'Unlocked' },
                  { id: 'bookmarked', label: 'Saved' },
                  { id: 'studied', label: 'Studied' },
                ] as { id: LibraryFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setLibraryFilter(f.id)}
                  className={`h-11 px-3.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    libraryFilter === f.id
                      ? 'bg-[var(--fc-accent-soft)] border-[var(--fc-accent-border)] text-[var(--fc-accent)]'
                      : 'bg-[var(--fc-surface-elevated)] border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {readerError && (
            <div className="p-3.5 rounded-xl border border-[var(--fc-red)]/40 bg-[var(--fc-red-soft)] text-xs text-[var(--fc-red)]">
              {readerError}
            </div>
          )}

          {/* Tutor-Published Study Materials */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                Tutor-Published Study Materials ({filteredMaterials.length})
              </h2>
              {!user && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="text-xs font-semibold text-[var(--fc-accent)] hover:underline"
                >
                  Sign in to access subscriptions
                </button>
              )}
            </div>

            {loadingMaterials ? (
              <div className="fc-card p-8 text-center text-sm text-[var(--fc-text-secondary)]">
                Loading tutor study library...
              </div>
            ) : filteredMaterials.length === 0 ? (
              <div className="fc-card p-6 text-center space-y-2">
                <p className="text-sm font-semibold text-[var(--fc-text)]">
                  {materials.length === 0
                    ? 'Tutors have not published study notes yet'
                    : 'No tutor materials match your current filter'}
                </p>
                <p className="text-xs text-[var(--fc-text-secondary)] max-w-md mx-auto">
                  Verified tutors publish case briefs and outlines from their Profile Studio. Meanwhile, study the foundational IRAC guides below or practice with flashcards.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredMaterials.map((mat) => {
                  const unlocked = isMaterialUnlocked(mat);
                  const isOpen = openMaterialId === mat.id;
                  const isBookmarked = bookmarkedMaterialIds.includes(mat.id);
                  const isStudied = studiedMaterialIds.includes(mat.id);
                  const body = materialBodies[mat.id];
                  const tutor = tutorById.get(mat.tutorId);

                  return (
                    <article key={mat.id} className="fc-card p-5 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-[var(--fc-text-muted)]">
                              <span className="font-semibold text-[var(--fc-accent)]">{mat.topic}</span>
                              <span aria-hidden="true"> · </span>
                              <button
                                type="button"
                                onClick={() => onOpenExpertProfile(mat.tutorId)}
                                className="hover:underline text-[var(--fc-text-secondary)]"
                              >
                                {mat.tutorName}
                              </button>
                              <span aria-hidden="true"> · </span>
                              <span>{formatRelativeTime(mat.createdAt)}</span>
                            </p>
                            <h3 className="text-base font-semibold text-[var(--fc-text)] leading-snug mt-1">
                              {mat.title}
                            </h3>
                          </div>

                          <button
                            type="button"
                            onClick={() => onToggleBookmarkMaterial(mat.id)}
                            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark material'}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                              isBookmarked
                                ? 'text-[var(--fc-accent)] bg-[var(--fc-accent-soft)]'
                                : 'text-[var(--fc-text-muted)] hover:text-[var(--fc-text)]'
                            }`}
                          >
                            <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
                          </button>
                        </div>

                        <p className="text-sm text-[var(--fc-text-secondary)] leading-relaxed">
                          {mat.summary}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-[var(--fc-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[var(--fc-text-muted)]">
                          {unlocked ? (
                            <Unlock className="w-3.5 h-3.5 text-[var(--fc-green)]" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[var(--fc-accent)]" />
                          )}
                          {mat.isSubscriberOnly
                            ? unlocked
                              ? 'Subscriber access unlocked'
                              : `Subscribers only${tutor?.subscriptionFee ? ` ($${tutor.subscriptionFee}/mo)` : ''}`
                            : 'Open study preview'}
                          {mat.hasAttachment ? ' · File attached' : ''}
                        </span>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onToggleStudiedMaterial(mat.id)}
                            className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${
                              isStudied
                                ? 'border-[var(--fc-green)]/40 bg-[var(--fc-green-soft)] text-[var(--fc-green)]'
                                : 'border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {isStudied ? 'Studied' : 'Mark studied'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenMaterial(mat)}
                            className="fc-btn-secondary h-8 px-3 text-xs whitespace-nowrap"
                          >
                            {isOpen ? 'Close' : unlocked ? 'Read notes' : 'Unlock'}
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="pt-3 border-t border-[var(--fc-border)] space-y-3">
                          {!unlocked ? (
                            <div className="fc-card-elevated p-4 space-y-2.5">
                              <p className="text-xs text-[var(--fc-text-secondary)]">
                                Subscribe to {mat.tutorName} on their Expert Profile to read full lecture notes and download attachments. First-contact coaching calls remain free.
                              </p>
                              <button
                                type="button"
                                onClick={() => onOpenExpertProfile(mat.tutorId)}
                                className="fc-btn-primary h-9 px-4 text-xs"
                              >
                                View {mat.tutorName}’s profile
                              </button>
                            </div>
                          ) : loadingBodyId === mat.id ? (
                            <p className="text-xs text-[var(--fc-text-muted)]">Loading full study notes...</p>
                          ) : body ? (
                            <div className="space-y-3">
                              <div className="text-sm leading-relaxed text-[var(--fc-text)] whitespace-pre-wrap break-words bg-[var(--fc-surface-elevated)] p-4 rounded-xl border border-[var(--fc-border)]">
                                {body.content}
                              </div>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                {body.attachmentUrl ? (
                                  <a
                                    href={body.attachmentUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--fc-accent)] hover:underline"
                                  >
                                    <FileText className="w-4 h-4" />
                                    {body.attachmentName || 'Open attachment'}
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : (
                                  <span />
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadStudySheet(
                                      mat.title,
                                      `${mat.topic} · By ${mat.tutorName}`,
                                      body.content
                                    )
                                  }
                                  className="text-xs font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-accent)] inline-flex items-center gap-1"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Download .txt
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--fc-text-muted)]">No notes attached.</p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Foundational Core Curriculum Guides */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
              Foundational Study Guides ({filteredGuides.length})
            </h2>

            <div className="space-y-3">
              {filteredGuides.map((guide: CuratedStudyGuide) => {
                const isOpen = openGuideId === guide.id;
                const isBookmarked = bookmarkedMaterialIds.includes(guide.id);
                const isStudied = studiedMaterialIds.includes(guide.id);
                const fullText = guide.sections
                  .map((s) => `${s.heading}\n${s.body}`)
                  .join('\n\n');

                return (
                  <article key={guide.id} className="fc-card p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-xs text-[var(--fc-text-muted)]">
                          <span className="font-semibold text-[var(--fc-accent)]">{guide.topic}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{guide.authorLabel}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="fc-mono">{guide.readMinutes} min read</span>
                        </p>
                        <h3 className="fc-display text-lg sm:text-xl font-semibold text-[var(--fc-text)] leading-snug">
                          {guide.title}
                        </h3>
                        <p className="text-sm text-[var(--fc-text-secondary)] leading-relaxed">
                          {guide.summary}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleBookmarkMaterial(guide.id)}
                        aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark guide'}
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                          isBookmarked
                            ? 'text-[var(--fc-accent)] bg-[var(--fc-accent-soft)]'
                            : 'text-[var(--fc-text-muted)] hover:text-[var(--fc-text)]'
                        }`}
                      >
                        <Bookmark className={`w-4 h-4 ${isBookmarked ? 'fill-current' : ''}`} />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--fc-border)]">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onToggleStudiedMaterial(guide.id)}
                          className={`h-8 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${
                            isStudied
                              ? 'border-[var(--fc-green)]/40 bg-[var(--fc-green-soft)] text-[var(--fc-green)]'
                              : 'border-[var(--fc-border)] text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {isStudied ? 'Studied' : 'Mark studied'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadStudySheet(guide.title, `${guide.topic} · ${guide.authorLabel}`, fullText)
                          }
                          className="h-8 px-2.5 rounded-lg border border-[var(--fc-border)] text-[11px] font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] inline-flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export .txt
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setOpenGuideId(isOpen ? null : guide.id)}
                        className="fc-btn-secondary h-8 px-3.5 text-xs"
                      >
                        {isOpen ? 'Collapse guide' : 'Read full guide'}
                      </button>
                    </div>

                    {isOpen && (
                      <div className="pt-3 border-t border-[var(--fc-border)] grid grid-cols-1 md:grid-cols-2 gap-3">
                        {guide.sections.map((sec) => (
                          <div
                            key={sec.heading}
                            className="fc-card-elevated p-4 space-y-1.5"
                          >
                            <h4 className="text-sm font-semibold text-[var(--fc-text)]">
                              {sec.heading}
                            </h4>
                            <p className="text-sm leading-relaxed text-[var(--fc-text-secondary)]">
                              {sec.body}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        /* Active-Recall Flashcard & Case Brief Practice Lab (2-Zone Education Sandbox) */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Deck Controls (<= 25% weight on desktop) */}
          <aside className="lg:col-span-4 fc-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-[var(--fc-accent)]" />
                <h2 className="text-sm font-semibold text-[var(--fc-text)]">Practice Deck</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowCardForm((v) => !v)}
                className="text-xs font-semibold text-[var(--fc-accent)] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                {showCardForm ? 'Close' : 'New card'}
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--fc-text-secondary)]">
                Subject filter
              </label>
              <select
                value={cardTopic}
                onChange={(e) => {
                  setCardTopic(e.target.value);
                  setCardIndex(0);
                  setIsFlipped(false);
                }}
                className="fc-input w-full h-10 px-3 text-sm cursor-pointer"
              >
                <option value="All">All subjects ({allFlashcards.length})</option>
                {Array.from(new Set(allFlashcards.map((c) => c.topic))).map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--fc-text-secondary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showUnmasteredOnly}
                onChange={(e) => {
                  setShowUnmasteredOnly(e.target.checked);
                  setCardIndex(0);
                  setIsFlipped(false);
                }}
                className="accent-[var(--fc-accent)]"
              />
              Focus on unmastered cards only
            </label>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShuffleSeed((s) => s + 1);
                  setCardIndex(0);
                  setIsFlipped(false);
                }}
                className="fc-btn-secondary h-9 px-3 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Shuffle
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateMasteredCards([]);
                  setCardIndex(0);
                  setIsFlipped(false);
                }}
                className="fc-btn-secondary h-9 px-3 text-xs inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset progress
              </button>
            </div>

            <div className="pt-3 border-t border-[var(--fc-border)] space-y-1 text-xs text-[var(--fc-text-muted)]">
              <p className="font-medium text-[var(--fc-text-secondary)]">Keyboard shortcuts</p>
              <p className="fc-mono text-[11px]">
                Space · Flip · 1 Review · 2 Got it · ←/→ Next
              </p>
            </div>

            {showCardForm && (
              <form
                onSubmit={handleCreateCard}
                className="pt-3 border-t border-[var(--fc-border)] space-y-2.5"
              >
                <p className="text-xs font-semibold text-[var(--fc-text)]">Add custom flashcard</p>
                <select
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  className="fc-input w-full h-9 px-2.5 text-xs"
                >
                  {STUDY_TOPICS.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  maxLength={220}
                  value={newPrompt}
                  onChange={(e) => setNewPrompt(e.target.value)}
                  placeholder="Question or principle prompt..."
                  className="fc-input w-full h-9 px-3 text-xs"
                />
                <input
                  type="text"
                  maxLength={140}
                  value={newAuthority}
                  onChange={(e) => setNewAuthority(e.target.value)}
                  placeholder="Case authority / statute (optional)"
                  className="fc-input w-full h-9 px-3 text-xs"
                />
                <textarea
                  rows={3}
                  required
                  maxLength={600}
                  value={newAnswer}
                  onChange={(e) => setNewAnswer(e.target.value)}
                  placeholder="Direct rule / answer..."
                  className="fc-input w-full p-2.5 text-xs"
                />
                <input
                  type="text"
                  maxLength={200}
                  value={newTip}
                  onChange={(e) => setNewTip(e.target.value)}
                  placeholder="Exam application tip (optional)"
                  className="fc-input w-full h-9 px-3 text-xs"
                />
                <button type="submit" className="fc-btn-primary w-full h-9 text-xs">
                  Save flashcard
                </button>
              </form>
            )}
          </aside>

          {/* Main Interactive Flashcard Stage */}
          <div className="lg:col-span-8 space-y-4">
            {!activeCard ? (
              <div className="fc-card p-10 text-center space-y-3">
                <CheckCircle2 className="w-9 h-9 mx-auto text-[var(--fc-green)]" />
                <h2 className="fc-display text-2xl font-semibold text-[var(--fc-text)]">
                  All cards mastered in this view
                </h2>
                <p className="text-sm text-[var(--fc-text-secondary)] max-w-md mx-auto">
                  Switch off "Focus on unmastered cards only" or reset your deck progress to drill these principles again.
                </p>
                <button
                  type="button"
                  onClick={() => setShowUnmasteredOnly(false)}
                  className="fc-btn-primary h-10 px-5 text-sm"
                >
                  Show full deck
                </button>
              </div>
            ) : (
              <div className="fc-card p-5 sm:p-7 space-y-5">
                <div className="flex items-center justify-between gap-2 text-xs text-[var(--fc-text-muted)]">
                  <span>
                    <span className="font-semibold text-[var(--fc-accent)]">{activeCard.topic}</span>
                    {activeCard.isCustom ? ' · Personal card' : ''}
                    {masteredCardIds.includes(activeCard.id) ? ' · Mastered' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {activeCard.isCustom && (
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCustomCard(activeCard.id);
                          setCardIndex(0);
                          setIsFlipped(false);
                        }}
                        aria-label="Delete custom card"
                        className="p-1 text-[var(--fc-text-muted)] hover:text-[var(--fc-red)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="fc-mono font-semibold text-[var(--fc-text)]">
                      {safeCardIndex + 1} / {deckCards.length}
                    </span>
                  </div>
                </div>

                {/* Click-to-flip Recall Card */}
                <button
                  type="button"
                  onClick={() => setIsFlipped((v) => !v)}
                  className="w-full text-left fc-card-elevated p-6 sm:p-8 min-h-[260px] flex flex-col justify-between gap-4 hover:border-[var(--fc-accent-border)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fc-accent)]"
                >
                  {!isFlipped ? (
                    <>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                        Prompt · Tap to reveal authority & answer
                      </span>
                      <p className="fc-display text-xl sm:text-2xl font-semibold text-[var(--fc-text)] leading-snug text-balance">
                        {activeCard.prompt}
                      </p>
                      <span className="text-xs text-[var(--fc-accent)] font-medium">
                        Reveal answer →
                      </span>
                    </>
                  ) : (
                    <div className="space-y-4 w-full">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-accent)]">
                          Controlling Authority
                        </span>
                        <p className="text-sm font-semibold text-[var(--fc-text)]">
                          {activeCard.authority}
                        </p>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-text-muted)]">
                          Rule / Answer
                        </span>
                        <p className="text-[15px] leading-relaxed text-[var(--fc-text)] whitespace-pre-wrap">
                          {activeCard.answer}
                        </p>
                      </div>

                      <div className="pt-3 border-t border-[var(--fc-border)] space-y-1">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fc-green)]">
                          Exam Application Tip
                        </span>
                        <p className="text-xs leading-relaxed text-[var(--fc-text-secondary)]">
                          {activeCard.examTip}
                        </p>
                      </div>
                    </div>
                  )}
                </button>

                {/* Recall Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsFlipped(false);
                        setCardIndex((prev) => (prev - 1 + deckCards.length) % deckCards.length);
                      }}
                      aria-label="Previous card"
                      className="fc-btn-secondary h-10 w-10 inline-flex items-center justify-center"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsFlipped(false);
                        setCardIndex((prev) => (prev + 1) % deckCards.length);
                      }}
                      aria-label="Next card"
                      className="fc-btn-secondary h-10 w-10 inline-flex items-center justify-center"
                    >
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => gradeCard(activeCard.id, false)}
                      className="fc-btn-secondary h-10 px-4 text-xs"
                    >
                      Review again (1)
                    </button>
                    <button
                      type="button"
                      onClick={() => gradeCard(activeCard.id, true)}
                      className="fc-btn-primary h-10 px-4 text-xs inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Got it (2)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
