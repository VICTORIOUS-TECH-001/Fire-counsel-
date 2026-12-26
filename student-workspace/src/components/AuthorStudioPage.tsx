import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  Feather,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';

interface AuthorDraft {
  id: string;
  docType: string;
  authorStyle: string;
  title: string;
  courseName: string;
  topic: string;
  citations: string[];
  content: string;
  aiAssisted: boolean;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_TYPES = [
  { id: 'case_brief', label: 'Case Brief' },
  { id: 'legal_essay', label: 'IRAC Legal Essay' },
  { id: 'case_commentary', label: 'Case Commentary' },
  { id: 'statute_summary', label: 'Statute Breakdown' },
  { id: 'moot_argument', label: 'Moot Court Argument' },
  { id: 'study_guide', label: 'Course Revision Guide' },
  { id: 'social_article', label: 'Law Journal / Social Article' },
];

const DEFAULT_STYLES = [
  'Nigerian Law Academic',
  'Senior Advocate Style',
  'Strict IRAC Examiner',
  'Concise Revision Note-Taker',
  'Clinical Legal Practitioner',
  'Legal Journalist',
  'Study Circle Tutor',
  'Plain-English Legal Explainer',
];

export const AuthorStudioPage: React.FC = () => {
  const [drafts, setDrafts] = useState<AuthorDraft[]>([]);
  const [docType, setDocType] = useState('case_brief');
  const [authorStyle, setAuthorStyle] = useState('Nigerian Law Academic');
  const [title, setTitle] = useState('');
  const [courseName, setCourseName] = useState('Constitutional Law');
  const [topic, setTopic] = useState('');
  const [instructions, setInstructions] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeDraft, setActiveDraft] = useState<AuthorDraft | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [copied, setCopied] = useState(false);

  async function loadDrafts() {
    try {
      const res = await apiFetch<{ drafts: AuthorDraft[] }>('/api/v1/workspace/authors/drafts');
      setDrafts(res.drafts || []);
    } catch {
      // keep quiet if empty
    }
  }

  useEffect(() => {
    void loadDrafts();
  }, []);

