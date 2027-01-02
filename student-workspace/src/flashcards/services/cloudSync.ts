import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { db, handleFirestoreError, OperationType } from "../firebase";
import type {
  CardFlag,
  CardQueue,
  CardType,
  Flashcard,
  FlashcardDeck,
  ReviewLogEntry,
  StudyRating,
} from "../types";

const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

function clampStr(val: string | undefined | null, maxLen: number): string {
  return (val || "").trim().slice(0, maxLen);
}

function clampNum(val: number, minVal: number, maxVal: number, fallback: number): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.max(minVal, Math.min(maxVal, val));
}

function sanitizeTags(tags: string[] | undefined): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .filter((t): t is string => typeof t === "string" && Boolean(t.trim()))
    .map((t) => t.trim().slice(0, 48))
    .slice(0, 10);
}

function deckDocPayload(uid: string, deck: FlashcardDeck, isCreate: boolean) {
  const base = {
    ownerId: uid,
    title: clampStr(deck.title, 160) || "Untitled Deck",
    course: clampStr(deck.course, 120) || "General Legal Practice",
    summary: clampStr(deck.summary, 600),
    jurisdiction: clampStr(deck.jurisdiction, 80) || "Nigerian Law",
    difficulty: clampStr(deck.difficulty, 80) || "Intermediate",
    newPerDay: Math.round(clampNum(deck.newPerDay || 20, 1, 999, 20)),
    updatedAt: serverTimestamp(),
  };
  return isCreate ? { ...base, createdAt: serverTimestamp() } : base;
}

function cardDocPayload(
  uid: string,
  deckId: string,
  card: Flashcard,
  isCreate: boolean
) {
  const safeDeckId = sanitizeId(deckId);
  const safeRating: StudyRating | null =
    card.lastRating === "again" ||
    card.lastRating === "hard" ||
    card.lastRating === "good" ||
    card.lastRating === "easy"
      ? card.lastRating
      : null;

  const base = {
    ownerId: uid,
    deckId: safeDeckId,
    cardType: card.cardType,
    front: clampStr(card.front, 4000) || "—",
    back: clampStr(card.back, 8000) || "—",
    authority: clampStr(card.authority, 600),
    hint: clampStr(card.hint, 600),
    takeaway: clampStr(card.takeaway, 600),
    tags: sanitizeTags(card.tags),
    queue: card.queue,
    learningStep: Math.round(clampNum(card.learningStep, 0, 20, 0)),
    repetitions: Math.round(clampNum(card.repetitions, 0, 10000, 0)),
    lapses: Math.round(clampNum(card.lapses, 0, 10000, 0)),
    intervalDays: clampNum(card.intervalDays, 0, 36500, 0),
    easeFactor: clampNum(card.easeFactor, 1.0, 4.0, 2.5),
    dueAtMs: Math.round(clampNum(card.dueAt, 0, 9999999999999, Date.now())),
    lastReviewedAtMs:
      typeof card.lastReviewedAt === "number"
        ? Math.round(clampNum(card.lastReviewedAt, 0, 9999999999999, 0))
        : null,
    lastRating: safeRating,
    suspended: Boolean(card.suspended),
    flag: Math.round(clampNum(card.flag, 0, 3, 0)) as CardFlag,
    updatedAt: serverTimestamp(),
  };
  return isCreate ? { ...base, createdAt: serverTimestamp() } : base;
}

