import React, { useCallback, useMemo, useState } from 'react';
import { ArrowUpRight, CloudOff, RotateCw } from 'lucide-react';
import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';

interface LibraryPageProps {
  /** Words typed into the workspace search box, handed to the library's own search. */
  initialSearch?: string;
}

/**
 * The Library tab is the Fire Counsel Library itself (library.html), not a second
 * list of materials. It is embedded so the student keeps the workspace around
 * them, while every document, saved case and saved publication is the same one
 * the library keeps in this browser: it is there offline, opens in the reader and
 * can be read aloud.
 */
export function libraryPageUrl(query = '', embedded = true): string {
  const params = new URLSearchParams();
  if (embedded) params.set('embed', '1');
  const words = query.trim();
  if (words) params.set('q', words);
  const search = params.toString();
  return `${FIRE_COUNSEL_URL || ''}/library${search ? `?${search}` : ''}`;
}

/** The full library page, for a student who wants it on the whole screen. */
export function fullLibraryUrl(query = ''): string {
  return libraryPageUrl(query, false);
}

export const LibraryPage: React.FC<LibraryPageProps> = ({ initialSearch = '' }) => {
  const source = useMemo(() => libraryPageUrl(initialSearch), [initialSearch]);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);

  return (
    <section
      aria-label="Fire Counsel Library"
      className="flex h-[calc(100dvh-12rem)] min-h-[440px] flex-col gap-2.5 lg:h-[calc(100dvh-8rem)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-neutral-500 dark:text-neutral-400">
          <CloudOff className="w-3.5 h-3.5 text-[#FF8C1A]" aria-hidden="true" />
          <span>Saved on this device. Cases and books you save open here with no connection.</span>
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={reload}
            className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 text-[11.5px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/60"
          >
            <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <a
            href={fullLibraryUrl(initialSearch)}
            className="inline-flex items-center gap-1.5 min-h-[34px] rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 text-[11.5px] font-semibold text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/60"
          >
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Full library</span>
          </a>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-[#070707]">
        <iframe
          key={`${source}-${reloads}`}
          src={source}
          title="Fire Counsel Library: your saved cases, books and documents"
          className="block h-full min-h-[400px] w-full border-0 bg-[#070707]"
          allow="camera; microphone; clipboard-write; fullscreen"
          loading="eager"
        />
      </div>
    </section>
  );
};
