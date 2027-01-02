import { PortalRoute } from '../types';
import { BrandMark } from './BrandMark';

interface FooterProps {
  onNavigate: (route: PortalRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="no-print hidden md:block mt-16 border-t border-[rgba(255,255,255,0.08)] bg-[#080809]">
      <div className="mx-auto max-w-[1280px] px-6 lg:px-8 py-11">
        <div className="grid grid-cols-12 gap-8">
          <div className="col-span-5">
            <div className="flex items-center gap-2.5">
              <BrandMark className="w-8 h-8 shrink-0" />
              <div>
                <p className="text-[18px] font-bold text-[#F5F5F5]">
                  Fire Counsel <span className="text-[#FF8A00]">AI</span>
                </p>
                <p className="text-[11px] italic text-[#A1A1AA]">
                  Study Smart. Build Your Legal Future.
                </p>
              </div>
            </div>
            <p className="mt-3 max-w-md text-[13px] leading-relaxed text-[#A1A1AA]">
              Independent Nigerian and Commonwealth legal scholarship, PDF study monographs, and
              shareable peer-reviewed articles.
            </p>
          </div>

          <div className="col-span-3">
            <h2 className="text-[12px] font-semibold text-[#F5F5F5] mb-3">Publications</h2>
            <ul className="space-y-2 text-[13px] text-[#A1A1AA]">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'home' })}
                  className="hover:text-[#FF8A00] cursor-pointer"
                >
                  All Articles &amp; PDFs
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'issues' })}
                  className="hover:text-[#FF8A00] cursor-pointer"
                >
                  Journal Issues
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate({ name: 'authors' })}
                  className="hover:text-[#FF8A00] cursor-pointer"
                >
                  Authors &amp; Board
                </button>
              </li>
            </ul>
          </div>

          <div className="col-span-4">
            <h2 className="text-[12px] font-semibold text-[#F5F5F5] mb-3">Admin &amp; Sharing</h2>
            <ul className="space-y-2 text-[13px] text-[#A1A1AA]">
              <li>
                <a
                  href="/admin.html#publications"
                  className="hover:text-[#FF8A00] cursor-pointer"
                >
                  Post Article or PDF
                </a>
              </li>
              <li>
                <a
                  href="/admin.html#publications"
                  className="hover:text-[#FF8A00] cursor-pointer"
                >
                  Admin Backside Portal
                </a>
              </li>
              <li className="text-[12px] text-[#777780] pt-1">
                Articles are published from the Fire Counsel admin and served from the Fire Counsel store.
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-8 pt-5 border-t border-[rgba(255,255,255,0.06)] flex items-center justify-between text-[12px] text-[#777780]">
          <p>© {new Date().getFullYear()} Fire Counsel Publications. All rights reserved.</p>
          <p>ISSN 2736-4418</p>
        </div>
      </div>
    </footer>
  );
}
