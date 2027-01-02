import { ArrowRight, FileText } from 'lucide-react';
import { Article, JournalIssue, PortalRoute } from '../types';
import { formatReadableDate } from '../utils/citations';
import { ArticleCover } from './ArticleCover';

interface IssuesViewProps {
  issues: JournalIssue[];
  articles: Article[];
  onNavigate: (route: PortalRoute) => void;
}

export function IssuesView({ issues, articles, onNavigate }: IssuesViewProps) {
  const published = articles.filter((a) => a.status === 'published');

  return (
    <main className="mx-auto max-w-[1280px] px-3 sm:px-6 lg:px-8 pt-7 sm:pt-11 pb-24 md:pb-16">
      <header className="pb-7 border-b border-[rgba(255,255,255,0.09)] max-w-3xl">
        <p className="text-[12px] font-semibold text-[#FF8A00] tabular-nums">ISSN 2736-4418</p>
        <h1 className="mt-1.5 font-display text-[32px] sm:text-[42px] font-semibold leading-[1.08] text-[#F5F5F5]">
          Journal Volumes &amp; Issues
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-[#A1A1AA]">
          Browse complete issues of the Fire Counsel Law Review arranged by volume, theme, and
          table of contents.
        </p>
      </header>

      <div className="mt-8 space-y-10">
        {issues.map((iss) => {
          const issueArticles = published.filter(
            (a) => a.volume === iss.volume && a.issue === iss.issue
          );

          return (
            <section
              key={iss.id}
              className="rounded-[18px] border border-[rgba(255,255,255,0.09)] bg-[#101012] overflow-hidden"
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
                <div className="lg:col-span-4 bg-[#0B0B0D]">
                  <ArticleCover
                    src={iss.coverImage}
                    alt={`${iss.volume}, ${iss.issue}`}
                    practiceArea={`${iss.season} ${iss.year}`}
                    aspectClass="aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[240px]"
                  />
                </div>
                <div className="lg:col-span-8 p-5 sm:p-7 flex flex-col justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-[#A1A1AA] tabular-nums">
                      <span className="text-[#FF8A00] font-semibold">
                        {iss.volume} · {iss.issue}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {iss.season} {iss.year}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatReadableDate(iss.publishedDate)}</span>
                    </div>
                    <h2 className="mt-2 font-display text-[26px] sm:text-[32px] font-semibold leading-tight text-[#F5F5F5]">
                      {iss.theme}
                    </h2>
                    <p className="mt-2.5 fc-prose-abstract text-[14px] sm:text-[15px]">
                      {iss.editorialNote}
                    </p>
                  </div>

                  <div className="mt-5 pt-4 border-t border-[rgba(255,255,255,0.08)]">
                    <h3 className="text-[12px] font-semibold text-[#777780] mb-2">
                      Contents ({issueArticles.length})
                    </h3>
                    {issueArticles.length === 0 ? (
                      <p className="text-[13px] text-[#777780]">No published articles assigned yet.</p>
                    ) : (
                      <div className="divide-y divide-[rgba(255,255,255,0.06)]">
                        {issueArticles.map((art) => (
                          <button
                            key={art.id}
                            type="button"
                            onClick={() => onNavigate({ name: 'article', slug: art.slug })}
                            className="w-full py-2.5 flex items-start justify-between gap-3 text-left group cursor-pointer"
                          >
                            <div className="min-w-0">
                              <p className="font-serif text-[15px] font-medium text-[#F5F5F5] group-hover:text-[#FFB02E] transition-colors flex items-center gap-1.5">
                                {art.contentType === 'pdf' && (
                                  <FileText className="w-3.5 h-3.5 text-[#FF8A00] shrink-0" />
                                )}
                                <span>{art.title}</span>
                              </p>
                              <p className="mt-0.5 text-[12px] text-[#A1A1AA] tabular-nums">
                                {art.authorName} · {art.practiceArea} · pp. {art.pages}
                              </p>
                            </div>
                            <ArrowRight className="w-4 h-4 text-[#777780] group-hover:text-[#FF8A00] shrink-0 mt-1" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
