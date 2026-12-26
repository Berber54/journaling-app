import React from 'react';
import { Butterfly } from './Icons';

/**
 * The glyphs a journal can wear, as in Journal's "New Journal" sheet. Filled
 * silhouettes on a 24-unit grid in currentColor, so the sidebar can tint each
 * one with its journal's colour. Cut-outs use even-odd fills rather than
 * white shapes, so they read on any background.
 */

interface GlyphProps {
  size?: number;
  className?: string;
}

function Glyph({ size = 20, className, children }: GlyphProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      fillRule="evenodd"
      clipRule="evenodd"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

const line = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
};

const STAR = 'M12 2.5 14.47 8.6 21.03 9.06 15.99 13.3 17.58 19.69 12 16.2 6.42 19.69 8.01 13.3 2.97 9.06 9.53 8.6Z';

const GLYPHS: Record<string, (p: GlyphProps) => React.ReactElement> = {
  butterfly: ({ size = 20, className }) => <Butterfly size={size} className={className} mono />,
  book: (p) => (
    <Glyph {...p}>
      <path d="M6.5 3h11A1.5 1.5 0 0 1 19 4.5v14a1 1 0 0 1-1 1H7a1.2 1.2 0 0 0 0 2.4h10.5a.75.75 0 0 1 0 1.5H7A2.7 2.7 0 0 1 4.3 20.7V5.2A2.2 2.2 0 0 1 6.5 3Zm2 3.5v1.6h7V6.5Z" />
    </Glyph>
  ),
  airplane: (p) => (
    <Glyph {...p}>
      <path d="M21.5 12c0 .9-.9 1.4-2 1.4h-5.2l-4.6 7.1H7.6l2.6-7.1H5.6l-1.7 2.3H2.3l1-3.7-1-3.7h1.6l1.7 2.3h4.6L7.6 3.5h2.1l4.6 7.1h5.2c1.1 0 2 .5 2 1.4Z" />
    </Glyph>
  ),
  heart: (p) => (
    <Glyph {...p}>
      <path d="M12 20.8s-7.6-4.6-9.4-9.4C1.3 8 3.5 4.4 7.1 4.4c2 0 3.5 1.1 4.9 3 1.4-1.9 2.9-3 4.9-3 3.6 0 5.8 3.6 4.5 7-1.8 4.8-9.4 9.4-9.4 9.4Z" />
    </Glyph>
  ),
  star: (p) => (
    <Glyph {...p}>
      <path d={STAR} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </Glyph>
  ),
  house: (p) => (
    <Glyph {...p}>
      <path d="M3.2 11.4 12 3.9l8.8 7.5a.8.8 0 0 1 .2.5V20a1 1 0 0 1-1 1h-5.2v-5.6H9.2V21H4a1 1 0 0 1-1-1v-8.1a.8.8 0 0 1 .2-.5Z" />
    </Glyph>
  ),
  briefcase: (p) => (
    <Glyph {...p}>
      <path d="M9.6 3.5h4.8a2 2 0 0 1 2 2V7h3.1A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V8.5A1.5 1.5 0 0 1 4.5 7h3.1V5.5a2 2 0 0 1 2-2Zm0 1.8a.3.3 0 0 0-.2.2V7h5.2V5.5a.3.3 0 0 0-.2-.2Z" />
    </Glyph>
  ),
  camera: (p) => (
    <Glyph {...p}>
      <path d="M9.3 4.5h5.4a1 1 0 0 1 .85.47L16.9 7h2.6A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V8.5A1.5 1.5 0 0 1 4.5 7h2.6l1.35-2.03a1 1 0 0 1 .85-.47ZM12 9.4a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z" />
    </Glyph>
  ),
  music: (p) => (
    <Glyph {...p}>
      <path d="M19.5 3.2V15a3 3 0 1 1-1.8-2.75V7.4l-8 1.8v8.3a3 3 0 1 1-1.8-2.75V6.1a1 1 0 0 1 .78-.98l9.6-2.2a1 1 0 0 1 1.22.98Z" />
    </Glyph>
  ),
  leaf: (p) => (
    <Glyph {...p}>
      <path d="M20.5 3.5C11 3.5 4.5 7.6 4.5 14.6c0 1.6.4 3 1.1 4.2 1.1-3.6 3.6-6.6 8.2-8.8-3.7 2.5-6.2 5.6-7.2 9.8 1 .7 2.4 1 3.8 1 7.4 0 10.1-7.6 10.1-17.3Z" />
    </Glyph>
  ),
  sun: (p) => (
    <Glyph {...p}>
      <circle cx="12" cy="12" r="4.4" />
      <path {...line} d="M12 2.6v2.1M12 19.3v2.1M2.6 12h2.1M19.3 12h2.1M5.35 5.35l1.5 1.5M17.15 17.15l1.5 1.5M5.35 18.65l1.5-1.5M17.15 6.85l1.5-1.5" />
    </Glyph>
  ),
  moon: (p) => (
    <Glyph {...p}>
      <path d="M20.4 14.6A8.6 8.6 0 0 1 9.4 3.6a8.6 8.6 0 1 0 11 11Z" />
    </Glyph>
  ),
  mountain: (p) => (
    <Glyph {...p}>
      <path d="M9.1 5.6a1 1 0 0 1 1.72 0l3.48 5.95 1.5-2.3a1 1 0 0 1 1.68 0l4.7 7.3A1.4 1.4 0 0 1 21 18.7H3a1.4 1.4 0 0 1-1.2-2.1Z" />
    </Glyph>
  ),
  dumbbell: (p) => (
    <Glyph {...p}>
      <rect x="4.6" y="6.8" width="3.2" height="10.4" rx="1.2" />
      <rect x="16.2" y="6.8" width="3.2" height="10.4" rx="1.2" />
      <rect x="1.8" y="9.2" width="2.2" height="5.6" rx="1" />
      <rect x="20" y="9.2" width="2.2" height="5.6" rx="1" />
      <rect x="7.4" y="10.9" width="9.2" height="2.2" rx=".6" />
    </Glyph>
  ),
  food: (p) => (
    <Glyph {...p}>
      <path {...line} d="M5.5 3v5.2a2.5 2.5 0 0 0 5 0V3M8 3v18M17.5 21V3c-2.1 1.2-3.3 4.2-3.3 8.2h3.3" />
    </Glyph>
  ),
  cup: (p) => (
    <Glyph {...p}>
      <path d="M3.8 8h12.4v5.6a5.4 5.4 0 0 1-5.4 5.4H9.2a5.4 5.4 0 0 1-5.4-5.4Z" />
      <path {...line} d="M16.2 9.6h1.6a2.6 2.6 0 0 1 0 5.2h-1.6M7.5 3.5v2M11 3.5v2M3.5 21h13" />
    </Glyph>
  ),
  paw: (p) => (
    <Glyph {...p}>
      <ellipse cx="6.4" cy="10" rx="1.9" ry="2.3" />
      <ellipse cx="9.9" cy="6.3" rx="1.9" ry="2.4" />
      <ellipse cx="14.1" cy="6.3" rx="1.9" ry="2.4" />
      <ellipse cx="17.6" cy="10" rx="1.9" ry="2.3" />
      <path d="M12 11.6c-3 0-5.7 3.6-5.7 6.1 0 1.6 1.1 2.6 2.6 2.6 1.3 0 2-.7 3.1-.7s1.8.7 3.1.7c1.5 0 2.6-1 2.6-2.6 0-2.5-2.7-6.1-5.7-6.1Z" />
    </Glyph>
  ),
  gift: (p) => (
    <Glyph {...p}>
      <path d="M4 11.2h7v9.8H5.5A1.5 1.5 0 0 1 4 19.5Zm9 0h7v8.3a1.5 1.5 0 0 1-1.5 1.5H13ZM3.6 7h16.8a.9.9 0 0 1 .9.9v1.6a.4.4 0 0 1-.4.4H13V7.6h-2V9.9H3.1a.4.4 0 0 1-.4-.4V7.9A.9.9 0 0 1 3.6 7Z" />
      <path {...line} strokeWidth={1.8} d="M12 7C10.5 3.6 6.8 3.7 7.3 5.9c.3 1.1 2.6 1.1 4.7 1.1Zm0 0c1.5-3.4 5.2-3.3 4.7-1.1-.3 1.1-2.6 1.1-4.7 1.1Z" />
    </Glyph>
  ),
  graduation: (p) => (
    <Glyph {...p}>
      <path d="M11.6 3.6a1 1 0 0 1 .8 0l9.6 4.6a.6.6 0 0 1 0 1.1l-9.6 4.6a1 1 0 0 1-.8 0L2 9.3a.6.6 0 0 1 0-1.1Z" />
      <path d="M6 12.1 11.2 14.6a1.8 1.8 0 0 0 1.6 0L18 12.1v4.1c0 1.9-2.7 3.6-6 3.6s-6-1.7-6-3.6Z" />
      <path {...line} strokeWidth={1.6} d="M20.6 9.2v5.6" />
    </Glyph>
  ),
  globe: (p) => (
    <Glyph {...p}>
      <g {...line} strokeWidth={1.8}>
        <circle cx="12" cy="12" r="8.8" />
        <ellipse cx="12" cy="12" rx="3.8" ry="8.8" />
        <path d="M3.6 9h16.8M3.6 15h16.8" />
      </g>
    </Glyph>
  ),
  car: (p) => (
    <Glyph {...p}>
      <path d="M7.5 5.5h9a2 2 0 0 1 1.85 1.25l1.9 4.75H21a.6.6 0 0 1 .6.6V17a1 1 0 0 1-1 1h-1.3a2.4 2.4 0 0 1-4.6 0H9.3a2.4 2.4 0 0 1-4.6 0H3.4a1 1 0 0 1-1-1v-4.9a.6.6 0 0 1 .6-.6h.75l1.9-4.75A2 2 0 0 1 7.5 5.5Zm.3 2a.6.6 0 0 0-.56.38L5.9 11.5h12.2l-1.34-3.62a.6.6 0 0 0-.56-.38Z" />
    </Glyph>
  ),
  bicycle: (p) => (
    <Glyph {...p}>
      <g {...line} strokeWidth={1.8}>
        <circle cx="5.8" cy="15.6" r="3.6" />
        <circle cx="18.2" cy="15.6" r="3.6" />
        <path d="M5.8 15.6 9.4 8.4h5.4l3.4 7.2M9.4 8.4l3.2 7.2H5.8M14.2 8.4l-1-2.6h-2.4" />
      </g>
    </Glyph>
  ),
  palette: (p) => (
    <Glyph {...p}>
      <path d="M12 3c5 0 9 3.5 9 7.9a4.1 4.1 0 0 1-4.1 4.1h-1.6c-1 0-1.8.8-1.8 1.8 0 .5.2.9.5 1.2.3.3.5.7.5 1.2 0 1-.8 1.8-2 1.8A9 9 0 0 1 12 3ZM7.6 10.1a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm2.2-3.8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm4.6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z" />
    </Glyph>
  ),
  lightbulb: (p) => (
    <Glyph {...p}>
      <path d="M12 2.4a6.6 6.6 0 0 1 3.9 11.9c-.5.4-.8 1-.8 1.6v.9H8.9v-.9c0-.6-.3-1.2-.8-1.6A6.6 6.6 0 0 1 12 2.4ZM8.9 18.2h6.2v.6a2.3 2.3 0 0 1-2.3 2.3h-1.6a2.3 2.3 0 0 1-2.3-2.3Z" />
    </Glyph>
  ),
  sparkles: (p) => (
    <Glyph {...p}>
      <path d="M10 2.8c.65 3.85 2.55 5.75 6.4 6.4-3.85.65-5.75 2.55-6.4 6.4-.65-3.85-2.55-5.75-6.4-6.4 3.85-.65 5.75-2.55 6.4-6.4ZM18 13.4c.33 1.9 1.27 2.84 3.2 3.2-1.93.33-2.87 1.27-3.2 3.2-.33-1.93-1.27-2.87-3.2-3.2 1.93-.36 2.87-1.3 3.2-3.2Z" />
    </Glyph>
  ),
  person: (p) => (
    <Glyph {...p}>
      <circle cx="12" cy="7.4" r="3.8" />
      <path d="M4.6 20.2c0-4.1 3.3-7.2 7.4-7.2s7.4 3.1 7.4 7.2a.8.8 0 0 1-.8.8H5.4a.8.8 0 0 1-.8-.8Z" />
    </Glyph>
  ),
  people: (p) => (
    <Glyph {...p}>
      <circle cx="8.6" cy="8" r="3.2" />
      <path d="M2.4 19.4c0-3.5 2.8-6.1 6.2-6.1s6.2 2.6 6.2 6.1a.6.6 0 0 1-.6.6H3a.6.6 0 0 1-.6-.6Z" />
      <circle cx="16.6" cy="8.6" r="2.7" />
      <path d="M15.2 13.7a5.3 5.3 0 0 1 6.6 5.1.6.6 0 0 1-.6.6h-4.6c0-2.3-.5-4.1-1.4-5.7Z" />
    </Glyph>
  ),
  flower: (p) => (
    <Glyph {...p}>
      <circle cx="12" cy="6.4" r="3.2" />
      <circle cx="17.3" cy="10.3" r="3.2" />
      <circle cx="15.3" cy="16.6" r="3.2" />
      <circle cx="8.7" cy="16.6" r="3.2" />
      <circle cx="6.7" cy="10.3" r="3.2" />
      <circle cx="12" cy="12" r="2.6" fillOpacity=".55" />
    </Glyph>
  ),
  tree: (p) => (
    <Glyph {...p}>
      <path d="M12 2.4 17.6 9.6h-2.8l4 5.6h-5.3V21h-3v-5.8H5.2l4-5.6H6.4Z" />
    </Glyph>
  ),
  pencil: (p) => (
    <Glyph {...p}>
      <path d="M16.3 3.6a2 2 0 0 1 2.8 0l1.3 1.3a2 2 0 0 1 0 2.8L9.2 18.9l-5 1.4a.5.5 0 0 1-.6-.6l1.4-5Z" />
    </Glyph>
  ),
  smile: (p) => (
    <Glyph {...p}>
      <path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM9 8.6a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Zm6 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Zm-7.2 5.2a4.3 4.3 0 0 0 8.4 0Z" />
    </Glyph>
  ),
};

/** Every icon key, in the order the picker shows them. */
export const JOURNAL_ICON_KEYS = Object.keys(GLYPHS);

export function JournalGlyph({ icon, size = 20, className }: { icon: string } & GlyphProps) {
  const Draw = GLYPHS[icon] ?? GLYPHS.book;
  return <Draw size={size} className={className} />;
}
