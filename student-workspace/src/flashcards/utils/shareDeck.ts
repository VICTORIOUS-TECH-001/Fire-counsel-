import type { CardType, FlashcardDeck } from "../types";
import { createDeckFromCards } from "./storage";

interface SharedCardPayload {
  t: CardType;
  f: string;
  b: string;
  a?: string;
  h?: string;
  k?: string;
}

interface SharedDeckPayload {
  v: 1;
  title: string;
  course: string;
  summary?: string;
  jurisdiction?: string;
  difficulty?: string;
  cards: SharedCardPayload[];
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeDeckShareCode(deck: FlashcardDeck): string {
  const payload: SharedDeckPayload = {
    v: 1,
    title: deck.title,
    course: deck.course,
    summary: deck.summary || undefined,
    jurisdiction: deck.jurisdiction || "Nigerian Law",
    difficulty: deck.difficulty || "Intermediate",
    cards: deck.cards.map((c) => ({
      t: c.cardType,
      f: c.front,
      b: c.back,
      ...(c.authority ? { a: c.authority } : {}),
      ...(c.hint ? { h: c.hint } : {}),
      ...(c.takeaway ? { k: c.takeaway } : {}),
    })),
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function buildDeckShareUrl(deck: FlashcardDeck): string {
  const code = encodeDeckShareCode(deck);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  return `${origin}${path}#import=${code}`;
}

export function decodeDeckShareCode(rawInput: string): FlashcardDeck | null {
  try {
    let code = rawInput.trim();
    if (!code) return null;
    const hashIdx = code.indexOf("#import=");
    if (hashIdx !== -1) {
      code = code.slice(hashIdx + "#import=".length);
    } else if (code.startsWith("import=")) {
      code = code.slice("import=".length);
    }
    code = code.split("&")[0].trim();
    if (!code) return null;

    const bytes = base64UrlToBytes(code);
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<SharedDeckPayload>;

    if (
      !parsed ||
      typeof parsed.title !== "string" ||
      !Array.isArray(parsed.cards) ||
      parsed.cards.length === 0
    ) {
      return null;
    }

    const validTypes = new Set<CardType>([
      "Principle",
      "Case Law",
      "Statute",
      "Scenario",
      "Cloze",
    ]);

    const cards = parsed.cards
      .filter((c) => c && typeof c.f === "string" && typeof c.b === "string" && c.f.trim() && c.b.trim())
      .map((c) => ({
        cardType: (validTypes.has(c.t as CardType) ? c.t : "Principle") as CardType,
        front: c.f.trim(),
        back: c.b.trim(),
        authority: typeof c.a === "string" ? c.a : "",
        hint: typeof c.h === "string" ? c.h : "",
        takeaway: typeof c.k === "string" ? c.k : "",
      }));

    if (cards.length === 0) return null;

    return createDeckFromCards({
      title: parsed.title,
      course: typeof parsed.course === "string" ? parsed.course : "General Legal Practice",
      summary: typeof parsed.summary === "string" ? parsed.summary : "",
      jurisdiction: typeof parsed.jurisdiction === "string" ? parsed.jurisdiction : "Nigerian Law",
      difficulty: typeof parsed.difficulty === "string" ? parsed.difficulty : "Intermediate",
      cards,
    });
  } catch {
    return null;
  }
}
