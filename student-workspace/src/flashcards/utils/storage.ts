import type {
  AudioPreferences,
  CardFlag,
  CardQueue,
  CardType,
  Flashcard,
  FlashcardDeck,
  ReviewLogEntry,
} from "../types";
import { createCardId } from "./spacedRepetition";
import { DEFAULT_FLASHCARD_VOICE, FLASHCARD_VOICES } from "../voice/kokoro";

const STORAGE_KEY_DECKS = "fire_counsel_flashcards_v1";
const STORAGE_KEY_LOGS = "fire_counsel_review_log_v1";
const STORAGE_KEY_DAILY_GOAL = "fire_counsel_daily_goal_v1";
const STORAGE_KEY_AUDIO_PREFS = "fire_counsel_audio_prefs_v1";

export const DEFAULT_AUDIO_PREFS: AudioPreferences = {
  engine: "ai",
  aiVoice: DEFAULT_FLASHCARD_VOICE,
  rate: 1,
  pauseSeconds: 5,
};

const VOICE_IDS = new Set(FLASHCARD_VOICES.map((voice) => voice.id));

export function loadDailyGoal(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_DAILY_GOAL);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 5 && num <= 200) {
      return Math.round(num);
    }
    return 20;
  } catch {
    return 20;
  }
}

export function saveDailyGoal(goal: number): void {
  try {
    const safe = Math.max(5, Math.min(200, Math.round(goal) || 20));
    window.localStorage.setItem(STORAGE_KEY_DAILY_GOAL, String(safe));
  } catch {
    // ignore
  }
}

export function loadAudioPrefs(): AudioPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_AUDIO_PREFS);
    if (!raw) return DEFAULT_AUDIO_PREFS;
    const p = JSON.parse(raw) as Partial<AudioPreferences>;
    const engine = p.engine === "device" ? "device" : "ai";
    // A voice saved before the Library's voices arrived ("Kore", "Charon")
    // is not a device voice any more: the closest one is heard instead.
    const aiVoice =
      typeof p.aiVoice === "string" && VOICE_IDS.has(p.aiVoice)
        ? p.aiVoice
        : DEFAULT_FLASHCARD_VOICE;
    const rate =
      p.rate === 0.85 || p.rate === 1.25 || p.rate === 1.5 ? p.rate : 1;
    const pauseSeconds =
      p.pauseSeconds === 3 || p.pauseSeconds === 8 ? p.pauseSeconds : 5;
    return { engine, aiVoice, rate, pauseSeconds };
  } catch {
    return DEFAULT_AUDIO_PREFS;
  }
}

export function saveAudioPrefs(prefs: AudioPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_AUDIO_PREFS, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

function normalizeCard(raw: Record<string, unknown>, now: number): Flashcard {
  const repetitions = typeof raw.repetitions === "number" ? raw.repetitions : 0;
  const intervalDays = typeof raw.intervalDays === "number" ? raw.intervalDays : 0;
  const rawQueue = raw.queue;
  const queue: CardQueue =
    rawQueue === "new" || rawQueue === "learning" || rawQueue === "review"
      ? rawQueue
      : repetitions >= 1 || intervalDays >= 1
      ? "review"
      : raw.lastRating === "again" || raw.lastRating === "hard"
      ? "learning"
      : "new";

  const rawType = raw.cardType;
  const cardType: CardType =
    rawType === "Case Law" ||
    rawType === "Statute" ||
    rawType === "Scenario" ||
    rawType === "Cloze" ||
    rawType === "Principle"
      ? rawType
      : "Principle";

  const rawFlag = raw.flag;
  const flag: CardFlag =
    rawFlag === 1 || rawFlag === 2 || rawFlag === 3 ? rawFlag : 0;

  return {
    id: typeof raw.id === "string" ? raw.id : createCardId(),
    cardType,
    front: typeof raw.front === "string" ? raw.front : "",
    back: typeof raw.back === "string" ? raw.back : "",
    authority: typeof raw.authority === "string" ? raw.authority : "",
    hint: typeof raw.hint === "string" ? raw.hint : "",
    takeaway: typeof raw.takeaway === "string" ? raw.takeaway : "",
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === "string")
      : [],
    queue,
    learningStep: typeof raw.learningStep === "number" ? raw.learningStep : 0,
    repetitions,
    lapses: typeof raw.lapses === "number" ? raw.lapses : 0,
    intervalDays,
    easeFactor: typeof raw.easeFactor === "number" ? raw.easeFactor : 2.5,
    dueAt: typeof raw.dueAt === "number" ? raw.dueAt : now,
    lastReviewedAt: typeof raw.lastReviewedAt === "number" ? raw.lastReviewedAt : null,
    lastRating:
      raw.lastRating === "again" ||
      raw.lastRating === "hard" ||
      raw.lastRating === "good" ||
      raw.lastRating === "easy"
        ? raw.lastRating
        : null,
    suspended: Boolean(raw.suspended),
    flag,
  };
}

