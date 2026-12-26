import React, { useEffect, useRef, useState } from 'react';
import {
  AlignLeft, FileText, HelpCircle, ImagePlus, Lightbulb, ListChecks, Play,
  Sparkles, Trophy, Type, Wand2, X, Link2, MessageSquare,
} from 'lucide-react';
import { SOCIAL_CATEGORIES, readingMinutes } from '../../shared/socialLogic.ts';
import type { SocialAiResponse, SocialPostType, SocialProfile } from '../../shared/socialTypes.ts';
import { Avatar, inputCls, labelCls } from './socialUi.tsx';

export interface ComposerDraft {
  type: SocialPostType;
  title?: string;
  subtitle?: string;
  body: string;
  coverImage?: string;
  mediaUrls: string[];
  videoUrl?: string;
  videoPoster?: string;
  tags: string[];
  category: string;
  groupId?: string;
  audience: 'public' | 'followers' | 'friends' | 'group' | 'private';
  pollOptions?: string[];
  status: 'published' | 'draft';
  aiAssisted: boolean;
}

interface Props {
  me: SocialProfile;
  groups: Array<{ id: string; name: string }>;
  initialText?: string;
  initialType?: SocialPostType;
  onSubmit: (draft: ComposerDraft) => Promise<void> | void;
  onAi: (action: string, payload: { text?: string; topic?: string; tone?: string }) => Promise<SocialAiResponse>;
  compact?: boolean;
}

const TYPE_TABS: Array<{ id: SocialPostType; label: string; icon: React.ReactNode }> = [
  { id: 'post', label: 'Post', icon: <AlignLeft className="w-4 h-4" /> },
  { id: 'article', label: 'Article', icon: <FileText className="w-4 h-4" /> },
  { id: 'question', label: 'Question', icon: <HelpCircle className="w-4 h-4" /> },
  { id: 'poll', label: 'Poll', icon: <ListChecks className="w-4 h-4" /> },
  { id: 'reel', label: 'Reel', icon: <Play className="w-4 h-4" /> },
  { id: 'achievement', label: 'Win', icon: <Trophy className="w-4 h-4" /> },
];

const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

