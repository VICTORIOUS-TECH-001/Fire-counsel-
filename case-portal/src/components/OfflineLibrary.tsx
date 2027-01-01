import { useEffect, useState } from 'react';
import { Wifi, WifiOff } from 'lucide-react';
import {
  getLibrarySnapshot,
  registerCasePortalWorker,
  type LibrarySnapshot,
} from '../lib/caseStore';

interface OfflineLibraryProps {
  syncStatus?: string;
}

export function OfflineLibrary({ syncStatus }: OfflineLibraryProps) {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);

  useEffect(() => {
    let active = true;
    void getLibrarySnapshot().then((value) => {
      if (active) setSnapshot(value);
    }).catch(() => {});
    const onSynced = (event: Event) => {
      const value = (event as CustomEvent<{ snapshot?: LibrarySnapshot }>).detail?.snapshot;
      if (active && value) setSnapshot(value);
    };
    window.addEventListener('fire-counsel:cases-synced', onSynced);
    void registerCasePortalWorker();
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      active = false;
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
      window.removeEventListener('fire-counsel:cases-synced', onSynced);
    };
  }, []);

  return (
    <section aria-label="Offline case library" className="mt-5 rounded-2xl border border-white/[0.09] bg-[#101012] p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${online ? 'bg-[#22C55E]/10 text-[#22C55E]' : 'bg-[#FF8A00]/10 text-[#FFB02E]'}`}>
          {online ? <Wifi className="h-4 w-4" aria-hidden="true" /> : <WifiOff className="h-4 w-4" aria-hidden="true" />}
        </span>
        <div>
          <h2 className="text-[14px] font-bold text-white">Offline case library</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#A1A1AA]">
            {snapshot
              ? `${snapshot.cases.length} published ${snapshot.cases.length === 1 ? 'case' : 'cases'} saved on this device · ${new Date(snapshot.downloadedAt).toLocaleString()}`
              : 'Published cases are downloaded automatically when you open or reload this portal.'}
          </p>
        </div>
      </div>
      <p role="status" aria-live="polite" className="mt-3 border-t border-white/[0.07] pt-3 text-[12px] leading-relaxed text-[#C4C4CC]">
        {syncStatus && <span className="mb-1 block text-[#FFB02E]">{syncStatus}</span>}
        <span>New judgments, corrections and available PDFs download automatically, so every published case stays readable offline.</span>
      </p>
    </section>
  );
}
