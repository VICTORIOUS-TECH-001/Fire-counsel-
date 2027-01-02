import type { Flashcard, FlashcardDeck, ReviewLogEntry, StudyRating } from "../types";

export const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

export function createCardId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `fc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Authentic Anki-style SM-2 scheduler with learning steps (1m -> 10m -> 1d)
 */
export function applyAnkiRating(
  card: Flashcard,
  rating: StudyRating,
  now = Date.now()
): Flashcard {
  const next: Flashcard = {
    ...card,
    lastReviewedAt: now,
    lastRating: rating,
  };

  if (card.queue === "new" || card.queue === "learning") {
    if (rating === "again") {
      next.queue = "learning";
      next.learningStep = 0;
      next.intervalDays = 0;
      next.dueAt = now + MINUTE_MS;
      return next;
    }
    if (rating === "hard") {
      next.queue = "learning";
      next.learningStep = card.learningStep;
      const mins = card.learningStep === 0 ? 6 : 10;
      next.intervalDays = mins / (60 * 24);
      next.dueAt = now + mins * MINUTE_MS;
      return next;
    }
    if (rating === "good") {
      if (card.learningStep === 0) {
        // Graduate from step 0 -> step 1 (10m)
        next.queue = "learning";
        next.learningStep = 1;
        next.intervalDays = 10 / (60 * 24);
        next.dueAt = now + 10 * MINUTE_MS;
        return next;
      }
      // Graduate to review queue (1 day)
      next.queue = "review";
      next.learningStep = 0;
      next.repetitions = Math.max(1, card.repetitions + 1);
      next.intervalDays = 1;
      next.dueAt = now + DAY_MS;
      return next;
    }
    // easy -> graduate immediately to 4 days
    next.queue = "review";
    next.learningStep = 0;
    next.repetitions = Math.max(1, card.repetitions + 1);
    next.intervalDays = 4;
    next.easeFactor = Math.min(3.0, card.easeFactor + 0.15);
    next.dueAt = now + 4 * DAY_MS;
    return next;
  }

  // Review queue
  const currentInterval = Math.max(1, Math.round(card.intervalDays));
  if (rating === "again") {
    next.queue = "learning";
    next.learningStep = 0;
    next.lapses = card.lapses + 1;
    next.repetitions = 0;
    next.easeFactor = Math.max(1.3, card.easeFactor - 0.2);
    next.intervalDays = 0;
    next.dueAt = now + 10 * MINUTE_MS;
    return next;
  }
  if (rating === "hard") {
    const newInt = Math.max(currentInterval + 1, Math.round(currentInterval * 1.2));
    next.queue = "review";
    next.repetitions = card.repetitions + 1;
    next.easeFactor = Math.max(1.3, card.easeFactor - 0.15);
    next.intervalDays = newInt;
    next.dueAt = now + newInt * DAY_MS;
    return next;
  }
  if (rating === "good") {
    const newInt = Math.max(currentInterval + 1, Math.round(currentInterval * card.easeFactor));
    next.queue = "review";
    next.repetitions = card.repetitions + 1;
    next.intervalDays = newInt;
    next.dueAt = now + newInt * DAY_MS;
    return next;
  }
  // easy
  const newInt = Math.max(currentInterval + 2, Math.round(currentInterval * card.easeFactor * 1.3));
  next.queue = "review";
  next.repetitions = card.repetitions + 1;
  next.easeFactor = Math.min(3.0, card.easeFactor + 0.15);
  next.intervalDays = newInt;
  next.dueAt = now + newInt * DAY_MS;
  return next;
}

export function previewIntervalLabel(card: Flashcard, rating: StudyRating): string {
  const simulated = applyAnkiRating(card, rating, 0);
  const days = simulated.intervalDays;
  if (simulated.queue === "learning") {
    if (days <= 0) return "< 1m";
    const mins = Math.max(1, Math.round(days * 24 * 60));
    return `< ${mins}m`;
  }
  return formatIntervalShort(days);
}

export function formatIntervalShort(days: number): string {
  if (days <= 0) return "—";
  if (days < 1) {
    const mins = Math.max(1, Math.round(days * 24 * 60));
    return `${mins}m`;
  }
  const rounded = Math.round(days);
  if (rounded >= 365) return `${(rounded / 365).toFixed(1)}y`;
  if (rounded >= 30) return `${(rounded / 30).toFixed(1)}mo`;
  return `${rounded}d`;
}

export function getDeckQueueCounts(deck: FlashcardDeck, now = Date.now()) {
  let newCount = 0;
  let learningCount = 0;
  let dueCount = 0;
  let suspendedCount = 0;
  let matureCount = 0;

  for (const card of deck.cards) {
    if (card.suspended) {
      suspendedCount += 1;
      continue;
    }
    if (card.queue === "new") {
      newCount += 1;
    } else if (card.queue === "learning") {
      learningCount += 1;
    } else {
      if (card.dueAt <= now) dueCount += 1;
      if (card.intervalDays >= 21) matureCount += 1;
    }
  }

  return {
    newCount,
    learningCount,
    dueCount,
    suspendedCount,
    matureCount,
    studyTotal: newCount + learningCount + dueCount,
  };
}

export function buildStudyQueue(
  deck: FlashcardDeck,
  reviewAhead = false,
  now = Date.now()
): Flashcard[] {
  const active = deck.cards.filter((c) => !c.suspended);
  if (reviewAhead) return [...active];

  const learning = active
    .filter((c) => c.queue === "learning")
    .sort((a, b) => a.dueAt - b.dueAt);
  const due = active
    .filter((c) => c.queue === "review" && c.dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt);
  const fresh = active.filter((c) => c.queue === "new").slice(0, deck.newPerDay || 20);

  return [...learning, ...due, ...fresh];
}

export function isWeakCard(card: Flashcard): boolean {
  return (
    !card.suspended &&
    (card.lastRating === "again" ||
      card.lastRating === "hard" ||
      card.lapses > 0)
  );
}

export function getWeakCardsCount(deck: FlashcardDeck): number {
  return deck.cards.filter(isWeakCard).length;
}

export function getFlaggedCardsCount(deck: FlashcardDeck): number {
  return deck.cards.filter((c) => !c.suspended && c.flag > 0).length;
}

export function buildStudyQueueForMode(
  deck: FlashcardDeck,
  mode: "due" | "cram" | "weak" | "flagged",
  now = Date.now()
): Flashcard[] {
  const active = deck.cards.filter((c) => !c.suspended);
  if (mode === "cram") return [...active];
  if (mode === "weak") {
    return active.filter(isWeakCard).sort((a, b) => b.lapses - a.lapses);
  }
  if (mode === "flagged") {
    return active.filter((c) => c.flag > 0);
  }
  const q = buildStudyQueue(deck, false, now);
  return q.length > 0 ? q : active;
}

export function formatDueLabel(card: Flashcard, now = Date.now()): string {
  if (card.suspended) return "Suspended";
  if (card.queue === "new") return "New";
  const diff = card.dueAt - now;
  if (diff <= 0) {
    const overdueDays = Math.floor(Math.abs(diff) / DAY_MS);
    return overdueDays >= 1 ? `${overdueDays}d ago` : "Due now";
  }
  if (diff < 60 * MINUTE_MS) {
    return `in ${Math.max(1, Math.round(diff / MINUTE_MS))}m`;
  }
  if (diff < DAY_MS) {
    return `in ${Math.max(1, Math.round(diff / (60 * MINUTE_MS)))}h`;
  }
  const days = Math.round(diff / DAY_MS);
  return `in ${days}d`;
}

export function computeStreakDays(log: ReviewLogEntry[], now = Date.now()): number {
  if (log.length === 0) return 0;
  const dayKey = (ts: number) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };
  const reviewedDays = new Set(log.map((entry) => dayKey(entry.timestamp)));

  let streak = 0;
  const cursor = new Date(now);
  cursor.setHours(12, 0, 0, 0);

  // Allow streak to stay alive if today has no reviews yet but yesterday did
  if (!reviewedDays.has(dayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (reviewedDays.has(dayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

export function getTodayStats(log: ReviewLogEntry[], now = Date.now()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const startMs = start.getTime();
  const todayLogs = log.filter((entry) => entry.timestamp >= startMs);
  const totalMs = todayLogs.reduce((acc, e) => acc + Math.min(e.durationMs, 180000), 0);
  const goodOrEasy = todayLogs.filter(
    (e) => e.rating === "good" || e.rating === "easy"
  ).length;
  return {
    count: todayLogs.length,
    minutes: totalMs / 60000,
    retention:
      todayLogs.length > 0 ? Math.round((goodOrEasy / todayLogs.length) * 100) : 0,
  };
}
