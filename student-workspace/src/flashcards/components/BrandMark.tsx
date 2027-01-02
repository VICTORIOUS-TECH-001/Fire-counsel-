import { useState } from "react";
import { Scale } from "lucide-react";

// The emblem is copied into the workspace bundle by the copy-workspace-assets
// build plugin and served under the Vite base (/student-workspace/).
const EMBLEM_SRC = `${import.meta.env.BASE_URL}src/assets/images/fire_counsel_emblem_1798798002335.jpg`;

interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
}

export function BrandMark({ size = "sm" }: BrandMarkProps) {
  const [failed, setFailed] = useState(false);
  const dim =
    size === "lg" ? "w-14 h-14 rounded-2xl" : size === "md" ? "w-10 h-10 rounded-xl" : "w-9 h-9 rounded-xl";

  if (failed) {
    return (
      <div
        className={`${dim} shrink-0 flex items-center justify-center bg-[#14110E] border border-[#FF8A00]/30 text-[#FF8A00]`}
        aria-hidden="true"
      >
        <Scale className={size === "lg" ? "w-7 h-7" : "w-5 h-5"} />
      </div>
    );
  }

  return (
    <div className={`${dim} shrink-0 overflow-hidden bg-[#050505] border border-white/10`}>
      <img
        src={EMBLEM_SRC}
        alt="Fire Counsel emblem"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover scale-110"
      />
    </div>
  );
}
