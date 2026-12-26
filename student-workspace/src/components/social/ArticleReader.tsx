import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bookmark, Eye, Heart, Lightbulb, MessageCircle, Send, Share2, Sparkles, ThumbsUp, X } from 'lucide-react';
import { formatCount, reactionCounts, readingMinutes, summarizeLocal, timeAgo } from '../../shared/socialLogic.ts';
import type { SocialComment, SocialPost, SocialProfile } from '../../shared/socialTypes.ts';
import { AiChip, Avatar, PseudoBadge, RichText, VerifiedBadge } from './socialUi.tsx';

interface Props {
  post: SocialPost;
  author?: SocialProfile;
  meId: string;
  me: SocialProfile;
  comments: SocialComment[];
  bookmarked: boolean;
  related: SocialPost[];
  profileOf: (id: string) => SocialProfile | undefined;
  onClose: () => void;
  onReact: (postId: string, kind: 'like' | 'insightful' | 'applaud') => void;
  onBookmark: (postId: string) => void;
  onComment: (postId: string, body: string) => Promise<void> | void;
  onOpenProfile: (id: string) => void;
  onOpenArticle: (post: SocialPost) => void;
  onFollowToggle: (id: string) => void;
  isFollowing: (id: string) => boolean;
  onView: (postId: string) => void;
  onAiPolish: (text: string) => Promise<string>;
}

