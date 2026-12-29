/**
 * The toolbar's own icons: 20 px, one line weight, round ends. The drawing
 * tools' icons show what the tool draws. Everything else in the shell takes
 * its small 18 px icons from `Sm`.
 */

import type { ReactNode } from 'react';

const T: Record<string, { d: string; more?: ReactNode }> = {
  select: { d: 'M4.500 3.500l11.500 6.500-5 1.500-2.300 4.800z' },
  pan: {
    d: 'M6.500 10V5.200a1.200 1.200 0 0 1 2.400 0V9M8.900 8.500V4.200a1.200 1.200 0 0 1 2.400 0V9M11.300 8.700V5.200a1.200 1.200 0 0 1 2.400 0V12c0 3-1.800 4.800-4.300 4.800-2 0-3-.9-4-2.600l-1.900-3.300a1.200 1.200 0 0 1 2-1.200l1 1.300',
  },
  circuit: { d: 'M3 4.500h14M7 4.500V16M11.500 12.500h5M14 10v5' },
  wire: {
    d: 'M6.500 5H10v10h3.500',
    more: (
      <>
        <circle cx="5" cy="5" r="1.5" />
        <circle cx="15" cy="15" r="1.5" />
      </>
    ),
  },
  busbar: {
    d: 'M6 9.500V16M10 9.500V16M14 9.500V16',
    more: <rect x="3" y="5.5" width="14" height="3" fill="currentColor" stroke="none" rx=".5" />,
  },
  contact: { d: 'M10 3v4M10 17v-4.500L6.500 6.500' },
  coil: { d: 'M10 3v4M10 13v4M5 7h10v6H5z' },
  rail: { d: 'M3 7h14M3 13h14' },
  junction: { d: 'M3.500 10h13M10 10v6.500', more: <circle cx="10" cy="10" r="2" fill="currentColor" /> },
  place: { d: 'M4 4h4.500v4.500H4zM11.500 4H16v4.500h-4.500zM4 11.500h4.500V16H4zM13.750 11.250v5M11.250 13.750h5' },
  text: { d: 'M5 6.500V4.500h10v2M10 4.500v11M8 15.500h4' },
  rect: { d: 'M3.500 5.500h13v9h-13z' },
  ellipse: { d: 'M3 10a7 4.800 0 1 0 14 0 7 4.800 0 1 0-14 0' },
  line: { d: 'M4 15.500L16 4.500' },
  table: { d: 'M3.500 4.500h13v11h-13zM3.500 8.200h13M3.500 11.900h13M8 4.500v11' },
  enclosure: { d: 'M4 6.500V4h2.500M9 4h2M13.500 4H16v2.500M16 9v2M16 13.500V16h-2.500M11 16H9M6.500 16H4v-2.500M4 11V9' },
  tidy: {
    d: 'M4 16l8.500-8.500M13.500 3v3M12 4.500h3M16.500 9v2.600M15.200 10.300h2.600M7 3.500v2.400M5.800 4.700h2.400',
  },
  number: { d: 'M7.500 4l-1.500 12M14 4l-1.500 12M4 7.800h12.500M3.500 12.200H16' },
  fill: { d: 'M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11.500 11.500h1M14.500 11.500h1.500v1.500M16 15v1h-1M12.500 16h-1v-1' },
  undo: { d: 'M7.500 5L4 8.500 7.500 12M4 8.500h7.500a4 4 0 0 1 0 8H9' },
  redo: { d: 'M12.500 5L16 8.500 12.500 12M16 8.500H8.500a4 4 0 0 0 0 8H11' },
  fit: { d: 'M4 7.500V4h3.500M12.500 4H16v3.500M16 12.500V16h-3.500M7.500 16H4v-3.500' },
  sheet: { d: 'M3 5h14v10H3z' },
  sheetTall: { d: 'M5 3h10v14H5z' },
  plus: { d: 'M10 4v12M4 10h12' },
  list: { d: 'M4 5.500h2M4 10h2M4 14.500h2M9 5.500h7M9 10h7M9 14.500h7' },
  check: { d: 'M4 10.500l4 4 8-9' },
};

export type ToolIcon = keyof typeof T;

export function Ti({ name, className = '' }: { name: string; className?: string }) {
  const { d, more } = T[name] ?? T.select;
  return (
    <svg className={`ole-ti ${className}`} viewBox="0 0 20 20" aria-hidden>
      <path d={d} />
      {more}
    </svg>
  );
}

const S = {
  go: 'M6.500 11.500l5.500-5.500M7.200 6h4.800v4.800',
  chat: 'M3 4h12v8H8.500L5 15v-3H3z',
  copy: 'M6.500 6.500h8v8h-8zM11.500 6.500v-3h-8v8h3',
  rotate: 'M14.500 9a5.500 5.500 0 1 1-1.700-4M14.500 2.500v3.200h-3.200',
  left: 'M11 5L7 9l4 4',
  right: 'M7 5l4 4-4 4',
  bin: 'M3 5h12M7 5V3h4v2M5 5l.7 10h6.6L13 5',
  close: 'M4.500 4.500l9 9M13.500 4.500l-9 9',
  search: 'M8 3.500a4.500 4.500 0 1 1 0 9 4.500 4.500 0 0 1 0-9M11.500 11.500L15 15',
  sliders: 'M2.500 5.500h6M12.500 5.500h3M2.500 12.500h3M9.500 12.500h6M10.500 3.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4M7.500 10.500a2 2 0 1 1 0 4 2 2 0 0 1 0-4',
  plus: 'M9 3.500v11M3.500 9h11',
  eye: 'M1.500 9S4 4 9 4s7.500 5 7.500 5-2.500 5-7.500 5S1.500 9 1.500 9zM9 6.800a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400',
  up: 'M9 15V3M4 8l5-5 5 5',
  spline: 'M3.500 14.500v-4h11v-7',
} as const;

export function Sm({ name }: { name: keyof typeof S }) {
  return (
    <svg className="ole-sm" viewBox="0 0 18 18" aria-hidden>
      <path d={S[name]} />
    </svg>
  );
}

export function SmDots() {
  return (
    <svg className="ole-sm" viewBox="0 0 18 18" aria-hidden>
      <path d="M4 9h.01M9 9h.01M14 9h.01" strokeWidth="2.6" />
    </svg>
  );
}

/** Beside a name that opens a menu above it. */
export function UpCaret() {
  return (
    <svg className="ole-cv" viewBox="0 0 8 8" aria-hidden>
      <path d="M1.500 5.300L4 2.800l2.500 2.500" />
    </svg>
  );
}

/** Beside a name that opens a menu below it. */
export function DownCaret() {
  return (
    <svg className="ole-ch" viewBox="0 0 10 10" aria-hidden>
      <path d="M1.500 3L5 7l3.500-4z" fill="currentColor" />
    </svg>
  );
}
