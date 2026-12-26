import React, { useState } from 'react';
import { GraduationCap, Lightbulb, MessageSquareText, PenLine, ScrollText, Sparkles, Type, X, Copy, Check } from 'lucide-react';
import type { SocialAiResponse, SocialPostType } from '../../shared/socialTypes.ts';
import { inputCls, labelCls } from './socialUi.tsx';

interface Props {
  onAi: (action: string, payload: { text?: string; topic?: string; tone?: string }) => Promise<SocialAiResponse>;
  onUseInComposer: (text: string, type: SocialPostType) => void;
}

const QUICK: Array<{ action: string; label: string; icon: React.ReactNode; needs: 'topic' | 'text' | 'both'; composerType: SocialPostType; topicPlaceholder?: string; textPlaceholder?: string }> = [
  { action: 'ideas', label: 'Post ideas', icon: <Lightbulb className="w-4 h-4" />, needs: 'topic', composerType: 'post', topicPlaceholder: 'Topic — e.g. consideration' },
  { action: 'outline', label: 'Article outline', icon: <ScrollText className="w-4 h-4" />, needs: 'topic', composerType: 'article', topicPlaceholder: 'Article topic — e.g. bail jurisdiction' },
  { action: 'draft', label: 'Draft a post', icon: <PenLine className="w-4 h-4" />, needs: 'topic', composerType: 'post', topicPlaceholder: 'What should the post argue?' },
  { action: 'explain', label: 'Explain simply', icon: <GraduationCap className="w-4 h-4" />, needs: 'topic', composerType: 'post', topicPlaceholder: 'Concept to explain — e.g. mens rea' },
  { action: 'grammar', label: 'Fix my draft', icon: <Type className="w-4 h-4" />, needs: 'text', composerType: 'post', textPlaceholder: 'Paste the draft you want fixed…' },
  { action: 'reply', label: 'Draft a reply', icon: <MessageSquareText className="w-4 h-4" />, needs: 'text', composerType: 'post', textPlaceholder: 'Paste the post you are replying to…' },
];

/** Floating AI companion — help alongside the user everywhere in Social. */
export const AiAssistantPanel: React.FC<Props> = ({ onAi, onUseInComposer }) => {
  const [open, setOpen] = useState(false);
  const [action, setAction] = useState(QUICK[0]);
  const [topic, setTopic] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SocialAiResponse | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function run() {
    setBusy(true); setNote(null); setResult(null);
    try {
      const res = await onAi(action.action, { text, topic: topic || text, tone: 'professional' });
      setResult(res);
    } catch {
      setNote('AI help could not answer right now. Your text is still here — try again in a moment.');
    } finally { setBusy(false); }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="fixed bottom-20 lg:bottom-6 right-4 lg:right-6 z-40 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-600 to-[#FF8C1A] text-white pl-3.5 pr-4 min-h-[48px] text-sm font-bold shadow-2xl hover:scale-[1.03] transition"
      >
        <Sparkles className="w-5 h-5" /> AI writing desk
      </button>

      {open && (
        <div className="fixed bottom-[8.5rem] lg:bottom-24 right-4 lg:right-6 z-40 w-[calc(100vw-2rem)] max-w-sm rounded-3xl border border-violet-500/30 bg-white dark:bg-[#14151c] shadow-2xl overflow-hidden" role="dialog" aria-label="Fire Counsel AI writing assistant">
          <div className="bg-gradient-to-r from-violet-600/[0.12] to-[#FF8C1A]/12 px-4 py-3 flex items-center gap-2 border-b border-violet-500/20">
            <Sparkles className="w-5 h-5 text-violet-500" />
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm">Fire Counsel AI — beside you</p>
              <p className="text-[11px] text-neutral-400">Grammar, ideas, outlines, explanations — right where you write.</p>
            </div>
            <button type="button" aria-label="Close AI assistant" onClick={() => setOpen(false)} className="min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-white/[0.06] text-neutral-500"><X className="w-4 h-4" /></button>
          </div>

          <div className="p-4 space-y-3 max-h-[62dvh] overflow-y-auto">
            <div className="flex flex-wrap gap-1.5">
              {QUICK.map((q) => (
                <button
                  key={q.action}
                  type="button"
                  onClick={() => { setAction(q); setResult(null); setNote(null); }}
                  aria-pressed={action.action === q.action}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 min-h-[34px] text-xs font-bold ${action.action === q.action ? 'bg-violet-600 text-white' : 'border border-neutral-200 dark:border-white/12 text-neutral-600 dark:text-neutral-300 hover:border-violet-400'}`}
                >
                  {q.icon}{q.label}
                </button>
              ))}
            </div>

            {(action.needs === 'topic' || action.needs === 'both') && (
              <div>
                <label className={labelCls}>Topic</label>
                <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={action.topicPlaceholder} className={inputCls} maxLength={300} />
              </div>
            )}
            {(action.needs === 'text' || action.needs === 'both') && (
              <div>
                <label className={labelCls}>{action.action === 'reply' ? 'Their post' : 'Your draft'}</label>
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={action.textPlaceholder} className={`${inputCls} resize-y`} maxLength={6000} />
              </div>
            )}

            <button type="button" disabled={busy || (!topic.trim() && !text.trim())} onClick={() => void run()} className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white min-h-[44px] text-sm font-bold disabled:opacity-40">
              <Sparkles className="w-4 h-4" /> {busy ? 'Thinking…' : `Run: ${action.label}`}
            </button>

            {note && <p role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300 px-3 py-2 text-xs">{note}</p>}

            {result && (
              <div className="rounded-2xl border border-violet-500/25 bg-violet-500/[0.05] p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-wide text-violet-500 mb-1.5">
                  {result.mode === 'ai' ? 'Fire Counsel AI' : 'Offline writing help'}
                  {result.changes?.length ? ` · ${result.changes.join(' · ')}` : ''}
                </p>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{result.text}</p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <button
                    type="button"
                    onClick={() => { onUseInComposer(result.text, action.composerType); setOpen(false); }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721] px-3.5 min-h-[38px] text-xs font-bold"
                  >
                    <PenLine className="w-3.5 h-3.5" /> Use in composer
                  </button>
                  <button
                    type="button"
                    onClick={() => { void navigator.clipboard?.writeText(result.text); setCopied(true); window.setTimeout(() => setCopied(false), 1600); }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-neutral-300 dark:border-white/15 px-3.5 min-h-[38px] text-xs font-bold"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            )}
            <p className="text-[11px] text-neutral-400 leading-relaxed">AI can make mistakes — check cases and citations against your course materials before you publish or submit.</p>
          </div>
        </div>
      )}
    </>
  );
};
