import { loadGazetteer, loadWorld, project, type Gazetteer, type World } from './geo';

/**
 * Drawing the offline map onto a canvas. One function serves the interactive
 * Places map and every static map tile (sidebar card, entry cards, the
 * location picker): land and water, country borders, then town names placed
 * largest-first wherever they fit.
 */

export interface MapView {
  /** Centre, in world units (0…1). */
  cx: number;
  cy: number;
  /** log2 of the world's width in CSS px ÷ 256 — 0 shows the whole world in 256 px. */
  zoom: number;
  width: number;
  height: number;
  dpr: number;
}

export interface MapTheme {
  water: string;
  land: string;
  coast: string;
  border: string;
  label: string;
  labelMajor: string;
  halo: string;
  dot: string;
}

export const MAP_THEMES: Record<'light' | 'dark', MapTheme> = {
  light: {
    water: '#a6d5f2',
    land: '#eef1e2',
    coast: 'rgba(92, 150, 186, 0.55)',
    border: 'rgba(132, 118, 150, 0.55)',
    label: '#59585f',
    labelMajor: '#2c2b31',
    halo: 'rgba(255, 255, 255, 0.92)',
    dot: '#6b6a72',
  },
  dark: {
    water: '#16283c',
    land: '#2e3236',
    coast: 'rgba(120, 165, 210, 0.35)',
    border: 'rgba(210, 200, 225, 0.28)',
    label: '#b3b2ba',
    labelMajor: '#e4e3ea',
    halo: 'rgba(18, 20, 24, 0.85)',
    dot: '#a3a2aa',
  },
};

export function worldSize(zoom: number): number {
  return 256 * 2 ** zoom;
}

/** World point → CSS px in the view, for the copy of the world nearest the centre. */
export function toScreen(view: MapView, x: number, y: number): { sx: number; sy: number } {
  const size = worldSize(view.zoom);
  let dx = x - view.cx;
  dx -= Math.round(dx); // wrap: the nearest copy of the world
  return { sx: dx * size + view.width / 2, sy: (y - view.cy) * size + view.height / 2 };
}

/** Which detail of outline suits this zoom. */
export function detailFor(zoom: number): 'low' | 'high' {
  return zoom < 3.6 ? 'low' : 'high';
}

function tracePaths(
  ctx: CanvasRenderingContext2D,
  shapes: World['land'],
  view: MapView,
  close: boolean
): void {
  const size = worldSize(view.zoom);
  const halfW = view.width / 2;
  const halfH = view.height / 2;
  const left = view.cx - halfW / size;
  const right = view.cx + halfW / size;
  const top = view.cy - halfH / size;
  const bottom = view.cy + halfH / size;
  for (const s of shapes) {
    if (s.maxY < top || s.minY > bottom) continue;
    // Every copy of the world in which this outline reaches the screen.
    const firstCopy = Math.ceil(left - s.maxX);
    const lastCopy = Math.floor(right - s.minX);
    for (let k = firstCopy; k <= lastCopy; k++) {
      const p = s.pts;
      let lx = (p[0] + k - view.cx) * size + halfW;
      let ly = (p[1] - view.cy) * size + halfH;
      ctx.moveTo(lx, ly);
      for (let i = 2; i < p.length; i += 2) {
        const x = (p[i] + k - view.cx) * size + halfW;
        const y = (p[i + 1] - view.cy) * size + halfH;
        // Points closer than half a pixel add nothing but work.
        if (Math.abs(x - lx) + Math.abs(y - ly) < 0.6 && i < p.length - 2) continue;
        ctx.lineTo(x, y);
        lx = x;
        ly = y;
      }
      if (close) ctx.closePath();
    }
  }
}

/** A rectangle on the map, in CSS px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LabelOptions {
  /** At most this many town names. */
  max: number;
  /** Keep names out of these places (pins, headings). */
  avoid?: Box[];
  /** Smaller type for thumbnails. */
  compact?: boolean;
}

let projectedTowns: { g: Gazetteer; xy: Float64Array } | null = null;

function townPositions(g: Gazetteer): Float64Array {
  if (projectedTowns?.g === g) return projectedTowns.xy;
  const xy = new Float64Array(g.places.length * 2);
  g.places.forEach((p, i) => {
    const { x, y } = project(p.lon, p.lat);
    xy[i * 2] = x;
    xy[i * 2 + 1] = y;
  });
  projectedTowns = { g, xy };
  return xy;
}

