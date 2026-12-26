import React, { useId } from 'react';

/**
 * Line icons in the spirit of SF Symbols: 24-unit grid, rounded caps and
 * joins, drawn in currentColor so they take the colour of their button.
 */

interface IconProps {
  size?: number;
  className?: string;
  strokeWidth?: number;
}

function Svg({ size = 20, className, strokeWidth = 1.9, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const ChevronLeft = (p: IconProps) => <Svg {...p}><path d="M15 5 8 12l7 7" /></Svg>;
export const ChevronRight = (p: IconProps) => <Svg {...p}><path d="m9 5 7 7-7 7" /></Svg>;
export const ChevronDown = (p: IconProps) => <Svg {...p}><path d="m6 9 6 6 6-6" /></Svg>;

export const Undo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8.5 13.5 4 9l4.5-4.5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
);

export const Redo = (p: IconProps) => (
  <Svg {...p}>
    <path d="M15.5 13.5 20 9l-4.5-4.5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </Svg>
);

export const Photo = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.75" y="4.5" width="18.5" height="15" rx="3.2" />
    <path d="m3.5 16.5 4.6-4.4a1.4 1.4 0 0 1 1.95 0l5.2 5" />
    <path d="m13.5 15.2 1.9-1.75a1.4 1.4 0 0 1 1.9 0l3.4 3.05" />
    <circle cx="15.6" cy="9.3" r="1.55" fill="currentColor" stroke="none" />
  </Svg>
);

export const PhotoStack = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.75" y="6.5" width="15.5" height="13" rx="2.8" />
    <path d="M6.5 3.75h11.5a3 3 0 0 1 3 3v9.5" />
    <path d="m3.5 17 3.9-3.7a1.3 1.3 0 0 1 1.8 0l4.4 4.2" />
    <circle cx="13.3" cy="10.6" r="1.4" fill="currentColor" stroke="none" />
  </Svg>
);

export const Video = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.5" y="6" width="13.5" height="12" rx="3" />
    <path d="M16 10.3 21.2 7v10L16 13.7" />
  </Svg>
);

export const Calendar = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.25" y="4.75" width="17.5" height="16" rx="3.2" />
    <path d="M3.25 9.75h17.5M8 2.75v3.5M16 2.75v3.5" />
  </Svg>
);

export const CalendarFill = (p: IconProps) => (
  <Svg {...p} strokeWidth={0}>
    <path
      fill="currentColor"
      d="M7.25 2.5a.9.9 0 0 1 .9.9v.85h7.7V3.4a.9.9 0 1 1 1.8 0v.85h.6A3.25 3.25 0 0 1 21.5 7.5v10.25A3.25 3.25 0 0 1 18.25 21H5.75A3.25 3.25 0 0 1 2.5 17.75V7.5a3.25 3.25 0 0 1 3.25-3.25h.6V3.4a.9.9 0 0 1 .9-.9ZM4.3 10.1v7.65c0 .8.65 1.45 1.45 1.45h12.5c.8 0 1.45-.65 1.45-1.45V10.1H4.3Zm2.95 2.15h1.5v1.5h-1.5v-1.5Zm4 0h1.5v1.5h-1.5v-1.5Zm4 0h1.5v1.5h-1.5v-1.5Zm-8 3.6h1.5v1.5h-1.5v-1.5Zm4 0h1.5v1.5h-1.5v-1.5Z"
    />
  </Svg>
);

export const Ellipsis = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <circle cx="5.5" cy="12" r="1.85" fill="currentColor" />
    <circle cx="12" cy="12" r="1.85" fill="currentColor" />
    <circle cx="18.5" cy="12" r="1.85" fill="currentColor" />
  </svg>
);

export const Check = (p: IconProps) => <Svg {...p}><path d="m5 12.6 4.6 4.4L19 7.2" /></Svg>;
export const Plus = (p: IconProps) => <Svg {...p}><path d="M12 5v14M5 12h14" /></Svg>;
export const Xmark = (p: IconProps) => <Svg {...p}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Svg>;

export const Search = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="10.5" cy="10.5" r="6.25" />
    <path d="m15.2 15.2 4.8 4.8" />
  </Svg>
);

