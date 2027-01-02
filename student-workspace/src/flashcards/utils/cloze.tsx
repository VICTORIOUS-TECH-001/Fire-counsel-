import type { ReactNode } from "react";

const CLOZE_REGEX = /\{\{c(\d+)::([^:}]+?)(?:::([^}]+))?\}\}/g;

export function hasClozeSyntax(text: string): boolean {
  return /\{\{c\d+::[^}]+\}\}/.test(text);
}

/**
 * Renders Anki-style cloze deletions safely as React nodes.
 * Front: shows [...] or [hint] highlighted in amber.
 * Back: reveals hidden answer highlighted in Fire Counsel orange.
 */
export function renderClozeText(text: string, revealed: boolean): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(CLOZE_REGEX.source, "g");
  let keyCounter = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const answer = match[2];
    const hint = match[3];
    if (revealed) {
      parts.push(
        <span
          key={`cloze-r-${keyCounter++}`}
          className="px-1.5 py-0.5 rounded bg-[#FF8A00]/20 text-[#FFB02E] font-semibold"
        >
          {answer}
        </span>
      );
    } else {
      parts.push(
        <span
          key={`cloze-h-${keyCounter++}`}
          className="px-2 py-0.5 rounded bg-[#60A5FA]/15 text-[#93C5FD] font-semibold font-legal-mono text-[0.9em]"
        >
          [{hint ? hint : "..."}]
        </span>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [text];
}

export function stripClozeSyntax(text: string): string {
  return text.replace(CLOZE_REGEX, "$2");
}
