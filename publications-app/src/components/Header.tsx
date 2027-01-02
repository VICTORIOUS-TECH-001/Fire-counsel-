import { useState } from 'react';
import {
  Bell,
  BookOpen,
  FileText,
  Menu,
  Plus,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { Article, PortalRoute } from '../types';
import { BrandMark } from './BrandMark';
import { formatReadableDate } from '../utils/citations';

interface HeaderProps {
  route: PortalRoute;
  recentArticles: Article[];
  onNavigate: (route: PortalRoute) => void;
}

type NavItem = { label: string; route?: PortalRoute; url?: string };

const DESKTOP_NAV: NavItem[] = [
  { label: 'Publications', route: { name: 'home' } },
  { label: 'Issues', route: { name: 'issues' } },
  { label: 'Authors', route: { name: 'authors' } },
  { label: 'Admin', url: '/admin.html#publications' },
];
const ADMIN_URL = '/admin.html#publications';

export function Header({
  route,
  recentArticles,
  onNavigate,
}: HeaderProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);

  const isActive = (target: PortalRoute['name']) => {
    if (target === 'home' && route.name === 'article') return true;
    return route.name === target;
  };

  const go = (target: PortalRoute) => {
    setDrawerOpen(false);
    setBellOpen(false);
    setAvatarOpen(false);
    onNavigate(target);
  };

  return (
    <header className="no-print sticky top-0 z-40 h-[68px] w-full bg-[#080809]/95 backdrop-blur-md border-b border-[rgba(255,255,255,0.08)]">
      <div className="mx-auto flex h-full max-w-[1280px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
        {/* Left: Hamburger + Hexagon Logo + Fire Counsel AI Brand */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setBellOpen(false);
              setAvatarOpen(false);
              setDrawerOpen(true);
            }}
            aria-label="Open navigation menu"
            className="inline-flex md:hidden items-center justify-center w-10 h-10 -ml-1 rounded-[10px] text-[#FF8A00] hover:bg-[#151518] cursor-pointer shrink-0"
          >
            <Menu className="w-6 h-6" strokeWidth={2.4} />
          </button>

          <button
            type="button"
            onClick={() => go({ name: 'home' })}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0 group min-w-0"
          >
            <BrandMark className="w-9 h-9 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <div className="leading-tight min-w-0">
              <div className="flex items-center gap-1 whitespace-nowrap">
                <span className="text-[17px] sm:text-[18px] font-bold tracking-tight text-[#F5F5F5]">
                  Fire Counsel
                </span>
                <span className="text-[17px] sm:text-[18px] font-bold tracking-tight text-[#FF8A00]">
                  AI
                </span>
              </div>
              <p className="text-[10.5px] sm:text-[11px] italic text-[#A1A1AA] truncate">
                Study Smart. Build Your Legal Future.
              </p>
            </div>
          </button>
        </div>

        {/* Center Desktop Nav */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 text-[14px] font-medium"
        >
          {DESKTOP_NAV.map((item) => {
            if (item.url) {
              return (
                <a
                  key={item.label}
                  href={item.url}
                  className="relative py-2 whitespace-nowrap shrink-0 text-[#A1A1AA] hover:text-[#F5F5F5] transition-colors"
                >
                  {item.label}
                </a>
              );
            }
            const active = isActive(item.route!.name);
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => go(item.route!)}
                className={`relative py-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active ? 'text-[#FF8A00]' : 'text-[#A1A1AA] hover:text-[#F5F5F5]'
                }`}
              >
                {item.label}
                <span
                  aria-hidden="true"
                  className={`absolute inset-x-0 -bottom-[1px] h-[2px] bg-[#FF8A00] transition-opacity ${
                    active ? 'opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Right: Notification Bell + Orange M Avatar */}
        <div className="relative flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAvatarOpen(false);
              setBellOpen((v) => !v);
            }}
            aria-label="Recent publications notifications"
            className="relative inline-flex items-center justify-center w-10 h-10 rounded-full text-[#F5F5F5] hover:bg-[#151518] transition-colors cursor-pointer"
          >
            <Bell className="w-[21px] h-[21px]" />
            {recentArticles.length > 0 && (
              <span
                aria-hidden="true"
                className="w-2 h-2 rounded-full bg-[#FF8A00] absolute top-2 right-2"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setBellOpen(false);
              setAvatarOpen((v) => !v);
            }}
            aria-label="Admin and account menu"
            className="w-10 h-10 rounded-full fc-btn-primary text-[16px] font-bold flex items-center justify-center hover:brightness-105 active:scale-95 transition cursor-pointer shrink-0"
          >
            M
          </button>

          {/* Notifications Popover */}
          {bellOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setBellOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 top-[52px] z-50 w-[300px] sm:w-[340px] rounded-[16px] border border-[rgba(255,255,255,0.12)] bg-[#101012] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
                <div className="flex items-center justify-between pb-2.5 border-b border-[rgba(255,255,255,0.08)]">
                  <p className="text-[13px] font-semibold text-[#F5F5F5]">Latest Publications</p>
                  <button
                    type="button"
                    onClick={() => setBellOpen(false)}
                    className="text-[#777780] hover:text-[#F5F5F5] cursor-pointer"
                    aria-label="Close notifications"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="mt-2 divide-y divide-[rgba(255,255,255,0.06)]">
                  {recentArticles.slice(0, 4).map((art) => (
                    <button
                      key={art.id}
                      type="button"
                      onClick={() => go({ name: 'article', slug: art.slug })}
                      className="w-full py-2.5 text-left group cursor-pointer"
                    >
                      <p className="text-[11px] font-medium text-[#FF8A00]">
                        {art.contentType === 'pdf' ? 'PDF Brief' : 'Article'} · {art.practiceArea}
                      </p>
                      <p className="mt-0.5 text-[13px] text-[#F5F5F5] line-clamp-2 group-hover:text-[#FFB02E] transition-colors">
                        {art.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#777780] tabular-nums">
                        {formatReadableDate(art.publishedAt)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Avatar / Admin Quick Menu */}
          {avatarOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setAvatarOpen(false)}
                aria-hidden="true"
              />
              <div className="absolute right-0 top-[52px] z-50 w-[230px] rounded-[16px] border border-[rgba(255,255,255,0.12)] bg-[#101012] p-2 shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
                <div className="px-3 py-2 border-b border-[rgba(255,255,255,0.08)]">
                  <p className="text-[13px] font-semibold text-[#F5F5F5]">Editorial Admin</p>
                  <p className="text-[11px] text-[#777780]">Fire Counsel Portal</p>
                </div>
                <a
                  href={ADMIN_URL}
                  className="mt-1 w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] text-[13px] text-[#FF8A00] font-medium hover:bg-[#151518]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Post Article / PDF</span>
                </a>
                <a
                  href={ADMIN_URL}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[10px] text-[13px] text-[#F5F5F5] hover:bg-[#151518]"
                >
                  <ShieldCheck className="w-4 h-4 text-[#A1A1AA]" />
                  <span>Admin Backside</span>
                </a>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Mobile Slide-in Navigation Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[82%] max-w-[300px] h-full bg-[#080809] border-r border-[rgba(255,255,255,0.1)] p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-[rgba(255,255,255,0.08)]">
                <div className="flex items-center gap-2.5">
                  <BrandMark className="w-8 h-8" />
                  <span className="text-[16px] font-bold text-[#F5F5F5]">
                    Fire Counsel <span className="text-[#FF8A00]">AI</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label="Close menu"
                  className="p-2 rounded-[10px] text-[#A1A1AA] hover:text-[#F5F5F5] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="mt-4 space-y-1">
                {([
                  { label: 'Publications', icon: BookOpen, route: { name: 'home' } as PortalRoute },
                  { label: 'Journal Issues', icon: FileText, route: { name: 'issues' } as PortalRoute },
                  { label: 'Authors & Board', icon: Users, route: { name: 'authors' } as PortalRoute },
                  { label: 'Admin Backside', icon: ShieldCheck, url: ADMIN_URL },
                ] as { label: string; icon: typeof BookOpen; route?: PortalRoute; url?: string }[]).map((item) => {
                  const Icon = item.icon;
                  const active = item.route ? isActive(item.route.name) : false;
                  if (item.url) {
                    return (
                      <a
                        key={item.label}
                        href={item.url}
                        className="w-full flex items-center gap-3 px-3.5 py-3 rounded-[12px] text-[15px] font-medium transition-colors text-[#E7E7E7] hover:bg-[#151518]"
                      >
                        <Icon className="w-5 h-5 shrink-0" />
                        <span>{item.label}</span>
                      </a>
                    );
                  }
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => go(item.route!)}
                      className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-[12px] text-[15px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#FF8A00]/12 text-[#FF8A00]'
                          : 'text-[#E7E7E7] hover:bg-[#151518]'
                      }`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-[rgba(255,255,255,0.08)]">
              <a
                href={ADMIN_URL}
                className="w-full py-3 px-4 rounded-[14px] fc-btn-primary text-[14px] font-bold flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Post Article or PDF</span>
              </a>
            </div>
          </aside>
        </div>
      )}
    </header>
  );
}