export const SidebarLeft = (p: IconProps) => (
  <Svg {...p}>
    <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="3.2" />
    <path d="M9.25 4.25v15.5" />
    <path d="M5.4 8.3h1.3M5.4 11.2h1.3" />
  </Svg>
);

export const Bookmark = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7 3.75h10a1.25 1.25 0 0 1 1.25 1.25v15.2a.6.6 0 0 1-.95.5L12 16.9l-5.3 3.8a.6.6 0 0 1-.95-.5V5A1.25 1.25 0 0 1 7 3.75Z" />
  </Svg>
);

export const BookmarkFill = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path
      fill="currentColor"
      d="M7 3h10a2 2 0 0 1 2 2v15.2a1.35 1.35 0 0 1-2.14 1.1L12 17.82l-4.86 3.48A1.35 1.35 0 0 1 5 20.2V5a2 2 0 0 1 2-2Z"
    />
  </svg>
);

/** square.grid.3x3 — "All Entries". */
export const Grid = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    {[0, 1, 2].flatMap((r) =>
      [0, 1, 2].map((c) => (
        <rect
          key={`${r}${c}`}
          x={3 + c * 6.4}
          y={3 + r * 6.4}
          width="4.8"
          height="4.8"
          rx="1.3"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.45"
        />
      ))
    )}
  </svg>
);

export const Trash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 6.75h15M9.75 3.75h4.5" />
    <path d="m6.25 6.75.85 12.15a2 2 0 0 0 2 1.85h5.8a2 2 0 0 0 2-1.85l.85-12.15" />
    <path d="M10 10.5v6M14 10.5v6" />
  </Svg>
);

export const Lock = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="10.25" width="14" height="10.5" rx="2.6" />
    <path d="M8 10.25V7.75a4 4 0 0 1 8 0v2.5" />
  </Svg>
);

export const LockFill = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path
      fill="currentColor"
      d="M12 2.6a5 5 0 0 1 5 5v2.05A3.1 3.1 0 0 1 19.8 12.7v6.1a3.1 3.1 0 0 1-3.1 3.1H7.3a3.1 3.1 0 0 1-3.1-3.1v-6.1A3.1 3.1 0 0 1 7 9.65V7.6a5 5 0 0 1 5-5Zm0 1.9a3.1 3.1 0 0 0-3.1 3.1v1.95h6.2V7.6A3.1 3.1 0 0 0 12 4.5Z"
    />
  </svg>
);

export const Share = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 3.5v11M8.25 7.25 12 3.5l3.75 3.75" />
    <path d="M8.75 10H7.5a2.25 2.25 0 0 0-2.25 2.25v6A2.25 2.25 0 0 0 7.5 20.5h9a2.25 2.25 0 0 0 2.25-2.25v-6A2.25 2.25 0 0 0 16.5 10h-1.25" />
  </Svg>
);

export const Pencil = (p: IconProps) => (
  <Svg {...p}>
    <path d="M4.5 19.5h3.6L18.9 8.7a2.55 2.55 0 0 0-3.6-3.6L4.5 15.9v3.6Z" />
    <path d="m13.8 6.6 3.6 3.6" />
  </Svg>
);

export const Gear = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10.3 3.6a1.75 1.75 0 0 1 3.4 0l.2.75a1.75 1.75 0 0 0 2.5 1.04l.68-.38a1.75 1.75 0 0 1 2.4 2.4l-.38.68a1.75 1.75 0 0 0 1.04 2.5l.75.2a1.75 1.75 0 0 1 0 3.4l-.75.2a1.75 1.75 0 0 0-1.04 2.5l.38.68a1.75 1.75 0 0 1-2.4 2.4l-.68-.38a1.75 1.75 0 0 0-2.5 1.04l-.2.75a1.75 1.75 0 0 1-3.4 0l-.2-.75a1.75 1.75 0 0 0-2.5-1.04l-.68.38a1.75 1.75 0 0 1-2.4-2.4l.38-.68a1.75 1.75 0 0 0-1.04-2.5l-.75-.2a1.75 1.75 0 0 1 0-3.4l.75-.2a1.75 1.75 0 0 0 1.04-2.5l-.38-.68a1.75 1.75 0 0 1 2.4-2.4l.68.38a1.75 1.75 0 0 0 2.5-1.04l.2-.75Z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const Cloud = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.25 18.75h10a4.25 4.25 0 0 0 .7-8.44 6.25 6.25 0 0 0-12.03 1.6A3.5 3.5 0 0 0 7.25 18.75Z" />
  </Svg>
);