export const ArticleReader: React.FC<Props> = ({ post, author, meId, me, comments, bookmarked, related, profileOf, onClose, onReact, onBookmark, onComment, onOpenProfile, onOpenArticle, onFollowToggle, isFollowing, onView, onAiPolish }) => {
  const [progress, setProgress] = useState(0);
  const [showSummary, setShowSummary] = useState(false);
  const [draft, setDraft] = useState('');
  const [polishing, setPolishing] = useState(false);
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const viewedRef = useRef<string | null>(null);

  useEffect(() => {
    if (viewedRef.current !== post.id) { viewedRef.current = post.id; onView(post.id); }
    bodyScrollRef.current?.scrollTo({ top: 0 });
    setProgress(0);
  }, [post.id, onView]);

  const counts = reactionCounts(post);
  const blocks = useMemo(() => renderArticleBlocks(post.body), [post.body]);
  const postComments = comments.filter((c) => c.postId === post.id && !c.deleted && !c.parentId);
  const replyCount = (id: string) => comments.filter((c) => c.parentId === id && !c.deleted).length;

  function onScroll() {
    const el = bodyScrollRef.current;
    if (!el) return;
    const max = el.scrollHeight - el.clientHeight;
    setProgress(max > 0 ? Math.min(100, Math.round((el.scrollTop / max) * 100)) : 0);
  }

  async function polish() {
    if (!draft.trim()) return;
    setPolishing(true);
    try { setDraft(await onAiPolish(draft)); } finally { setPolishing(false); }
  }

  const reactionBtn = (kind: 'like' | 'insightful' | 'applaud', label: string, icon: React.ReactNode) => {
    const active = post.reactionsByUser[meId] === kind;
    return (
      <button
        key={kind}
        type="button"
        onClick={() => onReact(post.id, kind)}
        aria-pressed={active}
        className={`inline-flex items-center gap-1.5 rounded-full px-3 min-h-[40px] text-sm font-bold transition ${active ? 'bg-[#FF8C1A] text-[#171721]' : 'border border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/60'}`}
      >
        {icon} {label} <span className="font-mono-tabular">{formatCount(counts[kind])}</span>
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-[#0B0B0D] flex flex-col" role="dialog" aria-modal="true" aria-label={post.title ?? 'Article'}>
      <div className="h-1 bg-neutral-100 dark:bg-white/[0.06] shrink-0">
        <div className="h-full bg-[#FF8C1A] transition-[width] duration-150" style={{ width: `${progress}%` }} />
      </div>
      <header className="shrink-0 border-b border-neutral-200 dark:border-white/[0.08] px-4 lg:px-8 h-14 flex items-center gap-3">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/12 px-3 min-h-[38px] text-sm font-bold hover:border-[#FF8C1A]/50">
          <ArrowLeft className="w-4 h-4" /> <span className="hidden sm:inline">Back to Social</span>
        </button>
        <p className="hidden md:block flex-1 text-center text-sm font-semibold text-neutral-500 truncate px-4">{post.title}</p>
        <span className="ml-auto md:ml-0 text-xs text-neutral-400 font-mono-tabular shrink-0">{progress}% read</span>
        <button type="button" onClick={onClose} aria-label="Close article" className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-white/[0.06] text-neutral-500">
          <X className="w-5 h-5" />
        </button>
      </header>

      <div ref={bodyScrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <article className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="rounded-full bg-[#FF8C1A]/12 text-[#FF8C1A] border border-[#FF8C1A]/30 px-2.5 py-1 text-[11px] font-bold">ARTICLE</span>
            <span className="text-xs font-semibold text-neutral-400">{post.category} · {readingMinutes(post.body)} min read · {timeAgo(post.createdAt)}</span>
            {post.aiAssisted && <AiChip />}
          </div>
          <h1 className="font-display text-3xl sm:text-[2.6rem] leading-[1.12] font-semibold text-neutral-900 dark:text-white">{post.title ?? 'Article'}</h1>
          {post.subtitle && <p className="mt-3 text-lg leading-relaxed text-neutral-500 dark:text-neutral-400 font-display italic">{post.subtitle}</p>}

          <div className="flex flex-wrap items-center gap-3 mt-6 pb-6 border-b border-neutral-200 dark:border-white/[0.08]">
            <Avatar profile={author} size={48} onClick={() => author && onOpenProfile(author.id)} />
            <div className="flex-1 min-w-0">
              <p className="flex items-center gap-1.5 font-bold text-neutral-900 dark:text-white flex-wrap">
                {author?.displayName ?? 'Student'} {author?.verified && <VerifiedBadge />} {author?.isPseudo && <PseudoBadge />}
              </p>
              <p className="text-xs text-neutral-500 truncate">{author?.headline || author?.institution}</p>
            </div>
            {author && author.id !== meId && (
              <button type="button" onClick={() => onFollowToggle(author.id)} className={`rounded-full px-4 min-h-[38px] text-sm font-bold ${isFollowing(author.id) ? 'border border-neutral-300 dark:border-white/15 text-neutral-600 dark:text-neutral-300' : 'bg-[#FF8C1A] text-[#171721] hover:bg-[#FF8C1A]'}`}>
                {isFollowing(author.id) ? 'Following' : 'Follow'}
              </button>
            )}
            <span className="inline-flex items-center gap-1 text-xs text-neutral-400"><Eye className="w-4 h-4" />{formatCount(post.views)} reads</span>
          </div>

          {post.coverImage && (
            <img src={post.coverImage} alt="" className="w-full max-h-[420px] object-cover rounded-2xl mt-6" />
          )}

          <button
            type="button"
            onClick={() => setShowSummary((v) => !v)}
            className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 text-violet-600 dark:text-violet-300 px-3 min-h-[36px] text-xs font-bold hover:bg-violet-500/10"
          >
            <Sparkles className="w-4 h-4" /> {showSummary ? 'Hide AI summary' : 'AI TLDR summary'}
          </button>
          {showSummary && (
            <div className="mt-3 rounded-2xl bg-violet-500/[0.08] border border-violet-500/25 px-4 py-3.5 text-[15px] leading-relaxed text-violet-900 dark:text-violet-200 whitespace-pre-wrap">
              {summarizeLocal(post.body)}
            </div>
          )}

          <div className="mt-6 space-y-5 text-[1.05rem] leading-[1.85] text-neutral-800 dark:text-neutral-200">
            {blocks}
          </div>

          {post.references && (
            <div className="mt-10 rounded-2xl bg-neutral-50 dark:bg-white/[0.04] border border-neutral-200 dark:border-white/[0.08] p-4">
              <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-500 mb-1.5">References & authorities</h3>
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{post.references}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 mt-6">
            {post.tags.map((t) => <span key={t} className="rounded-full bg-neutral-100 dark:bg-white/[0.06] px-2.5 py-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-300">#{t}</span>)}
          </div>

          <div className="flex flex-wrap items-center gap-2 mt-8 pt-6 border-t border-neutral-200 dark:border-white/[0.08]">
            {reactionBtn('applaud', 'Applaud (clap)', <ThumbsUp className="w-4 h-4" />)}
            {reactionBtn('insightful', 'Insightful', <Lightbulb className="w-4 h-4" />)}
            {reactionBtn('like', 'Like', <Heart className="w-4 h-4" />)}
            <span className="flex-1" />
            <button type="button" onClick={() => onBookmark(post.id)} aria-pressed={bookmarked} className={`inline-flex items-center gap-1.5 rounded-full px-3 min-h-[40px] text-sm font-bold border ${bookmarked ? 'border-[#FF8C1A] text-[#FF8C1A] bg-[#FF8C1A]/10' : 'border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300'}`}>
              <Bookmark className={`w-4 h-4 ${bookmarked ? 'fill-current' : ''}`} /> {bookmarked ? 'Saved' : 'Save'}
            </button>
            <button type="button" onClick={() => { void navigator.clipboard?.writeText(`${window.location.origin}/#social/${post.id}`).catch(() => {}); }} className="inline-flex items-center gap-1.5 rounded-full px-3 min-h-[40px] text-sm font-bold border border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300">
              <Share2 className="w-4 h-4" /> Share
            </button>
          </div>

          {related.length > 0 && (
            <section className="mt-10">
              <h2 className="font-display text-xl font-semibold mb-3">Read next</h2>
              <div className="grid sm:grid-cols-2 gap-3">
                {related.slice(0, 4).map((r) => {
                  const ra = profileOf(r.authorId);
                  return (
                    <button key={r.id} type="button" onClick={() => onOpenArticle(r)} className="text-left rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] overflow-hidden hover:border-[#FF8C1A]/50 transition">
                      {(r.coverImage ?? r.mediaUrls[0]) && <img src={r.coverImage ?? r.mediaUrls[0]} alt="" className="w-full h-28 object-cover" loading="lazy" />}
                      <div className="p-3.5">
                        <p className="font-display font-semibold leading-snug line-clamp-2">{r.title}</p>
                        <p className="text-xs text-neutral-400 mt-1.5">{ra?.displayName} · {readingMinutes(r.body)} min · {formatCount(Object.keys(r.reactionsByUser).length)} reactions</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <section className="mt-12 pb-10">
            <h2 className="font-display text-xl font-semibold flex items-center gap-2"><MessageCircle className="w-5 h-5 text-[#FF8C1A]" /> Responses ({comments.filter((c) => c.postId === post.id && !c.deleted).length})</h2>
            <div className="flex gap-3 mt-4">
              <Avatar profile={me} size={38} />
              <div className="flex-1">
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} placeholder="Respond with substance — a counter-argument, an authority, a worked example…" className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-3 py-2.5 text-sm focus:outline-none focus:border-[#FF8C1A] resize-y" />
                <div className="flex gap-2 mt-2">
                  <button type="button" disabled={!draft.trim() || polishing} onClick={() => void polish()} className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 text-violet-600 dark:text-violet-300 px-3 min-h-[36px] text-xs font-bold disabled:opacity-40">
                    <Sparkles className="w-3.5 h-3.5" /> {polishing ? 'Polishing…' : 'AI polish'}
                  </button>
                  <button type="button" disabled={!draft.trim()} onClick={() => { void onComment(post.id, draft.trim()); setDraft(''); }} className="inline-flex items-center gap-1.5 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-4 min-h-[36px] text-xs font-bold disabled:opacity-40">
                    <Send className="w-3.5 h-3.5" /> Publish response
                  </button>
                </div>
              </div>
            </div>
            <div className="space-y-4 mt-6">
              {postComments.map((cm) => {
                const a = profileOf(cm.authorId);
                return (
                  <div key={cm.id} className="flex gap-3">
                    <Avatar profile={a} size={38} onClick={() => a && onOpenProfile(a.id)} />
                    <div className="flex-1">
                      <p className="text-sm font-bold flex items-center gap-1.5 flex-wrap">{a?.displayName} {a?.isPseudo && <PseudoBadge />} <span className="font-normal text-xs text-neutral-400">{timeAgo(cm.createdAt)}{replyCount(cm.id) ? ` · ${replyCount(cm.id)} replies` : ''}</span></p>
                      <RichText text={cm.body} className="block text-[15px] leading-relaxed mt-0.5 whitespace-pre-wrap" />
                    </div>
                  </div>
                );
              })}
              {postComments.length === 0 && <p className="text-sm text-neutral-400">No responses yet. A sharp first response often becomes the most-read part of the article.</p>}
            </div>
          </section>
        </article>
      </div>
    </div>
  );
};

function renderArticleBlocks(body: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const paragraphs = body.split(/\n{2,}/);
  paragraphs.forEach((para, pi) => {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      if (line.startsWith('## ')) {
        out.push(<h2 key={`${pi}-${line}`} className="font-display text-2xl font-semibold text-neutral-900 dark:text-white pt-4">{line.slice(3).replace(/\*\*/g, '')}</h2>);
      } else if (line.startsWith('# ')) {
        out.push(<h2 key={`${pi}-${line}`} className="font-display text-[1.7rem] font-semibold text-neutral-900 dark:text-white pt-4">{line.slice(2).replace(/\*\*/g, '')}</h2>);
      } else if (/^\d+[.)]\s/.test(line) || line.startsWith('- ') || line.startsWith('• ')) {
        const text = line.replace(/^\d+[.)]\s*/, '').replace(/^[-•]\s*/, '');
        out.push(
          <p key={`${pi}-${line}`} className="flex gap-2.5">
            <span className="mt-[0.62em] w-1.5 h-1.5 rounded-full bg-[#FF8C1A] shrink-0" />
            <span><RichText text={text} /></span>
          </p>,
        );
      } else {
        out.push(<p key={`${pi}-${line}`}><RichText text={line} /></p>);
      }
    }
  });
  return out;
}
