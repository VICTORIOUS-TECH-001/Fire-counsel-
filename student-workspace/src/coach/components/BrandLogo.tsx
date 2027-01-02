export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="fc-hex-grad" x1="6" y1="3" x2="34" y2="37" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF9D00" />
          <stop offset="52%" stopColor="#FF6B00" />
          <stop offset="100%" stopColor="#C93D00" />
        </linearGradient>
      </defs>
      <path
        d="M20 2.5L35 11.2V28.8L20 37.5L5 28.8V11.2L20 2.5Z"
        fill="#19110B"
        stroke="url(#fc-hex-grad)"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M20.3 10.5C20.3 10.5 26.8 15.6 26.8 21.8C26.8 25.8 23.8 29 20 29C16.2 29 13.2 25.8 13.2 21.8C13.2 19.6 14.3 17.5 15.7 15.9C15.8 17.4 16.5 18.4 17.4 18.7C17.2 15.8 18.4 12.6 20.3 10.5Z"
        fill="url(#fc-hex-grad)"
      />
      <path
        d="M20 20.2C21.6 21.6 22.6 23.2 22.6 24.7C22.6 26.2 21.4 27.3 20 27.3C18.6 27.3 17.4 26.2 17.4 24.7C17.4 23.4 18.4 21.9 20 20.2Z"
        fill="#FFE3A3"
      />
    </svg>
  );
}