export const CloudSlash = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 6.1a6.25 6.25 0 0 1 8.95 4.21 4.25 4.25 0 0 1 2.3 7.3M17 18.75H7.25a3.5 3.5 0 0 1-1.33-6.84 6.2 6.2 0 0 1 .78-2.86" />
    <path d="m3.5 3.5 17 17" />
  </Svg>
);

export const Arrows = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19.5 10.5a7.6 7.6 0 0 0-13.7-3.2L4.5 9" />
    <path d="M4.5 4.75V9h4.25" />
    <path d="M4.5 13.5a7.6 7.6 0 0 0 13.7 3.2l1.3-1.7" />
    <path d="M19.5 19.25V15h-4.25" />
  </Svg>
);

export const ArrowRight = (p: IconProps) => <Svg {...p}><path d="M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5" /></Svg>;

export const Sparkles = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 3.5c.5 3.6 2.4 5.5 6 6-3.6.5-5.5 2.4-6 6-.5-3.6-2.4-5.5-6-6 3.6-.5 5.5-2.4 6-6Z" />
    <path d="M17.5 14.5c.25 1.8 1.2 2.75 3 3-1.8.25-2.75 1.2-3 3-.25-1.8-1.2-2.75-3-3 1.8-.25 2.75-1.2 3-3Z" />
  </Svg>
);

export const FaceId = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.75 8V6.5a2.75 2.75 0 0 1 2.75-2.75H8M16 3.75h1.5a2.75 2.75 0 0 1 2.75 2.75V8M20.25 16v1.5a2.75 2.75 0 0 1-2.75 2.75H16M8 20.25H6.5a2.75 2.75 0 0 1-2.75-2.75V16" />
    <path d="M9 9v1.2M15 9v1.2M12 9v3.75h-.9M9.4 15.6a3.9 3.9 0 0 0 5.2 0" />
  </Svg>
);

/** Touch ID: concentric fingerprint ridges. */
export const Fingerprint = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.2 5.4A8 8 0 0 1 20 11.6v1.6" />
    <path d="M4.4 9.2A8 8 0 0 0 4 11.6c0 2.2.5 4 1.3 5.6" />
    <path d="M8 18.8c-.9-1.7-1.4-3.9-1.4-6.6a5.4 5.4 0 0 1 10.8 0v.9" />
    <path d="M17.3 16.4c-.2 1.5-.6 2.9-1.2 4" />
    <path d="M12 12v1.4c0 2.7.6 5 1.6 6.9" />
    <path d="M9.3 12.2a2.7 2.7 0 0 1 5.4 0v1.3c0 1.1-.1 2.1-.3 3.1" />
  </Svg>
);

export const ListBullet = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9.5 6.5H20M9.5 12H20M9.5 17.5H20" />
    <circle cx="5" cy="6.5" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="5" cy="12" r="1.25" fill="currentColor" stroke="none" />
    <circle cx="5" cy="17.5" r="1.25" fill="currentColor" stroke="none" />
  </Svg>
);

export const ListNumber = (p: IconProps) => (
  <Svg {...p}>
    <path d="M10 6.5h10M10 12h10M10 17.5h10" />
    <path d="M4.2 5.2 5.4 4.5V9" strokeWidth={1.5} />
    <path d="M4 11.4c.2-.6.7-.9 1.3-.9.7 0 1.2.5 1.2 1.1 0 .9-1.5 1.5-2.5 2.9h2.6" strokeWidth={1.5} />
    <path d="M4.1 16.1h2.2l-1.3 1.5c.8 0 1.5.4 1.5 1.1 0 .7-.6 1.2-1.4 1.2-.5 0-1-.2-1.2-.6" strokeWidth={1.5} />
  </Svg>
);

