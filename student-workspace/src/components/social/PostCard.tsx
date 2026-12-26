import React, { useMemo, useState } from 'react';
import {
  Bookmark, Eye, Flag, Heart, Lightbulb, MessageCircle, MoreHorizontal,
  Repeat2, Send, Share2, Sparkles, ThumbsUp, Trophy, HelpCircle, Play, Trash2, Ban, Check,
} from 'lucide-react';
import { formatCount, reactionCounts, readingMinutes, summarizeLocal, timeAgo, topComments } from '../../shared/socialLogic.ts';
import type { ReactionKind, SocialComment, SocialGroup, SocialPost, SocialProfile } from '../../shared/socialTypes.ts';
import { AiChip, Avatar, EmptyState, PseudoBadge, RichText, VerifiedBadge } from './socialUi.tsx';

export interface PostCardActions {
  onReact: (postId: string, kind: ReactionKind) => void;
  onRepost: (postId: string) => void;
  onBookmark: (postId: string) => void;
  onVote: (postId: string, optionId: string) => void;
  onComment: (postId: string, body: string, parentId?: string) => Promise<void> | void;
  onReactComment: (commentId: string) => void;
  onDeleteComment: (commentId: string) => void;
  onDeletePost: (postId: string) => void;
  onOpenProfile: (userId: string) => void;
  onOpenArticle: (post: SocialPost) => void;
  onOpenReels: () => void;
  onOpenPost: (postId: string) => void;
  onTag: (tag: string) => void;
  onReport: (targetType: 'post' | 'comment' | 'user', targetId: string) => void;
  onBlock: (userId: string) => void;
  onFollowToggle: (userId: string) => void;
  onAiPolish: (text: string) => Promise<string>;
  isFollowing: (userId: string) => boolean;
}

interface Props {
  post: SocialPost;
  author?: SocialProfile;
  meId: string;
  me: SocialProfile;
  comments: SocialComment[];
  bookmarked: boolean;
  group?: SocialGroup;
  profileOf: (id: string) => SocialProfile | undefined;
  actions: PostCardActions;
}

const REACTIONS: Array<{ kind: ReactionKind; label: string; icon: React.ReactNode }> = [
  { kind: 'like', label: 'Like', icon: <Heart className="w-4 h-4" /> },
  { kind: 'insightful', label: 'Insightful', icon: <Lightbulb className="w-4 h-4" /> },
  { kind: 'applaud', label: 'Applaud', icon: <ThumbsUp className="w-4 h-4" /> },
];

