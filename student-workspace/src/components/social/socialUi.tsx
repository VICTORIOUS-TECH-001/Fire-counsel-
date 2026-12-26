import React from 'react';
import { BadgeCheck, Sparkles } from 'lucide-react';
import { initials } from '../../shared/socialLogic.ts';
import type { SocialProfile } from '../../shared/socialTypes.ts';

export function Avatar({ profile, size = 40, onClick }: { profile?: SocialProfile; size?: number; onClick?: () => void }) {
  const name = profile?.displayName ?? 'Student';
  const hue = profile?.hue ?? 24;
  const style = { width: size, height: size, fontSize: Math.max(10, size * 0.34) };
  const inner = profile?.avatarUrl ? (
    <img src={profile.avatarUrl} alt={name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
  ) : (
    <span
      className="w-full h-full flex items-center justify-center font-bold text-white"
      style={{ background: `linear-gradient(135deg, hsl(${hue} 72% 46%), hsl(${(hue + 40) % 360} 78% 32%))` }}
    >
      {initials(name)}
    </span>
  );
  const ring = profile?.isOnline ? 'ring-2 ring-emerald-400 ring-offset-2 ring-offset-white dark:ring-offset-[#0B0B0D]' : '';
  if (!onClick) return <span className={`inline-flex shrink-0 overflow-hidden rounded-full ${ring}`} style={style}>{inner}</span>;
  return (
    <button type="button" onClick={onClick} aria-label={`Open ${name}'s profile`} className={`inline-flex shrink-0 overflow-hidden rounded-full transition hover:opacity-85 focus:outline-none focus:ring-2 focus:ring-[#FF8C1A] ${ring}`} style={style}>
      {inner}
    </button>
  );
}

export function VerifiedBadge() {
  return <BadgeCheck className="w-4 h-4 text-[#FF8C1A] shrink-0" aria-label="Verified" />;
}

export function PseudoBadge() {
  return (
    <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide" title="Demo profile seeded for this community — an admin can delete it in Social Admin">
      Demo
    </span>
  );
}

export function AiChip() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 border border-violet-500/40 text-violet-600 dark:text-violet-300 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide" title="The author used Fire Counsel AI writing help">
      <Sparkles className="w-3 h-3" /> AI-assisted
    </span>
  );
}

/** Safe rich text: React escapes everything; we only highlight #tags, @mentions and **bold**. */
export function RichText({ text, onTag, className }: { text: string; onTag?: (tag: string) => void; className?: string }) {
  const parts: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+\*\*)|(#[A-Za-z][\w-]*)|(@[\w.]{2,})/g;
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(tokenRe)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push(text.slice(last, idx));
    const tok = m[0];
    if (tok.startsWith('**')) {
      parts.push(<strong key={key++} className="font-semibold text-neutral-900 dark:text-white">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('#') && onTag) {
      parts.push(
        <button key={key++} type="button" onClick={() => onTag(tok.slice(1))} className="font-semibold text-[#FF8C1A] hover:underline">
          {tok}
        </button>,
      );
    } else if (tok.startsWith('@')) {
      parts.push(<span key={key++} className="font-semibold text-neutral-800 dark:text-neutral-100">{tok}</span>);
    } else {
      parts.push(tok);
    }
    last = idx + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <span className={className}>{parts}</span>;
}

export function EmptyState({ icon, title, body, action }: { icon: React.ReactNode; title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-neutral-300 dark:border-white/10 bg-white dark:bg-[#101116] px-6 py-10 text-center">
      <div className="flex justify-center text-[#FF8C1A] mb-3">{icon}</div>
      <h3 className="font-display text-lg font-semibold text-neutral-900 dark:text-white">{title}</h3>
      <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 max-w-md mx-auto">{body}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-3">
      <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-white">{children}</h2>
      {right}
    </div>
  );
}

export const inputCls =
  'w-full rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-white/[0.04] px-3 py-2 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#FF8C1A]';
export const labelCls = 'block text-[11px] font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400 mb-1';
