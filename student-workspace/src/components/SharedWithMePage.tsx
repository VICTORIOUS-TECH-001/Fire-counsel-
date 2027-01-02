import React from 'react';
import { Share2, Trash2, BookOpen } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type { DirectSharedMaterial } from '../shared/types.ts';

interface SharedWithMePageProps {
  incoming: DirectSharedMaterial[];
  outgoing: DirectSharedMaterial[];
  onRefresh: () => Promise<void>;
  onOpenLibrarySource: (sourceId: string) => void;
}

export const SharedWithMePage: React.FC<SharedWithMePageProps> = ({
  incoming,
  outgoing,
  onRefresh,
  onOpenLibrarySource,
}) => {
  const { copy } = useWorkspaceConfig();
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function handleRevoke(shareId: string) {
    setErrorMsg(null);
    try {
      await apiFetch(`/api/shared-materials/${shareId}`, { method: 'DELETE' });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to revoke share access.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-neutral-900 dark:text-white">{copy.sharedHeading}</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          {copy.sharedSubtitle}
        </p>
      </div>
      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-500">
          {errorMsg}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Received Materials ({incoming.length})
        </h2>
        {incoming.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 bg-white dark:bg-[#14151A] p-8 text-center">
            <Share2 className="w-7 h-7 text-neutral-400 mx-auto mb-2" />
            <p className="text-xs text-neutral-500">
              No direct shares received yet. Peers can share notes or case briefs with you from the Fire Counsel Library.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {incoming.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-[11px] font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] capitalize">
                    {item.sourceType.replace('_', ' ')} · Shared by {item.ownerName}
                  </div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-white mt-0.5">{item.title}</div>
                  {item.note && <p className="text-xs text-neutral-500 mt-1">{item.note}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenLibrarySource(item.sourceId)}
                  className="self-start inline-flex items-center gap-1.5 text-xs font-semibold text-[#FF8C1A] dark:text-[#FF8C1A] hover:underline"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Open in Library</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          Shared by You ({outgoing.length})
        </h2>
        {outgoing.length === 0 ? (
          <p className="text-xs text-neutral-500">You have not shared any private materials directly.</p>
        ) : (
          <div className="space-y-2">
            {outgoing.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-white dark:bg-[#14151A] glass-tile p-4 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-neutral-900 dark:text-white">{item.title}</div>
                  <div className="text-xs text-neutral-500">
                    Shared with {item.recipientName} · {item.revokedAt ? 'Access Revoked' : `Permission: ${item.permission}`}
                  </div>
                </div>
                {!item.revokedAt && (
                  <button
                    type="button"
                    onClick={() => handleRevoke(item.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Revoke</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
