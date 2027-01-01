import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Article, PortalRoute } from './types';
import {
  fetchPublications,
  fetchPublicationBySlug,
  portalRouteFromPath,
  pageUrlFor,
  applyArticleSeo,
  clearArticleSeo,
  slugifyName,
  authorsFromArticles,
  type PublicationsPage,
} from './lib/publications';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { HomeView } from './components/HomeView';
import { AuthorsView } from './components/AuthorsView';
import { ArticleReaderView } from './components/ArticleReaderView';
import { ShareModal } from './components/ShareModal';
import type { AuthorProfile } from './types';

const PAGE_LIMIT = 60;

export default function App() {
  const [route, setRoute] = useState<PortalRoute>(() => portalRouteFromPath());
  const [articles, setArticles] = useState<Article[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [shareArticle, setShareArticle] = useState<Article | null>(null);
  const [authorFilter, setAuthorFilter] = useState<string | null>(null);
  const [requestedArticle, setRequestedArticle] = useState<Article | null>(null);
  const [articleStatus, setArticleStatus] = useState<'loading' | 'ready' | 'not-found' | 'error'>('loading');
  const [articleError, setArticleError] = useState('');
  const articleRequestId = useRef(0);

  const navigate = useCallback((target: PortalRoute) => {
    const url = pageUrlFor(target);
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (url !== current) {
      window.history.pushState({}, '', url);
    }
    setRoute(target);
    setAuthorFilter(null);
    if (target.name !== 'article') setRequestedArticle(null);
  }, []);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPop = () => {
      setRoute(portalRouteFromPath());
      setAuthorFilter(null);
      setRequestedArticle(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Fetch the list of published articles from the portal API
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    setStatus('loading');
    setLoadError('');

    fetchPublications({ page: 1, limit: PAGE_LIMIT, signal: controller.signal })
      .then((page: PublicationsPage) => {
        if (cancelled) return;
        setArticles(page.articles);
        setStatus('ready');
      })
      .catch((error) => {
        if (cancelled) return;
        if (controller.signal.aborted) return;
        const message = error?.message || 'Unable to load publications.';
        setLoadError(message);
        setStatus('error');
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, []);

  // Fetch the article for the current route
  useEffect(() => {
    if (route.name !== 'article') {
      setRequestedArticle(null);
      setArticleStatus('ready');
      return;
    }

    const slug = route.slug;
    const existing = articles.find((article) => article.slug === slug);
    if (existing) {
      setRequestedArticle(existing);
      setArticleStatus('ready');
      return;
    }

    const requestId = ++articleRequestId.current;
    setArticleStatus('loading');
    setArticleError('');

    const controller = new AbortController();
    fetchPublicationBySlug(slug, { signal: controller.signal })
      .then((article) => {
        if (cancelled(requestId)) return;
        setRequestedArticle(article);
        setArticleStatus(article ? 'ready' : 'not-found');
        if (!article) {
          setArticleError('This publication could not be found.');
        }
      })
      .catch((error) => {
        if (cancelled(requestId) || error?.name === 'AbortError') return;
        const message = error?.message || 'Unable to load this publication.';
        setArticleError(message);
        setArticleStatus('error');
      });
    return () => controller.abort();

    function cancelled(id: number) {
      return id !== articleRequestId.current;
    }
  }, [route, articles]);

  // SEO: per-page title, description, OG tags, canonical, JSON-LD
  useEffect(() => {
    const article = route.name === 'article' ? requestedArticle : null;
    if (article) {
      applyArticleSeo(article);
      return () => clearArticleSeo();
    }
    clearArticleSeo();
  }, [route, requestedArticle]);

  const authors = useMemo(() => authorsFromArticles(articles), [articles]);

  const handleSelectAuthor = useCallback(
    (author: AuthorProfile) => {
      const slug = author.id;
      const id = `author:${slugifyName(author.name)}`;
      setAuthorFilter(id);
      navigate({ name: 'home' });
    },
    [navigate]
  );

  // Derived article for the article route
  const article = route.name === 'article' ? requestedArticle : null;
  const relatedArticles = useMemo(() => {
    if (!article) return [];
    return articles
      .filter((entry) => entry.id !== article.id && entry.category === article.category)
      .slice(0, 3);
  }, [articles, article]);

  const clearAuthorFilter = useCallback(() => setAuthorFilter(null), []);

  const renderEmpty = (fallbackMessage?: string) => {
    if (status === 'loading' && !articles.length) {
      return (
        <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
          <div className="mx-auto w-12 h-12 rounded-full border-2 border-[rgba(255,138,0,0.25)] border-t-[#FF8A00] animate-spin" />
          <p className="mt-4 text-[14px] text-[#A1A1AA]">Loading publications…</p>
        </div>
      );
    }
    if (status === 'error') {
      return (
        <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
          <p className="text-[16px] font-semibold text-[#F5F5F5]">Unable to load publications</p>
          <p className="mt-2 text-[14px] text-[#A1A1AA]">{loadError || fallbackMessage}</p>
          <p className="mt-2 text-[13px] text-[#777780]">
            If the site is temporarily unavailable, published articles are still available via the
            Fire Counsel admin.
          </p>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#080809] text-[#F5F5F5] font-primary">
      <Header
        route={route}
        recentArticles={articles.slice(0, 4)}
        onNavigate={navigate}
      />

      <div className="flex-1">
        {route.name === 'article' && (
          <>
            {articleStatus === 'loading' && (
              <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
                <div className="mx-auto w-12 h-12 rounded-full border-2 border-[rgba(255,138,0,0.25)] border-t-[#FF8A00] animate-spin" />
                <p className="mt-4 text-[14px] text-[#A1A1AA]">Loading publication…</p>
              </div>
            )}
            {articleStatus === 'not-found' && (
              <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
                <p className="text-[22px] font-semibold text-[#F5F5F5]">Article not found</p>
                <p className="mt-2 text-[14px] text-[#A1A1AA]">{articleError}</p>
                <button
                  type="button"
                  onClick={() => navigate({ name: 'home' })}
                  className="mt-6 fc-btn-primary px-6 py-3 text-[14px] cursor-pointer"
                >
                  Back to Publications
                </button>
              </div>
            )}
            {articleStatus === 'error' && (
              <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
                <p className="text-[22px] font-semibold text-[#F5F5F5]">Unable to load publication</p>
                <p className="mt-2 text-[14px] text-[#A1A1AA]">{articleError}</p>
                <button
                  type="button"
                  onClick={() => navigate({ name: 'home' })}
                  className="mt-6 fc-btn-secondary px-6 py-3 text-[14px] cursor-pointer"
                >
                  Back to Publications
                </button>
              </div>
            )}
            {article && articleStatus === 'ready' && (
              <ArticleReaderView
                article={article}
                relatedArticles={relatedArticles}
                onShareArticle={setShareArticle}
                onNavigate={navigate}
              />
            )}
          </>
        )}

        {route.name === 'home' && (
          <>
            {renderEmpty()}
            {status === 'ready' && (
              <HomeView
                articles={articles}
                initialAuthorFilter={authorFilter}
                onClearAuthorFilter={clearAuthorFilter}
                onShareArticle={setShareArticle}
                onNavigate={navigate}
              />
            )}
          </>
        )}

        {route.name === 'authors' && (
          <>
            {status === 'loading' ? (
              <div className="mx-auto max-w-[1280px] px-6 pt-16 pb-24 text-center">
                <div className="mx-auto w-12 h-12 rounded-full border-2 border-[rgba(255,138,0,0.25)] border-t-[#FF8A00] animate-spin" />
                <p className="mt-4 text-[14px] text-[#A1A1AA]">Loading contributors…</p>
              </div>
            ) : (
              <AuthorsView
                authors={authors}
                articles={articles}
                onSelectAuthor={handleSelectAuthor}
              />
            )}
          </>
        )}
      </div>

      <BottomNav route={route} onNavigate={navigate} />

      {shareArticle && (
        <ShareModal article={shareArticle} onClose={() => setShareArticle(null)} />
      )}
    </div>
  );
}
