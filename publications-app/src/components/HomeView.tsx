import { useMemo, useState } from 'react';
import {
  FileText,
  Filter,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { Article, ContentType, PortalRoute, PracticeArea } from '../types';
import { PRACTICE_AREAS } from '../data/seedData';
import { formatReadableDate } from '../utils/citations';
import { formatFileSize } from '../utils/pdfStore';
import { ArticleCover } from './ArticleCover';

interface HomeViewProps {
  articles: Article[];
  initialAuthorFilter?: string | null;
  onClearAuthorFilter?: () => void;
  onShareArticle: (article: Article) => void;
  onNavigate: (route: PortalRoute) => void;
}

type SortOption = 'newest' | 'citations' | 'shortest';

export function HomeView({
  articles,
  initialAuthorFilter,
  onClearAuthorFilter,
  onShareArticle,
  onNavigate,
}: HomeViewProps) {
  const [selectedArea, setSelectedArea] = useState<'All' | PracticeArea>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [formatFilter, setFormatFilter] = useState<'all' | ContentType>('all');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);

  const published = useMemo(
    () => articles.filter((a) => a.status === 'published'),
    [articles]
  );

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = published.filter((art) => {
      if (selectedArea !== 'All' && art.practiceArea !== selectedArea) return false;
      if (formatFilter !== 'all' && art.contentType !== formatFilter) return false;
      if (initialAuthorFilter && art.authorId !== initialAuthorFilter) return false;
      if (!q) return true;
      return (
        art.title.toLowerCase().includes(q) ||
        art.subtitle.toLowerCase().includes(q) ||
        art.abstract.toLowerCase().includes(q) ||
        art.authorName.toLowerCase().includes(q) ||
        art.practiceArea.toLowerCase().includes(q) ||
        art.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'citations') return b.citationsCount - a.citationsCount;
      if (sortBy === 'shortest') return a.readTimeMinutes - b.readTimeMinutes;
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    });
  }, [published, selectedArea, formatFilter, initialAuthorFilter, searchQuery, sortBy]);

  const activeAuthorName = useMemo(() => {
    if (!initialAuthorFilter) return null;
    return articles.find((a) => a.authorId === initialAuthorFilter)?.authorName || null;
  }, [initialAuthorFilter, articles]);

  return (
    <main className="mx-auto max-w-[1280px] px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 md:pb-16">
      {/* Search Bar + Orange Funnel Filter Button */}
      <section aria-label="Search and filter articles">
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none w-[18px] h-[18px] text-[#777780] absolute left-4 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search articles..."
              aria-label="Search articles"
              className="w-full h-[50px] pl-11 pr-4 rounded-full bg-[#101012] border border-[rgba(255,255,255,0.09)] text-[15px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => setFilterPanelOpen((prev) => !prev)}
            aria-label="Toggle filter options"
            aria-expanded={filterPanelOpen}
            className="fc-btn-primary w-[50px] h-[50px] !rounded-[14px] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Filter className="w-5 h-5 fill-white text-white" />
          </button>
        </div>

        {/* Expandable Filter Panel */}
        {filterPanelOpen && (
          <div className="mt-3 rounded-[16px] border border-[rgba(255,255,255,0.1)] bg-[#101012] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-[#A1A1AA] mr-1">Format:</span>
              {(
                [
                  { id: 'all', label: 'All Formats' },
                  { id: 'article', label: 'Articles' },
                  { id: 'pdf', label: 'PDF Briefs' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormatFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                    formatFilter === opt.id
                      ? 'fc-btn-primary !rounded-full'
                      : 'bg-[#080809] border border-[rgba(255,255,255,0.09)] text-[#E7E7E7]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <label htmlFor="fc-sort-select" className="text-[12px] text-[#A1A1AA]">
                Sort:
              </label>
              <select
                id="fc-sort-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="h-[36px] px-3 rounded-[10px] bg-[#080809] border border-[rgba(255,255,255,0.09)] text-[13px] text-[#F5F5F5] focus:border-[#FF8A00] focus:outline-none cursor-pointer"
              >
                <option value="newest">Newest First</option>
                <option value="citations">Most Cited</option>
                <option value="shortest">Shortest Read</option>
              </select>
            </div>
          </div>
        )}

        {/* Category Pills Row */}
        <div
          role="tablist"
          aria-label="Filter by legal topic"
          className="mt-4 flex items-center gap-2.5 overflow-x-auto pb-2 no-scrollbar"
        >
          {(['All', ...PRACTICE_AREAS] as const).map((area) => {
            const active = selectedArea === area;
            return (
              <button
                key={area}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedArea(area)}
                className={`px-5 py-2.5 rounded-full text-[14px] whitespace-nowrap shrink-0 cursor-pointer transition-colors min-h-[42px] ${
                  active
                    ? 'fc-btn-primary !rounded-full'
                    : 'bg-[#0B0B0D] text-[#F5F5F5] font-medium border border-[rgba(255,255,255,0.09)] hover:border-[#FF8A00]/60'
                }`}
              >
                {area}
              </button>
            );
          })}
        </div>

        {activeAuthorName && onClearAuthorFilter && (
          <div className="mt-3 flex items-center gap-2">
            <span className="text-[13px] text-[#A1A1AA]">
              Showing publications by <strong className="text-[#F5F5F5]">{activeAuthorName}</strong>
            </span>
            <button
              type="button"
              onClick={onClearAuthorFilter}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#151518] border border-[rgba(255,157,0,0.4)] text-[12px] text-[#FFB02E] cursor-pointer"
            >
              <span>Clear</span>
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </section>

      {/* Articles & PDFs Publication Feed */}
      <section id="publications-feed" className="mt-6 sm:mt-8">
        <div className="flex items-center justify-between gap-3 mb-4">
          <h2 className="text-[18px] sm:text-[22px] font-bold text-[#F5F5F5]">
            {selectedArea === 'All' ? 'Latest Nigerian Law Articles' : `${selectedArea} Articles`}
          </h2>
          <span className="text-[12px] sm:text-[13px] text-[#A1A1AA] tabular-nums">
            {filteredArticles.length} {filteredArticles.length === 1 ? 'post' : 'posts'}
          </span>
        </div>

        {filteredArticles.length === 0 ? (
          <div className="rounded-[18px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-8 sm:p-10 text-center">
            <p className="text-[16px] font-semibold text-[#F5F5F5]">
              No matching articles found
            </p>
            <p className="mt-1.5 text-[14px] text-[#A1A1AA]">
              Try another category, search term, or format filter—or post a new article or PDF from
              the Admin portal.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedArea('All');
                  setFormatFilter('all');
                  setSearchQuery('');
                  if (onClearAuthorFilter) onClearAuthorFilter();
                }}
                className="fc-btn-secondary px-5 py-2.5 text-[13px] cursor-pointer"
              >
                Reset Filters
              </button>
              <a
                href="/admin.html#publications"
                className="fc-btn-primary px-5 py-2.5 text-[13px] cursor-pointer"
              >
                Open Admin Portal
              </a>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {filteredArticles.map((art) => {
              const isPdf = art.contentType === 'pdf';

              return (
                <article
                  key={art.id}
                  className="group flex flex-col justify-between rounded-[18px] border border-[rgba(255,255,255,0.09)] bg-[#101012] overflow-hidden hover:border-[rgba(255,138,0,0.4)] transition-colors"
                >
                  <div>
                    <div
                      onClick={() => onNavigate({ name: 'article', slug: art.slug })}
                      className="relative cursor-pointer"
                    >
                      <ArticleCover
                        src={art.coverImage}
                        alt={art.title}
                        practiceArea={art.practiceArea}
                        aspectClass="aspect-[16/10]"
                      />
                      {isPdf && (
                        <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#080809]/90 border border-[#FF8A00]/60 text-[11px] font-bold text-[#FFB02E]">
                          <FileText className="w-3.5 h-3.5" />
                          <span>PDF</span>
                          {art.pdf?.pageCount ? (
                            <span className="text-[#D1D1D6] font-normal">
                              · {art.pdf.pageCount}p
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>

                    <div className="p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-2 text-[12px] tabular-nums">
                        <span className="font-semibold text-[#FF8A00]">{art.practiceArea}</span>
                        <span className="text-[#777780]">
                          {isPdf && art.pdf?.fileSize
                            ? formatFileSize(art.pdf.fileSize)
                            : `${art.readTimeMinutes} min read`}
                        </span>
                      </div>

                      <h3
                        onClick={() => onNavigate({ name: 'article', slug: art.slug })}
                        className="mt-2 font-display text-[23px] font-semibold leading-[1.2] text-[#F5F5F5] cursor-pointer group-hover:text-[#FFB02E] transition-colors"
                      >
                        {art.title}
                      </h3>

                      <p className="mt-2 fc-prose-abstract text-[14px] line-clamp-3">
                        {art.abstract}
                      </p>
                    </div>
                  </div>

                  <div className="px-4 sm:px-5 pb-4 pt-3 border-t border-[rgba(255,255,255,0.06)] space-y-3">
                    <div className="flex items-center justify-between gap-2 text-[12px] text-[#A1A1AA] tabular-nums">
                      <span className="truncate font-medium text-[#E7E7E7]">{art.authorName}</span>
                      <span className="shrink-0 text-[#777780]">
                        {formatReadableDate(art.publishedAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate({ name: 'article', slug: art.slug })}
                        className="fc-btn-primary flex-1 h-[40px] !rounded-[12px] text-[13px] cursor-pointer"
                      >
                        {isPdf ? 'Open PDF' : 'Read Article'}
                      </button>

                      <button
                        type="button"
                        onClick={() => onShareArticle(art)}
                        aria-label={`Share ${art.title}`}
                        title="Share deep link"
                        className="w-[40px] h-[40px] rounded-[12px] border border-[rgba(255,255,255,0.09)] bg-[#0B0B0D] text-[#E7E7E7] hover:border-[#FF8A00]/60 hover:text-[#FFB02E] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>


                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
