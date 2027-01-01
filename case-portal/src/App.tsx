import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Flame, RotateCcw, Search, Settings2, X } from 'lucide-react';
import {
  CaseComment,
  CaseSubject,
  SAMPLE_CASES,
  SUBJECT_FILTERS,
  type LegalCase,
} from './data/cases';
import { CaseCard } from './components/CaseCard';
import { CaseViewerModal } from './components/CaseViewerModal';
import { CaseStudio } from './components/CaseStudio';
import { OfflineLibrary } from './components/OfflineLibrary';
import { getAvailableCases, slugifyCase, syncPublishedCases } from './lib/caseStore';
import { fetchPublishedCaseBySlug } from './lib/publishedCases';

type FilterTab = 'All' | CaseSubject | 'Saved';

const STORAGE_KEYS = {
  saved: 'fc_case_portal_saved',
  likes: 'fc_case_portal_likes',
  commentLikes: 'fc_case_portal_comment_likes',
  comments: 'fc_case_portal_user_comments',
};

function initialSearchQuery(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  // Legacy server-rendered topic/search links remain useful after the canonical
  // redirect to the React portal.
  return params.get('q') || params.get('topic') || '';
}

function readStoredIds(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredComments(): Record<string, CaseComment[]> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.comments);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export default function App() {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [activeFilter, setActiveFilter] = useState<FilterTab>('All');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [cases, setCases] = useState<LegalCase[]>(SAMPLE_CASES);
  const [studioOpen, setStudioOpen] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('studio') === '1'
      || window.location.hash === '#studio';
  });
  const [savedIds, setSavedIds] = useState<Set<string>>(
    () => new Set(readStoredIds(STORAGE_KEYS.saved))
  );
  const [likedIds, setLikedIds] = useState<Set<string>>(
    () => new Set(readStoredIds(STORAGE_KEYS.likes))
  );
  const [likedCommentIds, setLikedCommentIds] = useState<Set<string>>(
    () => new Set(readStoredIds(STORAGE_KEYS.commentLikes))
  );
  const [userComments, setUserComments] = useState<Record<string, CaseComment[]>>(
    () => readStoredComments()
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState('Checking for published case updates…');

  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const requestedSlugRef = useRef<string | null>(null);

  const refreshCases = async () => {
    try {
      const records = await getAvailableCases();
      setCases(records);
    } catch {
      // Keep the current library visible if browser storage is blocked.
    }
  };

  useEffect(() => {
    let active = true;
    getAvailableCases()
      .then((records) => {
        if (active) setCases(records);
      })
      .catch(() => {
        // The bundled cases remain searchable if browser storage is blocked.
      });
    return () => { active = false; };
  }, []);

  // Every visit is also an offline-library refresh. A failed request keeps the
  // last good snapshot; a successful response replaces stale published records.
  useEffect(() => {
    let active = true;
    const synchronize = async () => {
      if (!navigator.onLine) {
        if (active) setSyncStatus('Offline · showing the cases downloaded on this device.');
        return;
      }
      if (active) setSyncStatus('Updating the offline case library…');
      try {
        const result = await syncPublishedCases();
        if (!active) return;
        setCases(result.snapshot.cases);
        window.dispatchEvent(new CustomEvent('fire-counsel:cases-synced', { detail: { snapshot: result.snapshot } }));
        setSyncStatus(`Offline library updated: ${result.snapshot.cases.length} cases, ${result.pdfFilesCached} judgment PDFs available.`);
      } catch (error) {
        if (!active) return;
        setSyncStatus(error instanceof Error ? `${error.message} Showing the last downloaded library.` : 'Could not update · showing the last downloaded library.');
        try {
          const records = await getAvailableCases();
          if (active) setCases(records);
        } catch { /* keep the current library visible */ }
      }
    };
    void synchronize();
    const onOnline = () => { void synchronize(); };
    window.addEventListener('online', onOnline);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Open a shared case link directly from the same offline library.
  useEffect(() => {
    const match = window.location.pathname.match(/^\/cases\/([^/]+)\/?$/);
    if (!match || !cases.length) return;
    let slug = match[1];
    try { slug = decodeURIComponent(slug); } catch { /* keep the raw slug */ }
    const matchByTitle = cases.find((item) => slugifyCase(item.title) === slug);
    const found = cases.find((item) => item.id === slug) || matchByTitle;
    if (found) {
      requestedSlugRef.current = null;
      setSelectedCaseId(found.id);
      return;
    }
    if (requestedSlugRef.current === slug) return;
    requestedSlugRef.current = slug;
    void fetchPublishedCaseBySlug(slug)
      .then((record) => {
        if (!record) return;
        setCases((previous) => [record, ...previous.filter((item) => item.id !== record.id)]);
        setSelectedCaseId(record.id);
      })
      .catch(() => {
        requestedSlugRef.current = null;
      });
  }, [cases]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.saved, JSON.stringify([...savedIds]));
  }, [savedIds]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.likes, JSON.stringify([...likedIds]));
  }, [likedIds]);

  useEffect(() => {
    window.localStorage.setItem(
      STORAGE_KEYS.commentLikes,
      JSON.stringify([...likedCommentIds])
    );
  }, [likedCommentIds]);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.comments, JSON.stringify(userComments));
  }, [userComments]);

  // Quick "/" shortcut to focus search when not typing in an input
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (event.key === '/' && !isEditable && !selectedCaseId) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCaseId]);

  const showToast = (message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 2200);
  };

  const handleToggleSave = (caseId: string) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) {
        next.delete(caseId);
        showToast('Removed from saved cases');
      } else {
        next.add(caseId);
        showToast('Saved to your study list');
      }
      return next;
    });
  };

  const handleToggleLike = (caseId: string) => {
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (next.has(caseId)) {
        next.delete(caseId);
      } else {
        next.add(caseId);
      }
      return next;
    });
  };

  const handleToggleCommentLike = (commentId: string) => {
    setLikedCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  };

  const handleAddComment = (caseId: string, text: string) => {
    const newComment: CaseComment = {
      id: `user-${Date.now()}`,
      author: 'You',
      handle: '@law_student',
      role: 'Fire Counsel Member',
      avatarInitials: 'FC',
      avatarBg: '#EA580C',
      text,
      timestamp: 'Just now',
      likes: 0,
    };
    setUserComments((prev) => ({
      ...prev,
      [caseId]: [newComment, ...(prev[caseId] ?? [])],
    }));
    showToast('Case note posted');
  };

  const handleCopyText = (label: string, text: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    showToast(label);
  };

  const filteredCases = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return cases.filter((item) => {
      if (activeFilter === 'Saved' && !savedIds.has(item.id)) return false;
      if (
        activeFilter !== 'All' &&
        activeFilter !== 'Saved' &&
        item.subject !== activeFilter
      ) {
        return false;
      }

      if (!query) return true;

      const haystack = [
        item.title,
        item.citation,
        item.court,
        item.subject,
        item.jurisdiction,
        item.judges,
        item.headlinePrinciple,
        item.summaryHook,
        item.ratio,
        String(item.year),
        ...item.facts,
        ...item.issues,
        ...item.held,
        item.application.examFocus,
        ...item.application.examSteps,
        ...item.examKeywords,
        ...item.statutes,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [searchQuery, activeFilter, savedIds, cases]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? null,
    [selectedCaseId, cases]
  );

  const getCommentsForCase = (caseId: string): CaseComment[] => {
    const base = cases.find((c) => c.id === caseId)?.comments ?? [];
    const custom = userComments[caseId] ?? [];
    return [...custom, ...base];
  };

  const focusSearch = () => {
    setSelectedCaseId(null);
    searchInputRef.current?.focus();
    searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <div className="min-h-screen bg-[#050505] text-[#F5F5F5]">
      {/* Sticky Top Bar (3-zone contract: wordmark — concise nav links — 1 primary action) */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#080809]/92 backdrop-blur-md">
        <div className="mx-auto flex h-[64px] max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveFilter('All');
              setSearchQuery('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2.5 text-[17px] font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl fc-btn-gradient">
              <Flame className="h-4.5 w-4.5 text-white" aria-hidden="true" />
            </span>
            Fire Counsel
          </a>

          <nav
            aria-label="Case subjects"
            className="hidden md:flex items-center gap-6 text-[13.5px] font-medium text-[#A1A1AA]"
          >
            {(['All', 'Tort', 'Contract', 'Constitutional', 'Saved'] as FilterTab[]).map(
              (tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveFilter(tab)}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b-2 ${
                    activeFilter === tab
                      ? 'text-white border-[#FF8A00]'
                      : 'border-transparent hover:text-white'
                  }`}
                >
                  {tab === 'All' ? 'Explore' : tab === 'Saved' ? `Saved (${savedIds.size})` : tab}
                </button>
              )
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setStudioOpen(true)}
              aria-label="Open offline Case Studio"
              className="inline-flex min-h-[38px] items-center gap-2 rounded-full border border-white/10 px-3 py-2 text-[12px] font-semibold whitespace-nowrap text-[#D4D4D8] hover:border-[#FF8A00]/60 hover:text-[#FFB02E]"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Case Studio</span>
            </button>
            <button
              type="button"
              onClick={focusSearch}
              className="fc-btn-gradient inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-bold whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Search cases
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
        {/* Search & Intro Header */}
        <section className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-[28px] sm:text-[36px] font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
              Landmark Case Portal
            </h1>
            <p className="mt-1.5 text-[14.5px] text-[#A1A1AA] max-w-xl leading-relaxed">
              Search leading Nigerian and common law decisions, browse visual case cards, and tap any authority to read the full ratio and student notes.
            </p>
          </div>

          {/* Search Input Bar */}
          <div className="w-full lg:max-w-md">
            <label htmlFor="case-search-input" className="sr-only">
              Search legal cases by name, citation, court, or principle
            </label>
            <div className="relative flex items-center rounded-2xl bg-[#101012] border border-white/[0.11] px-4 py-1 focus-within:border-[#FF8A00] transition-colors">
              <Search className="h-4.5 w-4.5 shrink-0 text-[#FFB02E]" aria-hidden="true" />
              <input
                ref={searchInputRef}
                id="case-search-input"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Donoghue, Abacha, [1932], consent..."
                className="w-full bg-transparent px-3 py-3 text-[14px] text-white placeholder:text-[#777780] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#A1A1AA] hover:bg-white/[0.08] hover:text-white transition-colors"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </section>

        <OfflineLibrary onChanged={() => { void refreshCases(); }} syncStatus={syncStatus} />

        {/* Spotlight Square Case Strip (tap any square tile to open the case directly) */}
        <section aria-label="Quick access cases" className="mt-6">
          <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {cases.map((item) => {
              const saved = savedIds.has(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedCaseId(item.id)}
                  className="group flex w-[132px] sm:w-[154px] shrink-0 flex-col items-start text-left focus-visible:outline-none"
                >
                  <span
                    className={`block w-full rounded-xl p-[2px] transition-transform duration-200 group-hover:scale-[1.02] ${
                      saved
                        ? 'bg-gradient-to-tr from-[#FF9D00] via-[#FF7900] to-[#F04A00]'
                        : 'bg-gradient-to-tr from-white/25 via-white/10 to-[#FF8A00]/65'
                    }`}
                  >
                    <span className="relative block aspect-square w-full overflow-hidden rounded-[10px] border border-[#050505] bg-[#151518]">
                      <img
                        src={item.image}
                        alt={item.shortTitle}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-[center_20%] transition-transform duration-300 group-hover:scale-105"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-[#0B0B0D]/90 via-[#0B0B0D]/35 to-transparent"
                      />
                      <span className="absolute inset-x-2.5 bottom-2 text-[11px] font-medium text-[#FFB02E] tabular-nums">
                        {item.year}
                      </span>
                    </span>
                  </span>
                  <span className="mt-2.5 w-full px-0.5 text-[12.5px] font-semibold leading-snug text-[#F5F5F5] line-clamp-2 group-hover:text-[#FFB02E] transition-colors">
                    {item.shortTitle}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Interactive Filter Tabs & Result Count */}
        <section className="mt-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full">
            {SUBJECT_FILTERS.map((subject) => {
              const isActive = activeFilter === subject;
              return (
                <button
                  key={subject}
                  type="button"
                  onClick={() => setActiveFilter(subject)}
                  className={`shrink-0 rounded-full px-4 py-2 text-[12.5px] font-semibold whitespace-nowrap transition-all min-h-[38px] ${
                    isActive
                      ? 'fc-btn-gradient'
                      : 'bg-[#121215] text-[#C4C4CC] border border-white/[0.08] hover:border-white/20 hover:text-white'
                  }`}
                >
                  {subject}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setActiveFilter('Saved')}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[12.5px] font-semibold whitespace-nowrap transition-all min-h-[38px] tabular-nums ${
                activeFilter === 'Saved'
                  ? 'fc-btn-gradient'
                  : 'bg-[#121215] text-[#C4C4CC] border border-white/[0.08] hover:border-white/20 hover:text-white'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              Saved ({savedIds.size})
            </button>
          </div>

          <p className="text-[12.5px] text-[#A1A1AA] tabular-nums whitespace-nowrap">
            {filteredCases.length} {filteredCases.length === 1 ? 'case' : 'cases'} shown
          </p>
        </section>

        {/* Social Media Case Feed Grid */}
        {filteredCases.length > 0 ? (
          <section
            aria-label="Case feed"
            className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
          >
            {filteredCases.map((legalCase) => (
              <CaseCard
                key={legalCase.id}
                legalCase={legalCase}
                comments={getCommentsForCase(legalCase.id)}
                isSaved={savedIds.has(legalCase.id)}
                isLiked={likedIds.has(legalCase.id)}
                onOpen={(id) => setSelectedCaseId(id)}
                onToggleSave={handleToggleSave}
                onToggleLike={handleToggleLike}
                onShare={(item) => {
                  const shareText = `${item.title} ${item.citation} — ${item.headlinePrinciple}`;
                  if (navigator.share) {
                    navigator
                      .share({ title: item.title, text: shareText })
                      .catch(() => {});
                  } else {
                    handleCopyText('Case citation copied to share', shareText);
                  }
                }}
              />
            ))}
          </section>
        ) : (
          <section className="mt-10 flex flex-col items-center justify-center rounded-3xl border border-white/[0.08] bg-[#101012] px-6 py-16 text-center">
            <Search className="h-9 w-9 text-[#FF8A00]/70 mb-3" aria-hidden="true" />
            <h2 className="text-[18px] font-semibold text-white">
              {activeFilter === 'Saved'
                ? 'No saved cases yet'
                : 'No matching cases found'}
            </h2>
            <p className="mt-1.5 max-w-md text-[14px] text-[#A1A1AA]">
              {activeFilter === 'Saved'
                ? 'Tap Save on any case card to keep it in your personal revision list.'
                : 'Try searching by party name, citation year, court, or legal doctrine such as negligence or consent.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveFilter('All');
              }}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#17171B] border border-[#FF8A00]/50 px-5 py-2.5 text-[13px] font-semibold text-[#FFB02E] hover:bg-[#1f1f24] transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Show all cases
            </button>
          </section>
        )}
      </main>

      {/* Immersive Case Detail Viewer (on card or story click) */}
      {selectedCase && (
        <CaseViewerModal
          legalCase={selectedCase}
          comments={getCommentsForCase(selectedCase.id)}
          isSaved={savedIds.has(selectedCase.id)}
          isLiked={likedIds.has(selectedCase.id)}
          likedCommentIds={likedCommentIds}
          onClose={() => setSelectedCaseId(null)}
          onToggleSave={handleToggleSave}
          onToggleLike={handleToggleLike}
          onToggleCommentLike={handleToggleCommentLike}
          onAddComment={handleAddComment}
          onCopyText={handleCopyText}
        />
      )}

      {studioOpen && (
        <CaseStudio
          onClose={() => setStudioOpen(false)}
          onChanged={() => { void refreshCases(); }}
        />
      )}

      {/* Subtle Floating Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 inline-flex items-center gap-2 rounded-full bg-[#17171B] border border-white/15 px-4 py-2.5 text-[13px] font-medium text-white shadow-xl"
        >
          <Check className="h-4 w-4 text-[#22C55E]" aria-hidden="true" />
          {toastMessage}
        </div>
      )}
    </div>
  );
}