export async function ensureUserProfile(
  user: User,
  localDailyGoal: number
): Promise<{ dailyGoal: number }> {
  const path = `users/${user.uid}`;
  const ref = doc(db, "users", user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const cloudGoal =
        typeof data.dailyGoal === "number"
          ? Math.round(clampNum(data.dailyGoal, 5, 200, localDailyGoal))
          : localDailyGoal;
      return { dailyGoal: cloudGoal };
    }
    await setDoc(ref, {
      ownerId: user.uid,
      displayName: clampStr(user.displayName || "Fire Counsel Scholar", 120),
      dailyGoal: Math.round(clampNum(localDailyGoal, 5, 200, 20)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { dailyGoal: localDailyGoal };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncDailyGoalToCloud(
  user: User,
  dailyGoal: number
): Promise<void> {
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, "users", user.uid), {
      displayName: clampStr(user.displayName || "Fire Counsel Scholar", 120),
      dailyGoal: Math.round(clampNum(dailyGoal, 5, 200, 20)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function loadCloudSnapshot(uid: string): Promise<{
  decks: FlashcardDeck[];
  reviewLogs: ReviewLogEntry[];
}> {
  const decksPath = `users/${uid}/decks`;
  const logsPath = `users/${uid}/reviewLogs`;
  try {
    const decksSnap = await getDocs(query(collection(db, decksPath), limit(50)));
    const decks: FlashcardDeck[] = [];

    for (const deckDoc of decksSnap.docs) {
      const d = deckDoc.data();
      const cardsPath = `${decksPath}/${deckDoc.id}/cards`;
      const cardsSnap = await getDocs(query(collection(db, cardsPath), limit(250)));

      const cards: Flashcard[] = cardsSnap.docs.map((cDoc) => {
        const c = cDoc.data();
        const cardType: CardType =
          c.cardType === "Case Law" ||
          c.cardType === "Statute" ||
          c.cardType === "Scenario" ||
          c.cardType === "Cloze"
            ? c.cardType
            : "Principle";
        const queue: CardQueue =
          c.queue === "learning" || c.queue === "review" ? c.queue : "new";
        const lastRating: StudyRating | null =
          c.lastRating === "again" ||
          c.lastRating === "hard" ||
          c.lastRating === "good" ||
          c.lastRating === "easy"
            ? c.lastRating
            : null;
        const flag: CardFlag =
          c.flag === 1 || c.flag === 2 || c.flag === 3 ? c.flag : 0;

        return {
          id: cDoc.id,
          cardType,
          front: typeof c.front === "string" ? c.front : "",
          back: typeof c.back === "string" ? c.back : "",
          authority: typeof c.authority === "string" ? c.authority : "",
          hint: typeof c.hint === "string" ? c.hint : "",
          takeaway: typeof c.takeaway === "string" ? c.takeaway : "",
          tags: Array.isArray(c.tags)
            ? c.tags.filter((t: unknown): t is string => typeof t === "string")
            : [],
          queue,
          learningStep: typeof c.learningStep === "number" ? c.learningStep : 0,
          repetitions: typeof c.repetitions === "number" ? c.repetitions : 0,
          lapses: typeof c.lapses === "number" ? c.lapses : 0,
          intervalDays: typeof c.intervalDays === "number" ? c.intervalDays : 0,
          easeFactor: typeof c.easeFactor === "number" ? c.easeFactor : 2.5,
          dueAt: typeof c.dueAtMs === "number" ? c.dueAtMs : Date.now(),
          lastReviewedAt:
            typeof c.lastReviewedAtMs === "number" ? c.lastReviewedAtMs : null,
          lastRating,
          suspended: Boolean(c.suspended),
          flag,
        };
      });

      const createdAtMs =
        d.createdAt && typeof d.createdAt.toMillis === "function"
          ? d.createdAt.toMillis()
          : Date.now();
      const updatedAtMs =
        d.updatedAt && typeof d.updatedAt.toMillis === "function"
          ? d.updatedAt.toMillis()
          : createdAtMs;

      decks.push({
        id: deckDoc.id,
        title: typeof d.title === "string" ? d.title : "Untitled Deck",
        course: typeof d.course === "string" ? d.course : "General Legal Practice",
        summary: typeof d.summary === "string" ? d.summary : "",
        jurisdiction:
          typeof d.jurisdiction === "string" ? d.jurisdiction : "Nigerian Law",
        difficulty:
          typeof d.difficulty === "string" ? d.difficulty : "Intermediate",
        newPerDay: typeof d.newPerDay === "number" ? d.newPerDay : 20,
        createdAt: createdAtMs,
        updatedAt: updatedAtMs,
        cards,
      });
    }

    const logsSnap = await getDocs(query(collection(db, logsPath), limit(300)));
    const reviewLogs: ReviewLogEntry[] = logsSnap.docs
      .map((lDoc) => {
        const l = lDoc.data();
        const rating: StudyRating =
          l.rating === "again" ||
          l.rating === "hard" ||
          l.rating === "easy"
            ? l.rating
            : "good";
        const previousQueue: CardQueue =
          l.previousQueue === "learning" || l.previousQueue === "review"
            ? l.previousQueue
            : "new";
        return {
          id: lDoc.id,
          deckId: typeof l.deckId === "string" ? l.deckId : "",
          cardId: typeof l.cardId === "string" ? l.cardId : "",
          rating,
          timestamp: typeof l.timestampMs === "number" ? l.timestampMs : Date.now(),
          durationMs: typeof l.durationMs === "number" ? l.durationMs : 1000,
          previousQueue,
          newIntervalDays:
            typeof l.newIntervalDays === "number" ? l.newIntervalDays : 0,
        };
      })
      .sort((a, b) => a.timestamp - b.timestamp);

    return { decks, reviewLogs };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, decksPath);
  }
}

export async function syncDeckToCloud(
  uid: string,
  deck: FlashcardDeck
): Promise<void> {
  const safeDeckId = sanitizeId(deck.id);
  const deckPath = `users/${uid}/decks/${safeDeckId}`;
  try {
    const deckRef = doc(db, "users", uid, "decks", safeDeckId);
    const existing = await getDoc(deckRef);
    if (existing.exists()) {
      await updateDoc(deckRef, deckDocPayload(uid, deck, false));
    } else {
      await setDoc(deckRef, deckDocPayload(uid, deck, true));
    }

    // Batch-write cards cleanly (respecting Firestore 500 ops/batch limit)
    for (let i = 0; i < deck.cards.length; i += 200) {
      const slice = deck.cards.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const card of slice) {
        const safeCardId = SAFE_ID_RE.test(card.id) ? card.id : sanitizeId(card.id);
        const cardRef = doc(
          db,
          "users",
          uid,
          "decks",
          safeDeckId,
          "cards",
          safeCardId
        );
        batch.set(cardRef, cardDocPayload(uid, safeDeckId, card, true));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, deckPath);
  }
}

export async function updateDeckMetaInCloud(
  uid: string,
  deck: FlashcardDeck
): Promise<void> {
  const safeDeckId = sanitizeId(deck.id);
  const deckPath = `users/${uid}/decks/${safeDeckId}`;
  try {
    await updateDoc(
      doc(db, "users", uid, "decks", safeDeckId),
      deckDocPayload(uid, deck, false)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, deckPath);
  }
}

export async function syncCardToCloud(
  uid: string,
  deckId: string,
  card: Flashcard,
  forceCreate = false
): Promise<void> {
  const safeDeckId = sanitizeId(deckId);
  const safeCardId = sanitizeId(card.id);
  const cardPath = `users/${uid}/decks/${safeDeckId}/cards/${safeCardId}`;
  try {
    const ref = doc(db, "users", uid, "decks", safeDeckId, "cards", safeCardId);
    if (forceCreate) {
      await setDoc(ref, cardDocPayload(uid, safeDeckId, card, true));
      return;
    }
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, cardDocPayload(uid, safeDeckId, card, false));
    } else {
      await setDoc(ref, cardDocPayload(uid, safeDeckId, card, true));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, cardPath);
  }
}

export async function deleteCardFromCloud(
  uid: string,
  deckId: string,
  cardId: string
): Promise<void> {
  const safeDeckId = sanitizeId(deckId);
  const safeCardId = sanitizeId(cardId);
  const cardPath = `users/${uid}/decks/${safeDeckId}/cards/${safeCardId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "decks", safeDeckId, "cards", safeCardId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, cardPath);
  }
}

export async function deleteDeckFromCloud(
  uid: string,
  deckId: string,
  cardIds: string[]
): Promise<void> {
  const safeDeckId = sanitizeId(deckId);
  const deckPath = `users/${uid}/decks/${safeDeckId}`;
  try {
    for (let i = 0; i < cardIds.length; i += 250) {
      const batch = writeBatch(db);
      for (const cid of cardIds.slice(i, i + 250)) {
        batch.delete(
          doc(db, "users", uid, "decks", safeDeckId, "cards", sanitizeId(cid))
        );
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, "users", uid, "decks", safeDeckId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, deckPath);
  }
}

export async function logReviewToCloud(
  uid: string,
  entry: ReviewLogEntry
): Promise<void> {
  const safeLogId = sanitizeId(entry.id);
  const path = `users/${uid}/reviewLogs/${safeLogId}`;
  try {
    await setDoc(doc(db, "users", uid, "reviewLogs", safeLogId), {
      ownerId: uid,
      deckId: sanitizeId(entry.deckId),
      cardId: sanitizeId(entry.cardId),
      rating: entry.rating,
      timestampMs: Math.round(clampNum(entry.timestamp, 0, 9999999999999, Date.now())),
      durationMs: Math.round(clampNum(entry.durationMs, 0, 600000, 1000)),
      previousQueue: entry.previousQueue,
      newIntervalDays: clampNum(entry.newIntervalDays, 0, 36500, 0),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteReviewLogFromCloud(
  uid: string,
  logId: string
): Promise<void> {
  const safeLogId = sanitizeId(logId);
  const path = `users/${uid}/reviewLogs/${safeLogId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "reviewLogs", safeLogId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