export const Play = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M8.2 5.3c-.8-.5-1.7.1-1.7 1v11.4c0 .9.9 1.5 1.7 1l9.3-5.7c.7-.4.7-1.5 0-1.9L8.2 5.3Z" />
  </svg>
);

export const Quote = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path
      fill="currentColor"
      d="M9.6 6.3c-3 .7-5.1 3-5.1 6.4v4.1c0 .7.5 1.2 1.2 1.2h3.5c.7 0 1.2-.5 1.2-1.2v-3.4c0-.7-.5-1.2-1.2-1.2H7.4c.2-1.7 1.2-2.8 2.8-3.3.5-.2.8-.6.8-1.1v-.3c0-.8-.7-1.4-1.4-1.2Zm9 0c-3 .7-5.1 3-5.1 6.4v4.1c0 .7.5 1.2 1.2 1.2h3.5c.7 0 1.2-.5 1.2-1.2v-3.4c0-.7-.5-1.2-1.2-1.2h-1.8c.2-1.7 1.2-2.8 2.8-3.3.5-.2.8-.6.8-1.1v-.3c0-.8-.7-1.4-1.4-1.2Z"
    />
  </svg>
);

/** The little "jar" next to the entry count on the Insights card. */
export const EntriesGlyph = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path fill="currentColor" d="M7.5 3.5h9a1.5 1.5 0 0 1 0 3h-9a1.5 1.5 0 0 1 0-3Z" opacity=".85" />
    <path fill="currentColor" d="M6.6 8h10.8A2.6 2.6 0 0 1 20 10.6v7.3a2.6 2.6 0 0 1-2.6 2.6H6.6A2.6 2.6 0 0 1 4 17.9v-7.3A2.6 2.6 0 0 1 6.6 8Z" />
  </svg>
);

export const Clock = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </Svg>
);

/* ─── Butterfly ────────────────────────────────────────────────
   The Journal mark: four translucent wings — violet and blue on the left,
   peach and rose on the right. Upper wings are drawn last so the overlap
   along the body reads as folded, tinted paper.                          */

const WING_TL = 'M4.2 4.95Q4.2 3.9 5.25 4.02C8.35 4.4 10.95 6.05 11.45 8.65V16.1C9.6 13.3 7.25 11.5 4.95 10.95Q4.2 10.78 4.2 10.02Z';
const WING_BL = 'M6.2 13.42Q6.2 12.72 6.9 12.66C8.6 12.5 10.2 12.3 11.45 12.1V16.1C10.6 17.95 8.9 19.32 6.98 19.86Q6.2 20.06 6.2 19.24Z';

function mirror(d: string): string {
  // Reflect a path across x = 12 by rewriting every x coordinate. The paths
  // above use only absolute M/Q/C/V/Z commands with "x y" pairs.
  return d.replace(/([MQCL])([^MQCLVZ]+)/g, (_, cmd: string, args: string) => {
    const nums = args.trim().split(/[\s,]+/).map(Number);
    const out: string[] = [];
    for (let i = 0; i < nums.length; i += 2) {
      out.push(`${+(24 - nums[i]).toFixed(3)} ${nums[i + 1]}`);
    }
    return cmd + out.join(' ');
  });
}

const WING_TR = mirror(WING_TL);
const WING_BR = mirror(WING_BL);

export const BUTTERFLY_PATHS = { tl: WING_TL, tr: WING_TR, bl: WING_BL, br: WING_BR };

