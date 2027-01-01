interface BrandMarkProps {
  className?: string;
}

export function BrandMark({ className = 'w-9 h-9' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="fcHexBg" x1="6" y1="4" x2="34" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#262426" />
          <stop offset="100%" stopColor="#121113" />
        </linearGradient>
        <radialGradient id="fcGlow" cx="50%" cy="58%" r="48%">
          <stop offset="0%" stopColor="#FFB02E" stopOpacity="0.65" />
          <stop offset="60%" stopColor="#F04A00" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fcFlameOuter" x1="20" y1="8" x2="20" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9D00" />
          <stop offset="55%" stopColor="#FF5E00" />
          <stop offset="100%" stopColor="#D93200" />
        </linearGradient>
        <linearGradient id="fcFlameCore" x1="20" y1="17" x2="20" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF0A6" />
          <stop offset="100%" stopColor="#FFB02E" />
        </linearGradient>
      </defs>
      <path
        d="M20 2.5L35 11.2V28.8L20 37.5L5 28.8V11.2L20 2.5Z"
        fill="url(#fcHexBg)"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="1.2"
      />
      <circle cx="20" cy="22" r="11" fill="url(#fcGlow)" />
      <path
        d="M20 9.5C18.8 13.6 13.5 16.5 13.5 22.1C13.5 26 16.4 29 20 29C23.6 29 26.5 26 26.5 22.1C26.5 18.8 24.7 16.2 22.8 14.3C22.6 16.2 21.6 17.5 20.5 18.2C21.3 15.2 21.2 12.1 20 9.5Z"
        fill="url(#fcFlameOuter)"
      />
      <path
        d="M20.2 17.8C18.9 19.8 17.2 21.1 17.2 23.6C17.2 25.6 18.5 27 20 27C21.5 27 22.8 25.6 22.8 23.6C22.8 21.7 21.6 20.1 20.2 17.8Z"
        fill="url(#fcFlameCore)"
      />
    </svg>
  );
}
