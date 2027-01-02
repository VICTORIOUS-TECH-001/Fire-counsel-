import React, { useState } from 'react';
import {
  Home,
  BookOpen,
  Scale,
  Calendar,
  BarChart3,
  Users,
  Share2,
  Bell,
  Settings,
  Search,
  Moon,
  Sun,
  Menu,
  X,
  ChevronRight,
  ChevronDown,
  User,
  Brain,
  Flame,
  Layers,
  Feather,
  Sparkles,
  ArrowUpRight,
  FilePlus2,
} from 'lucide-react';
import { FireCounselLogo } from './FireCounselLogo.tsx';
import { FIRE_COUNSEL_URL } from '../lib/fireCounselSite.ts';
import { useWorkspaceConfig } from '../lib/workspaceConfig.tsx';
import type { UserProfile, WorkspaceTab } from '../shared/types.ts';

interface WorkspaceShellProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  user: UserProfile;
  unreadCount: number;
  darkMode: boolean;
  onToggleDark: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSearchSubmit: () => void;
  onSignOut: () => void;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeTab,
  onSelectTab,
  user,
  unreadCount,
  darkMode,
  onToggleDark,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onSignOut,
  children,
}) => {
  const { copy } = useWorkspaceConfig();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const baseUrl = FIRE_COUNSEL_URL || '';

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Dashboard', icon: Home },
    { id: 'flashcards', label: 'AI Flashcards', icon: Layers },
    { id: 'authors', label: 'Author Studio', icon: Feather },
    { id: 'coach', label: 'Study Coach & Tutors', icon: Brain },
    { id: 'exams', label: copy.navExams, icon: Scale },
    { id: 'results', label: copy.navResults, icon: BarChart3 },
    { id: 'library', label: copy.navLibrary, icon: BookOpen },
    { id: 'schedule', label: copy.navSchedule, icon: Calendar },
    { id: 'groups', label: copy.navGroups, icon: Users },
    { id: 'shared', label: copy.navShared, icon: Share2 },
    { id: 'notifications', label: copy.navNotifications, icon: Bell },
    { id: 'settings', label: 'Profile & Settings', icon: Settings },
  ];

  const handleNav = (tab: WorkspaceTab) => {
    onSelectTab(tab);
    setDrawerOpen(false);
  };

  return (
    <div className="min-h-screen flex bg-[#F6F5F2] dark:bg-[#040406] glass-tile-canvas text-[#141416] dark:text-[#F4F3F0] transition-colors max-lg:bg-[#0B0D17] max-lg:text-[#F4F3F0]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-neutral-200 dark:border-white/[0.08] bg-[#FFFFFF] dark:bg-[#08090C]/90 dark:backdrop-blur-xl sticky top-0 h-screen">
        <div className="px-5 py-5 flex items-center gap-3 border-b border-neutral-200 dark:border-white/[0.06]">
          <FireCounselLogo className="w-10 h-10 shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-lg font-semibold tracking-tight text-neutral-900 dark:text-white leading-tight whitespace-nowrap truncate">
              {copy.brandName}
            </div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
              {copy.brandTagline}
            </div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Student Workspace Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-gradient-to-r from-[#FF8C1A]/25 to-[#FF8C1A]/5 text-[#FF8C1A] dark:text-[#FF8C1A] border border-[#FF8C1A]/30'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#FF8C1A]' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="font-mono-tabular text-[11px] font-semibold px-1.5 py-0.5 rounded-md bg-[#FF8C1A] text-[#171721]">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 space-y-2.5 border-t border-neutral-200 dark:border-white/[0.06]">
          <a
            href={`${baseUrl}/examiner?from=student`}
            className="w-full flex items-center gap-2.5 rounded-xl bg-gradient-to-r from-[#FF8C1A] to-[#FF8C1A] hover:from-[#FF8C1A] hover:to-[#FF8C1A] text-[#171721] px-3.5 py-2.5 text-left text-xs font-bold transition-colors shadow-[0_4px_16px_rgba(255,140,26,0.3)]"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span className="flex-1 truncate">Create Exam with AI</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </a>

          <a
            href={`${baseUrl}/examiner?from=student`}
            className="w-full flex items-center gap-2.5 rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 hover:bg-[#FF8C1A] text-[#FF8C1A] dark:text-[#FF8C1A] hover:text-[#171721] px-3.5 py-2.5 text-left text-xs font-bold transition-colors"
          >
            <Scale className="w-4 h-4 shrink-0" />
            <span className="flex-1 truncate">Open Exam Hall</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </a>

          <a
            href={`${baseUrl}/ai`}
            className="w-full flex items-center gap-2.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-white/[0.03] hover:border-[#FF8C1A]/50 text-neutral-800 dark:text-neutral-200 px-3.5 py-2.5 text-left text-xs font-bold transition-colors"
          >
            <Sparkles className="w-4 h-4 shrink-0 text-[#FF8C1A]" />
            <span className="flex-1 truncate">Open Fire Counsel Ai</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </a>

          <button
            type="button"
            onClick={() => handleNav('coach')}
            className="w-full flex items-center gap-3 rounded-xl bg-gradient-to-r from-[#FF8C1A] to-[#FF8C1A] hover:from-[#FF8C1A] hover:to-[#FF8C1A] text-[#171721] px-3.5 py-3 text-left shadow-[0_4px_16px_rgba(255,140,26,0.35)] transition-colors"
          >
            <span className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
              <Flame className="w-5 h-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold leading-tight">Open Study Coach &amp; Tutors</span>
              <span className="block text-[11px] text-white/80 leading-tight mt-0.5">Feed · Spaces · Library · Tutors · Calls</span>
            </span>
            <ArrowUpRight className="w-4 h-4 shrink-0" />
          </button>

          <div className="flex items-center justify-between gap-2 px-1 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
            <a href={`${baseUrl}/`} className="hover:text-[#FF8C1A] dark:hover:text-[#FF8C1A] transition-colors">
              ← Fire Counsel Home
            </a>
            <a href={`${baseUrl}/library`} className="hover:text-[#FF8C1A] dark:hover:text-[#FF8C1A] transition-colors">
              Public Library ↗
            </a>
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-50 dark:bg-[#16171C] glass-tile-inner p-3">
            <div className="flex items-center gap-2.5 mb-2.5">
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  referrerPolicy="no-referrer"
                  className="w-9 h-9 rounded-full object-cover border border-white/10 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-[#FF8C1A]/20 text-[#FF8C1A] flex items-center justify-center text-xs font-bold shrink-0">
                  {user.fullName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-neutral-900 dark:text-white truncate uppercase tracking-wide">
                  {user.fullName}
                </div>
                <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                  {[user.academicLevel, user.institution].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleNav('settings')}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-white/[0.04] hover:border-[#FF8C1A]/40 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-200 transition-colors"
            >
              <span>View Profile</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-white/[0.06] bg-neutral-50 dark:bg-[#131418] glass-tile-inner px-3.5 py-3">
            <p className="font-display text-xs italic leading-relaxed text-neutral-600 dark:text-neutral-300">
              {copy.sidebarSlogan}
            </p>
          </div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#090A0E]/95 dark:backdrop-blur-xl h-full flex flex-col border-r border-neutral-200 dark:border-white/10 z-10">
            <div className="px-4 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-white/[0.08]">
              <div className="flex items-center gap-2.5">
                <FireCounselLogo className="w-8 h-8" />
                <span className="font-display text-base font-semibold text-neutral-900 dark:text-white">
                  {copy.brandName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-2 rounded-lg text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNav(item.id)}
                    className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-[#FF8C1A]/15 text-[#FF8C1A] dark:text-[#FF8C1A] border border-[#FF8C1A]/30'
                        : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono-tabular text-xs font-semibold px-2 py-0.5 rounded-md bg-[#FF8C1A] text-[#171721]">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-neutral-200 dark:border-white/[0.08] space-y-2">
              <a
                href={`${baseUrl}/examiner?from=student`}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF8C1A] to-[#FF8C1A] text-[#171721] px-3.5 py-2.5 text-xs font-bold"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>Create Exam with AI</span>
              </a>
              <a
                href={`${baseUrl}/examiner?from=student`}
                className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#FF8C1A]/40 bg-[#FF8C1A]/10 text-[#FF8C1A] dark:text-[#FF8C1A] px-3.5 py-2.5 text-xs font-bold"
              >
                <Scale className="w-4 h-4" />
                <span>Open Exam Hall</span>
              </a>
              <button
                type="button"
                onClick={() => handleNav('coach')}
                className="w-full flex items-center gap-3 rounded-xl bg-gradient-to-r from-[#FF8C1A] to-[#FF8C1A] text-[#171721] px-3.5 py-3 text-left"
              >
                <span className="w-9 h-9 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                  <Flame className="w-5 h-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold leading-tight">Open Study Coach &amp; Tutors</span>
                  <span className="block text-[11px] text-white/80 leading-tight mt-0.5">Feed · Spaces · Library · Tutors · Calls</span>
                </span>
                <ChevronRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center justify-between rounded-xl border border-neutral-200 dark:border-white/10 px-3.5 py-2.5 text-xs font-medium text-neutral-800 dark:text-neutral-200"
              >
                <span>Sign out</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className={`${activeTab === 'overview' ? 'hidden lg:flex' : 'flex'} sticky top-0 z-30 h-14 lg:h-16 border-b border-neutral-200 dark:border-white/[0.08] bg-white/90 dark:bg-[#07080B]/85 backdrop-blur-xl px-4 lg:px-8 items-center justify-between gap-4`}>
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-neutral-200 dark:border-white/10 text-neutral-700 dark:text-neutral-200"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 lg:hidden">
              <FireCounselLogo className="w-7 h-7" />
              <span className="font-display text-sm font-semibold text-neutral-900 dark:text-white whitespace-nowrap">
                {copy.brandName}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSearchSubmit();
              }}
              className="hidden sm:flex items-center flex-1 max-w-xl relative"
            >
              <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={copy.searchPlaceholder}
                className="w-full rounded-xl border border-neutral-200 dark:border-white/[0.08] bg-neutral-100/80 dark:bg-[#0E1015]/80 pl-10 pr-4 py-2 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-[#FF8C1A]"
              />
            </form>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('coach')}
              aria-current={activeTab === 'coach' ? 'page' : undefined}
              className="hidden lg:flex items-center gap-1.5 min-h-[40px] rounded-xl px-3 text-sm font-bold text-white bg-[#FF8C1A] hover:opacity-90 transition-opacity"
            >
              <Flame className="w-4 h-4 shrink-0" />
              <span>Study Coach</span>
            </button>

            <button
              type="button"
              onClick={onToggleDark}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#15161B] text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/50 transition-colors"
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => handleNav('notifications')}
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#15161B] text-neutral-700 dark:text-neutral-200 hover:border-[#FF8C1A]/50 transition-colors"
              aria-label="Open notifications"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#FF8C1A] text-[10px] font-bold text-[#171721] flex items-center justify-center font-mono-tabular">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNav('settings')}
              className="flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#15161B] pl-1.5 pr-2.5 py-1 hover:border-[#FF8C1A]/50 transition-colors"
              aria-label="Your profile"
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-lg object-cover border border-[#FF8C1A]/60"
                />
              ) : (
                <span className="w-7 h-7 rounded-lg bg-[#FF8C1A] text-[#171721] text-xs font-bold flex items-center justify-center">
                  {user.fullName.slice(0, 1).toUpperCase()}
                </span>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-neutral-500 hidden sm:block" />
            </button>
          </div>
        </header>

        {/* Scrollable Workspace Content */}
        <main
          className={
            activeTab === 'overview'
              ? 'flex-1 w-full min-w-0 px-0 py-0 max-w-[1400px] mx-auto lg:px-8 lg:py-5 lg:pb-8'
              : 'flex-1 px-4 sm:px-6 lg:px-8 py-5 pb-24 lg:pb-8 max-w-[1400px] w-full mx-auto'
          }
        >
          {children}
        </main>

        {/* Mobile Bottom Tab Bar (new Fire Counsel student dashboard concept) */}
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[54px] rounded-t-[22px] bg-[#24222C] border-t border-[#0B0A10] grid grid-cols-5 items-stretch"
          aria-label="Mobile quick navigation"
        >
          {[
            { id: 'overview' as WorkspaceTab, label: 'Home', suffix: '', icon: Home },
            { id: 'coach' as WorkspaceTab, label: 'Coach', suffix: '', icon: Brain },
            { id: 'exams' as WorkspaceTab, label: 'Exams', suffix: '(AI)', icon: Scale },
            { id: 'library' as WorkspaceTab, label: 'Library', suffix: '', icon: BookOpen },
            { id: 'settings' as WorkspaceTab, label: 'Profile', suffix: '', icon: User },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleNav(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 text-[9px] font-semibold leading-[1.1] transition-colors ${
                  active ? 'text-[#F39131]' : 'text-[#8B8D98] hover:text-[#D28E4B]'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 2} />
                <span className="text-center">
                  {tab.label}
                  {tab.suffix ? ` ${tab.suffix}` : ''}
                </span>
                {active && (
                  <span className="absolute bottom-0.5 h-[3px] w-8 rounded-full bg-[#FF8C1A]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
