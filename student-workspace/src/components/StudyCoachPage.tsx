import React, { useState } from 'react';
import { Brain, Check, Layers, MessageCircle, Send, Target, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { KnowledgeSource, StudyOverview } from '../shared/types.ts';

interface StudyCoachPageProps {
  study: StudyOverview;
  sources: KnowledgeSource[];
  onRefresh: () => Promise<void>;
  onPractise: () => void;
}

type CoachTab = 'tutor' | 'revise' | 'progress' | 'memory';
type Message = { role: 'student' | 'tutor'; text: string };

const card = 'rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5';
const field = 'w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#FF8C1A]';
const primary = 'inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-[#171721]';
const quiet = 'inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-300 dark:border-white/15 hover:border-[#FF8C1A]/60 disabled:opacity-60 px-3.5 py-2 text-sm text-neutral-800 dark:text-neutral-200';
const muted = 'text-sm text-neutral-600 dark:text-neutral-400';
const heading = 'font-display text-base font-semibold text-neutral-900 dark:text-white';

const TABS = [
  { id: 'tutor' as CoachTab, label: 'Ask the tutor', icon: MessageCircle },
  { id: 'revise' as CoachTab, label: 'Revise', icon: Layers },
  { id: 'progress' as CoachTab, label: 'Strengths and gaps', icon: Target },
  { id: 'memory' as CoachTab, label: 'What we remember', icon: Brain },
];

/** Shows **bold** from the tutor; everything else stays plain text. */
const TutorText: React.FC<{ text: string }> = ({ text }) => (
  <div className="whitespace-pre-wrap break-words">
    {text.replace(/^#{1,6}\s+(.+)$/gm, '**$1**').split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
  </div>
);

export const StudyCoachPage: React.FC<StudyCoachPageProps> = ({ study, sources, onRefresh, onPractise }) => {
  const [tab, setTab] = useState<CoachTab>('tutor');
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerShown, setAnswerShown] = useState(false);
  const [newCard, setNewCard] = useState({ front: '', back: '' });
  const [fact, setFact] = useState({ key: study.memoryKeys[0]?.key ?? '', value: '' });

  async function run(work: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  const save = (path: string, method: string, body?: unknown) =>
    run(async () => {
      await apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      await onRefresh();
    });

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text) return;
    const history = messages.slice(-8);
    setMessages((m) => [...m, { role: 'student', text }]);
    setQuestion('');
    const answered = await run(async () => {
      const res = await apiFetch<{ reply: string; remembered: string[] }>('/api/study/tutor', {
        method: 'POST',
        body: JSON.stringify({ question: text, sourceId: sourceId || null, history }),
      });
      setMessages((m) => [...m, { role: 'tutor', text: res.reply }]);
      if (res.remembered.length) setNote(`Remembered: ${res.remembered.join('; ')}`);
      void onRefresh().catch(() => {});
    });
    if (!answered) {
      setMessages((m) => m.slice(0, -1));
      setQuestion(text);
    }
  }

  const review = study.reviews[0];
  const chat = study.allowance?.features.find((f) => f.key === 'chat');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">Study Coach</h1>
        <p className={`${muted} mt-1`}>Your Fire Counsel tutor, revision cards and learning record.</p>
      </div>

      <div role="tablist" aria-label="Study Coach" className="flex gap-2 overflow-x-auto pb-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setError(null);
              setNote(null);
            }}
            className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 py-2.5 text-sm font-medium ${
              tab === id
                ? 'border-[#FF8C1A]/50 bg-[#FF8C1A]/10 text-[#FF8C1A] dark:text-[#FF8C1A]'
                : 'border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
            {id === 'revise' && study.reviewLoad.due > 0 && <span className="font-mono-tabular">({study.reviewLoad.due})</span>}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {note && <p role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">{note}</p>}

      {tab === 'tutor' && (
        <section className={`${card} space-y-4`}>
          {messages.length === 0 && <p className={muted}>Ask about a rule, a case or a problem question. The tutor already knows your level and weak areas.</p>}
          <div className="space-y-3" aria-live="polite">
            {messages.map((m, i) => (
              <div
                key={i}
                className={`rounded-xl px-4 py-3 text-sm leading-relaxed text-neutral-900 dark:text-neutral-100 ${
                  m.role === 'student' ? 'ml-6 sm:ml-16 bg-[#FF8C1A]/10' : 'mr-2 sm:mr-10 bg-neutral-100 dark:bg-white/[0.05]'
                }`}
              >
                <TutorText text={m.text} />
              </div>
            ))}
            {busy && <p className={muted}>The tutor is writing...</p>}
          </div>
          <form onSubmit={ask} className="space-y-3">
            <label className="block text-sm font-medium text-neutral-800 dark:text-neutral-200">
              Answer from
              <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className={`${field} mt-1.5`}>
                <option value="">General law knowledge</option>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>{s.title}</option>
                ))}
              </select>
            </label>
            <textarea
              aria-label="Your question"
              rows={3}
              maxLength={3000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What is the difference between an offer and an invitation to treat?"
              className={field}
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-neutral-600 dark:text-neutral-400">{chat && chat.limit != null ? `${Math.max(0, chat.limit - chat.used)} of ${chat.limit} questions left today` : ''}</span>
              <button type="submit" disabled={busy || !question.trim()} className={primary}>
                <Send className="w-4 h-4" /> Ask
              </button>
            </div>
          </form>
        </section>
      )}

      {tab === 'revise' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={`${card} space-y-4`}>
            <h2 className={heading}>Due now: {study.reviewLoad.due}</h2>
            {!review ? (
              <p className={muted}>{study.reviewLoad.total ? `Nothing is due. ${study.reviewLoad.next7Days} cards come back this week.` : 'No cards yet. Add one, or mark an examination: weak topics become cards by themselves.'}</p>
            ) : (
              <>
                <p className="text-base text-neutral-900 dark:text-white whitespace-pre-wrap">{review.prompt}</p>
                {!answerShown ? (
                  <button type="button" className={primary} onClick={() => setAnswerShown(true)}>Show answer</button>
                ) : (
                  <>
                    <p className="rounded-xl bg-neutral-100 dark:bg-white/[0.05] p-4 text-sm text-neutral-900 dark:text-neutral-100 whitespace-pre-wrap">
                      {review.answer || 'No written answer. Check your notes, then say how well you remembered it.'}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {([['again', 'Forgot'], ['hard', 'Hard'], ['good', 'Good'], ['easy', 'Easy']] as const).map(([rating, label]) => (
                        <button
                          key={rating}
                          type="button"
                          disabled={busy}
                          className={quiet}
                          onClick={async () => {
                            if (await save(`/api/study/reviews/${review.id}`, 'POST', { rating })) setAnswerShown(false);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </section>
          <form
            className={`${card} space-y-3`}
            onSubmit={async (e) => {
              e.preventDefault();
              if (await save('/api/study/cards', 'POST', newCard)) {
                setNewCard({ front: '', back: '' });
                setNote('Card added.');
              }
            }}
          >
            <h2 className={heading}>Add a card</h2>
            <input aria-label="Front of the card" required minLength={2} maxLength={300} placeholder="Front: Carlill v Carbolic Smoke Ball Co" value={newCard.front} onChange={(e) => setNewCard({ ...newCard, front: e.target.value })} className={field} />
            <textarea aria-label="Back of the card" required maxLength={3000} rows={4} placeholder="Back: what it decided" value={newCard.back} onChange={(e) => setNewCard({ ...newCard, back: e.target.value })} className={field} />
            <button type="submit" disabled={busy} className={primary}>Add card</button>
          </form>
        </div>
      )}

      {tab === 'progress' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className={`${card} space-y-4`}>
            <h2 className={heading}>Topics</h2>
            {study.mastery.length === 0 && <p className={muted}>Your topics appear here after your first marked examination.</p>}
            {study.mastery.map((m) => (
              <div key={`${m.course}-${m.topic}`}>
                <div className="flex justify-between gap-3 text-sm text-neutral-900 dark:text-white">
                  <span className="min-w-0 break-words">{m.topic}{m.course && <span className="text-neutral-600 dark:text-neutral-400"> · {m.course}</span>}</span>
                  <span className="font-mono-tabular shrink-0">{Math.round(m.score)}%</span>
                </div>
                <div className="mt-1.5 h-2 rounded-full bg-neutral-200 dark:bg-white/10 overflow-hidden">
                  <div className="h-full rounded-full bg-[#FF8C1A]" style={{ width: `${Math.min(100, Math.max(0, m.score))}%` }} />
                </div>
              </div>
            ))}
            <button type="button" className={quiet} onClick={onPractise}>Practise with an examination</button>
          </section>
          <div className="space-y-5">
            <section className={`${card} space-y-3`}>
              <h2 className={heading}>What to do next</h2>
              {study.recommendations.length === 0 && <p className={muted}>No suggestions right now.</p>}
              {study.recommendations.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-3">
                  <div className="text-sm">
                    <div className="font-medium text-neutral-900 dark:text-white">{r.title}</div>
                    <div className="text-neutral-600 dark:text-neutral-400">{r.reason}</div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button type="button" aria-label={`Done: ${r.title}`} title="Done" disabled={busy} className={quiet} onClick={() => save(`/api/study/recommendations/${r.id}`, 'POST', { status: 'done' })}><Check className="w-4 h-4" /></button>
                    <button type="button" aria-label={`Dismiss: ${r.title}`} title="Dismiss" disabled={busy} className={quiet} onClick={() => save(`/api/study/recommendations/${r.id}`, 'POST', { status: 'dismissed' })}><X className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </section>
            {study.misconceptions.length > 0 && (
              <section className={`${card} space-y-3`}>
                <h2 className={heading}>Mistakes to clear up</h2>
                {study.misconceptions.map((m) => (
                  <div key={m.id} className="text-sm">
                    <div className="font-medium text-neutral-900 dark:text-white">{m.topic}</div>
                    <div className="text-neutral-700 dark:text-neutral-300">{m.description}</div>
                    {m.correction && <div className="text-emerald-800 dark:text-emerald-300">{m.correction}</div>}
                  </div>
                ))}
              </section>
            )}
          </div>
        </div>
      )}

      {tab === 'memory' && (
        <section className={`${card} space-y-4 max-w-2xl`}>
          <p className={muted}>Fire Counsel AI uses these facts on both sites. Forget anything that is wrong.</p>
          {study.memory.length === 0 && <p className="text-sm text-neutral-900 dark:text-white">Nothing is remembered yet.</p>}
          <ul className="divide-y divide-neutral-200 dark:divide-white/[0.08]">
            {study.memory.map((m) => (
              <li key={m.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0 break-words text-neutral-900 dark:text-white"><span className="text-neutral-600 dark:text-neutral-400">{m.label}: </span>{m.value}</span>
                <button type="button" aria-label={`Forget ${m.label}`} title="Forget" disabled={busy} className={quiet} onClick={() => save(`/api/study/memory/${m.key}`, 'DELETE')}><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-col sm:flex-row gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await save(`/api/study/memory/${fact.key}`, 'PUT', { value: fact.value })) setFact({ ...fact, value: '' });
            }}
          >
            <select aria-label="Kind of fact" value={fact.key} onChange={(e) => setFact({ ...fact, key: e.target.value })} className={field}>
              {study.memoryKeys.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
            </select>
            <input aria-label="Fact" required maxLength={200} value={fact.value} onChange={(e) => setFact({ ...fact, value: e.target.value })} className={field} />
            <button type="submit" disabled={busy} className={primary}>Remember</button>
          </form>
        </section>
      )}
    </div>
  );
};
