import { useState } from 'react';
import {
  BookOpen,
  FileText,
  LayoutGrid,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { PortalRoute } from '../types';

interface BottomNavProps {
  route: PortalRoute;
  onNavigate: (route: PortalRoute) => void;
}

export function BottomNav({ route, onNavigate }: BottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);

  const isPub = route.name === 'home' || route.name === 'article';
  const isMore = route.name === 'issues' || route.name === 'authors';

  const go = (target: PortalRoute) => {
    setMoreOpen(false);
    onNavigate(target);
  };

  return (
    <>
      <nav
        aria-label="Mobile bottom navigation"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 h-[64px] bg-[#080809]/98 backdrop-blur-md border-t border-[rgba(255,255,255,0.08)] grid grid-cols-3"
      >
        <button
          type="button"
          onClick={() => go({ name: 'home' })}
          className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            isPub ? 'text-[#FF8A00]' : 'text-[#A1A1AA]'
          }`}
        >
          <BookOpen className="w-5 h-5" />
          <span className="text-[11px] font-medium">Publications</span>
          {isPub && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 w-14 h-[2.5px] rounded-full bg-[#FF8A00]"
            />
          )}
        </button>

        <a
          href="/admin.html#publications"
          className="relative flex flex-col items-center justify-center gap-1 transition-colors text-[#A1A1AA]"
        >
          <ShieldCheck className="w-5 h-5" />
          <span className="text-[11px] font-medium">Admin</span>
        </a>

        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            isMore || moreOpen ? 'text-[#FF8A00]' : 'text-[#A1A1AA]'
          }`}
        >
          <LayoutGrid className="w-5 h-5" />
          <span className="text-[11px] font-medium">More</span>
          {isMore && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 w-12 h-[2.5px] rounded-full bg-[#FF8A00]"
            />
          )}
        </button>
      </nav>

      {/* More Sheet */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex items-end">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setMoreOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full rounded-t-[22px] border-t border-[rgba(255,255,255,0.12)] bg-[#101012] p-5 pb-8">
            <div className="flex items-center justify-between pb-3 border-b border-[rgba(255,255,255,0.08)]">
              <p className="text-[15px] font-semibold text-[#F5F5F5]">More Sections</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="p-2 rounded-[10px] text-[#A1A1AA] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => go({ name: 'issues' })}
                className="flex items-center gap-3 p-3.5 rounded-[14px] bg-[#151518] text-left text-[#F5F5F5] cursor-pointer"
              >
                <FileText className="w-5 h-5 text-[#FF8A00]" />
                <div>
                  <p className="text-[14px] font-semibold">Journal Volumes &amp; Issues</p>
                  <p className="text-[12px] text-[#A1A1AA]">Browse compiled issues and contents</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => go({ name: 'authors' })}
                className="flex items-center gap-3 p-3.5 rounded-[14px] bg-[#151518] text-left text-[#F5F5F5] cursor-pointer"
              >
                <Users className="w-5 h-5 text-[#FF8A00]" />
                <div>
                  <p className="text-[14px] font-semibold">Authors &amp; Editorial Board</p>
                  <p className="text-[12px] text-[#A1A1AA]">View scholars and legal contributors</p>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
