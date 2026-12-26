import React, { useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck, BookOpen, ArrowUpRight } from 'lucide-react';
import { updateStudentProfile } from '../lib/api.ts';
import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type { SystemHealthStatus, UserProfile } from '../shared/types.ts';

interface SettingsPageProps {
  user: UserProfile;
  health: SystemHealthStatus | null;
  onUserUpdated: (user: UserProfile) => void;
  onSignOut: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, health, onUserUpdated, onSignOut }) => {
  const { copy, workspace } = useWorkspaceConfig();
  const [fullName, setFullName] = useState(user.fullName);
  const [academicLevel, setAcademicLevel] = useState(user.academicLevel);
  const [bio, setBio] = useState(user.bio || '');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const baseUrl = FIRE_COUNSEL_URL || '';
  const aiConnected = Boolean(health?.providers?.firecounsel ?? health?.providers?.victorious);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const updated = await updateStudentProfile({ fullName, academicLevel: academicLevel || undefined, bio });
      onUserUpdated(updated);
      setSavedMsg('Unified Fire Counsel profile saved in Neon.');
    } catch (err) {
      setSavedMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
          {copy.settingsHeading}
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          {copy.settingsSubtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-6 space-y-4"
        >
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">Student Profile</h2>
          <div>
            <label className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
          </div>
          <div>
            <label htmlFor="academic-level" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Academic Level</label>
            <select
              id="academic-level"
              value={academicLevel}
              onChange={(e) => setAcademicLevel(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            >
              {!academicLevel && <option value="">Choose your level</option>}
              {['100 Level', '200 Level', '300 Level', '400 Level', '500 Level', '600 Level', 'Other'].map((level) => (
                <option key={level}>{level}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="student-bio" className="block text-xs font-medium text-neutral-700 dark:text-neutral-300 mb-1">Study Focus / Bio</label>
            <textarea
              id="student-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="e.g. 300 Level Nigerian Law student preparing for Constitutional & Commercial Law exams"
              className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0B0C10] px-3.5 py-2 text-sm text-neutral-900 dark:text-white"
            />
          </div>
          <p className="text-sm text-neutral-700 dark:text-neutral-300">
            Institution: <strong>{user.institution || 'not set'}</strong>. Update your matric number, faculty, department, and photo in{' '}
            <a href={`${baseUrl}/complete-profile.html`} className="inline-flex items-center gap-1 font-medium text-[#FF8C1A] dark:text-[#FF8C1A] underline">
              your Fire Counsel student profile <ArrowUpRight className="w-3.5 h-3.5" />
            </a>.
          </p>
          <div className="text-xs text-neutral-500">
            Account Email: <span className="font-mono-tabular">{user.email}</span> · Username: @{user.username}
          </div>
          {savedMsg && <div className="text-xs text-emerald-500 font-medium">{savedMsg}</div>}
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-5 py-2.5 text-xs font-semibold text-[#171721]"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <button type="button" onClick={onSignOut} className="ml-3 rounded-xl border border-neutral-300 dark:border-white/15 px-5 py-2.5 text-xs font-semibold text-neutral-800 dark:text-neutral-200">
            Sign out
          </button>
        </form>

        {/* Student Study Governance & Account Security (No backend/AI vendor internals exposed) */}
        <div className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#FF8C1A]" />
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
              Workspace Governance & Security
            </h2>
          </div>

          <div className="space-y-2.5 text-xs">
            {[
              {
                label: 'Exam Paper & Script Autosave',
                detail: 'Answers and handwritten uploads are preserved continuously with server-enforced timers.',
              },
              {
                label: 'Default Examination Rules',
                detail: `${workspace.defaultExamDurationMinutes} minutes · Pass mark ${workspace.defaultPassMark}%`,
              },
              {
                label: 'Personal Study Uploads',
                detail: workspace.allowStudentUploads
                  ? 'Enabled for private library documents and study notes'
                  : 'Managed by faculty administrators',
              },
              {
                label: 'Peer Sharing & Reading Groups',
                detail: workspace.allowDirectSharing
                  ? 'Direct peer sharing and WhatsApp-style group document sharing enabled'
                  : 'Group sharing only',
              },
            ].map((row) => (
              <div
                key={row.label}
                className="rounded-xl border border-neutral-200 dark:border-white/[0.06] bg-neutral-50 dark:bg-[#14161D] glass-tile-inner p-3 flex items-start justify-between gap-2"
              >
                <div>
                  <div className="font-semibold text-neutral-900 dark:text-white">{row.label}</div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">{row.detail}</div>
                </div>
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E12] border border-neutral-200 dark:border-white/[0.06] p-3 text-[11px] text-neutral-500 leading-relaxed flex items-start gap-2">
            <Lock className="w-4 h-4 text-[#FF8C1A] shrink-0 mt-0.5" />
            <span>
              Your private uploads, examination attempts, and reading group messages remain scoped to your authenticated session and authorised peer circles.
            </span>
          </div>

          <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E12] border border-neutral-200 dark:border-white/[0.06] p-3 text-[11px] text-neutral-500 leading-relaxed flex items-start gap-2">
            <BookOpen className="w-4 h-4 text-[#FF8C1A] shrink-0 mt-0.5" />
            <span>
              Authorities are verified strictly against indexed curriculum sources and lecturer rubrics.
            </span>
          </div>

          <div className="rounded-xl bg-neutral-50 dark:bg-[#0D0E12] border border-neutral-200 dark:border-white/[0.06] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-xs text-neutral-900 dark:text-white">Unified Fire Counsel AI &amp; Neon Memory</span>
              <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${aiConnected ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}`}>
                {aiConnected ? 'Connected' : 'Not configured'}
              </span>
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-relaxed">
              Victorious AI performs all exam creation, built-in Examination Hall transcription, rubric marking, Flashcards, Legal Author Studio, Study Coach, Reading Group Assistant, and Fire Counsel Social with shared Neon memory.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
              <a href={`${baseUrl}/examiner.html?create=1&from=student`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Create Exam in Hall ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/examiner.html?from=student`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Built-in Exam Hall ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/exam-results.html`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Results Centre ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/ai.html`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Fire Counsel Ai ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/library.html`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Law Library ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/publications`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Publications ↗</a>
              <span className="text-neutral-400">·</span>
              <a href={`${baseUrl}/social`} className="font-medium text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline">Fire Counsel Social ↗</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
