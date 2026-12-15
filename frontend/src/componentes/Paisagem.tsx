export function Paisagem() {
  return (
    <svg
      className="paisagem"
      viewBox="0 0 1440 420"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <g className="paisagem-voo">
        <circle cx="1130" cy="165" r="62" fill="#ffd27a" />
        <circle cx="1130" cy="165" r="96" fill="#ffffff" opacity="0.16" />
        <path
          d="M610 262 C 760 250, 880 210, 1000 130"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3"
          strokeDasharray="2 12"
          strokeLinecap="round"
          opacity="0.8"
        />
        <g transform="translate(1004 126) rotate(-32)" fill="#ffffff">
          <path d="M-6 -7 H44 C60 -7 68 -2 70 0 C68 2 60 7 44 7 H-6 L-16 -14 H-8 L2 -7 Z" />
          <path d="M18 2 L-2 34 H8 L36 4 Z" opacity="0.85" />
          <path d="M22 -4 L8 -28 H16 L38 -5 Z" opacity="0.7" />
        </g>
      </g>
      <g fill="#ffffff" opacity="0.5">
        <path d="M770 108h150a22 22 0 0 0 0-44 34 34 0 0 0-64-12 26 26 0 0 0-44 12h-42a22 22 0 0 0 0 44z" />
        <path d="M1240 246h130a18 18 0 0 0 0-36 28 28 0 0 0-52-10 22 22 0 0 0-38 10h-40a18 18 0 0 0 0 36z" />
      </g>
      <path
        d="M0 330 C 180 250, 330 300, 480 318 C 640 336, 760 250, 900 286 C 1040 322, 1200 240, 1440 300 V420 H0 Z"
        fill="#12508f"
        opacity="0.55"
      />
      <path
        d="M0 372 C 220 330, 420 372, 640 362 C 860 352, 1120 330, 1440 366 V420 H0 Z"
        fill="#0b3a70"
      />
    </svg>
  );
}
