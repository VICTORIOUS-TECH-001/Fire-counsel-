import { useEffect, useState, type ChangeEvent } from 'react';
import { Check, Download, Upload, Wifi, WifiOff } from 'lucide-react';
import {
  downloadLibraryForOfflineUse,
  getLibrarySnapshot,
  importCasePack,
  registerCasePortalWorker,
  type LibrarySnapshot,
} from '../lib/caseStore';

interface OfflineLibraryProps {
  onChanged: () => void;
  syncStatus?: string;
}

export function OfflineLibrary({ onChanged, syncStatus }: OfflineLibraryProps) {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot | null>(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine);
  const [status, setStatus] = useState('Download the library to search without internet.');
  const [busy, setBusy] = useState(false);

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

  const handleDownload = async () => {
    setBusy(true);
    setStatus('Downloading cases, images and available judgment PDFs…');
    try {
      const result = await downloadLibraryForOfflineUse();
      setSnapshot(result.snapshot);
      setStatus(`Ready offline: ${result.snapshot.cases.length} cases downloaded, ${result.imagesCached} images and ${result.pdfFilesCached} judgment PDFs cached.`);
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The offline library could not be downloaded.');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const imported = await importCasePack(await file.text());
      setSnapshot(null);
      setStatus(`Imported ${imported.length} case${imported.length === 1 ? '' : 's'}. Download the library to include them offline.`);
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The case pack could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Offline case library" className="mt-5 rounded-2xl border border-white/[0.09] bg-[#101012] p-4 sm:p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${online ? 'bg-[#22C55E]/10 text-[#22C55E]' : 'bg-[#FF8A00]/10 text-[#FFB02E]'}`}>
            {online ? <Wifi className="h-4 w-4" aria-hidden="true" /> : <WifiOff className="h-4 w-4" aria-hidden="true" />}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-bold text-white">Offline case library</h2>
              <span className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-[#A1A1AA]">{online ? 'Online' : 'Offline'}</span>
              {snapshot && <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/10 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]"><Check className="h-3 w-3" aria-hidden="true" /> Downloaded</span>}
            </div>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#A1A1AA]">
              {snapshot ? `${snapshot.cases.length} cases saved on this device · ${new Date(snapshot.downloadedAt).toLocaleString()}` : 'Install the app from your browser menu, then download the cases for offline search.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void handleDownload()} disabled={busy} className="fc-btn-gradient inline-flex min-h-[38px] items-center gap-2 rounded-full px-4 py-2 text-[12px] font-bold disabled:opacity-50">
            <Download className="h-3.5 w-3.5" aria-hidden="true" /> {snapshot ? 'Update offline library' : 'Download for offline search'}
          </button>
          <label className={`inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-[12px] font-semibold text-[#D4D4D8] hover:border-[#FF8A00]/60 hover:text-[#FFB02E] ${busy ? 'pointer-events-none opacity-50' : ''}`}>
            <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Import case pack
            <input type="file" accept="application/json,.json" onChange={(event) => void handleImport(event)} hidden />
          </label>
        </div>
      </div>
      <p role="status" aria-live="polite" className="mt-3 border-t border-white/[0.07] pt-3 text-[12px] leading-relaxed text-[#C4C4CC]">
        {syncStatus && <span className="mb-1 block text-[#FFB02E]">{syncStatus}</span>}
        {status}
      </p>
    </section>
  );
}