export const PostCard: React.FC<Props> = ({ post, author, meId, comments, bookmarked, group, profileOf, actions }) => {
  const [showComments, setShowComments] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [polishing, setPolishing] = useState(false);
  const [copied, setCopied] = useState(false);

  const counts = reactionCounts(post);
  const mine = post.authorId === meId;
  const postComments = useMemo(() => topComments(comments, post.id), [comments, post.id]);
  const totalVotes = post.pollOptions?.reduce((n, o) => n + o.voterIds.length, 0) ?? 0;
  const excerpt = post.type === 'article'
    ? post.body.split('\n\n').filter((p) => !p.startsWith('##')).slice(0, 2).join('\n\n').replace(/\*\*/g, '')
    : post.body;

  async function submitComment() {
    const body = draft.trim();
    if (!body) return;
    await actions.onComment(post.id, body, replyTo ?? undefined);
    setDraft('');
    setReplyTo(null);
  }

  async function polish() {
    if (!draft.trim()) return;
    setPolishing(true);
    try { setDraft(await actions.onAiPolish(draft)); } finally { setPolishing(false); }
  }

  async function share() {
    const url = `${window.location.origin}/#social/${post.id}`;
    try {
      if (navigator.share) { await navigator.share({ title: post.title ?? 'Fire Counsel Social', text: post.body.slice(0, 140), url }); return; }
      throw new Error('no-share');
    } catch {
      try { await navigator.clipboard.writeText(url); setCopied(true); window.setTimeout(() => setCopied(false), 1800); } catch { /* clipboard unavailable */ }
    }
  }

  const typeChip = post.type === 'question'
    ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold"><HelpCircle className="w-3 h-3" /> Question</span>
    : post.type === 'achievement'
      ? <span className="inline-flex items-center gap-1 rounded-full bg-yellow-500/15 text-yellow-600 dark:text-yellow-300 border border-yellow-500/30 px-2 py-0.5 text-[10px] font-bold"><Trophy className="w-3 h-3" /> Achievement</span>
      : post.type === 'reel'
        ? <span className="inline-flex items-center gap-1 rounded-full bg-pink-500/15 text-pink-600 dark:text-pink-300 border border-pink-500/30 px-2 py-0.5 text-[10px] font-bold"><Play className="w-3 h-3" /> Reel</span>
        : post.type === 'article'
          ? <span className="inline-flex items-center rounded-full bg-[#FF8C1A]/15 text-[#FF8C1A] border border-[#FF8C1A]/30 px-2 py-0.5 text-[10px] font-bold">Article · {readingMinutes(post.body)} min read</span>
          : post.type === 'poll'
            ? <span className="inline-flex items-center rounded-full bg-sky-500/15 text-sky-600 dark:text-sky-300 border border-sky-500/30 px-2 py-0.5 text-[10px] font-bold">Poll</span>
            : null;

  return (
    <article className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] shadow-sm overflow-hidden" id={`social-${post.id}`}>
      {/* Author row */}
      <header className="flex items-start gap-3 px-4 sm:px-5 pt-4">
        <Avatar profile={author} size={44} onClick={() => author && actions.onOpenProfile(author.id)} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" onClick={() => author && actions.onOpenProfile(author.id)} className="font-semibold text-sm text-neutral-900 dark:text-white hover:underline truncate">
              {author?.displayName ?? 'Student'}
            </button>
            {author?.verified && <VerifiedBadge />}
            {author?.isPseudo && <PseudoBadge />}
            {post.aiAssisted && <AiChip />}
            {post.status === 'draft' && <span className="rounded-full bg-neutral-500/15 px-2 py-0.5 text-[10px] font-bold text-neutral-500">Draft</span>}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
            @{author?.username} · {author?.institution || author?.headline || ''} · {timeAgo(post.createdAt)}
          </p>
          {group && <p className="text-[11px] font-semibold text-[#FF8C1A]">in {group.name}</p>}
        </div>
        <div className="flex items-center gap-1">
          {!mine && author && (
            <button
              type="button"
              onClick={() => actions.onFollowToggle(author.id)}
              className={`min-h-[32px] rounded-full px-3 text-xs font-bold transition ${actions.isFollowing(author.id) ? 'border border-neutral-300 dark:border-white/15 text-neutral-600 dark:text-neutral-300' : 'bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721]'}`}
            >
              {actions.isFollowing(author.id) ? 'Following' : 'Follow'}
            </button>
          )}
          <div className="relative">
            <button type="button" aria-label="More options" onClick={() => setMenuOpen((v) => !v)} className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-white/[0.06] text-neutral-500">
              <MoreHorizontal className="w-5 h-5" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-10 z-20 w-52 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#17181f] shadow-xl p-1.5 text-sm">
                {!mine && (
                  <>
                    <button type="button" className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-neutral-100 dark:hover:bg-white/[0.06]" onClick={() => { setMenuOpen(false); actions.onReport('post', post.id); }}>
                      <Flag className="w-4 h-4 text-neutral-500" /> Report post
                    </button>
                    <button type="button" className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-neutral-100 dark:hover:bg-white/[0.06]" onClick={() => { setMenuOpen(false); author && actions.onBlock(author.id); }}>
                      <Ban className="w-4 h-4 text-neutral-500" /> Block {author?.displayName.split(' ')[0]}
                    </button>
                  </>
                )}
                {mine && (
                  <button type="button" className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-red-500 hover:bg-red-500/10" onClick={() => { setMenuOpen(false); actions.onDeletePost(post.id); }}>
                    <Trash2 className="w-4 h-4" /> Delete post
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="px-4 sm:px-5 pb-2">
        <div className="flex items-center gap-2 flex-wrap mb-1.5">
          {typeChip}
          {post.category && <span className="text-[11px] font-semibold text-neutral-400">{post.category}</span>}
          <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400"><Eye className="w-3.5 h-3.5" />{formatCount(post.views)}</span>
        </div>
        {post.title && (
          <h3 className={`font-display font-semibold text-neutral-900 dark:text-white ${post.type === 'article' ? 'text-xl leading-snug' : 'text-base'}`}>
            {post.title}
          </h3>
        )}
        {post.subtitle && <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">{post.subtitle}</p>}
        <RichText text={excerpt} onTag={actions.onTag} className="block text-[15px] leading-relaxed text-neutral-800 dark:text-neutral-200 mt-2 whitespace-pre-wrap" />
        {post.type === 'article' && (
          <button type="button" onClick={() => actions.onOpenArticle(post)} className="mt-2 text-sm font-bold text-[#FF8C1A] hover:underline">
            Continue reading →
          </button>
        )}
        {showSummary && (
          <div className="mt-3 rounded-xl bg-violet-500/[0.08] border border-violet-500/25 px-3.5 py-3 text-sm text-violet-900 dark:text-violet-200 whitespace-pre-wrap">
            {summarizeLocal(post.body)}
          </div>
        )}
      </div>

      {/* Media / reel / poll */}
      {post.type === 'reel' ? (
        <button type="button" onClick={actions.onOpenReels} className="relative block w-full aspect-[16/10] overflow-hidden group" aria-label="Watch reel">
          {(post.videoPoster ?? post.coverImage) ? (
            <img src={post.videoPoster ?? post.coverImage} alt="" className="w-full h-full object-cover transition duration-500 group-hover:scale-[1.03]" loading="lazy" />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#FF8C1A] to-[#FF8C1A]" />
          )}
          <span className="absolute inset-0 bg-black/25 flex items-center justify-center">
            <span className="w-14 h-14 rounded-full bg-white/90 flex items-center justify-center shadow-xl"><Play className="w-7 h-7 text-[#FF8C1A] ml-1" /></span>
          </span>
          <span className="absolute bottom-3 right-3 rounded-full bg-black/60 text-white text-[11px] font-bold px-2.5 py-1">Watch Reel</span>
        </button>
      ) : (post.coverImage || post.mediaUrls[0]) ? (
        <button type="button" onClick={() => post.type === 'article' ? actions.onOpenArticle(post) : undefined} className="block w-full max-h-[420px] overflow-hidden">
          <img src={post.coverImage ?? post.mediaUrls[0]} alt="" className="w-full h-full max-h-[420px] object-cover" loading="lazy" />
        </button>
      ) : null}

      {post.pollOptions && (
        <div className="px-4 sm:px-5 pt-3 space-y-2">
          {post.pollOptions.map((opt) => {
            const voted = opt.voterIds.includes(meId);
            const pct = totalVotes ? Math.round((opt.voterIds.length / totalVotes) * 100) : 0;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => actions.onVote(post.id, opt.id)}
                className={`relative w-full overflow-hidden rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition ${voted ? 'border-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A]' : 'border-neutral-200 dark:border-white/10 hover:border-[#FF8C1A]/60 text-neutral-700 dark:text-neutral-200'}`}
              >
                {totalVotes > 0 && <span className="absolute inset-y-0 left-0 bg-[#FF8C1A]/12" style={{ width: `${pct}%` }} />}
                <span className="relative flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">{opt.text}{voted && <Check className="w-4 h-4" />}</span>
                  {totalVotes > 0 && <span className="font-mono-tabular text-xs">{pct}%</span>}
                </span>
              </button>
            );
          })}
          <p className="text-xs text-neutral-400">{totalVotes} vote{totalVotes === 1 ? '' : 's'} · tap an option to vote</p>
        </div>
      )}

      {post.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-4 sm:px-5 pt-3">
          {post.tags.map((t) => (
            <button key={t} type="button" onClick={() => actions.onTag(t)} className="rounded-full bg-neutral-100 dark:bg-white/[0.06] hover:bg-[#FF8C1A]/15 px-2.5 py-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
              #{t}
            </button>
          ))}
        </div>
      )}

      {/* Action bar */}
      <div className="flex items-center justify-between gap-1 px-3 sm:px-4 py-2.5 mt-1 border-t border-neutral-100 dark:border-white/[0.06]">
        <div className="flex items-center gap-0.5">
          {REACTIONS.map((r) => {
            const active = post.reactionsByUser[meId] === r.kind;
            return (
              <button
                key={r.kind}
                type="button"
                onClick={() => actions.onReact(post.id, r.kind)}
                aria-pressed={active}
                className={`min-h-[38px] px-2 sm:px-2.5 rounded-full flex items-center gap-1.5 text-xs font-bold transition ${active ? 'bg-[#FF8C1A]/15 text-[#FF8C1A]' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-white/[0.06] hover:text-[#FF8C1A]'}`}
              >
                {r.icon}<span className="font-mono-tabular">{formatCount(counts[r.kind])}</span>
                <span className="hidden md:inline">{r.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowComments((v) => !v)}
            className="min-h-[38px] px-2 sm:px-2.5 rounded-full flex items-center gap-1.5 text-xs font-bold text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-white/[0.06]"
          >
            <MessageCircle className="w-4 h-4" /><span className="font-mono-tabular">{postComments.length}</span><span className="hidden md:inline">Comment</span>
          </button>
          <button
            type="button"
            onClick={() => actions.onRepost(post.id)}
            aria-pressed={post.repostUserIds.includes(meId)}
            className={`min-h-[38px] px-2 sm:px-2.5 rounded-full flex items-center gap-1.5 text-xs font-bold transition ${post.repostUserIds.includes(meId) ? 'bg-emerald-500/15 text-emerald-600' : 'text-neutral-500 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-white/[0.06]'}`}
          >
            <Repeat2 className="w-4 h-4" /><span className="font-mono-tabular">{formatCount(post.repostUserIds.length)}</span><span className="hidden md:inline">Repost</span>
          </button>
        </div>
        <div className="flex items-center gap-0.5">
          <button type="button" onClick={() => setShowSummary((v) => !v)} title="AI summary" className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-violet-500 hover:bg-violet-500/10">
            <Sparkles className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => void share()} title="Share" className="min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-white/[0.06]">
            {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Share2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => actions.onBookmark(post.id)}
            aria-pressed={bookmarked}
            title="Save"
            className={`min-w-[38px] min-h-[38px] rounded-full flex items-center justify-center ${bookmarked ? 'text-[#FF8C1A] bg-[#FF8C1A]/12' : 'text-neutral-500 hover:bg-neutral-100 dark:hover:bg-white/[0.06]'}`}
          >
            <Bookmark className={`w-4 h-4 ${bookmarked ? 'fill-current' : ''}`} />
          </button>
        </div>
      </div>

      {/* Comments */}
      {showComments && (
        <div className="border-t border-neutral-100 dark:border-white/[0.06] px-4 sm:px-5 py-4 space-y-4 bg-neutral-50/60 dark:bg-white/[0.02]">
          {postComments.length === 0 ? (
            <p className="text-sm text-neutral-400">No comments yet — be the first thoughtful voice here.</p>
          ) : (
            postComments.map((cm) => (
              <CommentRow key={cm.id} comment={cm} depth={0} {...{ profileOf, meId, actions }} onReply={(id) => { setReplyTo(id); }} all={postComments} />
            ))
          )}
          <div>
            {replyTo && (
              <p className="text-xs font-semibold text-[#FF8C1A] mb-1.5">
                Replying… <button type="button" className="underline text-neutral-400" onClick={() => setReplyTo(null)}>cancel</button>
              </p>
            )}
            <div className="flex gap-2.5">
              <Avatar profile={profileOf(meId)} size={34} />
              <div className="flex-1">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  rows={2}
                  placeholder={replyTo ? 'Write a reply…' : 'Add your voice — cite an authority if you can…'}
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151b] px-3 py-2 text-sm focus:outline-none focus:border-[#FF8C1A] resize-y"
                />
                <div className="flex items-center gap-2 mt-1.5">
                  <button
                    type="button"
                    disabled={!draft.trim() || polishing}
                    onClick={() => void polish()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 text-violet-600 dark:text-violet-300 px-2.5 min-h-[32px] text-xs font-bold disabled:opacity-40 hover:bg-violet-500/10"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> {polishing ? 'Polishing…' : 'AI polish'}
                  </button>
                  <button
                    type="button"
                    disabled={!draft.trim()}
                    onClick={() => void submitComment()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-3.5 min-h-[32px] text-xs font-bold disabled:opacity-40"
                  >
                    <Send className="w-3.5 h-3.5" /> {replyTo ? 'Reply' : 'Comment'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </article>
  );
};

const CommentRow: React.FC<{
  comment: SocialComment;
  depth: number;
  all: SocialComment[];
  meId: string;
  profileOf: (id: string) => SocialProfile | undefined;
  actions: PostCardActions;
  onReply: (id: string) => void;
}> = ({ comment, depth, all, meId, profileOf, actions, onReply }) => {
  const author = profileOf(comment.authorId);
  const replies = all.filter((c) => c.parentId === comment.id);
  const liked = Boolean(comment.reactionsByUser[meId]);
  const likeCount = Object.keys(comment.reactionsByUser).length;
  return (
    <div className={depth > 0 ? 'ml-10 border-l-2 border-neutral-200 dark:border-white/[0.08] pl-3' : ''}>
      <div className="flex gap-2.5">
        <Avatar profile={author} size={32} onClick={() => author && actions.onOpenProfile(author.id)} />
        <div className="flex-1 min-w-0">
          <div className="rounded-xl bg-white dark:bg-[#14151b] border border-neutral-100 dark:border-white/[0.06] px-3 py-2">
            <p className="text-xs font-bold text-neutral-900 dark:text-white flex items-center gap-1.5 flex-wrap">
              {author?.displayName ?? 'Student'}{author?.isPseudo && <PseudoBadge />}
              <span className="font-normal text-neutral-400">@{author?.username} · {timeAgo(comment.createdAt)}</span>
            </p>
            <RichText text={comment.body} onTag={actions.onTag} className="block text-sm text-neutral-800 dark:text-neutral-200 mt-0.5 whitespace-pre-wrap" />
          </div>
          <div className="flex items-center gap-3 mt-1 pl-1 text-xs font-semibold text-neutral-500">
            <button type="button" onClick={() => actions.onReactComment(comment.id)} className={`inline-flex items-center gap-1 hover:text-[#FF8C1A] ${liked ? 'text-[#FF8C1A]' : ''}`}>
              <Heart className={`w-3.5 h-3.5 ${liked ? 'fill-current' : ''}`} /> {likeCount > 0 ? likeCount : 'Like'}
            </button>
            {depth === 0 && <button type="button" onClick={() => onReply(comment.id)} className="hover:text-[#FF8C1A]">Reply</button>}
            {comment.authorId === meId && (
              <button type="button" onClick={() => actions.onDeleteComment(comment.id)} className="hover:text-red-500">Delete</button>
            )}
            {comment.authorId !== meId && (
              <button type="button" onClick={() => actions.onReport('comment', comment.id)} className="hover:text-red-500 inline-flex items-center gap-1"><Flag className="w-3 h-3" />Report</button>
            )}
          </div>
          {replies.map((r) => (
            <div key={r.id} className="mt-3">
              <CommentRow comment={r} depth={depth + 1} all={all} meId={meId} profileOf={profileOf} actions={actions} onReply={onReply} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export { EmptyState };