export const Composer: React.FC<Props> = ({ me, groups, initialText, initialType, onSubmit, onAi, compact = false }) => {
  const [open, setOpen] = useState(!compact);
  const [type, setType] = useState<SocialPostType>(initialType ?? 'post');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [category, setCategory] = useState<string>('General');
  const [groupId, setGroupId] = useState('');
  const [audience, setAudience] = useState<ComposerDraft['audience']>('public');
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<string[]>([]);
  const [ideaTopic, setIdeaTopic] = useState('');
  const usedAi = useRef(false);
  const mediaRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialText) { setBody(initialText); setOpen(true); }
  }, [initialText]);
  useEffect(() => { if (initialType) setType(initialType); }, [initialType]);

  const wordCount = body.trim() ? body.trim().split(/\s+/).length : 0;

  async function runAi(action: string, apply: (res: SocialAiResponse) => void, topicText?: string) {
    setAiBusy(action);
    setAiNote(null);
    try {
      const res = await onAi(action, { text: body, topic: topicText ?? (title || ideaTopic || body), tone: 'professional' });
      usedAi.current = true;
      apply(res);
      setAiNote(res.mode === 'ai' ? 'Fire Counsel AI helped with this draft.' : 'Offline writing help helped with this draft (add an AI key for the full engine).');
      if (res.changes?.length) setAiNote(`Grammar fix: ${res.changes.join(' · ')}`);
    } catch {
      setError('AI help could not answer right now. Your draft is safe — try again in a moment.');
    } finally {
      setAiBusy(null);
    }
  }

  async function pickImage(file: File | undefined, setter: (url: string) => void) {
    if (!file) return;
    if (!file.type.startsWith('image/')) { setError('Please choose an image file.'); return; }
    if (file.size > 2_500_000) { setError('That image is over 2.5 MB. Choose a smaller one — Fire Counsel Social keeps uploads light for slow connections.'); return; }
    setter(await fileToDataUrl(file));
  }

  async function submit() {
    setError(null);
    const cleanBody = body.trim();
    if (!cleanBody) { setError('Write something first — or tap “Give me ideas” and let AI kick-start you.'); return; }
    if ((type === 'article' || type === 'question') && !title.trim()) { setError('Give it a clear title — articles and questions need one.'); return; }
    if (type === 'poll' && pollOptions.filter((o) => o.trim()).length < 2) { setError('Add at least two poll options.'); return; }
    if (type === 'reel' && !videoUrl.trim() && !coverImage) { setError('Add a poster image (or a video link) so your reel looks alive in the feed.'); return; }
    setPosting(true);
    try {
      await onSubmit({
        type, title: title.trim() || undefined, subtitle: subtitle.trim() || undefined,
        body: cleanBody,
        coverImage: coverImage || undefined,
        mediaUrls: type !== 'article' && type !== 'reel' && coverImage ? [coverImage] : [],
        videoUrl: type === 'reel' && videoUrl.trim() ? videoUrl.trim() : undefined,
        videoPoster: type === 'reel' ? (coverImage || undefined) : undefined,
        tags: tagsText.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean).slice(0, 10),
        category, groupId: groupId || undefined,
        audience: groupId ? 'group' : audience,
        pollOptions: type === 'poll' ? pollOptions.filter((o) => o.trim()) : undefined,
        status, aiAssisted: usedAi.current,
      });
      setBody(''); setTitle(''); setSubtitle(''); setCoverImage(''); setVideoUrl(''); setTagsText('');
      setPollOptions(['', '']); usedAi.current = false; setAiNote(null); setIdeas([]);
      if (compact) setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not publish. Try again.');
    } finally {
      setPosting(false);
    }
  }

  const aiBtn = 'inline-flex items-center gap-1.5 rounded-full border border-violet-500/40 text-violet-600 dark:text-violet-300 px-2.5 min-h-[34px] text-xs font-bold hover:bg-violet-500/10 disabled:opacity-40';
  const busy = (a: string) => aiBusy === a;

  return (
    <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#101116] shadow-sm">
      <div className="flex items-center gap-3 px-4 sm:px-5 pt-4">
        <Avatar profile={me} size={40} />
        {!open ? (
          <button type="button" onClick={() => setOpen(true)} className="flex-1 text-left rounded-full border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-4 py-2.5 text-sm text-neutral-500 hover:border-[#FF8C1A]/50">
            Share a thought, a case breakdown, or a question…
          </button>
        ) : (
          <p className="text-sm font-semibold text-neutral-900 dark:text-white">Create for Fire Counsel Social</p>
        )}
        {open && compact && (
          <button type="button" aria-label="Close composer" onClick={() => setOpen(false)} className="ml-auto min-w-[36px] min-h-[36px] flex items-center justify-center rounded-full hover:bg-neutral-100 dark:hover:bg-white/[0.06] text-neutral-500">
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {open && (
        <div className="px-4 sm:px-5 pb-4 pt-3 space-y-3">
          {/* Type tabs */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Post type">
            {TYPE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={type === t.id}
                onClick={() => setType(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 min-h-[36px] text-xs font-bold transition ${type === t.id ? 'bg-[#FF8C1A] text-[#171721]' : 'border border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/50'}`}
              >
                {t.icon}{t.label}
              </button>
            ))}
          </div>

          {(type === 'article' || type === 'question' || type === 'poll' || type === 'achievement' || type === 'reel') && (
            <div>
              <label className={labelCls} htmlFor="fc-title">{type === 'article' ? 'Article title' : type === 'question' ? 'Your question' : 'Title (optional)'}</label>
              <input id="fc-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={type === 'article' ? 'Make it specific: “Consideration in Everyday Nigerian Contracts”' : 'A clear, specific headline…'} className={`${inputCls} font-display text-base font-semibold`} maxLength={200} />
            </div>
          )}
          {type === 'article' && (
            <div>
              <label className={labelCls}>Subtitle</label>
              <input value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="One sentence that sells the read…" className={inputCls} maxLength={300} />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between">
              <label className={labelCls} htmlFor="fc-body">
                {type === 'article' ? 'Article body — use ## for headings, **bold** for emphasis' : type === 'reel' ? 'Reel caption & script notes' : 'Your words'}
              </label>
              <span className="text-[11px] text-neutral-400 font-mono-tabular">{wordCount} words{type === 'article' && cleanBodyLen(body) > 0 ? ` · ${readingMinutes(body)} min read` : ''}</span>
            </div>
            <textarea
              id="fc-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={type === 'article' ? 10 : 4}
              placeholder={type === 'article' ? 'Open like a story, argue it like a moot…\n\n## Start with the problem\nYour opening hook goes here.' : 'Write naturally — AI tools below can fix grammar, tighten, expand, or give you ideas…'}
              className={`${inputClsLite} min-h-[110px]`}
              maxLength={12000}
            />
          </div>

          {/* AI toolbar — help alongside the writer, everywhere */}
          <div className="rounded-xl border border-violet-500/25 bg-violet-500/[0.06] p-3">
            <p className="flex items-center gap-1.5 text-xs font-bold text-violet-600 dark:text-violet-300 mb-2">
              <Sparkles className="w-4 h-4" /> AI writing desk
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={aiBusy !== null || !body.trim()} onClick={() => void runAi('grammar', (r) => setBody(r.text))} className={aiBtn}>
                <Type className="w-3.5 h-3.5" /> {busy('grammar') ? 'Fixing…' : 'Fix grammar'}
              </button>
              <button type="button" disabled={aiBusy !== null || !body.trim()} onClick={() => void runAi('improve', (r) => setBody(r.text))} className={aiBtn}>
                <Wand2 className="w-3.5 h-3.5" /> {busy('improve') ? 'Improving…' : 'Improve writing'}
              </button>
              <button type="button" disabled={aiBusy !== null || !body.trim()} onClick={() => void runAi('shorten', (r) => setBody(r.text))} className={aiBtn}>
                {busy('shorten') ? 'Shortening…' : 'Make shorter'}
              </button>
              <button type="button" disabled={aiBusy !== null || !body.trim()} onClick={() => void runAi('expand', (r) => setBody(r.text))} className={aiBtn}>
                {busy('expand') ? 'Expanding…' : 'Expand draft'}
              </button>
              {type === 'article' && (
                <>
                  <button type="button" disabled={aiBusy !== null} onClick={() => void runAi('titles', (r) => { if (r.items[0]) setTitle(stripNumber(r.items[0])); setIdeas(r.items); }, title || ideaTopic || body)} className={aiBtn}>
                    <Lightbulb className="w-3.5 h-3.5" /> {busy('titles') ? 'Thinking…' : 'Title ideas'}
                  </button>
                  <button type="button" disabled={aiBusy !== null} onClick={() => void runAi('outline', (r) => setBody((b) => (b.trim() ? `${b.trim()}\n\n${r.text}` : r.text)), title || ideaTopic || body)} className={aiBtn}>
                    <FileText className="w-3.5 h-3.5" /> {busy('outline') ? 'Outlining…' : 'Article outline'}
                  </button>
                </>
              )}
              <button type="button" disabled={aiBusy !== null || !body.trim()} onClick={() => void runAi('hashtags', (r) => setTagsText(r.items.map((t) => t.replace(/^#/, '')).join(', ')))} className={aiBtn}>
                # {busy('hashtags') ? 'Tagging…' : 'Hashtags'}
              </button>
            </div>
            {aiNote && <p className="text-xs text-violet-600 dark:text-violet-300 mt-2">{aiNote}</p>}

            <div className="flex flex-wrap items-center gap-2 mt-3">
              <input
                value={ideaTopic}
                onChange={(e) => setIdeaTopic(e.target.value)}
                placeholder="Topic for ideas — e.g. consideration, bail, defamation…"
                className="flex-1 min-w-[200px] rounded-lg border border-violet-500/30 bg-white dark:bg-white/[0.04] px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
                aria-label="Topic for post ideas"
              />
              <button
                type="button"
                disabled={aiBusy !== null || !ideaTopic.trim()}
                onClick={() => void runAi('ideas', (r) => setIdeas(r.items?.length ? r.items : r.text.split('\n').filter(Boolean)), ideaTopic)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white px-3 min-h-[38px] text-xs font-bold disabled:opacity-40"
              >
                <Lightbulb className="w-4 h-4" /> {busy('ideas') ? 'Cooking…' : 'Give me ideas'}
              </button>
              <button
                type="button"
                disabled={aiBusy !== null || !ideaTopic.trim()}
                onClick={() => void runAi('draft', (r) => setBody(r.text), ideaTopic)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/50 text-violet-600 dark:text-violet-300 px-3 min-h-[38px] text-xs font-bold disabled:opacity-40"
              >
                <MessageSquare className="w-4 h-4" /> {busy('draft') ? 'Drafting…' : 'Draft it for me'}
              </button>
            </div>
            {ideas.length > 0 && (
              <ul className="mt-2.5 space-y-1.5">
                {ideas.map((idea, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      onClick={() => { setBody(stripNumber(idea)); if (type === 'article' && !title) setTitle(stripNumber(idea).split(/[—:]/)[0].slice(0, 120)); }}
                      className="w-full text-left rounded-lg bg-white/70 dark:bg-white/[0.04] border border-violet-500/20 px-3 py-2 text-sm hover:border-violet-500/50"
                    >
                      <span className="font-bold text-violet-500 mr-1.5">{i + 1}.</span>{stripNumber(idea)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {type === 'poll' && (
            <div className="space-y-2">
              <label className={labelCls}>Poll options</label>
              {pollOptions.map((opt, i) => (
                <div key={i} className="flex gap-2">
                  <input value={opt} onChange={(e) => setPollOptions(pollOptions.map((o, j) => (j === i ? e.target.value : o)))} placeholder={`Option ${i + 1}`} className={inputCls} maxLength={140} />
                  {pollOptions.length > 2 && (
                    <button type="button" aria-label={`Remove option ${i + 1}`} onClick={() => setPollOptions(pollOptions.filter((_, j) => j !== i))} className="shrink-0 min-w-[40px] rounded-xl border border-neutral-200 dark:border-white/10 text-neutral-500 hover:text-red-500">
                      <X className="w-4 h-4 mx-auto" />
                    </button>
                  )}
                </div>
              ))}
              {pollOptions.length < 4 && (
                <button type="button" onClick={() => setPollOptions([...pollOptions, ''])} className="text-xs font-bold text-[#FF8C1A] hover:underline">+ Add option</button>
              )}
            </div>
          )}

          {type === 'reel' && (
            <div>
              <label className={labelCls}>Video link (optional — paste an mp4/webm URL; poster image works without one)</label>
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-neutral-400 shrink-0" />
                <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://…/your-reel.mp4" className={inputCls} />
              </div>
            </div>
          )}

          {/* Media + meta */}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => coverRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/12 px-3 min-h-[38px] text-xs font-bold text-neutral-600 dark:text-neutral-300 hover:border-[#FF8C1A]/50">
              <ImagePlus className="w-4 h-4" /> {type === 'reel' ? 'Poster image' : type === 'article' ? 'Cover image' : 'Add image'}
            </button>
            <input ref={coverRef} type="file" accept="image/*" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0], setCoverImage)} />
            <input ref={mediaRef} type="file" accept="image/*" className="hidden" />
            {coverImage && (
              <span className="inline-flex items-center gap-2 rounded-full bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 pl-1.5 pr-2 py-1 text-xs font-bold">
                <img src={coverImage} alt="" className="w-6 h-6 rounded-full object-cover" /> Image attached
                <button type="button" aria-label="Remove image" onClick={() => setCoverImage('')}><X className="w-3.5 h-3.5" /></button>
              </span>
            )}
          </div>
          {coverImage && (type === 'article' || type === 'reel') && (
            <img src={coverImage} alt={`${type === 'reel' ? 'Reel poster' : 'Article cover'} preview`} className="w-full max-h-52 object-cover rounded-xl border border-neutral-200 dark:border-white/10" />
          )}

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Category</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {SOCIAL_CATEGORIES.map((cat) => <option key={cat}>{cat}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Audience</label>
              <select value={audience} onChange={(e) => setAudience(e.target.value as ComposerDraft['audience'])} className={inputCls} disabled={!!groupId}>
                <option value="public">Public</option>
                <option value="followers">Followers</option>
                <option value="friends">Friends only</option>
                <option value="private">Only me</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Post in group (optional)</label>
              <select value={groupId} onChange={(e) => setGroupId(e.target.value)} className={inputCls}>
                <option value="">No group</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Hashtags (comma separated)</label>
              <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="ConstitutionalLaw, MootCourt" className={inputCls} />
            </div>
            {type === 'article' && (
              <div>
                <label className={labelCls}>Publish as</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as 'published' | 'draft')} className={inputCls}>
                  <option value="published">Publish now</option>
                  <option value="draft">Save as draft</option>
                </select>
              </div>
            )}
          </div>

          {error && <p role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 px-3.5 py-2.5 text-sm">{error}</p>}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={posting}
              onClick={() => void submit()}
              className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-5 min-h-[44px] text-sm font-bold disabled:opacity-50 shadow-sm"
            >
              {posting ? 'Publishing…' : status === 'draft' ? 'Save draft' : type === 'article' ? 'Publish article' : type === 'reel' ? 'Post reel' : 'Post to Social'}
            </button>
            <span className="text-xs text-neutral-400 hidden sm:inline">Be kind, cite authorities, no private material.</span>
          </div>
        </div>
      )}
    </section>
  );
};

const inputClsLite =
  'w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-3 py-2.5 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#FF8C1A] resize-y';

function cleanBodyLen(s: string): number { return s.trim().length; }
function stripNumber(s: string): string { return s.replace(/^\s*\d+[.)]\s*/, '').trim(); }
