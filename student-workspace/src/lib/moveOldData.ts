// Receives the flashcards and plans the old Fire Counsel workspace kept only in
// the browser. The old page opens this app in a new tab and hands them over.
import { useEffect, useState } from 'react';
import { apiFetch } from './api.ts';
import { FIRE_COUNSEL_URL } from './fireCounselSite.ts';

interface OldData {
  cards: Array<{ front: string; back: string }>;
  tasks: Array<{ id: string; title: string; dueOn: string | null; done: boolean }>;
}

let received: { data: OldData; from: Window; origin: string } | null = null;
let notify: (() => void) | null = null;

if (window.opener && new URLSearchParams(location.search).has('move')) {
  window.addEventListener('message', (event) => {
    if (event.source !== window.opener || event.origin !== FIRE_COUNSEL_URL || event.data?.type !== 'fire-counsel:old-data') return;
    received = { data: event.data.data, from: window.opener, origin: event.origin };
    notify?.();
  });
  window.opener.postMessage({ type: 'fire-counsel:ready' }, '*');
}

/** Saves handed-over items once somebody is signed in. Returns a message to show. */
export function useOldData(signedIn: boolean, onSaved: () => void): string | null {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    async function save() {
      if (!received) return;
      const { data, from, origin } = received;
      received = null;
      setMessage('Moving your flashcards and plans...');
      try {
        const total = Math.max(1, Math.ceil(data.cards.length / 50), Math.ceil(data.tasks.length / 200));
        for (let i = 0; i < total; i++) {
          await apiFetch('/api/study/import', {
            method: 'POST',
            body: JSON.stringify({ cards: data.cards.slice(i * 50, i * 50 + 50), tasks: data.tasks.slice(i * 200, i * 200 + 200) }),
          });
        }
        from.postMessage({ type: 'fire-counsel:moved' }, origin);
        setMessage(`Moved from the old workspace. Flashcards: ${data.cards.length}. Plans: ${data.tasks.length}.`);
        onSaved();
      } catch (err) {
        setMessage(`Your old flashcards and plans were not all moved: ${err instanceof Error ? err.message : 'try again'} Go back to the old tab and choose Move again.`);
      }
    }
    notify = () => void save();
    void save();
    return () => {
      notify = null;
    };
  }, [signedIn, onSaved]);
  return message;
}