export function loadDecks(): FlashcardDeck[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_DECKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed
      .filter(
        (d): d is Record<string, unknown> =>
          Boolean(d) && typeof d.id === "string" && typeof d.title === "string" && Array.isArray(d.cards)
      )
      .map((d) => ({
        id: String(d.id),
        title: String(d.title),
        course: typeof d.course === "string" ? d.course : "General Legal Practice",
        summary: typeof d.summary === "string" ? d.summary : "",
        jurisdiction: typeof d.jurisdiction === "string" ? d.jurisdiction : "Nigerian Law",
        difficulty: typeof d.difficulty === "string" ? d.difficulty : "Intermediate",
        newPerDay: typeof d.newPerDay === "number" ? d.newPerDay : 20,
        createdAt: typeof d.createdAt === "number" ? d.createdAt : now,
        updatedAt: typeof d.updatedAt === "number" ? d.updatedAt : now,
        cards: (d.cards as unknown[])
          .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object")
          .map((c) => normalizeCard(c, now)),
      }));
  } catch {
    return [];
  }
}

export function saveDecks(decks: FlashcardDeck[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_DECKS, JSON.stringify(decks));
  } catch {
    // ignore quota issues
  }
}

export function loadReviewLogs(): ReviewLogEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_LOGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is ReviewLogEntry =>
        Boolean(e) &&
        typeof e.id === "string" &&
        typeof e.timestamp === "number" &&
        typeof e.rating === "string"
    );
  } catch {
    return [];
  }
}

export function saveReviewLogs(logs: ReviewLogEntry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_LOGS, JSON.stringify(logs.slice(-5000)));
  } catch {
    // ignore quota issues
  }
}

export function makeNewCard(data: {
  cardType: CardType;
  front: string;
  back: string;
  authority?: string;
  hint?: string;
  takeaway?: string;
  tags?: string[];
}): Flashcard {
  return {
    id: createCardId(),
    cardType: data.cardType,
    front: data.front.trim(),
    back: data.back.trim(),
    authority: (data.authority || "").trim(),
    hint: (data.hint || "").trim(),
    takeaway: (data.takeaway || "").trim(),
    tags: data.tags || [],
    queue: "new",
    learningStep: 0,
    repetitions: 0,
    lapses: 0,
    intervalDays: 0,
    easeFactor: 2.5,
    dueAt: Date.now(),
    lastReviewedAt: null,
    lastRating: null,
    suspended: false,
    flag: 0,
  };
}

export function createDeckFromCards(params: {
  title: string;
  course: string;
  summary?: string;
  jurisdiction: string;
  difficulty: string;
  cards: Array<{
    cardType: CardType;
    front: string;
    back: string;
    authority?: string;
    hint?: string;
    takeaway?: string;
    tags?: string[];
  }>;
}): FlashcardDeck {
  const now = Date.now();
  return {
    id: createCardId(),
    title: params.title.trim() || "Untitled Deck",
    course: params.course.trim() || "General Legal Practice",
    summary: (params.summary || "").trim(),
    jurisdiction: params.jurisdiction || "Nigerian Law",
    difficulty: params.difficulty || "Intermediate",
    newPerDay: 20,
    createdAt: now,
    updatedAt: now,
    cards: params.cards.map((c) => makeNewCard(c)),
  };
}

export function parseImportedDeck(rawText: string, fileName: string): FlashcardDeck | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // Support Anki TSV (.txt) import as well as JSON
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
    const lines = trimmed
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.startsWith("#"));
    const cards = lines
      .map((line) => {
        const cols = line.split("\t");
        if (cols.length < 2) return null;
        const front = cols[0].replace(/<br\s*\/?>/gi, "\n").trim();
        const back = cols[1].replace(/<br\s*\/?>/gi, "\n").trim();
        const tags = cols[2]
          ? cols[2]
              .trim()
              .split(/\s+/)
              .filter(Boolean)
          : [];
        if (!front || !back) return null;
        return {
          cardType: (/\{\{c\d+::/.test(front) ? "Cloze" : "Principle") as CardType,
          front,
          back,
          authority: "",
          hint: "",
          takeaway: "",
          tags,
        };
      })
      .filter((c): c is NonNullable<typeof c> => Boolean(c));

    if (cards.length === 0) return null;
    const baseName = fileName.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
    return createDeckFromCards({
      title: baseName || "Imported Anki Deck",
      course: "General Legal Practice",
      summary: `Imported from ${fileName}`,
      jurisdiction: "Nigerian Law",
      difficulty: "Intermediate",
      cards,
    });
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object") return null;
    const rawCards = Array.isArray(parsed.cards) ? parsed.cards : null;
    if (!rawCards || rawCards.length === 0) return null;
    const now = Date.now();
    const cards = rawCards
      .filter((c: unknown) => {
        if (!c || typeof c !== "object") return false;
        const item = c as Record<string, unknown>;
        return typeof item.front === "string" && typeof item.back === "string" && item.front.trim() && item.back.trim();
      })
      .map((c: Record<string, unknown>) => normalizeCard(c, now));

    if (cards.length === 0) return null;
    return {
      id: createCardId(),
      title: typeof parsed.title === "string" ? parsed.title : "Imported Deck",
      course: typeof parsed.course === "string" ? parsed.course : "General Legal Practice",
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      jurisdiction: typeof parsed.jurisdiction === "string" ? parsed.jurisdiction : "Nigerian Law",
      difficulty: typeof parsed.difficulty === "string" ? parsed.difficulty : "Intermediate",
      newPerDay: 20,
      createdAt: now,
      updatedAt: now,
      cards,
    };
  } catch {
    return null;
  }
}
