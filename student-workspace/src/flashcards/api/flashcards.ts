// Adapted for the Fire Counsel student workspace.
// Calls go through the workspace's apiFetch, which adds the Fire Counsel
// Firebase ID token and maps /api/flashcards/* onto the workspace backend's
// /api/v1/workspace/flashcards/* routes (Victorious AI router, no new Gemini).
import type { CardType, GenerationMode, RefineAction } from "../types";
import { apiFetch } from "../../lib/api.ts";

export interface GeneratedCardPayload {
  cardType: CardType;
  front: string;
  back: string;
  authority: string;
  hint: string;
  takeaway: string;
}

export interface GenerateDeckRequest {
  mode: GenerationMode;
  prompt: string;
  course: string;
  focusFormat: string;
  difficulty: string;
  jurisdiction: string;
  count: number;
  attachment?: {
    name: string;
    mimeType: string;
    data: string;
  } | null;
}

export interface GenerateDeckResponse {
  title: string;
  course: string;
  summary: string;
  jurisdiction: string;
  difficulty: string;
  cards: GeneratedCardPayload[];
}

export async function generateFlashcardDeck(
  payload: GenerateDeckRequest
): Promise<GenerateDeckResponse> {
  return apiFetch<GenerateDeckResponse>("/api/flashcards/generate", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function refineFlashcard(payload: {
  action: RefineAction;
  course: string;
  jurisdiction: string;
  card: GeneratedCardPayload;
}): Promise<GeneratedCardPayload> {
  return apiFetch<GeneratedCardPayload>("/api/flashcards/refine", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface VoiceGradeResponse {
  correct: boolean;
  score: number;
  feedback: string;
  missedPoints: string[];
  matchedKeywords: string[];
}

export async function gradeSpokenAnswer(payload: {
  spoken: string;
  front: string;
  back: string;
  authority?: string;
  takeaway?: string;
}): Promise<VoiceGradeResponse> {
  return apiFetch<VoiceGradeResponse>("/api/flashcards/grade", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type TtsVoiceName = "Kore" | "Charon" | "Puck" | "Aoede";

export async function synthesizeSpeech(
  text: string,
  voice: TtsVoiceName = "Kore",
  signal?: AbortSignal
): Promise<{ audioBase64: string; mimeType: string }> {
  return apiFetch<{ audioBase64: string; mimeType: string }>(
    "/api/flashcards/tts",
    {
      method: "POST",
      body: JSON.stringify({ text, voice }),
      signal,
    }
  );
}
