import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Printer,
  Share2,
} from 'lucide-react';
import { Article, CitationStyle, PortalRoute } from '../types';
import {
  formatCitation,
  formatReadableDate,
  getStatusColorClass,
  getStatusLabel,
} from '../utils/citations';
import { buildDeepLink, recordShare } from '../lib/publications';
import { ArticleCover } from './ArticleCover';

interface ArticleReaderViewProps {
  article: Article;
  relatedArticles: Article[];
  onShareArticle: (article: Article) => void;
  onNavigate: (route: PortalRoute) => void;
}

export function ArticleReaderView({
  article,
  relatedArticles,
  onShareArticle,
  onNavigate,
}: ArticleReaderViewProps) {
  const [progress, setProgress] = useState(0);
  const [fontSize, setFontSize] = useState(18);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>('OSCOLA');
  const [copiedCitation, setCopiedCitation] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const deepLink = useMemo(() => buildDeepLink(article), [article]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [article.id]);

  useEffect(() => {
    const handleScroll = () => {
      const docHeight = document.documentElement.scrollHeight - window.innerHeight;
      if (docHeight <= 0) {
        setProgress(0);
        return;
      }
      setProgress(Math.min(100, Math.max(0, (window.scrollY / docHeight) * 100)));
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const citationText = useMemo(
    () => formatCitation(article, citationStyle),
    [article, citationStyle]
  );

  const handleCopyCitation = async () => {
    try {
      await navigator.clipboard.writeText(citationText);
    } catch {
      // ignore fallback
    }
    setCopiedCitation(true);
    window.setTimeout(() => setCopiedCitation(false), 2000);
  };

  const handleCopyDeepLink = async () => {
    try {
      await navigator.clipboard.writeText(deepLink);
    } catch {
      // ignore fallback
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
    recordShare(article.slug, 'copy');
  };

  return (
    <div className="relative">
      {/* Reading Depth Progress Bar */}
      <div
        aria-hidden="true"
        className="no-print fixed top-[68px] left-0 right-0 z-30 h-[2px] bg-[rgba(255,255,255,0.06)]"
      >
        <div
          className="h-full bg-gradient-to-r from-[#FF8A00] to-[#FFB02E] transition-[width] duration-75"
          style={{ width: `${progress}%` }}
        />
      </div>

      <article className="mx-auto max-w-[1220px] px-3 sm:px-6 lg:px-8 pt-5 sm:pt-8 pb-28 md:pb-16">
        {/* Reader Utility Bar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2.5 pb-4 border-b border-[rgba(255,255,255,0.09)]">
          <button
            type="button"
            onClick={() => onNavigate({ name: 'home' })}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#A1A1AA] hover:text-[#F5F5F5] cursor-pointer min-h-[40px]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Publications</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[12px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-0.5">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(16, s - 1))}
                aria-label="Decrease reading text size"
                className="px-2.5 py-1.5 text-[12px] font-semibold text-[#A1A1AA] hover:text-[#F5F5F5] cursor-pointer"
              >
                A-
              </button>
              <span className="px-1 text-[11px] text-[#777780] tabular-nums">{fontSize}</span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(23, s + 1))}
                aria-label="Increase reading text size"
                className="px-2.5 py-1.5 text-[12px] font-semibold text-[#A1A1AA] hover:text-[#F5F5F5] cursor-pointer"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={() => onShareArticle(article)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[12px] fc-btn-primary text-[13px] font-bold cursor-pointer hover:brightness-105 min-h-[38px]"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-[12px] border border-[rgba(255,255,255,0.09)] bg-[#101012] text-[13px] text-[#E7E7E7] cursor-pointer min-h-[38px]"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Article Masthead */}
        <header className="pt-7 sm:pt-9 pb-7 border-b border-[rgba(255,255,255,0.09)] max-w-[920px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-[#A1A1AA] tabular-nums">
            <span className="text-[#FF8A00] font-semibold">{article.category}</span>
            <span aria-hidden="true">·</span>
            <span>{article.year ? `${article.year}` : 'Undated'}</span>
            <span aria-hidden="true">·</span>
            <span className={getStatusColorClass(article.status)}>
              {getStatusLabel(article.status)}
            </span>
          </div>

          <h1 className="mt-3.5 font-display text-[30px] sm:text-[42px] lg:text-[48px] font-semibold leading-[1.09] tracking-[-0.015em] text-[#F5F5F5] text-balance">
            {article.title}
          </h1>

          <p className="mt-3.5 font-serif text-[17px] sm:text-[19px] leading-relaxed text-[#D1D1D6]">
            {article.subtitle}
          </p>

          <div className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] sm:text-[14px] text-[#A1A1AA] tabular-nums">
            <span className="font-semibold text-[#F5F5F5]">{article.authorName}</span>
            {article.authorTitle && (
              <>
                <span aria-hidden="true">·</span>
                <span>{article.authorTitle}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatReadableDate(article.publishedAt)}</span>
            <span aria-hidden="true">·</span>
            <span>{article.readTimeMinutes} min read</span>
          </div>
        </header>

        {/* Deep Link Strip */}
        <div className="no-print mt-5 flex flex-col sm:flex-row sm:items-center gap-2.5 rounded-[14px] border border-[rgba(255,255,255,0.08)] bg-[#0B0B0D] px-3.5 py-2.5">
          <span className="text-[11px] font-semibold text-[#FF8A00] uppercase tracking-wider shrink-0">
            Deep Link
          </span>
          <span className="flex-1 min-w-0 truncate text-[12px] text-[#D1D1D6]">{deepLink}</span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyDeepLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#151518] border border-[rgba(255,255,255,0.1)] text-[12px] font-medium text-[#F5F5F5] hover:border-[#FF8A00]/50 cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                  <span className="text-[#22C55E]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Cover Image for Written Articles */}
        {article.coverImage && (
          <figure className="mt-7">
            <div className="overflow-hidden rounded-[18px] border border-[rgba(255,255,255,0.09)] bg-[#101012]">
              <ArticleCover
                src={article.coverImage}
                alt={article.featuredImageAlt || article.title}
                practiceArea={article.category}
                aspectClass="aspect-[16/9] max-h-[500px] w-full"
                priority
              />
            </div>
            {article.coverCaption && (
              <figcaption className="mt-2 font-serif italic text-[13px] text-[#777780]">
                {article.coverCaption}
              </figcaption>
            )}
          </figure>
        )}

        {/* Main Content + Side Reference Rail */}
        <div className="mt-9 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
          <div className="lg:col-span-8 min-w-0">
            {/* Abstract */}
            <section className="mb-8 rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-4 sm:p-6">
              <h2 className="text-[12px] font-semibold tracking-wider uppercase text-[#FFB02E] mb-2.5">
                Abstract
              </h2>
              <p className="fc-prose-abstract text-[15px] sm:text-[16px]">{article.abstract}</p>
              {article.keywords.length > 0 && (
                <p className="mt-4 pt-3 border-t border-[rgba(255,255,255,0.06)] text-[12px] text-[#A1A1AA]">
                  <span className="text-[#777780] font-medium">Keywords: </span>
                  {article.keywords.join(' · ')}
                </p>
              )}
              {article.hashtags.length > 0 && (
                <p className="mt-2 text-[12px] text-[#A1A1AA]">
                  {article.hashtags.map((tag) => (
                    <span key={tag} className="mr-2 text-[#FFB02E]">#{tag}</span>
                  ))}
                </p>
              )}
            </section>

            {/* Full Rendered Text (server-sanitised HTML) */}
            <div
              className="fc-article-body"
              style={{ fontSize: `${fontSize}px` }}
              dangerouslySetInnerHTML={{ __html: article.contentHtml }}
            />
          </div>

          {/* Right Reference Rail */}
          <aside className="no-print lg:col-span-4 space-y-5 lg:sticky lg:top-[88px]">
            {/* Citation Card */}
            <div className="rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5">
              <h2 className="text-[13px] font-semibold text-[#F5F5F5] mb-3">Cite This Publication</h2>
              <div className="flex items-center gap-1 p-1 rounded-[10px] bg-[#080809] mb-3">
                {(['OSCOLA', 'APA', 'Bluebook'] as CitationStyle[]).map((style) => (
                  <button
                    key={style}
                    type="button"
                    onClick={() => setCitationStyle(style)}
                    className={`flex-1 py-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors ${
                      citationStyle === style
                        ? 'bg-[#151518] text-[#FFB02E]'
                        : 'text-[#777780] hover:text-[#E7E7E7]'
                    }`}
                  >
                    {style}
                  </button>
                ))}
              </div>
              <p className="font-serif text-[13px] leading-relaxed text-[#D1D1D6] bg-[#080809] p-3.5 rounded-[12px] border border-[rgba(255,255,255,0.06)] break-words">
                {citationText}
              </p>
              <button
                type="button"
                onClick={handleCopyCitation}
                className="mt-3 w-full fc-btn-secondary inline-flex items-center justify-center gap-2 py-2.5 text-[13px] cursor-pointer"
              >
                {copiedCitation ? (
                  <>
                    <Check className="w-4 h-4 text-[#22C55E]" />
                    <span className="text-[#22C55E]">Citation Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy {citationStyle} Citation</span>
                  </>
                )}
              </button>
            </div>

            {article.authorities.length > 0 && (
              <div className="rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5">
                <h2 className="text-[13px] font-semibold text-[#F5F5F5] mb-3">
                  Key Authorities Cited
                </h2>
                <ul className="space-y-2.5 text-[13px] font-serif text-[#D1D1D6] divide-y divide-[rgba(255,255,255,0.06)]">
                  {article.authorities.map((auth, idx) => (
                    <li key={idx} className={idx > 0 ? 'pt-2.5' : ''}>
                      {auth}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5">
              <h2 className="text-[12px] font-medium text-[#777780] mb-1.5">Author</h2>
              <p className="font-display text-[22px] font-semibold text-[#F5F5F5]">
                {article.authorName}
              </p>
              {article.authorTitle && <p className="text-[13px] text-[#FFB02E]">{article.authorTitle}</p>}
            </div>
          </aside>
        </div>

        {/* Further Reading */}
        {relatedArticles.length > 0 && (
          <section className="no-print mt-14 pt-8 border-t border-[rgba(255,255,255,0.09)]">
            <h2 className="font-display text-[26px] font-semibold text-[#F5F5F5] mb-5">
              Further Reading
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {relatedArticles.map((rel) => (
                <article
                  key={rel.id}
                  onClick={() => onNavigate({ name: 'article', slug: rel.slug })}
                  className="rounded-[16px] border border-[rgba(255,255,255,0.09)] bg-[#101012] p-5 cursor-pointer hover:border-[#FF8A00]/50 transition-colors flex flex-col justify-between"
                >
                  <div>
                    <p className="text-[12px] text-[#FF8A00] font-semibold">{rel.category}</p>
                    <h3 className="mt-2 font-display text-[21px] font-semibold leading-snug text-[#F5F5F5]">
                      {rel.title}
                    </h3>
                  </div>
                  <p className="mt-4 pt-3 border-t border-[rgba(255,255,255,0.06)] text-[12px] text-[#A1A1AA] tabular-nums">
                    {rel.authorName}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}
      </article>
    </div>
  );
}
