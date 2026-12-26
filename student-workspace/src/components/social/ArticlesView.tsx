import React, { useMemo, useState } from 'react';
import { Bookmark, Clock3, Eye, FileText, Heart, Search, Sparkles } from 'lucide-react';
import { formatCount, readingMinutes, timeAgo } from '../../shared/socialLogic.ts';
import type { SocialPost, SocialProfile } from '../../shared/socialTypes.ts';
import { AiChip, Avatar, EmptyState, PseudoBadge, VerifiedBadge, inputCls } from './socialUi.tsx';

interface Props {
  posts: SocialPost[];
  meId: string;
  bookmarkedIds: Set<string>;
  profileOf: (id: string) => SocialProfile | undefined;
  onOpenArticle: (post: SocialPost) => void;
  onOpenProfile: (id: string) => void;
  onCreateArticle: () => void;
}

export const ArticlesView: React.FC<Props> = ({ posts, meId, bookmarkedIds, profileOf, onOpenArticle, onOpenProfile, onCreateArticle }) => {
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'all' | 'mine' | 'saved'>('all');
  const articles = useMemo(() => {
    const all = posts.filter((p) => p.type === 'article');
    const needle = q.trim().toLowerCase();
    return all.filter((p) => {
      if (tab === 'mine' && p.authorId !== meId) return false;
      if (tab === 'saved' && !bookmarkedIds.has(p.id)) return false;
      if (!needle) return true;
      return [p.title ?? '', p.body, p.category, ...p.tags].some((f) => f.toLowerCase().includes(needle));
    }).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [posts, q, tab, meId, bookmarkedIds]);

  const featured = articles[0];
  const rest = articles.slice(1);
  const myDrafts = posts.filter((p) => p.type === 'article' && p.authorId === meId && p.status === 'draft');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-xl font-semibold text-neutral-900 dark:text-white flex items-center gap-2">
          <FileText className="w-6 h-6 text-[#FF8C1A]" /> Articles
          <span className="text-sm font-normal text-neutral-400">Long-form writing by students, for students</span>
        </h2>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search articles…" className={`${inputCls} pl-9 w-56`} aria-label="Search articles" />
          </div>
          <button type="button" onClick={onCreateArticle} className="inline-flex items-center gap-1.5 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[42px] text-sm font-bold">
            <Sparkles className="w-4 h-4" /> Write article
          </button>
        </div>
      </div>

      <div className="flex gap-1.5" role="tablist" aria-label="Article filter">
        {([['all', 'All articles'], ['mine', 'Written by me'], ['saved', 'Saved by me']] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded-full px-3.5 min-h-[38px] text-sm font-bold ${tab === id ? 'bg-[#FF8C1A] text-[#171721]' : 'border border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300'}`}>
            {label}
          </button>
        ))}
      </div>

      {myDrafts.length > 0 && tab !== 'saved' && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/[0.07] px-4 py-3">
          <p className="text-sm font-bold text-amber-700 dark:text-amber-300">Your drafts ({myDrafts.length})</p>
          <div className="flex flex-wrap gap-2 mt-2">
            {myDrafts.map((d) => (
              <button key={d.id} type="button" onClick={() => onOpenArticle(d)} className="rounded-full bg-white dark:bg-white/[0.06] border border-amber-500/30 px-3 py-1.5 text-xs font-bold hover:border-[#FF8C1A]">
                {d.title ?? 'Untitled draft'} · {timeAgo(d.createdAt)}
              </button>
            ))}
          </div>
        </div>
      )}

      {articles.length === 0 ? (
        <EmptyState
          icon={<FileText className="w-10 h-10" />}
          title="No articles here yet"
          body="Articles are where Fire Counsel students build a real reputation: one clear argument, well cited, that juniors save and seniors applaud. Start with the AI outline if you are stuck."
          action={<button type="button" onClick={onCreateArticle} className="rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[42px] text-sm font-bold">Write your first article</button>}
        />
      ) : (
        <>
          {featured && (
            <button type="button" onClick={() => onOpenArticle(featured)} className="block w-full text-left rounded-3xl overflow-hidden border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] hover:border-[#FF8C1A]/50 transition group">
              <div className="grid md:grid-cols-2">
                <div className="relative min-h-[220px]">
                  {(featured.coverImage ?? featured.mediaUrls[0]) ? (
                    <img src={featured.coverImage ?? featured.mediaUrls[0]} alt="" className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.02] transition duration-500" />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-[#FF8C1A] to-[#FF8C1A] flex items-center justify-center"><FileText className="w-16 h-16 text-white/40" /></div>
                  )}
                  <span className="absolute top-3 left-3 rounded-full bg-[#FF8C1A] text-[#171721] text-[11px] font-bold px-2.5 py-1">FEATURED</span>
                </div>
                <div className="p-5 sm:p-7">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-[#FF8C1A]">{featured.category} · {readingMinutes(featured.body)} min read</p>
                  <h3 className="font-display text-2xl font-semibold leading-snug mt-2 text-neutral-900 dark:text-white">{featured.title}</h3>
                  {featured.subtitle && <p className="text-neutral-500 dark:text-neutral-400 mt-2 leading-relaxed">{featured.subtitle}</p>}
                  <div className="flex items-center gap-2.5 mt-5">
                    <Avatar profile={profileOf(featured.authorId)} size={36} />
                    <div className="min-w-0">
                      <p className="text-sm font-bold flex items-center gap-1.5 flex-wrap">{profileOf(featured.authorId)?.displayName} {profileOf(featured.authorId)?.verified && <VerifiedBadge />}{profileOf(featured.authorId)?.isPseudo && <PseudoBadge />}{featured.aiAssisted && <AiChip />}</p>
                      <p className="text-xs text-neutral-400">{timeAgo(featured.createdAt)} · <Eye className="w-3.5 h-3.5 inline -mt-0.5" /> {formatCount(featured.views)} · <Heart className="w-3.5 h-3.5 inline -mt-0.5" /> {formatCount(Object.keys(featured.reactionsByUser).length)}</p>
                    </div>
                  </div>
                </div>
              </div>
            </button>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            {rest.map((post) => {
              const author = profileOf(post.authorId);
              return (
                <button key={post.id} type="button" onClick={() => onOpenArticle(post)} className="text-left rounded-2xl overflow-hidden border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] hover:border-[#FF8C1A]/50 transition">
                  {(post.coverImage ?? post.mediaUrls[0]) && <img src={post.coverImage ?? post.mediaUrls[0]} alt="" className="w-full h-40 object-cover" loading="lazy" />}
                  <div className="p-4">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-[#FF8C1A] flex items-center gap-2">
                      {post.category} <span className="normal-case text-neutral-400 inline-flex items-center gap-1"><Clock3 className="w-3.5 h-3.5" />{readingMinutes(post.body)} min</span>
                      {bookmarkedIds.has(post.id) && <Bookmark className="w-3.5 h-3.5 fill-current" />}
                      {post.aiAssisted && <AiChip />}
                    </p>
                    <h3 className="font-display text-lg font-semibold leading-snug mt-1.5 line-clamp-2 text-neutral-900 dark:text-white">{post.title}</h3>
                    <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1.5 line-clamp-2">{post.subtitle ?? post.body.replace(/\*\*/g, '').slice(0, 160)}</p>
                    <div className="flex items-center gap-2 mt-3.5" onClick={(e) => e.stopPropagation()}>
                      <Avatar profile={author} size={28} />
                      <span className="text-xs font-bold flex items-center gap-1">{author?.displayName}{author?.isPseudo && <PseudoBadge />}</span>
                      <span className="ml-auto text-xs text-neutral-400 inline-flex items-center gap-1"><Eye className="w-3.5 h-3.5" />{formatCount(post.views)} · <Heart className="w-3.5 h-3.5" />{formatCount(Object.keys(post.reactionsByUser).length)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
