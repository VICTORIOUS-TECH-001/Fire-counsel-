export type CardType = "Principle" | "Case Law" | "Statute" | "Scenario" | "Cloze";

export type StudyRating = "again" | "hard" | "good" | "easy";

export type CardQueue = "new" | "learning" | "review";

export type CardFlag = 0 | 1 | 2 | 3; // 0 none, 1 red, 2 orange, 3 green

export interface Flashcard {
  id: string;
  cardType: CardType;
  front: string;
  back: string;
  authority: string;
  hint: string;
  takeaway: string;
  tags: string[];
  /** Authentic Anki SM-2 state */
  queue: CardQueue;
  learningStep: number;
  repetitions: number;
  lapses: number;
  intervalDays: number;
  easeFactor: number;
  dueAt: number;
  lastReviewedAt: number | null;
  lastRating: StudyRating | null;
  suspended: boolean;
  flag: CardFlag;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  course: string;
  summary: string;
  jurisdiction: string;
  difficulty: string;
  newPerDay: number;
  createdAt: number;
  updatedAt: number;
  cards: Flashcard[];
}

export interface ReviewLogEntry {
  id: string;
  deckId: string;
  cardId: string;
  rating: StudyRating;
  timestamp: number;
  durationMs: number;
  previousQueue: CardQueue;
  newIntervalDays: number;
}

export type AppView = "decks" | "add" | "browse" | "stats" | "study";

export type AddMode = "manual" | "ai";

export type GenerationMode = "topic" | "notes" | "upload";

export type RefineAction = "simplify" | "expand" | "scenario" | "cloze" | "followup";

export interface UndoSnapshot {
  deckId: string;
  previousCard: Flashcard;
  reviewLogId: string;
  sessionIndex: number;
}

export type StudyMode = "due" | "cram" | "weak" | "flagged";

export type VoiceEngine = "ai" | "device";

export interface AudioPreferences {
  engine: VoiceEngine;
  /** A Kokoro voice id from the Library (FLASHCARD_VOICES), e.g. "bf_emma". */
  aiVoice: string;
  rate: 0.85 | 1 | 1.25 | 1.5;
  pauseSeconds: 3 | 5 | 8;
}

export const LAW_COURSES = [
  "Constitutional Law",
  "Law of Contract",
  "Tort Law",
  "Criminal Law",
  "Law of Evidence",
  "Land Law",
  "Equity & Trusts",
  "Company Law",
  "Civil Litigation",
  "Criminal Litigation",
  "Property Law Practice",
  "Corporate Law Practice",
  "Professional Ethics",
  "Jurisprudence",
  "Administrative Law",
  "Commercial Law",
  "Family Law",
  "Public International Law",
  "General Legal Practice",
] as const;

export const FOCUS_FORMATS = [
  "Mixed",
  "Cloze Deletions",
  "Case Briefs & Ratio",
  "Statutory Sections",
  "Legal Principles & Definitions",
  "Problem Scenarios",
] as const;

export const DIFFICULTY_LEVELS = [
  "Foundational",
  "Intermediate",
  "Bar Final / Exam",
] as const;

export const JURISDICTIONS = [
  "Nigerian Law",
  "Common Law",
  "Comparative / General",
] as const;

export const CARD_COUNTS = [5, 8, 12, 16, 20] as const;

export const CARD_TYPE_LIST: CardType[] = [
  "Principle",
  "Case Law",
  "Statute",
  "Scenario",
  "Cloze",
];

export const STARTER_TOPICS: Array<{
  title: string;
  course: string;
  focusFormat: string;
  prompt: string;
}> = [
  {
    title: "Land Use Act: Consent & Revocation",
    course: "Land Law",
    focusFormat: "Statutory Sections",
    prompt:
      "Land Use Act 1978: Section 22 requirement for Governor's consent, effect of failure to obtain consent (Savannah Bank v Ajilo), and Section 28 grounds and notice requirements for revocation of statutory right of occupancy.",
  },
  {
    title: "Fair Hearing (S. 36 CFRN 1999)",
    course: "Constitutional Law",
    focusFormat: "Mixed",
    prompt:
      "Section 36 of the Constitution of the Federal Republic of Nigeria 1999 (as amended): audi alteram partem, nemo judex in causa sua, reasonable time, presumption of innocence, and legal effect of breach.",
  },
  {
    title: "Hearsay Exceptions (Evidence Act 2011)",
    course: "Law of Evidence",
    focusFormat: "Cloze Deletions",
    prompt:
      "Evidence Act 2011: definition and inadmissibility of hearsay evidence (ss. 37–38), dying declarations, statements in the course of business, res gestae, and s. 39 exceptions for unavailable witnesses.",
  },
  {
    title: "Negligence: Duty, Breach & Remoteness",
    course: "Tort Law",
    focusFormat: "Case Briefs & Ratio",
    prompt:
      "Elements of negligence: Donoghue v Stevenson neighbour principle, three-stage Caparo test, breach of duty, factual causation (but-for test), remoteness (Wagon Mound), and res ipsa loquitur.",
  },
];
