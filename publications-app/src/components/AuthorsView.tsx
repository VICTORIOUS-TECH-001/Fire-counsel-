import { useMemo, useState } from 'react';
import { Award, Filter, Search, Users } from 'lucide-react';
import { Article, AuthorProfile, PortalRoute } from '../types';
import { getInitials, formatReadableDate } from '../utils/citations';

interface AuthorsViewProps {
  authors: AuthorProfile[];
  articles: Article[];
  onSelectAuthor: (author: AuthorProfile) => void;
}

type SortOption = 'most-published' | 'most-read' | 'recent';
const ADMIN_URL = '/admin';

export function AuthorsView({ authors, articles, onSelectAuthor }: AuthorsViewProps) {
  const [sortOption, setSortOption] = useState<SortOption>('most-published');
  const [query, setQuery] = useState('');

  const sortedAuthors = useMemo(() => {
    const list = [...authors];
    list.sort((a, b) => {
      if (sortOption === 'most-published') return b.articleCount - a.articleCount;
      if (sortOption === 'most-read') return b.totalViews - a.totalViews;
      return new Date(b.latestPublishedAt || 0).getTime() - new Date(a.latestPublishedAt || 0).getTime();
    });
    return list;
  }, [authors, sortOption]);

  const filteredAuthors = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedAuthors;
    return sortedAuthors.filter((author) => author.name.toLowerCase().includes(q));
  }, [sortedAuthors, query]);

  const totalArticles = useMemo(() => articles.length, [articles]);
  const distinctAuthors = authors.length;

  return (
    <main className="mx-auto max-w-[1280px] px-3 sm:px-6 lg:px-8 pt-7 sm:pt-9 pb-24 md:pb-16">
      <div className="border-b border-[rgba(255,255,255,0.09)] pb-5">
        <p className="text-[13px] text-[#FF8A00] font-semibold uppercase tracking-wider">
          Editorial Register
        </p>
        <h1 className="mt-1.5 font-display text-[34px] sm:text-[42px] font-semibold text-[#F5F5F5]">
          Authors &amp; Contributors
        </h1>
        <p className="mt-2 text-[15px] text-[#A1A1AA]">
          {distinctAuthors} {distinctAuthors === 1 ? 'author' : 'authors'} covering {totalArticles}{' '}
          publications.
        </p>
      </div>

      {/* Stats Bar */}
      <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-4 text-center">
          <p className="text-[24px] font-bold text-[#F5F5F5] tabular-nums">{distinctAuthors}</p>
          <p className="text-[12px] text-[#A1A1AA] mt-0.5">Contributors</p>
        </div>
        <div className="rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-4 text-center">
          <p className="text-[24px] font-bold text-[#F5F5F5] tabular-nums">{totalArticles}</p>
          <p className="text-[12px] text-[#A1A1AA] mt-0.5">Publications</p>
        </div>
        <div className="rounded-[14px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-4 text-center">
          <p className="text-[24px] font-bold text-[#FF8A00] tabular-nums">
            {distinctAuthors ? Math.round(totalArticles / Math.max(1, distinctAuthors)) : 0}
          </p>
          <p className="text-[12px] text-[#A1A1AA] mt-0.5">Articles per author</p>
        </div>
        <a
          href={ADMIN_URL}
          className="rounded-[14px] border border-[#FF8A00]/50 bg-[#FF8A00]/10 p-4 text-center hover:border-[#FF8A00] transition-colors"
        >
          <p className="text-[13px] font-semibold text-[#FFB02E] leading-tight">
            Add a contributor
          </p>
          <p className="text-[11px] text-[#A1A1AA] mt-1">via the Fire Counsel admin</p>
        </a>
      </div>

      {/* Search + Sorting */}
      <div className="mt-6 flex flex-col sm:flex-row items-center gap-3">
        <div className="relative w-full sm:flex-1">
          <Search
            className="pointer-events-none w-[18px] h-[18px] text-[#777780] absolute left-4 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contributors..."
            aria-label="Search contributors"
            className="w-full h-[46px] pl-11 pr-4 rounded-[14px] bg-[#101012] border border-[rgba(255,255,255,0.09)] text-[14px] text-[#F5F5F5] placeholder:text-[#777780] focus:border-[#FF8A00] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-4.5 h-4.5 text-[#777780] shrink-0" />
          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value as SortOption)}
            className="h-[46px] px-3 rounded-[12px] bg-[#101012] border border-[rgba(255,255,255,0.09)] text-[13px] text-[#F5F5F5] cursor-pointer focus:border-[#FF8A00] focus:outline-none w-full sm:w-auto"
          >
            <option value="most-published">Most publications</option>
            <option value="most-read">Most read</option>
            <option value="recent">Most recently active</option>
          </select>
        </div>
      </div>

      {/* Contributors Directory */}
      {filteredAuthors.length === 0 ? (
        <div className="mt-7 rounded-[18px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-10 text-center">
          <p className="text-[16px] font-semibold text-[#F5F5F5]">No contributors found</p>
          <p className="mt-1.5 text-[14px] text-[#A1A1AA]">
            Try another search, or ask the editorial team to add contributions via the Fire Counsel admin.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {filteredAuthors.map((author) => (
            <button
              key={author.id}
              type="button"
              onClick={() => onSelectAuthor(author)}
              className="text-left rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5 hover:border-[#FF8A00]/50 transition-colors cursor-pointer group"
            >
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-[14px] bg-gradient-to-br from-[#FF8A00]/25 to-[#101012] border border-[#FF8A00]/30 flex items-center justify-center shrink-0">
                  <span className="font-display text-[17px] font-semibold text-[#FF8A00]">
                    {author.initials || getInitials(author.name)}
                  </span>
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-[18px] font-semibold text-[#F5F5F5] group-hover:text-[#FFB02E] truncate">
                    {author.name}
                  </h2>
                  <p className="text-[11.5px] text-[#FF8A00] truncate mt-0.5">{author.title}</p>
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-[rgba(255,255,255,0.06)] flex items-center justify-between text-[12px] text-[#A1A1AA]">
                <span>
                  <strong className="text-[#F5F5F5] tabular-nums">{author.articleCount}</strong>{' '}
                  {author.articleCount === 1 ? 'article' : 'articles'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Award className="w-3.5 h-3.5 text-[#FF8A00]" />
                  <span className="tabular-nums">{author.totalViews}</span>
                  <span>reads</span>
                </span>
              </div>

              <div className="mt-2.5 text-[11.5px] text-[#777780] flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                <span>
                  {author.latestPublishedAt
                    ? `Latest: ${formatReadableDate(author.latestPublishedAt)}`
                    : 'No publications yet'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
