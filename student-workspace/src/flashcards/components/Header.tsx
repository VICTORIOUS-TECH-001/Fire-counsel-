import { useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  BarChart3,
  Cloud,
  List,
  Loader2,
  LogOut,
  PlusSquare,
  RefreshCw,
  Search,
  Sparkles,
} from "lucide-react";
import type { AppView } from "../types";
import { BrandMark } from "./BrandMark";
import { PWAInstallButton } from "./PWAInstallButton";

interface HeaderProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenAiGenerate: () => void;
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSyncNow: () => void;
}

const TABS: Array<{ id: Exclude<AppView, "study">; label: string }> = [
  { id: "decks", label: "Decks" },
  { id: "add", label: "Add" },
  { id: "browse", label: "Browse" },
  { id: "stats", label: "Stats" },
];

export function Header({
  activeView,
  onNavigate,
  onOpenAiGenerate,
  user,
  authReady,
  syncing,
  onSignIn,
  onSignOut,
  onSyncNow,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  return (
    <>
      <header className="no-print sticky top-0 z-30 h-13 bg-[#0B0B0D] border-b border-white/[0.09]">
        <div className="max-w-[1160px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
          {/* Zone 1: Brand */}
          <button
            type="button"
            onClick={() => onNavigate("decks")}
            className="flex items-center gap-2.5 shrink-0 min-h-[40px] cursor-pointer"
          >
            <BrandMark size="sm" />
            <span className="text-[15px] font-bold tracking-[-0.015em] text-[#F4F4F5] whitespace-nowrap shrink-0">
              Fire Counsel
            </span>
          </button>

          {/* Zone 2: Authentic Anki Toolbar Tabs */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-[13px] font-semibold"
          >
            {TABS.map((tab) => {
              const isActive =
                activeView === tab.id || (tab.id === "decks" && activeView === "study");
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onNavigate(tab.id)}
                  className={`relative py-3.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    isActive
                      ? "text-[#F4F4F5]"
                      : "text-[#A1A1AA] hover:text-[#F4F4F5]"
                  }`}
                >
                  {tab.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 right-0 bottom-0 h-[2px] bg-[#FF8A00]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Cloud Sync + Install + AI Generate */}
          <div className="flex items-center gap-2 shrink-0" ref={menuRef}>
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>

            {authReady && !user && (
              <button
                type="button"
                onClick={onSignIn}
                title="Sign in with Google to sync decks across devices"
                className="fc-anki-btn h-8.5 px-2.5 sm:px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5 text-[#FF8A00]" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}

            {authReady && user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-label="Cloud sync account menu"
                  className="h-8.5 pl-1 pr-2 rounded-full bg-[#141418] border border-white/[0.14] hover:border-[#FF8A00]/55 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || "Account"}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#FF8A00]/20 text-[#FFB02E] text-[11px] font-bold flex items-center justify-center">
                      {(user.displayName || "F").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  {syncing ? (
                    <Loader2 className="w-3.5 h-3.5 text-[#FF8A00] animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-[#4ADE80]" />
                  )}
                </button>

                {menuOpen && (
                  <div className="absolute right-0 top-10 w-56 bg-[#16161A] border border-white/[0.14] rounded-xl p-1.5 shadow-2xl z-40 text-[12.5px]">
                    <div className="px-2.5 py-2 border-b border-white/[0.08]">
                      <p className="font-semibold text-[#F4F4F5] truncate">
                        {user.displayName || "Fire Counsel User"}
                      </p>
                      <p className="text-[11px] text-[#71717A] truncate">
                        Cloud sync enabled
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => {
                        setMenuOpen(false);
                        onSyncNow();
                      }}
                      className="mt-1 w-full px-2.5 py-2 rounded-lg text-left text-[#E4E4E7] hover:bg-white/[0.07] inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#FF8A00] ${syncing ? "animate-spin" : ""}`} />
                      <span>{syncing ? "Syncing…" : "Sync Now"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-[#F87171] hover:bg-white/[0.07] inline-flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={onOpenAiGenerate}
              className="fc-primary-btn h-8.5 px-3 sm:px-3.5 text-[12.5px] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">AI Generate</span>
              <span className="sm:hidden">AI</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile bottom tab bar */}
      <nav
        aria-label="Mobile navigation"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0B0B0D]/95 backdrop-blur-md border-t border-white/[0.09] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-[54px]">
          <button
            type="button"
            onClick={() => onNavigate("decks")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold cursor-pointer ${
              activeView === "decks" || activeView === "study"
                ? "text-[#FF8A00]"
                : "text-[#A1A1AA]"
            }`}
          >
            <List className="w-[18px] h-[18px]" />
            <span>Decks</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("add")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold cursor-pointer ${
              activeView === "add" ? "text-[#FF8A00]" : "text-[#A1A1AA]"
            }`}
          >
            <PlusSquare className="w-[18px] h-[18px]" />
            <span>Add</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("browse")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold cursor-pointer ${
              activeView === "browse" ? "text-[#FF8A00]" : "text-[#A1A1AA]"
            }`}
          >
            <Search className="w-[18px] h-[18px]" />
            <span>Browse</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate("stats")}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10.5px] font-semibold cursor-pointer ${
              activeView === "stats" ? "text-[#FF8A00]" : "text-[#A1A1AA]"
            }`}
          >
            <BarChart3 className="w-[18px] h-[18px]" />
            <span>Stats</span>
          </button>
        </div>
      </nav>
    </>
  );
}
