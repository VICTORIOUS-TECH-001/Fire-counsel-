import React from 'react';
import { Bell, CheckCheck, ArrowRight } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type { NotificationPreferences, NotificationRecord } from '../shared/types.ts';

interface NotificationsPageProps {
  notifications: NotificationRecord[];
  preferences: NotificationPreferences | null;
  onRefresh: () => Promise<void>;
  onOpenTarget: (n: NotificationRecord) => void;
}

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  preferences,
  onRefresh,
  onOpenTarget,
}) => {
  const { copy } = useWorkspaceConfig();
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  async function handleMarkRead(id: string) {
    setErrorMsg(null);
    setBusyId(id);
    try {
      await apiFetch(`/api/notifications/${id}/read`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark notification as read.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setErrorMsg(null);
    setBusyId('all');
    try {
      await apiFetch('/api/notifications/read-all', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to mark notifications as read.');
    } finally {
      setBusyId(null);
    }
  }

  async function updatePref(patch: Partial<NotificationPreferences>) {
    setErrorMsg(null);
    try {
      await apiFetch('/api/notification-preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update notification preferences.');
    }
  }

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">
            {copy.notificationsHeading}
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            {copy.notificationsSubtitle}
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            disabled={busyId === 'all'}
            onClick={() => void handleMarkAllRead()}
            className="self-start sm:self-auto inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#14151A] px-4 py-2 text-xs font-semibold text-neutral-800 dark:text-neutral-200 disabled:opacity-60"
          >
            <CheckCheck className="w-4 h-4 text-[#FF8C1A]" />
            <span>{busyId === 'all' ? 'Updating...' : `Mark all as read (${unreadCount})`}</span>
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-500">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-2.5">
          {notifications.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] p-10 text-center">
              <Bell className="w-7 h-7 text-neutral-400 mx-auto mb-2" />
              <p className="text-xs text-neutral-500">All caught up. No notifications recorded yet.</p>
            </div>
          ) : (
            notifications.map((n) => {
              const unread = !n.readAt;
              return (
                <div
                  key={n.id}
                  className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    unread
                      ? 'border-[#FF8C1A]/40 bg-[#FF8C1A]/[0.06] glass-tile'
                      : 'border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-neutral-500">
                      <span className="font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] capitalize">
                        {n.type.replace(/_/g, ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{new Date(n.createdAt).toLocaleString()}</span>
                      {unread && <span className="font-semibold text-amber-500">· Unread</span>}
                    </div>
                    <div className="text-sm font-semibold text-neutral-900 dark:text-white mt-0.5">{n.title}</div>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 mt-0.5">{n.body}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {unread && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1.5 text-[11px] font-medium text-neutral-600 dark:text-neutral-300"
                      >
                        Mark read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (unread) void handleMarkRead(n.id);
                        onOpenTarget(n);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#FF8C1A] hover:bg-[#FF8C1A] px-3 py-1.5 text-[11px] font-semibold text-[#171721]"
                    >
                      <span>Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Notification Preferences */}
        <div className="lg:col-span-4">
          {preferences && (
            <div className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-5 space-y-4">
              <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                Delivery Preferences
              </h2>
              <div className="space-y-3 text-xs">
                <label className="flex items-center justify-between gap-3">
                  <span className="text-neutral-700 dark:text-neutral-300">Email notifications enabled</span>
                  <input
                    type="checkbox"
                    checked={preferences.emailEnabled}
                    onChange={(e) => updatePref({ emailEnabled: e.target.checked })}
                    className="accent-[#FF8C1A]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-neutral-700 dark:text-neutral-300">Examination reminders</span>
                  <input
                    type="checkbox"
                    checked={preferences.examReminders}
                    onChange={(e) => updatePref({ examReminders: e.target.checked })}
                    className="accent-[#FF8C1A]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-neutral-700 dark:text-neutral-300">Results ready alerts</span>
                  <input
                    type="checkbox"
                    checked={preferences.resultsReady}
                    onChange={(e) => updatePref({ resultsReady: e.target.checked })}
                    className="accent-[#FF8C1A]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-neutral-700 dark:text-neutral-300">Group discussion replies</span>
                  <input
                    type="checkbox"
                    checked={preferences.groupDiscussions}
                    onChange={(e) => updatePref({ groupDiscussions: e.target.checked })}
                    className="accent-[#FF8C1A]"
                  />
                </label>
                <label className="flex items-center justify-between gap-3">
                  <span className="text-neutral-700 dark:text-neutral-300">Shared materials alerts</span>
                  <input
                    type="checkbox"
                    checked={preferences.sharedMaterials}
                    onChange={(e) => updatePref({ sharedMaterials: e.target.checked })}
                    className="accent-[#FF8C1A]"
                  />
                </label>

                <div className="pt-2 border-t border-neutral-200 dark:border-white/[0.06]">
                  <label className="block font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">
                    Group Chat Email Mode
                  </label>
                  <select
                    value={preferences.groupChatMode}
                    onChange={(e) => updatePref({ groupChatMode: e.target.value as any })}
                    className="w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0D0E11] px-3 py-2 text-xs text-neutral-900 dark:text-white"
                  >
                    <option value="digest">Daily Digest (Recommended)</option>
                    <option value="immediate">Immediate Email</option>
                    <option value="muted">In-App Only (Muted Email)</option>
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
