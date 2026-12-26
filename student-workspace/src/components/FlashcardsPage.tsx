import React, { useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  Layers,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  BookOpen,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

interface FlashcardDeck {
  id: string;
  title: string;
  topic: string;
  courseName: string;
  description: string;
  createdByAi: boolean;
  cardCount: number;
  dueCount: number;
}

interface FlashcardItem {
  id: string;
  deckId?: string | null;
  front: string;
  back: string;
  topic: string;
  courseName: string;
  citation: string;
  nextReviewAt: string;
  repetitions: number;
  intervalDays: number;
  lapses: number;
  createdByAi: boolean;
}

const LAW_COURSE_PRESETS = [
  'Constitutional Law',
  'Law of Contract',
  'Criminal Law',
  'Law of Torts',
  'Land Law',
  'Commercial Law',
  'Equity & Trusts',
  'Jurisprudence & Legal Theory',
  'Evidence Law',
  'Administrative Law',
];

export const FlashcardsPage: React.FC = () => {
  const [decks, setDecks] = useState<FlashcardDeck[]>([]);
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // AI generator state
  const [topic, setTopic] = useState('');
  const [courseName, setCourseName] = useState('Constitutional Law');
  const [sourceText, setSourceText] = useState('');
  const [count, setCount] = useState(8);
  const [difficulty, setDifficulty] = useState('intermediate');
  const [generating, setGenerating] = useState(false);

  // Manual card state
  const [showManual, setShowManual] = useState(false);
  const [manualFront, setManualFront] = useState('');
  const [manualBack, setManualBack] = useState('');
  const [manualCitation, setManualCitation] = useState('');
  const [manualCourse, setManualCourse] = useState('Constitutional Law');
  const [savingManual, setSavingManual] = useState(false);

  // Review mode state
  const [reviewOnlyDue, setReviewOnlyDue] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [ratingBusy, setRatingBusy] = useState<string | null>(null);

  async function loadCards() {
    setLoading(true);
    try {
      const data = await apiFetch<{ decks: FlashcardDeck[]; cards: FlashcardItem[]; dueCount: number }>('/api/v1/workspace/flashcards');
      setDecks(data.decks || []);
      setCards(data.cards || []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load flashcards.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadCards();
  }, []);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim() && !sourceText.trim()) {
      setError('Enter a legal topic, statute, or paste lecture notes first.');
      return;
    }
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ deck: FlashcardDeck; cards: FlashcardItem[]; provider: string }>('/api/v1/workspace/flashcards/generate', {
        method: 'POST',
        body: JSON.stringify({ topic: topic.trim() || courseName, courseName, sourceText: sourceText.trim(), count, difficulty }),
      });
      setNotice(`Generated ${res.cards.length} flashcards with Fire Counsel Ai (${res.provider}). Saved in Neon.`);
      setTopic('');
      setSourceText('');
      await loadCards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate flashcards right now.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault();
    if (!manualFront.trim() || !manualBack.trim()) return;
    setSavingManual(true);
    setError(null);
    try {
      await apiFetch('/api/v1/workspace/flashcards', {
        method: 'POST',
        body: JSON.stringify({
          front: manualFront.trim(),
          back: manualBack.trim(),
          courseName: manualCourse,
          topic: manualCourse,
          citation: manualCitation.trim(),
        }),
      });
      setManualFront('');
      setManualBack('');
      setManualCitation('');
      setShowManual(false);
      setNotice('Flashcard added to your Neon revision deck.');
      await loadCards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save flashcard.');
    } finally {
      setSavingManual(false);
    }
  }

  async function handleRate(id: string, rating: 'again' | 'hard' | 'good' | 'easy') {
    setRatingBusy(id);
    try {
      await apiFetch(`/api/v1/workspace/flashcards/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      });
      setRevealedIds((prev) => ({ ...prev, [id]: false }));
      await loadCards();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not record review.');
    } finally {
      setRatingBusy(null);
    }
  }

  async function handleDeleteCard(id: string) {
    try {
      await apiFetch(`/api/v1/workspace/flashcards/${id}`, { method: 'DELETE' });
      setCards((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete card.');
    }
  }

  const visibleCards = reviewOnlyDue
    ? cards.filter((c) => new Date(c.nextReviewAt).getTime() <= Date.now())
    : cards;
  const dueTotal = cards.filter((c) => new Date(c.nextReviewAt).getTime() <= Date.now()).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FF8C1A] dark:text-[#FF8C1A]">
            <Brain className="w-4 h-4" />
            Victorious AI · Spaced Repetition · Neon Memory
          </div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white mt-1">
            AI Flashcards Studio
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
            Generate Nigerian law revision flashcards with Fire Counsel Ai or write your own — every card is scheduled with SM-2 spaced repetition in Neon.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowManual((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#14151A] hover:border-[#FF8C1A]/60 px-4 py-2.5 text-xs font-semibold text-neutral-800 dark:text-neutral-100"
          >
            <Plus className="w-4 h-4 text-[#FF8C1A]" />
            Add Card Manually
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Stats Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">{decks.length}</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Revision Decks</div>
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">{cards.length}</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Total Flashcards</div>
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-4 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <div className="font-mono-tabular text-2xl font-bold text-neutral-900 dark:text-white leading-none">{dueTotal}</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">Due for Review Today</div>
          </div>
        </div>
      </div>

      {/* Generate with Victorious AI */}
      <form
        onSubmit={handleGenerate}
        className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-[#FF8C1A]" />
          <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
            Generate Flashcards with Fire Counsel Ai
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1" htmlFor="fc-flash-topic">
              Topic, Case, or Statute
            </label>
            <input
              id="fc-flash-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Fundamental Rights under Chapter IV 1999 Constitution"
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1" htmlFor="fc-flash-course">
              Course
            </label>
            <select
              id="fc-flash-course"
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            >
              {LAW_COURSE_PRESETS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1" htmlFor="fc-flash-count">
              Cards
            </label>
            <select
              id="fc-flash-count"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            >
              {[5, 8, 12, 16].map((n) => (
                <option key={n} value={n}>{n} cards</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1" htmlFor="fc-flash-diff">
              Depth
            </label>
            <select
              id="fc-flash-diff"
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            >
              <option value="foundation">Foundation</option>
              <option value="intermediate">Intermediate</option>
              <option value="exam">Exam Standard</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1" htmlFor="fc-flash-notes">
            Optional: Paste Lecture Notes / Case Excerpt (grounded directly into flashcards)
          </label>
          <textarea
            id="fc-flash-notes"
            rows={3}
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            placeholder="Paste your own lecture notes or a statutory section here if you want flashcards grounded strictly on that passage..."
            className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Uses Fire Counsel&apos;s unified Victorious AI engine — no separate key required.
          </p>
          <button
            type="submit"
            disabled={generating}
            className="inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-5 py-2.5 text-xs font-bold text-[#171721] transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>{generating ? 'Generating Flashcards...' : 'Generate Flashcards with AI'}</span>
          </button>
        </div>
      </form>

      {/* Manual Card Form */}
      {showManual && (
        <form
          onSubmit={handleCreateManual}
          className="rounded-2xl border border-[#FF8C1A]/35 bg-white dark:bg-[#14151A] p-5 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">Create Your Own Flashcard</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={manualFront}
              onChange={(e) => setManualFront(e.target.value)}
              placeholder="Front (Question or Legal Rule)"
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
            <input
              type="text"
              required
              value={manualBack}
              onChange={(e) => setManualBack(e.target.value)}
              placeholder="Back (Answer / Explanation)"
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
            <select
              value={manualCourse}
              onChange={(e) => setManualCourse(e.target.value)}
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            >
              {LAW_COURSE_PRESETS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input
              type="text"
              value={manualCitation}
              onChange={(e) => setManualCitation(e.target.value)}
              placeholder="Optional citation (e.g. S. 36 CFRN 1999)"
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowManual(false)} className="rounded-xl border border-neutral-300 dark:border-white/15 px-4 py-2 text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={savingManual} className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-bold text-[#171721]">
              {savingManual ? 'Saving...' : 'Save Flashcard'}
            </button>
          </div>
        </form>
      )}

      {/* Revision Cards List */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
            Your Flashcards ({visibleCards.length})
          </h2>
          <button
            type="button"
            onClick={() => setReviewOnlyDue((v) => !v)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
              reviewOnlyDue
                ? 'bg-[#FF8C1A] text-[#171721]'
                : 'border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#14151A] text-neutral-700 dark:text-neutral-200'
            }`}
          >
            {reviewOnlyDue ? `Showing Due Only (${dueTotal})` : `Show Due Only (${dueTotal})`}
          </button>
        </div>

        {loading ? (
          <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-10 text-center text-sm text-neutral-500">
            Loading your flashcards from Fire Counsel Neon...
          </div>
        ) : visibleCards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/15 bg-white dark:bg-[#14151A] p-8 text-center space-y-2">
            <p className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              {reviewOnlyDue ? 'No flashcards due right now!' : 'No flashcards yet — generate your first deck above.'}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Type any Nigerian law topic or paste your notes above and Fire Counsel Ai will build a spaced-repetition deck in seconds.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleCards.map((card) => {
              const revealed = Boolean(revealedIds[card.id]);
              const isDue = new Date(card.nextReviewAt).getTime() <= Date.now();
              return (
                <article
                  key={card.id}
                  className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                        {card.courseName || card.topic || 'Nigerian Law'}
                      </span>
                      <div className="flex items-center gap-2">
                        {card.createdByAi && (
                          <span className="rounded-full bg-[#FF8C1A]/15 text-[#FF8C1A] dark:text-[#FF8C1A] px-2 py-0.5 font-semibold">
                            AI
                          </span>
                        )}
                        {isDue && (
                          <span className="rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 font-semibold">
                            Due
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteCard(card.id)}
                          aria-label="Delete flashcard"
                          className="text-neutral-400 hover:text-red-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-sm font-semibold text-neutral-900 dark:text-white leading-relaxed">
                      {card.front}
                    </p>
                    {revealed ? (
                      <div className="rounded-xl border border-[#FF8C1A]/25 bg-[#FF8C1A]/[0.06] p-3 text-sm text-neutral-800 dark:text-neutral-200 space-y-1.5">
                        <p className="leading-relaxed whitespace-pre-wrap">{card.back}</p>
                        {card.citation && (
                          <p className="text-xs font-medium text-[#FF8C1A] dark:text-[#FF8C1A]">
                            Authority: {card.citation}
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>

                  <div className="pt-2 border-t border-neutral-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setRevealedIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/60"
                    >
                      {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{revealed ? 'Hide Answer' : 'Reveal Answer'}</span>
                    </button>

                    {revealed && (
                      <div className="flex items-center gap-1.5">
                        {([
                          ['again', 'Again'],
                          ['hard', 'Hard'],
                          ['good', 'Good'],
                          ['easy', 'Easy'],
                        ] as const).map(([val, label]) => (
                          <button
                            key={val}
                            type="button"
                            disabled={ratingBusy === card.id}
                            onClick={() => void handleRate(card.id, val)}
                            className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                              val === 'good' || val === 'easy'
                                ? 'bg-[#FF8C1A] hover:bg-[#FF8C1A] text-[#171721]'
                                : 'border border-neutral-300 dark:border-white/15 text-neutral-700 dark:text-neutral-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