  function selectDraft(draft: AuthorDraft) {
    setActiveDraft(draft);
    setEditTitle(draft.title);
    setEditContent(draft.content);
    setCopied(false);
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!topic.trim() && !title.trim() && !instructions.trim() && !sourceText.trim()) {
      setError('Enter a legal topic, case name, statute, or instructions for the AI Legal Author Studio.');
      return;
    }
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ draft: AuthorDraft; summary: string; provider: string }>('/api/v1/workspace/authors/generate', {
        method: 'POST',
        body: JSON.stringify({
          docType,
          authorStyle,
          title: title.trim(),
          courseName: courseName.trim(),
          topic: topic.trim(),
          instructions: instructions.trim(),
          sourceText: sourceText.trim(),
          existingDraft: activeDraft ? editContent : '',
        }),
      });
      setNotice(`Draft authored in ${authorStyle} style via Fire Counsel Ai (${res.provider}) and saved to Neon.`);
      await loadDrafts();
      selectDraft(res.draft);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not author legal draft right now.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveEdit() {
    if (!activeDraft) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await apiFetch<AuthorDraft>(`/api/v1/workspace/authors/drafts/${activeDraft.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editTitle, content: editContent }),
      });
      setActiveDraft(updated);
      setDrafts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
      setNotice('Draft edits saved in Neon.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft changes.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteDraft(id: string) {
    try {
      await apiFetch(`/api/v1/workspace/authors/drafts/${id}`, { method: 'DELETE' });
      setDrafts((prev) => prev.filter((d) => d.id !== id));
      if (activeDraft?.id === id) setActiveDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete draft.');
    }
  }

  function handleCopy() {
    if (!editContent) return;
    void navigator.clipboard?.writeText(editContent).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#FF8C1A] dark:text-[#FF8C1A]">
          <Feather className="w-4 h-4" />
          Multiple Legal Authors · Victorious AI · Neon Drafts
        </div>
        <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white mt-1">
          AI Legal Author Studio
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-0.5">
          Choose from 8 legal author personas and 7 Nigerian legal document formats — powered by Fire Counsel&apos;s single Victorious AI key and stored in your Neon profile.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Authoring Controls */}
        <form
          onSubmit={handleGenerate}
          className="xl:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 space-y-4 self-start"
        >
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#FF8C1A]" />
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              Choose Author Persona & Document Type
            </h2>
          </div>

          <div>
            <span className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">Document Type</span>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDocType(t.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    docType === t.id
                      ? 'bg-[#FF8C1A] text-[#171721]'
                      : 'border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] text-neutral-700 dark:text-neutral-300 hover:border-[#FF8C1A]/50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="fc-author-style" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Legal Author Style (8 Personas)
            </label>
            <select
              id="fc-author-style"
              value={authorStyle}
              onChange={(e) => setAuthorStyle(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            >
              {DEFAULT_STYLES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="fc-author-course" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Course
              </label>
              <input
                id="fc-author-course"
                type="text"
                value={courseName}
                onChange={(e) => setCourseName(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="fc-author-title" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                Working Title (optional)
              </label>
              <input
                id="fc-author-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Oil Pipelines Act — Locus Standi"
                className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fc-author-topic" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Case, Statute, or Legal Question *
            </label>
            <input
              id="fc-author-topic"
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="e.g. Lakanmi v. Attorney General of the Western State (1971)"
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="fc-author-instructions" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Specific Instructions (optional)
            </label>
            <textarea
              id="fc-author-instructions"
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="e.g. Compare constitutional review under 1963 and 1999 Constitutions and add exam gold points."
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="fc-author-source" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
              Optional Source Material / Notes
            </label>
            <textarea
              id="fc-author-source"
              rows={3}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Paste a judgment excerpt, statutory provision, or lecture note..."
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={generating}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-5 py-3 text-xs font-bold text-[#171721] transition-colors"
          >
            <Sparkles className="w-4 h-4" />
            <span>{generating ? `Drafting as ${authorStyle}...` : 'Author with Victorious AI'}</span>
          </button>

          {/* Saved Drafts List */}
          <div className="pt-4 border-t border-neutral-200 dark:border-white/[0.06] space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Saved Drafts in Neon ({drafts.length})
            </h3>
            {drafts.length === 0 ? (
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Your authored legal drafts will appear here automatically.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {drafts.map((d) => (
                  <div
                    key={d.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors ${
                      activeDraft?.id === d.id
                        ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                        : 'border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#0B0C10]'
                    }`}
                  >
                    <button type="button" onClick={() => selectDraft(d)} className="min-w-0 flex-1 text-left">
                      <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate">{d.title}</div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                        {d.authorStyle} · {d.courseName || d.docType}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteDraft(d.id)}
                      aria-label={`Delete ${d.title}`}
                      className="text-neutral-400 hover:text-red-500 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Draft Editor */}
        <section className="xl:col-span-7 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] p-5 sm:p-6 flex flex-col min-h-[520px]">
          {activeDraft ? (
            <div className="flex-1 flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                  <FileEdit className="w-4 h-4" />
                  <span>{activeDraft.authorStyle}</span>
                  <span>·</span>
                  <span className="uppercase">{activeDraft.docType.replace(/_/g, ' ')}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveEdit()}
                    className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-4 py-1.5 text-xs font-bold text-[#171721]"
                  >
                    {saving ? 'Saving...' : 'Save Edits'}
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                aria-label="Draft title"
                className="w-full font-display text-xl font-semibold rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-4 py-2.5 text-neutral-900 dark:text-white"
              />

              {activeDraft.citations.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {activeDraft.citations.map((cite, idx) => (
                    <span
                      key={`${cite}-${idx}`}
                      className="rounded-full border border-[#FF8C1A]/30 bg-[#FF8C1A]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#FF8C1A] dark:text-[#FF8C1A]"
                    >
                      {cite}
                    </span>
                  ))}
                </div>
              )}

              <textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                aria-label="Legal draft content"
                className="flex-1 min-h-[360px] w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] p-4 text-sm leading-relaxed font-mono text-neutral-900 dark:text-neutral-100"
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#FF8C1A]/15 text-[#FF8C1A] flex items-center justify-center">
                <Feather className="w-6 h-6" />
              </div>
              <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Your AI Legal Writing Desk is Ready
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-md">
                Pick a legal document format and author persona on the left, enter any Nigerian case, statute, or essay prompt, and Fire Counsel Ai will author a structured, citation-checked draft you can edit and save in Neon.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
