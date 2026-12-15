import type { ReactNode } from 'react';
import type { TemaDaIlustracao } from '../dominio/vitrine.js';

const CENAS: Record<TemaDaIlustracao, { ceu: string; cena: ReactNode }> = {
  barco: {
    ceu: '#8fd0f5',
    cena: (
      <>
        <path d="M0 108 Q80 70 160 100 T320 92 V200 H0z" fill="#3c8f76" />
        <path d="M0 128 H320 V200 H0z" fill="#0f62b4" />
        <path d="M110 132 H220 L202 156 H126z" fill="#fff" />
        <path d="M160 46 V128 H112z" fill="#ffc247" />
        <path d="M168 60 V128 H208z" fill="#fff" />
        <path d="M0 166 q20 -8 40 0 t40 0 40 0 40 0 40 0 40 0 40 0 40 0 V200 H0z" fill="#0b3a70" />
      </>
    ),
  },
  lagoa: {
    ceu: '#ffd9a0',
    cena: (
      <>
        <circle cx="236" cy="70" r="26" fill="#ff9f43" />
        <path d="M0 116 Q60 60 130 106 T320 84 V200 H0z" fill="#23695c" />
        <path d="M0 130 H320 V200 H0z" fill="#3fa7b8" />
        <path d="M86 138 H182 L170 156 H98z" fill="#8a3d12" />
        <path d="M104 138 V116 H162 V138" fill="none" stroke="#fff" strokeWidth="5" />
        <path d="M98 114 H168" stroke="#fff" strokeWidth="7" />
      </>
    ),
  },
  trilha: {
    ceu: '#bfe6f7',
    cena: (
      <>
        <path d="M0 150 H320 V200 H0z" fill="#0f62b4" />
        <path d="M0 200 V110 Q90 60 190 120 Q240 146 250 200z" fill="#3f8f4f" />
        <path d="M40 200 Q110 160 76 134 T128 92" fill="none" stroke="#f4dfae" strokeWidth="9" />
        <path d="M120 94 L126 34 H144 L150 94z" fill="#fff" />
        <path d="M123 64 H147 M125 46 H145" stroke="#c8402f" strokeWidth="9" />
        <path d="M122 34 H148 L135 18z" fill="#0b3a70" />
      </>
    ),
  },
  museu: {
    ceu: '#f6dfc0',
    cena: (
      <>
        <path d="M0 160 H320 V200 H0z" fill="#b98b52" />
        <path d="M70 78 L160 34 L250 78z" fill="#8a3d12" />
        <path d="M78 78 H242 V90 H78z M72 150 H248 V162 H72z" fill="#fff" />
        <path
          d="M88 90 h18 v60 h-18z M130 90 h18 v60 h-18z M172 90 h18 v60 h-18z M214 90 h18 v60 h-18z"
          fill="#fff"
        />
        <path
          d="M106 90 h24 v60 h-24z M148 90 h24 v60 h-24z M190 90 h24 v60 h-24z"
          fill="#d7a77a"
        />
      </>
    ),
  },
  arte: {
    ceu: '#e9e3f5',
    cena: (
      <>
        <path d="M0 156 H320 V200 H0z" fill="#9b8bb8" />
        <path d="M46 44 h94 v76 h-94z M176 34 h98 v96 h-98z" fill="#fff" />
        <path d="M54 52 h78 v60 h-78z" fill="#0f62b4" />
        <circle cx="94" cy="82" r="19" fill="#ffc247" />
        <path d="M184 42 h82 v80 h-82z" fill="#f2735a" />
        <path d="M184 122 L222 66 L266 122z" fill="#0b3a70" />
      </>
    ),
  },
  gastronomia: {
    ceu: '#d9efe6',
    cena: (
      <>
        <path d="M0 148 H320 V200 H0z" fill="#c9854b" />
        <ellipse cx="160" cy="142" rx="104" ry="26" fill="#fff" />
        <ellipse cx="160" cy="138" rx="74" ry="16" fill="#e3edf5" />
        <path
          d="M106 130 Q152 86 204 128 L228 108 V148 L204 132 Q152 162 106 130z"
          fill="#f2735a"
        />
        <circle cx="126" cy="126" r="4" fill="#071d3f" />
        <path
          d="M150 74 q-10 -14 0 -26 M176 74 q-10 -14 0 -26"
          fill="none"
          stroke="#8fb5a6"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </>
    ),
  },
};

export function Ilustracao({ tema }: { readonly tema: TemaDaIlustracao }) {
  const { ceu, cena } = CENAS[tema];
  return (
    <svg
      className="ilustracao"
      viewBox="0 0 320 200"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <path d="M0 0 H320 V200 H0z" fill={ceu} />
      {cena}
    </svg>
  );
}
