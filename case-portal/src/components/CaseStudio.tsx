import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  FileJson,
  ImagePlus,
  Plus,
  Save,
  Trash2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import type { LegalCase } from '../data/cases';
import {
  blankCase,
  deleteLocalCase,
  downloadLibraryForOfflineUse,
  getCustomCases,
  importCasePack,
  makeCasePack,
  placeholderImage,
  saveLocalCase,
  slugifyCase,
  type StoredCase,
} from '../lib/caseStore';

interface CaseStudioProps {
  onClose: () => void;
  onChanged: () => void;
}

const inputClass = 'w-full rounded-xl border border-white/10 bg-[#111114] px-3.5 py-2.5 text-[14px] text-white placeholder:text-[#777780] focus:border-[#FF8A00] focus:outline-none';
const labelClass = 'flex flex-col gap-1.5 text-[12px] font-semibold text-[#D4D4D8]';

function lines(value: string[]): string {
  return value.join('\n');
}

function listValue(value: string): string[] {
  return value.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean);
}

function downloadBlob(contents: string, name: string): void {
  const blob = new Blob([contents], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CaseStudio({ onClose, onChanged }: CaseStudioProps) {
  const [draft, setDraft] = useState<LegalCase>(() => blankCase());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cases, setCases] = useState<StoredCase[]>([]);
  const [status, setStatus] = useState('Ready to work offline.');
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    const records = await getCustomCases();
    setCases(records);
    return records;
  };

  useEffect(() => {
    void refresh().catch((error) => setStatus(error.message || 'Could not open offline cases.'));
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const update = <K extends keyof LegalCase>(key: K, value: LegalCase[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
  };

  const updateApplication = (key: keyof LegalCase['application'], value: unknown) => {
    setDraft((previous) => ({
      ...previous,
      application: { ...previous.application, [key]: value },
    }));
  };

  const newCase = () => {
    setDraft(blankCase());
    setEditingId(null);
    setStatus('New case draft. It will be saved on this device.');
  };

  const editCase = (record: StoredCase) => {
    setEditingId(record.id);
    setDraft({ ...blankCase(), ...record });
    setStatus(`Editing ${record.title}.`);
  };

  const handleImage = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setStatus('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setStatus('Case images must be 2 MB or smaller for offline storage.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      update('image', String(reader.result || ''));
      update('imageAlt', file.name);
      setStatus(`${file.name} attached. It will be stored with the case.`);
    };
    reader.onerror = () => setStatus('The image could not be read.');
    reader.readAsDataURL(file);
    event.target.value = '';
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) {
      setStatus('Enter a case title before saving.');
      return;
    }
    setBusy(true);
    setStatus('Saving case offline…');
    try {
      const payload: LegalCase = {
        ...draft,
        id: editingId || slugifyCase(draft.title),
        shortTitle: draft.shortTitle.trim() || draft.title.trim(),
        facts: draft.facts.length ? draft.facts : [''],
        issues: draft.issues.length ? draft.issues : [''],
        held: draft.held.length ? draft.held : [''],
        statutes: listValue(draft.statutes.join('\n')),
        examKeywords: listValue(draft.examKeywords.join('\n')),
      };
      const saved = await saveLocalCase(payload, editingId || undefined);
      setEditingId(saved.id);
      setDraft({ ...blankCase(), ...saved });
      setStatus(`Saved “${saved.title}” offline on this device.`);
      await refresh();
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The case could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (record: StoredCase) => {
    if (!window.confirm(`Delete “${record.title}” from this device?`)) return;
    setBusy(true);
    try {
      await deleteLocalCase(record.id);
      if (editingId === record.id) newCase();
      setStatus(`Deleted “${record.title}” from this device.`);
      await refresh();
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The case could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    setBusy(true);
    try {
      const records = await getCustomCases();
      if (!records.length) {
        setStatus('Create a case first, then export its case pack.');
        return;
      }
      const pack = makeCasePack(records);
      downloadBlob(JSON.stringify(pack, null, 2), `fire-counsel-cases-${new Date().toISOString().slice(0, 10)}.json`);
      setStatus(`Exported ${records.length} case${records.length === 1 ? '' : 's'}. Share this JSON file with students.`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The case pack could not be exported.');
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
      setStatus(`Imported ${imported.length} case${imported.length === 1 ? '' : 's'} from ${file.name}.`);
      await refresh();
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The case pack could not be imported.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    setBusy(true);
    setStatus('Downloading the searchable case library…');
    try {
      const result = await downloadLibraryForOfflineUse();
      setStatus(`Downloaded ${result.snapshot.cases.length} cases for offline search (${result.imagesCached} images cached).`);
      onChanged();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'The offline library could not be downloaded.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-black/90 backdrop-blur-md" role="dialog" aria-modal="true" aria-label="Offline Case Studio">
      <div className="mx-auto min-h-full max-w-7xl bg-[#0B0B0D] px-4 py-5 text-[#F5F5F5] sm:px-6 lg:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-5">
          <div>
            <button type="button" onClick={onClose} className="mb-3 inline-flex items-center gap-2 text-[13px] font-semibold text-[#FFB02E] hover:text-white">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to case search
            </button>
            <h1 className="text-[26px] font-bold tracking-tight sm:text-[32px]">Offline Case Studio</h1>
            <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-[#A1A1AA]">
              Create complete case briefs without internet. Cases are saved in this browser&apos;s offline database, never sent to a server while you work.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close Case Studio" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-[#A1A1AA] hover:bg-white/10 hover:text-white">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <form onSubmit={handleSubmit} className="rounded-2xl border border-white/10 bg-[#101012] p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#FFB02E]">{editingId ? 'Edit case' : 'New case'}</span>
                <h2 className="mt-1 text-[20px] font-bold">{editingId ? draft.title || 'Case brief' : 'Create a case'}</h2>
              </div>
              <button type="button" onClick={newCase} className="inline-flex items-center gap-2 rounded-full border border-white/10 px-4 py-2 text-[12px] font-semibold text-[#D4D4D8] hover:border-[#FF8A00]/60 hover:text-[#FFB02E]">
                <Plus className="h-4 w-4" aria-hidden="true" /> New case
              </button>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <label className={`${labelClass} sm:col-span-2`}>Case title *
                <input required maxLength={500} value={draft.title} onChange={(event) => update('title', event.target.value)} className={inputClass} placeholder="e.g. Donoghue v Stevenson" />
              </label>
              <label className={labelClass}>Short title
                <input maxLength={500} value={draft.shortTitle} onChange={(event) => update('shortTitle', event.target.value)} className={inputClass} placeholder="Defaults to the case title" />
              </label>
              <label className={labelClass}>Citation
                <input maxLength={4000} value={draft.citation} onChange={(event) => update('citation', event.target.value)} className={inputClass} placeholder="[1932] AC 562" />
              </label>
              <label className={labelClass}>Court
                <input maxLength={255} value={draft.court} onChange={(event) => update('court', event.target.value)} className={inputClass} placeholder="House of Lords" />
              </label>
              <label className={labelClass}>Year
                <input type="number" min={1000} max={3000} value={draft.year} onChange={(event) => update('year', Number(event.target.value))} className={inputClass} />
              </label>
              <label className={labelClass}>Subject
                <select value={draft.subject} onChange={(event) => update('subject', event.target.value as LegalCase['subject'])} className={inputClass}>
                  {['Constitutional', 'Contract', 'Tort', 'Criminal', 'Land Law', 'Other'].map((subject) => <option key={subject}>{subject}</option>)}
                </select>
              </label>
              <label className={labelClass}>Jurisdiction
                <input maxLength={150} value={draft.jurisdiction} onChange={(event) => update('jurisdiction', event.target.value)} className={inputClass} placeholder="Nigeria" />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Judges / bench
                <input maxLength={500} value={draft.judges} onChange={(event) => update('judges', event.target.value)} className={inputClass} placeholder="Names of the judges" />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Headline principle
                <input maxLength={500} value={draft.headlinePrinciple} onChange={(event) => update('headlinePrinciple', event.target.value)} className={inputClass} placeholder="The legal rule students should remember" />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Summary hook
                <textarea rows={3} maxLength={2000} value={draft.summaryHook} onChange={(event) => update('summaryHook', event.target.value)} className={inputClass} placeholder="A short, searchable description of the case" />
              </label>
              <label className={labelClass}>Facts (one point per line)
                <textarea rows={6} value={lines(draft.facts)} onChange={(event) => update('facts', event.target.value.split('\n'))} className={inputClass} />
              </label>
              <label className={labelClass}>Legal issues (one per line)
                <textarea rows={6} value={lines(draft.issues)} onChange={(event) => update('issues', event.target.value.split('\n'))} className={inputClass} />
              </label>
              <label className={labelClass}>Decision / holding (one per line)
                <textarea rows={6} value={lines(draft.held)} onChange={(event) => update('held', event.target.value.split('\n'))} className={inputClass} />
              </label>
              <label className={labelClass}>Ratio decidendi
                <textarea rows={6} value={draft.ratio} onChange={(event) => update('ratio', event.target.value)} className={inputClass} />
              </label>
              <label className={labelClass}>Statutes & authorities
                <textarea rows={4} value={lines(draft.statutes)} onChange={(event) => update('statutes', event.target.value.split('\n'))} className={inputClass} placeholder="One authority per line" />
              </label>
              <label className={labelClass}>Search keywords
                <textarea rows={4} value={lines(draft.examKeywords)} onChange={(event) => update('examKeywords', event.target.value.split('\n'))} className={inputClass} placeholder="negligence, duty of care, …" />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>Case image
                <div className="flex flex-wrap items-center gap-3">
                  <input type="text" inputMode="url" value={draft.image.startsWith('data:') ? '' : draft.image} onChange={(event) => update('image', event.target.value || placeholderImage())} className={inputClass} placeholder="https://… or upload below" />
                  <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-3.5 py-2.5 text-[12px] font-semibold text-[#D4D4D8] hover:border-[#FF8A00]/60">
                    <ImagePlus className="h-4 w-4" aria-hidden="true" /> Upload image
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImage} hidden />
                  </label>
                </div>
                <span className="text-[11px] font-normal text-[#777780]">JPG, PNG or WebP, up to 2 MB. Uploaded images are embedded for offline use.</span>
              </label>
            </div>

            <fieldset className="mt-6 rounded-2xl border border-white/10 bg-[#0D0D0F] p-4">
              <legend className="px-2 text-[13px] font-bold text-[#FFB02E]">Exam & real-life application</legend>
              <div className="grid gap-4">
                <label className={labelClass}>How it is applied in exams
                  <textarea rows={4} value={draft.application.examFocus} onChange={(event) => updateApplication('examFocus', event.target.value)} className={inputClass} />
                </label>
                <label className={labelClass}>Real-life scenario title
                  <input value={draft.application.realLife[0]?.title || ''} onChange={(event) => updateApplication('realLife', [{ title: event.target.value, description: draft.application.realLife[0]?.description || '' }])} className={inputClass} />
                </label>
                <label className={labelClass}>Real-life scenario
                  <textarea rows={4} value={draft.application.realLife[0]?.description || ''} onChange={(event) => updateApplication('realLife', [{ title: draft.application.realLife[0]?.title || '', description: event.target.value }])} className={inputClass} />
                </label>
                <label className={labelClass}>Step-by-step checklist (one step per line)
                  <textarea rows={5} value={lines(draft.application.examSteps)} onChange={(event) => updateApplication('examSteps', event.target.value.split('\n'))} className={inputClass} />
                </label>
                <label className={labelClass}>When to distinguish or pair
                  <textarea rows={4} value={draft.application.distinguishWith} onChange={(event) => updateApplication('distinguishWith', event.target.value)} className={inputClass} />
                </label>
              </div>
            </fieldset>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy} className="fc-btn-gradient inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 py-2.5 text-[13px] font-bold disabled:opacity-50">
                <Save className="h-4 w-4" aria-hidden="true" /> {editingId ? 'Save changes offline' : 'Save case offline'}
              </button>
              <button type="button" onClick={handleDownload} disabled={busy} className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[#FF8A00]/50 px-5 py-2.5 text-[13px] font-semibold text-[#FFB02E] hover:bg-[#FF8A00]/10 disabled:opacity-50">
                <Download className="h-4 w-4" aria-hidden="true" /> Download library
              </button>
            </div>
            <p id="case-studio-status" role="status" aria-live="polite" className="mt-4 flex items-start gap-2 text-[13px] leading-relaxed text-[#C4C4CC]">
              {status.includes('Saved') || status.includes('Downloaded') || status.includes('Imported') || status.includes('Exported') ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" aria-hidden="true" /> : <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#FFB02E]" aria-hidden="true" />}
              {status}
            </p>
          </form>

          <aside className="space-y-5">
            <section className="rounded-2xl border border-white/10 bg-[#101012] p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[16px] font-bold">Cases on this device</h2>
                <span className="rounded-full bg-white/5 px-2.5 py-1 text-[11px] text-[#A1A1AA]">{cases.length}</span>
              </div>
              <div className="mt-4 max-h-[360px] space-y-2 overflow-y-auto fc-scroll">
                {cases.length ? cases.map((record) => (
                  <article key={record.id} className="rounded-xl border border-white/[0.08] bg-[#151518] p-3">
                    <button type="button" onClick={() => editCase(record)} className="w-full text-left">
                      <span className="block text-[13px] font-semibold leading-snug text-white hover:text-[#FFB02E]">{record.title}</span>
                      <span className="mt-1 block text-[11px] text-[#A1A1AA]">{record.citation || record.court || record.id}</span>
                    </button>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => editCase(record)} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-[#D4D4D8] hover:border-[#FF8A00]/60">Edit</button>
                      <button type="button" onClick={() => void handleDelete(record)} className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-[#F87171] hover:border-red-400/50"><Trash2 className="h-3 w-3" aria-hidden="true" /> Delete</button>
                    </div>
                  </article>
                )) : <p className="rounded-xl border border-dashed border-white/10 p-4 text-[13px] leading-relaxed text-[#A1A1AA]">No admin-created cases yet. Use the form to save the first one offline.</p>}
              </div>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#101012] p-5">
              <h2 className="text-[16px] font-bold">Take cases to another device</h2>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[#A1A1AA]">Export a case pack after saving offline, then import it in the student portal. Students can download the library for offline search.</p>
              <div className="mt-4 grid gap-2">
                <button type="button" onClick={() => void handleExport()} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-[12px] font-semibold text-[#D4D4D8] hover:border-[#FF8A00]/60 hover:text-[#FFB02E] disabled:opacity-50"><FileJson className="h-4 w-4" aria-hidden="true" /> Export case pack</button>
                <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2.5 text-[12px] font-semibold text-[#D4D4D8] hover:border-[#FF8A00]/60 hover:text-[#FFB02E]">
                  <Upload className="h-4 w-4" aria-hidden="true" /> Import case pack
                  <input type="file" accept="application/json,.json" onChange={(event) => void handleImport(event)} hidden />
                </label>
              </div>
            </section>

            <section className="rounded-2xl border border-[#FF8A00]/20 bg-[#FF8A00]/[0.06] p-5">
              <WifiOff className="h-5 w-5 text-[#FFB02E]" aria-hidden="true" />
              <h2 className="mt-3 text-[14px] font-bold">Offline means offline</h2>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[#C4C4CC]">Saving and editing work without a connection. Exporting and importing use local files, so they also work offline. A case pack is the transfer step between devices; no account or cloud sync is required.</p>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
