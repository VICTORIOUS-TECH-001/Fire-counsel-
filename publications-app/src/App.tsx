import { useEffect, useMemo, useState } from 'react';
import {
  Article,
  AuthorProfile,
  PortalRoute,
} from './types';
import { SEED_ISSUES } from './data/seedData';
import { loadArticles, loadArticleBySlug, deriveAuthors } from './utils/storage';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { Footer } from './components/Footer';
import { HomeView } from './components/HomeView';
import { ArticleReaderView } from './components/ArticleReaderView';
import { IssuesView } from './components/IssuesView';
import { AuthorsView } from './components/AuthorsView';
import { ShareModal } from './components/ShareModal';

function getRouteFromLocation(): PortalRoute {
  const url = new URL(window.location.href);
  const view = url.searchParams.get('view');
  if (view === 'authors') return { name: 'authors' };
  if (view === 'issues') return { name: 'issues' };
  const match = url.pathname
    .replace(/\/+$/, '')
    .match(/^\/publications\/([a-z0-9]+(?:-[a-z0-9]+)*)$/i);
  if (match) return { name: 'article', slug: decodeURIComponent(match[1]) };
  return { name: 'home' };
}

export default function App() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [authors, setAuthors] = useState<AuthorProfile[]>([]);
  const [route, setRoute] = useState<PortalRoute>(() => getRouteFromLocation());
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [authorFilter, setAuthorFilter] = useState<string | null>(null);
  const [shareArticle, setShareArticle] = useState<Article | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const result = await loadArticles();
        if (cancelled) return;
        setArticles(result.articles);
        setAuthors(deriveAuthors(result.articles));
        setLoadState('ready');
      } catch (error) {
        if (cancelled) return;
        setLoadError(error instanceof Error ? error.message : 'Could not load publications.');
        setLoadState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // A deep link to an article outside the first page of the listing is fetched
  // directly so the link keeps working no matter how many articles exist.
  useEffect(() => {
    if (route.name !== 'article') return;
    if (articles.some((a) => a.slug === route.slug || a.id === route.slug)) return;
    let cancelled = false;
    (async () => {
      try {
        const article = await loadArticleBySlug(route.slug);
        if (cancelled || !article) return;
        setArticles((prev) =>
          prev.some((a) => a.slug === article.slug)
            ? prev.map((a) => (a.slug === article.slug ? article : a))
            : [article, ...prev]
        );
      } catch {
        // Leave the not-found state to the render below.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [route, articles]);

  // Sync the address with the in-app view, and back/forward with the address.
  useEffect(() => {
    const onPop = () => setRoute(getRouteFromLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const activeArticle = useMemo(() => {
    if (route.name !== 'article') return null;
    return (
      articles.find((a) => a.slug === route.slug || a.id === route.slug) || null
    );
  }, [route, articles]);

  // Update document title & OG metadata for shared article views
  useEffect(() => {
    if (activeArticle) {
      document.title = `${activeArticle.title} — Fire Counsel Publications`;
      const ogTitle = document.querySelector('meta[property="og:title"]');
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogTitle) ogTitle.setAttribute('content', activeArticle.title);
      if (ogDesc) ogDesc.setAttribute('content', activeArticle.abstract.slice(0, 180));
    } else {
      document.title = 'Fire Counsel AI — Publications Portal';
    }
  }, [activeArticle]);

  const navigate = (next: PortalRoute) => {
    if (next.name !== 'home') {
      setAuthorFilter(null);
    }
    let url = '/publications/';
    if (next.name === 'article') url = `/publications/${encodeURIComponent(next.slug)}`;
    else if (next.name === 'issues') url = '/publications/?view=issues';
    else if (next.name === 'authors') url = '/publications/?view=authors';
    const current = `${window.location.pathname}${window.location.search}`;
    if (url !== current) {
      window.history.pushState({}, '', url);
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const recentPublished = useMemo(
    () =>
      articles
        .filter((a) => a.status === 'published')
        .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()),
    [articles]
  );

  const relatedArticles = useMemo(() => {
    if (!activeArticle) return [];
    return recentPublished
      .filter((a) => a.id !== activeArticle.id)
      .sort((a, b) => {
        const aSame = a.practiceArea === activeArticle.practiceArea ? 1 : 0;
        const bSame = b.practiceArea === activeArticle.practiceArea ? 1 : 0;
        return bSame - aSame || b.citationsCount - a.citationsCount;
      })
      .slice(0, 3);
  }, [activeArticle, recentPublished]);

  return (
    <div className="min-h-screen flex flex-col bg-[#050505] text-[#F5F5F5]">
      <Header
        route={route}
        recentArticles={recentPublished}
        onNavigate={navigate}
      />

      <div className="flex-1">
        {loadState === 'loading' && (
          <main className="mx-auto max-w-[1280px] px-6 py-24 text-center">
            <p className="text-[15px] text-[#A1A1AA]">Loading publications…</p>
          </main>
        )}

        {loadState === 'error' && (
          <main className="mx-auto max-w-[680px] px-6 py-20 text-center">
            <h1 className="font-display text-[32px] text-[#F5F5F5]">Publications are unavailable</h1>
            <p className="mt-3 text-[14px] text-[#A1A1AA]">
              {loadError || 'The publications server returned an error.'} Try again in a moment.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 px-6 py-3 rounded-full fc-btn-primary text-[14px] font-bold cursor-pointer"
            >
              Retry
            </button>
          </main>
        )}

        {loadState === 'ready' && (
          <>
            {route.name === 'home' && (
              <HomeView
                articles={articles}
                initialAuthorFilter={authorFilter}
                onClearAuthorFilter={() => setAuthorFilter(null)}
                onShareArticle={setShareArticle}
                onNavigate={navigate}
              />
            )}

            {route.name === 'issues' && (
              <IssuesView issues={SEED_ISSUES} articles={articles} onNavigate={navigate} />
            )}

            {route.name === 'authors' && (
              <AuthorsView
                authors={authors}
                articles={articles}
                onSelectAuthor={(authorId) => {
                  setAuthorFilter(authorId);
                  navigate({ name: 'home' });
                  window.setTimeout(() => {
                    document
                      .getElementById('publications-feed')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }, 80);
                }}
              />
            )}

            {route.name === 'article' && activeArticle && (
              <ArticleReaderView
                article={activeArticle}
                relatedArticles={relatedArticles}
                onShareArticle={setShareArticle}
                onNavigate={navigate}
              />
            )}

            {route.name === 'article' && !activeArticle && (
              <main className="mx-auto max-w-[680px] px-4 py-20 text-center">
                <h1 className="font-display text-[32px] text-[#F5F5F5]">Publication Not Found</h1>
                <p className="mt-2 text-[14px] text-[#A1A1AA]">
                  This link may point to an article that has been removed or not yet published.
                </p>
                <button
                  type="button"
                  onClick={() => navigate({ name: 'home' })}
                  className="mt-6 px-6 py-3 rounded-full fc-btn-primary text-[14px] font-bold cursor-pointer"
                >
                  Browse Publications
                </button>
              </main>
            )}
          </>
        )}
      </div>

      <Footer onNavigate={navigate} />
      <BottomNav route={route} onNavigate={navigate} />

      {shareArticle && (
        <ShareModal article={shareArticle} onClose={() => setShareArticle(null)} />
      )}
    </div>
  );
}
