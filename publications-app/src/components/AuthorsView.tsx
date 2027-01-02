import { ArrowUpRight } from 'lucide-react';
import { Article, AuthorProfile } from '../types';

interface AuthorsViewProps {
  authors: AuthorProfile[];
  articles: Article[];
  onSelectAuthor: (authorId: string) => void;
}

export function AuthorsView({ authors, articles, onSelectAuthor }: AuthorsViewProps) {
  const getPublishedCount = (authorId: string, authorName: string) =>
    articles.filter(
      (a) =>
        a.status === 'published' &&
        (a.authorId === authorId || a.authorName.toLowerCase() === authorName.toLowerCase())
    ).length;

  const getCitationsCount = (authorId: string, authorName: string) =>
    articles
      .filter(
        (a) =>
          a.status === 'published' &&
          (a.authorId === authorId || a.authorName.toLowerCase() === authorName.toLowerCase())
      )
      .reduce((sum, a) => sum + a.citationsCount, 0);

  return (
    <main className="mx-auto max-w-[1280px] px-3 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-16">
      <header className="pb-8 border-b border-[rgba(255,255,255,0.09)] max-w-3xl">
        <p className="text-[12px] font-medium text-[#FF8A00]">Board &amp; Contributors</p>
        <h1 className="mt-2 font-display text-[34px] sm:text-[44px] font-semibold leading-[1.08] text-[#F5F5F5]">
          Authors &amp; Editorial Board
        </h1>
        <p className="mt-3 text-[15px] sm:text-[16px] leading-relaxed text-[#A1A1AA]">
          Advocates, arbitrators, academics, and legal researchers contributing peer-reviewed
          commentary to Fire Counsel.
        </p>
      </header>

      <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {authors.map((author) => {
          const count = getPublishedCount(author.id, author.name);
          const citations = getCitationsCount(author.id, author.name);

          return (
            <article
              key={author.id}
              className="rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5 sm:p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="w-12 h-12 rounded-[14px] bg-gradient-to-br from-[#FF9D00]/25 to-[#F04A00]/15 border border-[rgba(255,138,0,0.35)] flex items-center justify-center font-display text-[20px] font-semibold text-[#FFB02E] shrink-0">
                    {author.initials}
                  </div>
                  <div className="text-right text-[12px] text-[#777780] tabular-nums">
                    {author.isEditor && (
                      <p className="text-[#FF8A00] font-medium">Editorial Board</p>
                    )}
                    {author.barYear ? <p>Called {author.barYear}</p> : null}
                  </div>
                </div>

                <h2 className="mt-4 font-display text-[25px] font-semibold leading-tight text-[#F5F5F5]">
                  {author.name}
                </h2>
                <p className="mt-1 text-[13px] font-medium text-[#FFB02E]">{author.title}</p>
                {(author.affiliation || author.location) && (
                  <p className="mt-0.5 text-[12px] text-[#A1A1AA]">
                    {[author.affiliation, author.location].filter(Boolean).join(' · ')}
                  </p>
                )}

                {author.bio && <p className="mt-4 fc-prose-abstract text-[14px]">{author.bio}</p>}
              </div>

              <div className="mt-6 pt-4 border-t border-[rgba(255,255,255,0.06)] flex items-center justify-between gap-3">
                <div className="text-[12px] text-[#A1A1AA] tabular-nums">
                  <span className="text-[#F5F5F5] font-medium">{count}</span>{' '}
                  {count === 1 ? 'paper' : 'papers'}
                  <span aria-hidden="true" className="mx-1.5 text-[#777780]">
                    ·
                  </span>
                  <span className="text-[#F5F5F5] font-medium">{citations}</span> citations
                </div>

                <button
                  type="button"
                  onClick={() => onSelectAuthor(author.id)}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[#FF8A00] hover:text-[#FFB02E] cursor-pointer whitespace-nowrap"
                >
                  <span>View Papers</span>
                  <ArrowUpRight className="w-4 h-4" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </main>
  );
}
