import React, { useMemo, useState } from 'react';
import {
  Search,
  BookOpen,
  Scale,
  FileText,
  Upload,
  Share2,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type {
  KnowledgeSource,
  ReadingGroup,
  SourceType,
  SubjectRecord,
  UserProfile,
} from '../shared/types.ts';

interface LibraryPageProps {
  subjects: SubjectRecord[];
  sources: KnowledgeSource[];
  groups: ReadingGroup[];
  students: UserProfile[];
  initialSearch: string;
  onRefreshSources: () => Promise<void>;
  onCreateExamFromSource: (source: KnowledgeSource) => void;
}

const SOURCE_TABS: Array<{ id: 'all' | SourceType; label: string }> = [
  { id: 'all', label: 'All Materials' },
  { id: 'topic', label: 'Topics' },
  { id: 'case', label: 'Cases' },
  { id: 'statute_section', label: 'Legislation' },
  { id: 'document', label: 'Documents' },
];

export const LibraryPage: React.FC<LibraryPageProps> = ({
  subjects,
  sources,
  groups,
  students,
  initialSearch,
  onRefreshSources,
  onCreateExamFromSource,
}) => {
  const { copy, workspace } = useWorkspaceConfig();
  const [selectedSubject, setSelectedSubject] = useState<string>('all');
  const [selectedType, setSelectedType] = useState<'all' | SourceType>('all');
  const [query, setQuery] = useState(initialSearch);
  const [activeSource, setActiveSource] = useState<KnowledgeSource | null>(sources[0] ?? null);

  // Upload personal material modal
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upTitle, setUpTitle] = useState('');
  const [upSubject, setUpSubject] = useState(subjects[0]?.id ?? 'contract-law');
  const [upType, setUpType] = useState<SourceType>('document');
  const [upCitation, setUpCitation] = useState('');
  const [upContent, setUpContent] = useState('');
  const [upBusy, setUpBusy] = useState(false);
  const [upError, setUpError] = useState<string | null>(null);

  // Share modal
  const [shareSource, setShareSource] = useState<KnowledgeSource | null>(null);
  const [shareTargetType, setShareTargetType] = useState<'student' | 'group'>('group');
  const [shareStudentId, setShareStudentId] = useState(students[0]?.id ?? '');
  const [shareGroupId, setShareGroupId] = useState(groups[0]?.id ?? '');
  const [shareNote, setShareNote] = useState('');
  const [shareStatus, setShareStatus] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sources.filter((s) => {
      if (selectedSubject !== 'all' && s.subjectId !== selectedSubject) return false;
      if (selectedType !== 'all' && s.sourceType !== selectedType) return false;
      if (q) {
        const hay = `${s.title} ${s.citation ?? ''} ${s.contentSummary} ${s.contentFull} ${s.keywords.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sources, selectedSubject, selectedType, query]);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!upTitle) setUpTitle(file.name.replace(/\.[^.]+$/, ''));
    const text = await file.text().catch(() => '');
    if (text && text.trim().length > 20) {
      setUpContent(text.slice(0, 50000));
    } else {
      setUpError('For binary PDFs or Word documents, paste the extracted study text below so it can be indexed accurately.');
    }
  }

  async function handleUploadSubmit(e: React.FormEvent) {
    e.preventDefault();
    setUpError(null);
    setUpBusy(true);
    try {
      const res = await apiFetch<{ source: KnowledgeSource }>('/api/student-workspace/sources', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: upSubject,
          sourceType: upType,
          title: upTitle,
          citation: upCitation || undefined,
          contentFull: upContent,
        }),
      });
      await onRefreshSources();
      setActiveSource(res.source);
      setUploadOpen(false);
      setUpTitle('');
      setUpCitation('');
      setUpContent('');
    } catch (err) {
      setUpError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUpBusy(false);
    }
  }

  async function handleShareSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!shareSource) return;
    setShareStatus(null);
    try {
      if (shareTargetType === 'group') {
        await apiFetch(`/api/reading-groups/${shareGroupId}/materials`, {
          method: 'POST',
          body: JSON.stringify({ sourceId: shareSource.id, description: shareNote }),
        });
        setShareStatus('Shared with reading group successfully.');
      } else {
        await apiFetch('/api/shared-materials', {
          method: 'POST',
          body: JSON.stringify({
            sourceId: shareSource.id,
            recipientUserId: shareStudentId,
            permission: 'examine',
            note: shareNote,
          }),
        });
        setShareStatus('Shared directly with student.');
      }
      setShareNote('');
    } catch (err) {
      setShareStatus(err instanceof Error ? err.message : 'Unable to share');
    }
  }

  const subjectMap = new Map(subjects.map((s) => [s.id, s.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
            {copy.libraryHeading}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {copy.librarySubtitle}
          </p>
        </div>
        {workspace.allowStudentUploads && (
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="self-start sm:self-auto inline-flex items-center gap-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721] whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Study Material</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search cases, citations, statutes, legal principles..."
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] pl-10 pr-4 py-2 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#FF8C1A]"
            />
          </div>
          <select
            value={selectedSubject}
            onChange={(e) => setSelectedSubject(e.target.value)}
            className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white focus:outline-none focus:border-[#FF8C1A]"
          >
            <option value="all">All Subjects</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {SOURCE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedType(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                selectedType === tab.id
                  ? 'bg-[#FF8C1A] text-[#171721]'
                  : 'bg-neutral-100 dark:bg-white/[0.05] text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Split Master-Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 p-8 text-center">
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                No knowledge records matched your filter. Try clearing search or uploading your own notes.
              </p>
            </div>
          ) : (
            filtered.map((item) => {
              const selected = activeSource?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveSource(item)}
                  className={`w-full text-left rounded-xl border p-4 transition-colors ${
                    selected
                      ? 'border-[#FF8C1A] bg-[#FF8C1A]/10'
                      : 'border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile-inner hover:border-[#FF8C1A]/40'
                  }`}
                >
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 flex flex-wrap items-center gap-1.5 mb-1">
                    <span className="capitalize font-medium text-[#FF8C1A] dark:text-[#FF8C1A]">
                      {item.sourceType.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{subjectMap.get(item.subjectId) ?? item.subjectId}</span>
                    {item.visibility === 'private' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Private Upload</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-white leading-snug">
                    {item.title}
                  </div>
                  {item.citation && (
                    <div className="font-mono-tabular text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                      {item.citation}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {activeSource ? (
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-neutral-200 dark:border-white/[0.08] pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 mb-1.5">
                    <span className="capitalize font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                      {activeSource.sourceType.replace('_', ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{subjectMap.get(activeSource.subjectId)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeSource.jurisdiction}</span>
                  </div>
                  <h2 className="font-display text-xl font-semibold text-neutral-900 dark:text-white">
                    {activeSource.title}
                  </h2>
                  {activeSource.citation && (
                    <div className="font-mono-tabular text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                      {activeSource.citation} {activeSource.court ? `· ${activeSource.court}` : ''} {activeSource.year ? `(${activeSource.year})` : ''}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => { setShareSource(activeSource); setShareStatus(null); }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 hover:border-[#FF8C1A]/50 px-3 py-2 text-xs font-medium text-neutral-800 dark:text-neutral-200"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateExamFromSource(activeSource)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3.5 py-2 text-xs font-semibold text-[#171721] whitespace-nowrap"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Examine Source</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                  {activeSource.coverageCompleteness === 'full' ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                  )}
                  Coverage: {activeSource.coverageCompleteness === 'full' ? 'Full indexed record' : 'Partial / Excerpt record'}
                </span>
                <span className="text-neutral-500 dark:text-neutral-400">
                  Verification: {activeSource.verificationStatus.replace('_', ' ')}
                </span>
              </div>

              <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E11] border border-neutral-200 dark:border-white/[0.06] p-4">
                <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 mb-1.5">
                  Executive Summary
                </div>
                <p className="text-sm text-neutral-800 dark:text-neutral-200 leading-relaxed">
                  {activeSource.contentSummary}
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                  Indexed Source Text
                </div>
                <div className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed whitespace-pre-line">
                  {activeSource.contentFull}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 p-12 text-center">
              <BookOpen className="w-8 h-8 text-neutral-400 mx-auto mb-3" />
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                Select any topic, case, statute section, or uploaded document to inspect its verified text.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Upload Personal Material Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#14151A] border border-neutral-200 dark:border-white/10 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                  Upload Private Study Material
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Kept private to your account unless you explicitly share it.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {upError && (
              <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-600 dark:text-amber-300">
                {upError}
              </div>
            )}

            <form onSubmit={handleUploadSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Import Text File (optional)
                </label>
                <input
                  type="file"
                  accept=".txt,.md,.csv,.json"
                  onChange={handleFileSelect}
                  className="block w-full text-xs text-neutral-500 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[#FF8C1A]/15 file:text-[#FF8C1A] dark:file:text-[#FF8C1A] file:font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={upTitle}
                  onChange={(e) => setUpTitle(e.target.value)}
                  placeholder="e.g., Dr. Adeyemi Contract Law Seminar Notes"
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Subject</label>
                  <select
                    value={upSubject}
                    onChange={(e) => setUpSubject(e.target.value)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3 py-2 text-sm text-neutral-900 dark:text-white"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Type</label>
                  <select
                    value={upType}
                    onChange={(e) => setUpType(e.target.value as SourceType)}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3 py-2 text-sm text-neutral-900 dark:text-white"
                  >
                    <option value="document">Lecturer Note / Document</option>
                    <option value="case">Case Brief</option>
                    <option value="statute_section">Statute Extract</option>
                    <option value="chapter">Textbook Chapter</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Citation / Course Reference
                </label>
                <input
                  type="text"
                  value={upCitation}
                  onChange={(e) => setUpCitation(e.target.value)}
                  placeholder="Optional citation or lecture week"
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">
                  Content / Study Notes
                </label>
                <textarea
                  required
                  rows={6}
                  value={upContent}
                  onChange={(e) => setUpContent(e.target.value)}
                  placeholder="Paste your lecture notes, case digest, or statutory excerpt..."
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUploadOpen(false)}
                  className="px-4 py-2 rounded-xl border border-neutral-200 dark:border-white/10 text-xs font-medium text-neutral-700 dark:text-neutral-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={upBusy}
                  className="px-4 py-2 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] text-xs font-semibold text-[#171721]"
                >
                  {upBusy ? 'Indexing...' : 'Save Private Material'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Share Material Modal */}
      {shareSource && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14151A] border border-neutral-200 dark:border-white/10 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">
                Share Material
              </h3>
              <button type="button" onClick={() => setShareSource(null)} className="p-2 text-neutral-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
              Sharing: <span className="font-semibold text-neutral-900 dark:text-white">{shareSource.title}</span>
            </p>
            <form onSubmit={handleShareSubmit} className="space-y-3.5">
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-neutral-100 dark:bg-white/5">
                <button
                  type="button"
                  onClick={() => setShareTargetType('group')}
                  className={`py-2 rounded-lg text-xs font-medium ${shareTargetType === 'group' ? 'bg-white dark:bg-[#1E2026] text-neutral-900 dark:text-white shadow-sm' : 'text-neutral-500'}`}
                >
                  Reading Group
                </button>
                {workspace.allowDirectSharing && (
                  <button
                    type="button"
                    onClick={() => setShareTargetType('student')}
                    className={`py-2 rounded-lg text-xs font-medium ${shareTargetType === 'student' ? 'bg-white dark:bg-[#1E2026] text-neutral-900 dark:text-white shadow-sm' : 'text-neutral-500'}`}
                  >
                    Direct to Student
                  </button>
                )}
              </div>

              {shareTargetType === 'group' ? (
                <select
                  value={shareGroupId}
                  onChange={(e) => setShareGroupId(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3 py-2 text-sm text-neutral-900 dark:text-white"
                >
                  {groups.filter((g) => g.myRole).map((g) => (
                    <option key={g.id} value={g.id}>{g.name}</option>
                  ))}
                </select>
              ) : (
                <select
                  value={shareStudentId}
                  onChange={(e) => setShareStudentId(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3 py-2 text-sm text-neutral-900 dark:text-white"
                >
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>{st.fullName} (@{st.username})</option>
                  ))}
                </select>
              )}

              <input
                type="text"
                value={shareNote}
                onChange={(e) => setShareNote(e.target.value)}
                placeholder="Add a brief study note (optional)"
                className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
              />

              {shareStatus && (
                <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">{shareStatus}</div>
              )}

              <button
                type="submit"
                className="w-full rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] py-2.5 text-xs font-semibold text-[#171721]"
              >
                Confirm Share
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
