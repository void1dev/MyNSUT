export function BrandLogo({ size = 'md', showSubtitle = false }) {
  const iconSize = size === 'lg' ? 46 : size === 'sm' ? 32 : 38;
  const uid = `mynsut-${size}`;

  return (
    <div className={`brand-lockup brand-${size}`}>
      <svg
        width={iconSize}
        height={iconSize}
        viewBox="0 0 64 64"
        fill="none"
        className="brand-mark"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${uid}-shell`} x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF4B6E" />
            <stop offset="50%" stopColor="#DC2645" />
            <stop offset="100%" stopColor="#7E1233" />
          </linearGradient>
          <linearGradient id={`${uid}-aurora`} x1="10" y1="8" x2="54" y2="54" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.52" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`${uid}-ribbon`} x1="16" y1="20" x2="48" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#FFE4E9" />
          </linearGradient>
        </defs>

        <rect x="2" y="2" width="60" height="60" rx="18" fill={`url(#${uid}-shell)`} />
        <rect
          x="2.75"
          y="2.75"
          width="58.5"
          height="58.5"
          rx="17.25"
          stroke="#FFFFFF"
          strokeOpacity="0.42"
          strokeWidth="1.5"
        />

        <path
          d="M8 18C8 10.268 14.268 4 22 4H46C53.732 4 60 10.268 60 18V22C45 27.5 19 27.5 8 22V18Z"
          fill={`url(#${uid}-aurora)`}
        />

        <path
          d="M17.5 47.5A20.5 20.5 0 1 1 46.5 47.5"
          stroke="#FFFFFF"
          strokeOpacity="0.26"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <path
          d="M17.5 47.5A20.5 20.5 0 0 1 39 12.6"
          stroke="#FFFFFF"
          strokeOpacity="0.88"
          strokeWidth="2.4"
          strokeLinecap="round"
        />

        <path
          d="M19 42V25.5C19 22.8 22.3 21.6 24 23.7L30.4 31.6C31.2 32.6 32.8 32.6 33.6 31.6L40 23.7C41.7 21.6 45 22.8 45 25.5V42"
          stroke={`url(#${uid}-ribbon)`}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <circle cx="46.5" cy="17.5" r="3.2" fill="#FFFFFF" />
      </svg>

      <div className="brand-wordmark">
        <span className="brand-name">
          <span className="brand-my">My</span>
          <span className="brand-nsut">NSUT</span>
        </span>
        {showSubtitle && <span className="brand-sub">Smart Campus Portal</span>}
      </div>
    </div>
  );
}
