import { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, Flame, RotateCcw, Search, X } from 'lucide-react';
import {
  CaseComment,
  CaseSubject,
  SUBJECT_FILTERS,
  type LegalCase,
} from './data/cases';
import { CaseCard } from './components/CaseCard';
import { CaseViewerModal } from './components/CaseViewerModal';
import { OfflineLibrary } from './components/OfflineLibrary';
import { getAvailableCases, slugifyCase, syncPublishedCases } from './lib/caseStore';
import { fetchPublishedCaseBySlug } from './lib/publishedCases';
import {
  applyCaseSeo,
  caseDeepLink,
  caseDeepLinkPath,
  clearCaseSeo,
  portalBasePath,
  slugFromLocation,
} from './lib/caseLinks';

type FilterTab = 'All' | CaseSubject | 'Saved';

/** Words a student typed, stripped of punctuation so "[1932]" finds the year. */
function searchTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function searchHaystack(item: LegalCase): string {
  return [
    item.title,
    item.shortTitle,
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
}

// Heavier fields win: a party name or a citation outranks a stray keyword that
// happens to sit in the full judgment text.
const SEARCH_FIELDS: Array<{ weight: number; values: (item: LegalCase) => string[] }> = [
  { weight: 18, values: (item) => [item.title, item.shortTitle] },
  { weight: 14, values: (item) => [item.citation] },
  { weight: 8, values: (item) => item.examKeywords },
  { weight: 5, values: (item) => [item.subject, item.court, item.jurisdiction, item.judges, String(item.year)] },
  { weight: 3, values: (item) => [item.headlinePrinciple, item.summaryHook, item.application.examFocus] },
  { weight: 1, values: (item) => [item.ratio, ...item.facts, ...item.issues, ...item.held, ...item.application.examSteps, ...item.statutes] },
];

/**
 * Relevance for one case. The portal sorts the results with it, so the case a
 * student searched for rises to the top of the feed instead of staying
 * wherever the published list happened to place it.
 */
function searchRelevance(item: LegalCase, tokens: string[]): number {
  if (!tokens.length) return 0;
  const query = tokens.join(' ');
  let score = 0;
  for (const field of SEARCH_FIELDS) {
    const haystack = field.values(item).join(' ').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!haystack) continue;
    if (haystack === query) score += field.weight * 5;
    else if (haystack.startsWith(query)) score += field.weight * 3;
    else if (haystack.includes(query)) score += field.weight * 2;
    for (const token of tokens) {
      if (haystack === token) score += field.weight * 4;
      else if (haystack.split(/[^a-z0-9]+/).includes(token)) score += field.weight * 2;
      else if (haystack.includes(token)) score += field.weight;
    }
  }
  // A case whose own title carries every word the student typed is the case
  // they meant, even when a longer judgment mentions those words more often.
  const title = `${item.title} ${item.shortTitle} ${item.citation}`.toLowerCase();
  if (tokens.every((token) => title.includes(token))) score += 40;
  return score;
}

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
  const [cases, setCases] = useState<LegalCase[]>([]);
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
  const resultsRef = useRef<HTMLElement>(null);
  const pushedCaseRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const requestedSlugRef = useRef<string | null>(null);

  // Load the last published snapshot first, then refresh it on every entry.
  // Entry and reconnect refreshes are serialized so a slower response cannot
  // overwrite a newer published snapshot.
  useEffect(() => {
    let active = true;
    let syncQueue = Promise.resolve();
    const runSynchronize = async () => {
      if (!active) return;
      try {
        const records = await getAvailableCases();
        if (active) setCases(records);
      } catch {
        // Keep the current library visible if browser storage is blocked.
      }
      if (!navigator.onLine) {
        if (active) setSyncStatus('Offline · showing the published cases downloaded on this device.');
        return;
      }
      if (active) setSyncStatus('Updating the offline case library…');
      try {
        const result = await syncPublishedCases();
        if (!active) return;
        setCases(result.snapshot.cases);
        window.dispatchEvent(new CustomEvent('fire-counsel:cases-synced', { detail: { snapshot: result.snapshot } }));
        setSyncStatus(`Offline library updated: ${result.snapshot.cases.length} published cases, ${result.pdfFilesCached} judgment PDFs cached automatically.`);
      } catch (error) {
        if (!active) return;
        setSyncStatus(error instanceof Error ? `${error.message} Showing the last published library.` : 'Could not update · showing the last published library.');
      }
    };
    const synchronize = () => {
      syncQueue = syncQueue.then(runSynchronize).catch(() => {});
    };
    void synchronize();
    const onOnline = () => { void synchronize(); };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void synchronize();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, []);

  // Open a shared case link (/cases/<slug>) straight from the same offline
  // library, then fetch it from the published API when it is not cached yet.
  useEffect(() => {
    const slug = slugFromLocation(window.location.pathname);
    if (!slug || !cases.length) return;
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

  // The back button closes a case instead of leaving the portal.
  useEffect(() => {
    const onPopState = () => {
      pushedCaseRef.current = false;
      const slug = slugFromLocation(window.location.pathname);
      if (!slug) {
        setSelectedCaseId(null);
        return;
      }
      const found =
        cases.find((item) => item.id === slug) ||
        cases.find((item) => slugifyCase(item.title) === slug);
      setSelectedCaseId(found ? found.id : null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [cases]);

  // The best match now sits at the top of the feed, so bring the results into
  // view once the student stops typing (never while a case is open).
  useEffect(() => {
    if (!searchQuery.trim() || selectedCaseId) return;
    const timer = window.setTimeout(() => {
      const target = resultsRef.current;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      if (rect.top < 0 || rect.top > window.innerHeight - 96) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [searchQuery, selectedCaseId]);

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
    const tokens = searchTokens(searchQuery);
    const matched = cases.filter((item) => {
      if (activeFilter === 'Saved' && !savedIds.has(item.id)) return false;
      if (
        activeFilter !== 'All' &&
        activeFilter !== 'Saved' &&
        item.subject !== activeFilter
      ) {
        return false;
      }

      if (!tokens.length) return true;

      // Every word the student typed has to appear somewhere, so a second
      // word narrows the list instead of widening it.
      const haystack = searchHaystack(item);
      return tokens.every((token) => haystack.includes(token));
    });

    if (!tokens.length) return matched;

    // Best match first: the case the student searched for leads the feed.
    return matched
      .map((item) => ({ item, score: searchRelevance(item, tokens) }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item);
  }, [searchQuery, activeFilter, savedIds, cases]);

  const selectedCase = useMemo(
    () => cases.find((c) => c.id === selectedCaseId) ?? null,
    [selectedCaseId, cases]
  );

  // Keep <head> pointed at the open case: title, description, canonical link,
  // Open Graph, Twitter card and Article JSON-LD all describe that one case.
  useEffect(() => {
    if (selectedCase) applyCaseSeo(selectedCase);
    else clearCaseSeo();
  }, [selectedCase]);

  const getCommentsForCase = (caseId: string): CaseComment[] => {
    const base = cases.find((c) => c.id === caseId)?.comments ?? [];
    const custom = userComments[caseId] ?? [];
    return [...custom, ...base];
  };

  const focusSearch = () => {
    if (selectedCaseId) closeCase();
    searchInputRef.current?.focus();
    searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  // Opening a case gives it its own address: /cases/<slug>. That address is
  // the deep link Google indexes and the link the share sheet copies.
  const openCase = (caseId: string) => {
    const path = caseDeepLinkPath(caseId);
    if (window.location.pathname !== path) {
      window.history.pushState({ fireCounselCase: caseId }, '', path);
      pushedCaseRef.current = true;
    }
    setSelectedCaseId(caseId);
  };

  const closeCase = () => {
    setSelectedCaseId(null);
    if (pushedCaseRef.current) {
      pushedCaseRef.current = false;
      window.history.back();
      return;
    }
    // Arrived on a shared link: return the address to the library list.
    if (slugFromLocation(window.location.pathname)) {
      window.history.replaceState({}, '', portalBasePath());
    }
  };

  // Share the case, not a copy of its text: the same /cases/<slug> address
  // that Google and every social preview use.
  const handleShareCase = async (item: LegalCase) => {
    const url = caseDeepLink(item.id);
    const title = `${item.title}${item.citation ? ` (${item.citation})` : ''} — Fire Counsel Ai`;
    const text = item.headlinePrinciple || item.summaryHook || item.title;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch {
        return;
      }
    }
    handleCopyText('Case link copied — share it anywhere', url);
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
              if (selectedCaseId) closeCase();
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

        <OfflineLibrary syncStatus={syncStatus} />

        {/* Spotlight Square Case Strip (tap any square tile to open the case
            directly). It steps aside while a search runs so the best match is
            the first case on screen. */}
        {!searchQuery.trim() && (
        <section aria-label="Quick access cases" className="mt-6">
          <div className="flex items-start gap-3.5 overflow-x-auto no-scrollbar pb-2">
            {cases.map((item) => {
              const saved = savedIds.has(item.id);
              return (
                <a
                  key={item.id}
                  href={caseDeepLinkPath(item.id)}
                  onClick={(e) => {
                    e.preventDefault();
                    openCase(item.id);
                  }}
                  aria-label={`Open ${item.title}`}
                  className="group flex w-[132px] sm:w-[154px] shrink-0 flex-col items-start text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8A00] focus-visible:ring-offset-2 focus-visible:ring-offset-[#050505] rounded-xl"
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
                </a>
              );
            })}
          </div>
        </section>
        )}

        {/* Interactive Filter Tabs & Result Count */}
        <section
          ref={resultsRef}
          aria-label="Search results"
          className="mt-6 flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-white/[0.08] scroll-mt-24"
        >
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
                onOpen={openCase}
                onToggleSave={handleToggleSave}
                onToggleLike={handleToggleLike}
                onShare={handleShareCase}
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
          onClose={closeCase}
          onToggleSave={handleToggleSave}
          onToggleLike={handleToggleLike}
          onToggleCommentLike={handleToggleCommentLike}
          onAddComment={handleAddComment}
          onCopyText={handleCopyText}
          onShare={handleShareCase}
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