function drawLabels(ctx: CanvasRenderingContext2D, view: MapView, g: Gazetteer, theme: MapTheme, opts: LabelOptions): void {
  const xy = townPositions(g);
  const taken: Box[] = [...(opts.avoid ?? [])];
  const overlaps = (r: Box) =>
    taken.some((t) => r.x < t.x + t.w && r.x + r.w > t.x && r.y < t.y + t.h && r.y + r.h > t.y);
  const fontSize = opts.compact ? 10 : 11.5;
  const margin = 4;
  let placed = 0;
  // Towns are largest first, so the first that fit are the ones worth naming.
  // A floor on population keeps a zoomed-out map from naming villages.
  const minPop = view.zoom < 2.5 ? 2_000_000 : view.zoom < 4 ? 500_000 : view.zoom < 5.5 ? 100_000 : 0;
  const halfHeight = view.height / 2 / worldSize(view.zoom); // in world units
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (let i = 0; i < g.places.length && placed < opts.max; i++) {
    const place = g.places[i];
    if (place.population < minPop) break;
    if (Math.abs(xy[i * 2 + 1] - view.cy) > halfHeight) continue; // too far north or south, as most are
    const { sx, sy } = toScreen(view, xy[i * 2], xy[i * 2 + 1]);
    if (sx < margin || sy < margin || sx > view.width - margin || sy > view.height - margin) continue;
    const major = place.population >= 1_000_000;
    ctx.font = `${major ? 600 : 500} ${fontSize}px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif`;
    const w = ctx.measureText(place.name).width;
    const h = fontSize + 2;
    const dotBox = { x: sx - 3, y: sy - 3, w: 6, h: 6 };
    let box = { x: sx + 5, y: sy - h / 2, w, h };
    if (overlaps(box) || overlaps(dotBox) || box.x + w > view.width - margin) {
      box = { x: sx - 5 - w, y: sy - h / 2, w, h };
      if (overlaps(box) || overlaps(dotBox) || box.x < margin) continue;
    }
    taken.push({ x: box.x - 3, y: box.y - 2, w: box.w + 6, h: box.h + 4 }, dotBox);
    placed++;
    ctx.beginPath();
    ctx.arc(sx, sy, major ? 2.6 : 2.1, 0, Math.PI * 2);
    ctx.fillStyle = theme.halo;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx, sy, major ? 1.7 : 1.3, 0, Math.PI * 2);
    ctx.fillStyle = theme.dot;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.halo;
    ctx.strokeText(place.name, box.x, sy);
    ctx.fillStyle = major ? theme.labelMajor : theme.label;
    ctx.fillText(place.name, box.x, sy);
  }
}

/** Paint the map for `view`. The canvas must already be sized to view × dpr. */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  view: MapView,
  world: World,
  theme: MapTheme,
  towns?: { gazetteer: Gazetteer } & LabelOptions
): void {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.fillStyle = theme.water;
  ctx.fillRect(0, 0, view.width, view.height);

  ctx.beginPath();
  tracePaths(ctx, world.land, view, true);
  ctx.fillStyle = theme.land;
  ctx.fill('evenodd');
  ctx.lineWidth = view.zoom > 4 ? 1 : 0.7;
  ctx.strokeStyle = theme.coast;
  ctx.stroke();

  ctx.beginPath();
  tracePaths(ctx, world.borders, view, false);
  ctx.lineWidth = view.zoom > 4 ? 1.1 : 0.8;
  ctx.strokeStyle = theme.border;
  ctx.setLineDash(view.zoom > 3 ? [4, 3] : []);
  ctx.stroke();
  ctx.setLineDash([]);

  if (towns) drawLabels(ctx, view, towns.gazetteer, theme, towns);
}

/** The view that shows every point, with `pad` CSS px of margin. */
export function fitView(
  points: { lat: number; lon: number }[],
  width: number,
  height: number,
  pad: number,
  maxZoom = 9
): Pick<MapView, 'cx' | 'cy' | 'zoom'> {
  if (points.length === 0) return { cx: 0.5, cy: 0.42, zoom: Math.log2(Math.max(width, 256) / 256) };
  const xs = points.map((p) => project(p.lon, p.lat));
  let minX = Math.min(...xs.map((p) => p.x));
  let maxX = Math.max(...xs.map((p) => p.x));
  const minY = Math.min(...xs.map((p) => p.y));
  const maxY = Math.max(...xs.map((p) => p.y));
  // Points either side of the date line: fit across it rather than the long way round.
  if (maxX - minX > 0.5) {
    const shifted = xs.map((p) => (p.x < 0.5 ? p.x + 1 : p.x));
    const sMin = Math.min(...shifted);
    const sMax = Math.max(...shifted);
    if (sMax - sMin < maxX - minX) {
      minX = sMin;
      maxX = sMax;
    }
  }
  const spanX = Math.max(maxX - minX, 1e-6);
  const spanY = Math.max(maxY - minY, 1e-6);
  const zx = Math.log2(Math.max(1, width - pad * 2) / (256 * spanX));
  const zy = Math.log2(Math.max(1, height - pad * 2) / (256 * spanY));
  const zoom = Math.max(1, Math.min(maxZoom, zx, zy));
  let cx = (minX + maxX) / 2;
  if (cx > 1) cx -= 1;
  return { cx, cy: (minY + maxY) / 2, zoom };
}

// ─── Static tiles ─────────────────────────────────────────────

const tileCache = new Map<string, string>();

/**
 * A small finished map as an image URL — for cards and thumbnails, where a
 * live canvas per card would be wasteful. Cached by everything that shapes it.
 */
export async function renderMapImage(
  view: Omit<MapView, 'dpr'>,
  themeName: 'light' | 'dark',
  labels: number,
  avoid: Box[]
): Promise<string> {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const key = [view.cx.toFixed(5), view.cy.toFixed(5), view.zoom.toFixed(2), view.width, view.height, themeName, labels, dpr, JSON.stringify(avoid)].join('|');
  const hit = tileCache.get(key);
  if (hit) return hit;
  const [world, gazetteer] = await Promise.all([loadWorld(detailFor(view.zoom)), labels > 0 ? loadGazetteer() : null]);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(view.width * dpr);
  canvas.height = Math.round(view.height * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  drawMap(ctx, { ...view, dpr }, world, MAP_THEMES[themeName], gazetteer ? { gazetteer, max: labels, compact: true, avoid } : undefined);
  const url = canvas.toDataURL('image/png');
  if (tileCache.size > 200) tileCache.clear();
  tileCache.set(key, url);
  return url;
}
