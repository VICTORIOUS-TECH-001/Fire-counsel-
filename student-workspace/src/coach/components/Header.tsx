import type { CoachUser as User } from '../types';
import {
  ArrowLeft,
  BookOpen,
  Compass,
  Home,
  MessageSquareText,
  Moon,
  Plus,
  Search,
  ShieldCheck,
  Sun,
  UserCircle2,
  Users,
  Video,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';

export type AppSection = 'feed' | 'spaces' | 'library' | 'tutors' | 'sessions' | 'profile' | 'admin';

interface HeaderProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  user: User | null;
  isAdmin: boolean;
  onExitCoach: () => void;
  onOpenComposer: (mode: 'question' | 'post') => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeSessionCount: number;
}

const BASE_TABS: { id: AppSection; label: string; icon: typeof Home }[] = [
  { id: 'feed', label: 'Feed', icon: Home },
  { id: 'spaces', label: 'Spaces', icon: Compass },
  { id: 'library', label: 'Library', icon: BookOpen },
  { id: 'tutors', label: 'Tutors', icon: Users },
  { id: 'sessions', label: 'Calls', icon: Video },
  { id: 'profile', label: 'Profile', icon: UserCircle2 },
];

export function Header({
  activeSection,
  onNavigate,
  isDark,
  onToggleTheme,
  user,
  isAdmin,
  onExitCoach,
  onOpenComposer,
  searchQuery,
  onSearchChange,
  activeSessionCount,
}: HeaderProps) {
  const tabItems = isAdmin
    ? [...BASE_TABS, { id: 'admin' as AppSection, label: 'Admin', icon: ShieldCheck }]
    : BASE_TABS;
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--fc-border)] bg-[var(--fc-header)]/95 backdrop-blur-md">
      {/* Row 1: Quora-inspired top bar */}
      <div className="max-w-7xl mx-auto h-14 px-3.5 sm:px-6 flex items-center justify-between gap-3">
        {/* Left: Brand mark */}
        <button
          type="button"
          onClick={() => onNavigate('feed')}
          className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--fc-accent)] rounded-lg"
        >
          <BrandLogo size={28} />
          <span className="fc-display font-bold text-[19px] tracking-tight text-[var(--fc-text)] whitespace-nowrap">
            Fire Counsel
          </span>
        </button>

        {/* Center: Search bar (Desktop) */}
        <div className="hidden md:flex items-center flex-1 max-w-md relative">
          <Search className="w-4 h-4 text-[var(--fc-text-muted)] absolute left-3.5 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              if (activeSection !== 'feed') onNavigate('feed');
            }}
            placeholder="Search Fire Counsel questions, spaces, tutors..."
            className="fc-input w-full h-9 pl-10 pr-4 text-sm rounded-full"
          />
        </div>

        {/* Right: + Add + theme + avatar */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenComposer('question')}
            className="fc-btn-primary h-9 px-3.5 rounded-full text-xs sm:text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
            Add
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-9 h-9 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface)] flex items-center justify-center text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] transition-colors shrink-0"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              aria-label="Open profile"
              className="w-9 h-9 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface)] overflow-hidden flex items-center justify-center hover:border-[var(--fc-accent-border)] transition-colors shrink-0"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-xs font-bold text-[var(--fc-accent)]">
                  {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                </span>
              )}
            </button>
          ) : (
            <span
              aria-label="Browsing as guest"
              className="w-9 h-9 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface)] flex items-center justify-center text-xs font-bold text-[var(--fc-text-muted)] shrink-0"
            >
              ?
            </span>
          )}

          <button
            type="button"
            onClick={onExitCoach}
            title="Back to Student Workspace"
            className="hidden sm:inline-flex h-9 px-3 items-center gap-1.5 rounded-full border border-[var(--fc-border)] bg-[var(--fc-surface)] text-xs font-semibold text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:border-[var(--fc-accent-border)] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Workspace
          </button>
        </div>
      </div>

      {/* Row 2: Iconic Quora icon navigation strip */}
      <nav aria-label="Primary sections" className="border-t border-[var(--fc-border)]">
        <div
          className={`max-w-7xl mx-auto grid ${
            isAdmin ? 'grid-cols-7' : 'grid-cols-6'
          } sm:flex sm:items-center sm:justify-center sm:gap-1 px-1 sm:px-6 h-12`}
        >
          {tabItems.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative h-full sm:px-6 inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[var(--fc-accent)]'
                    : 'text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)]'
                }`}
                aria-label={item.label}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.3 : 1.75} />
                <span className="hidden sm:inline">{item.label}</span>
                {item.id === 'sessions' && activeSessionCount > 0 && (
                  <span className="fc-mono text-[10px] font-bold text-[var(--fc-accent)]">
                    {activeSessionCount}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 sm:left-4 sm:right-4 h-[2.5px] bg-[var(--fc-accent)] rounded-t-full" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => onOpenComposer('post')}
            className="hidden sm:inline-flex h-8 ml-4 px-3.5 rounded-full border border-[var(--fc-border)] text-xs font-medium text-[var(--fc-text-secondary)] hover:text-[var(--fc-text)] hover:border-[var(--fc-accent-border)] items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            Share photo
          </button>
        </div>
      </nav>
    </header>
  );
}
