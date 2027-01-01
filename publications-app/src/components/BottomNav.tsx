import {
  BookOpen,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PortalRoute } from '../types';

interface BottomNavProps {
  route: PortalRoute;
  onNavigate: (route: PortalRoute) => void;
}

const ADMIN_URL = '/admin';

export function BottomNav({ route, onNavigate }: BottomNavProps) {
  const isPub = route.name === 'home' || route.name === 'article';
  const isAuthors = route.name === 'authors';

  const go = (target: PortalRoute) => {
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

        <button
          type="button"
          onClick={() => go({ name: 'authors' })}
          className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
            isAuthors ? 'text-[#FF8A00]' : 'text-[#A1A1AA]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="text-[11px] font-medium">Authors</span>
          {isAuthors && (
            <span
              aria-hidden="true"
              className="absolute bottom-0 w-12 h-[2.5px] rounded-full bg-[#FF8A00]"
            />
          )}
        </button>

        <a
          href={ADMIN_URL}
          className="relative flex flex-col items-center justify-center gap-1 text-[#A1A1AA] transition-colors"
        >
          <ShieldCheck className="w-5 h-5" />
          <span className="text-[11px] font-medium">Admin</span>
        </a>
      </nav>
    </>
  );
}