export function Butterfly({ size = 20, className, mono = false }: IconProps & { mono?: boolean }) {
  const id = useId().replace(/:/g, '');
  if (mono) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
        <g fill="currentColor">
          <path d={WING_BL} opacity=".8" />
          <path d={WING_BR} opacity=".8" />
          <path d={WING_TL} />
          <path d={WING_TR} />
        </g>
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}tl`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#7d5cff" />
          <stop offset="1" stopColor="#a54fcf" />
        </linearGradient>
        <linearGradient id={`${id}tr`} x1="0.9" y1="0" x2="0.1" y2="1">
          <stop offset="0" stopColor="#ffbc9f" />
          <stop offset="1" stopColor="#ff8f7d" />
        </linearGradient>
        <linearGradient id={`${id}bl`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#3a3df2" />
          <stop offset="1" stopColor="#4d86ee" />
        </linearGradient>
        <linearGradient id={`${id}br`} x1="0.8" y1="0" x2="0.2" y2="1">
          <stop offset="0" stopColor="#f0187a" />
          <stop offset="1" stopColor="#e5493f" />
        </linearGradient>
      </defs>
      <path d={WING_BL} fill={`url(#${id}bl)`} />
      <path d={WING_BR} fill={`url(#${id}br)`} />
      <path d={WING_TL} fill={`url(#${id}tl)`} opacity=".93" />
      <path d={WING_TR} fill={`url(#${id}tr)`} opacity=".93" />
    </svg>
  );
}

/** The app icon in miniature — navy tile, butterfly — for the lock screen and alerts. */
export function AppIconTile({ size = 64, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#33375a" />
          <stop offset="1" stopColor="#1e2136" />
        </linearGradient>
      </defs>
      <rect x="0.5" y="0.5" width="63" height="63" rx="14.5" fill={`url(#${id}bg)`} />
      <rect x="0.75" y="0.75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="1" />
      <g transform="translate(8 8) scale(2)">
        <Butterfly size={24} />
      </g>
    </svg>
  );
}

// ─── Places, journals, prompts, Recently Deleted ─────────────

export const Star = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path
      d="M12 2.5 14.47 8.6 21.03 9.06 15.99 13.3 17.58 19.69 12 16.2 6.42 19.69 8.01 13.3 2.97 9.06 9.53 8.6Z"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
  </svg>
);

export const MapPin = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.9 12 21 12 21Z" />
    <circle cx="12" cy="9.8" r="2.3" />
  </Svg>
);

export const MapPinFill = ({ size = 20, className }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false">
    <path
      fillRule="evenodd"
      fill="currentColor"
      d="M12 21.6s-7.2-6.5-7.2-12a7.2 7.2 0 0 1 14.4 0c0 5.5-7.2 12-7.2 12Zm0-14.6a2.7 2.7 0 1 0 0 5.4 2.7 2.7 0 0 0 0-5.4Z"
    />
  </svg>
);

export const MapIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 6.2 9 4l6 2.2 5.5-2.2v13.8L15 20l-6-2.2-5.5 2.2Z" />
    <path d="M9 4v13.8M15 6.2V20" />
  </Svg>
);

export const LocationArrow = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 4 4.5 10.6l6.6 2.3 2.3 6.6Z" />
  </Svg>
);

export const Minus = (p: IconProps) => <Svg {...p}><path d="M5 12h14" /></Svg>;

export const ArrowUturnLeft = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 14.5 4.5 10 9 5.5" />
    <path d="M4.5 10h9.5a5.5 5.5 0 0 1 0 11H10" />
  </Svg>
);

export const Shuffle = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 7h3.2c2 0 3.2 1 4.3 2.8l2 3.4c1.1 1.8 2.3 2.8 4.3 2.8h3.2" />
    <path d="M3.5 17h3.2c1.4 0 2.4-.5 3.3-1.4M13.7 8.4C14.6 7.5 15.6 7 17 7h3.2" />
    <path d="m17.8 4.6 2.6 2.4-2.6 2.4M17.8 13.6l2.6 2.4-2.6 2.4" />
  </Svg>
);

/** Journal's writing-prompts button: a pen nib in a ring. */
export const PromptPen = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 6.6 15 13.4l-3 3.4-3-3.4Z" />
    <path d="M12 16.8V12" />
  </Svg>
);

export const Books = (p: IconProps) => (
  <Svg {...p}>
    <rect x="3.5" y="4" width="4.5" height="16" rx="1.2" />
    <rect x="9.5" y="4" width="4.5" height="16" rx="1.2" />
    <path d="m15.6 5.4 3.3-.9a1 1 0 0 1 1.2.7l3.4 12.8" />
  </Svg>
);

export const Lightbulb = (p: IconProps) => (
  <Svg {...p}>
    <path d="M9 17.5h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2V16h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z" />
  </Svg>
);
