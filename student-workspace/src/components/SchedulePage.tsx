import React, { useState } from 'react';
import { ArrowRight, Calendar, Clock, Play, Trash2 } from 'lucide-react';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import { apiFetch } from '../lib/api.ts';
import { examHallCreateUrl, examHallExamUrl } from '../lib/examHall.ts';
import type { ExamHallRecord, ExamRecord, StudyTask } from '../shared/types.ts';

interface SchedulePageProps {
  exams: ExamRecord[];
  hallExams?: ExamHallRecord[];
  tasks: StudyTask[];
  onRefreshTasks: () => Promise<void>;
  onStartExam: (examId: string) => void;
  onCreateExam: () => void;
}

export const SchedulePage: React.FC<SchedulePageProps> = ({ exams, hallExams = [], tasks, onRefreshTasks, onStartExam, onCreateExam }) => {
  const { copy } = useWorkspaceConfig();
  const [title, setTitle] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(path: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
      await onRefreshTasks();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That was not saved. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }
  const scheduled = exams
    .filter((e) => e.status === 'scheduled' || e.status === 'open' || e.status === 'in_progress')
    .sort((a, b) => (a.scheduledStart ?? a.createdAt).localeCompare(b.scheduledStart ?? b.createdAt));
  const scheduledHall = hallExams
    .filter((h) => !['marked', 'submitted', 'expired', 'cancelled'].includes(String(h.session_status || h.status || '')))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  const hasAny = scheduled.length > 0 || scheduledHall.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">{copy.scheduleHeading}</h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {copy.scheduleSubtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={examHallCreateUrl()}
            className="self-start sm:self-auto rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721]"
          >
            Create Exam in Exam Hall
          </a>
          <button
            type="button"
            onClick={onCreateExam}
            className="self-start sm:self-auto rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-4 py-2.5 text-xs font-semibold transition-colors"
          >
            Schedule from Sources
          </button>
        </div>
      </div>

      {!hasAny ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] p-12 text-center">
          <Calendar className="w-8 h-8 text-neutral-400 mx-auto mb-3" />
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-3">No upcoming examinations scheduled.</p>
          <a
            href={examHallCreateUrl()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2 text-xs font-semibold text-[#171721]"
          >
            <span>Create Examination in Exam Hall</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : (
        <div className="space-y-3">
          {scheduledHall.map((h) => {
            const st = String(h.session_status || h.status || 'ready');
            const isInProgress = st === 'in_progress' || st === 'selecting';
            return (
              <div
                key={`hall-${h.id}`}
                className="rounded-2xl border border-[#FF8C1A]/30 bg-white dark:bg-[#14151A] glass-tile p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                    Built-in Exam Hall · {h.course || 'Law'} · Victorious AI
                  </div>
                  <h3 className="text-base font-semibold text-neutral-900 dark:text-white">{h.title}</h3>
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular flex flex-wrap items-center gap-2.5">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      Open window
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      {h.duration_minutes || 60} mins
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{st.replaceAll('_', ' ')}</span>
                  </div>
                </div>
                <a
                  href={examHallExamUrl(h.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721] whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isInProgress ? 'Resume in Exam Hall' : 'Open in Exam Hall'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </a>
              </div>
            );
          })}
          {scheduled.map((ex) => (
            <div
              key={ex.id}
              className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A]">
                  {ex.subjectName} · Built-in Exam Hall · Victorious AI
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-white">{ex.title}</h3>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono-tabular flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    {ex.scheduledStart ? new Date(ex.scheduledStart).toLocaleString() : 'Open window'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {ex.durationMinutes} mins
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{ex.status.replace('_', ' ')}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onStartExam(ex.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] px-4 py-2.5 text-xs font-semibold text-[#171721] whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{ex.status === 'in_progress' ? 'Resume in Exam Hall' : 'Open in Exam Hall'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <section className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
        <h2 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">Study plan</h2>
        <form
          className="flex flex-col sm:flex-row gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save('/api/study/tasks', 'POST', { title, dueOn: dueOn || null })) {
              setTitle('');
              setDueOn('');
            }
          }}
        >
          <input aria-label="Task" required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Read chapter 4 on consideration" className="flex-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white" />
          <input aria-label="Due date" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3.5 py-2.5 text-sm text-neutral-900 dark:text-white dark:[color-scheme:dark]" />
          <button type="submit" disabled={busy} className="rounded-xl bg-[#FF8C1A] hover:bg-[#FF8C1A] disabled:opacity-60 px-4 py-2.5 text-sm font-semibold text-[#171721]">Add</button>
        </form>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {tasks.length === 0 ? (
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Nothing planned yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-white/[0.08]">
            {tasks.map((t) => (
              <li key={t.id} className="flex items-center gap-3 py-2.5 text-sm text-neutral-900 dark:text-white">
                <label className="flex flex-1 min-w-0 items-center gap-3">
                  <input type="checkbox" checked={t.done} disabled={busy} onChange={(e) => save(`/api/study/tasks/${t.id}`, 'PATCH', { done: e.target.checked })} className="h-5 w-5 shrink-0 accent-[#FF8C1A]" />
                  <span className={`min-w-0 break-words ${t.done ? 'line-through opacity-60' : ''}`}>{t.title}</span>
                </label>
                {t.dueOn && <span className="text-xs text-neutral-600 dark:text-neutral-400 whitespace-nowrap">{new Date(`${t.dueOn}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>}
                <button type="button" aria-label={`Delete ${t.title}`} disabled={busy} onClick={() => save(`/api/study/tasks/${t.id}`, 'DELETE')} className="p-2 text-neutral-500 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
