import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JournalMedia } from '../../shared/types';
import { loadGazetteer, loadWorld, project, type Gazetteer, type World } from '../lib/geo';
import { MAP_THEMES, detailFor, drawMap, fitView, toScreen, worldSize, type MapView } from '../lib/mapRender';
import { usePageTheme } from './MapThumb';
import { LocationArrow, Minus, Plus, Star } from './Icons';

export interface MapPinData {
  /** Entry id. */
  id: string;
  lat: number;
  lon: number;
  /** What the pin shows: the entry's newest photo, or a star. */
  photo: JournalMedia | null;
  /** The place's name, for screen readers. */
  label: string;
  /** For ordering: newer entries go on top. */
  time: number;
}

interface WorldMapProps {
  pins: MapPinData[];
  selected: string[] | null;
  onSelect: (ids: string[] | null) => void;
  /** Width covered on the right (the entries panel), so fitting avoids it. */
  insetRight?: number;
  /** Space reserved at the top for the toolbar. */
  insetTop?: number;
}

interface Cluster {
  key: string;
  ids: string[];
  sx: number;
  sy: number;
  photo: JournalMedia | null;
  label: string;
}

/** Pins closer than this on screen are grouped into one: about the size of a photo pin, so that they never overlap. */
const TOO_CLOSE = 64;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 10.5;
const clampZoom = (zoom: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));

/** Group pins that would overlap on screen; the newest entry speaks for the group. */
function clusterPins(pins: MapPinData[], view: MapView): Cluster[] {
  const groups: { x: number; y: number; members: MapPinData[] }[] = [];
  for (const pin of [...pins].sort((a, b) => b.time - a.time)) {
    const { x, y } = project(pin.lon, pin.lat);
    // Measured on the world, not on the screen, so that dragging the map doesn't regroup them.
    const near = groups.find((g) => {
      const dx = Math.abs(x - g.x);
      const across = Math.min(dx, 1 - dx); // the world is round
      return Math.max(across, Math.abs(y - g.y)) * worldSize(view.zoom) < TOO_CLOSE;
    });
    if (near) near.members.push(pin);
    else groups.push({ x, y, members: [pin] });
  }
  return groups
    .map(({ x, y, members }) => ({
      key: members[0].id,
      ids: members.map((m) => m.id),
      ...toScreen(view, x, y),
      photo: members.find((m) => m.photo)?.photo ?? null,
      label: members[0].label,
    }))
    .filter(({ sx, sy }) => sx > -50 && sy > -10 && sx < view.width + 50 && sy < view.height + 90); // a photo stands above its spot
}

export default function WorldMap({ pins, selected, onSelect, insetRight = 0, insetTop = 0 }: WorldMapProps) {
  const theme = usePageTheme();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<Pick<MapView, 'cx' | 'cy' | 'zoom'> | null>(null);
  const [worlds, setWorlds] = useState<{ low?: World; high?: World }>({});
  const [gazetteer, setGazetteer] = useState<Gazetteer | null>(null);
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean; id: number } | null>(null);

  useEffect(() => {
    let active = true;
    loadWorld('low').then((w) => active && setWorlds((prev) => ({ ...prev, low: w })));
    loadWorld('high').then((w) => active && setWorlds((prev) => ({ ...prev, high: w })));
    loadGazetteer().then((g) => active && setGazetteer(g));
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clampView = useCallback(
    (v: Pick<MapView, 'cx' | 'cy' | 'zoom'>) => {
      const zoom = clampZoom(v.zoom);
      const s = worldSize(zoom);
      const halfH = size.height / 2 / s;
      const cy = halfH >= 0.5 ? 0.5 : Math.max(halfH, Math.min(1 - halfH, v.cy));
      const cx = ((v.cx % 1) + 1) % 1;
      return { cx, cy, zoom };
    },
    [size.height]
  );

  const fitAll = useCallback(() => {
    if (!size.width || !size.height) return;
    // Room around the pins: a photo pin stands ~75px above its spot, and the
    // zoom buttons take a strip down the right-hand side.
    const pad = { top: 92, right: 76, bottom: 44, left: 52 };
    const usableW = Math.max(160, size.width - insetRight - pad.left - pad.right);
    const usableH = Math.max(160, size.height - insetTop - pad.top - pad.bottom);
    const f = fitView(pins, usableW, usableH, 0, 9);
    // Put the fitted centre in the middle of the part of the map left uncovered.
    const s = worldSize(f.zoom);
    const ux = (pad.left - insetRight - pad.right) / 2;
    const uy = (insetTop + pad.top - pad.bottom) / 2;
    setView(clampView({ cx: f.cx - ux / s, cy: f.cy - uy / s, zoom: f.zoom }));
  }, [pins, size.width, size.height, insetRight, insetTop, clampView]);

  // First fit once the map knows its size.
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !size.width) return;
    fitted.current = true;
    fitAll();
  }, [size.width, fitAll]);

  const fullView: MapView | null = view && size.width ? { ...view, width: size.width, height: size.height, dpr: window.devicePixelRatio || 1 } : null;
  const clusters = useMemo(() => (fullView ? clusterPins(pins, fullView) : []), [pins, fullView?.cx, fullView?.cy, fullView?.zoom, fullView?.width, fullView?.height]); // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Paint ─────────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !fullView) return;
    const world = (detailFor(fullView.zoom) === 'high' ? worlds.high : worlds.low) ?? worlds.low ?? worlds.high;
    if (!world) return;
    const frame = requestAnimationFrame(() => {
      const w = Math.round(fullView.width * fullView.dpr);
      const h = Math.round(fullView.height * fullView.dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const avoid = clusters.map((c) =>
        c.photo ? { x: c.sx - 34, y: c.sy - 76, w: 68, h: 78 } : { x: c.sx - 18, y: c.sy - 40, w: 36, h: 42 }
      );
      // Fewer names when zoomed far out, as on a real map: the pins matter more.
      const area = fullView.width * fullView.height;
      const max = Math.round(Math.min(60, area / (fullView.zoom < 2.5 ? 34000 : 15000)));
      drawMap(ctx, fullView, world, MAP_THEMES[theme], gazetteer ? { gazetteer, max, avoid } : undefined);
    });
    return () => cancelAnimationFrame(frame);
  });

  // ─── Interaction ───────────────────────────────────────────────
  const zoomAround = useCallback(
    (delta: number, px: number, py: number) => {
      setView((v) => {
        if (!v || !size.width) return v;
        const s0 = worldSize(v.zoom);
        const wx = v.cx + (px - size.width / 2) / s0;
        const wy = v.cy + (py - size.height / 2) / s0;
        const zoom = clampZoom(v.zoom + delta);
        const s1 = worldSize(zoom);
        return clampView({ cx: wx - (px - size.width / 2) / s1, cy: wy - (py - size.height / 2) / s1, zoom });
      });
    },
    [size.width, size.height, clampView]
  );
  const zoomCentre = (delta: number) => zoomAround(delta, size.width / 2, size.height / 2);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // Trackpad pinch arrives as ctrl+wheel with small deltas.
      const step = e.ctrlKey ? -e.deltaY * 0.012 : -e.deltaY * 0.0025;
      zoomAround(Math.max(-1, Math.min(1, step)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAround]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view) return;
    if ((e.target as HTMLElement).closest('button')) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy, moved: false, id: e.pointerId };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !view) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    d.moved = true;
    const s = worldSize(view.zoom);
    setView(clampView({ cx: d.cx - dx / s, cy: d.cy - dy / s, zoom: view.zoom }));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (!d.moved) onSelect(null); // a click on the map itself closes the panel
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!view) return;
    const s = worldSize(view.zoom);
    const step = 80 / s;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[e.key]) {
      e.preventDefault();
      setView(clampView({ cx: view.cx + moves[e.key][0], cy: view.cy + moves[e.key][1], zoom: view.zoom }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomCentre(1);
    } else if (e.key === '-') {
      e.preventDefault();
      zoomCentre(-1);
    }
  };

  const selectedSet = useMemo(() => new Set(selected ?? []), [selected]);

  // When the panel opens over the pin that opened it, slide the map so the pin
  // sits in the middle of what's still showing.
  const selectedKey = selected?.join(',') ?? '';
  useEffect(() => {
    if (!selectedKey || !view || !size.width) return;
    const ids = new Set(selectedKey.split(','));
    const c = clusters.find((k) => k.ids.some((id) => ids.has(id)));
    if (!c) return;
    const visibleRight = size.width - insetRight;
    const margin = 48;
    const hidden = c.sx > visibleRight - margin || c.sx < margin || c.sy < insetTop + 90 || c.sy > size.height - margin;
    if (!hidden) return;
    const s = worldSize(view.zoom);
    const tx = visibleRight / 2;
    const ty = insetTop + (size.height - insetTop) / 2 + 30;
    const from = { cx: view.cx, cy: view.cy };
    // cx may sit on the far side of the wrap from the pin's copy; toScreen
    // already picked the nearest copy, so offsets in screen space are safe.
    const to = { cx: view.cx + (c.sx - tx) / s, cy: view.cy + (c.sy - ty) / s };
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      setView(clampView({ ...to, zoom: view.zoom }));
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 260);
      const e = 1 - Math.pow(1 - t, 3);
      setView(clampView({ cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, zoom: view.zoom }));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // Only when the selection or the panel changes — not on every pan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, insetRight]);

  return (
    <div
      ref={wrapRef}
      className="world-map"
      role="application"
      aria-label="Map of places you've written. Drag to move, scroll to zoom."
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { drag.current = null; }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const r = e.currentTarget.getBoundingClientRect();
        zoomAround(1, e.clientX - r.left, e.clientY - r.top);
      }}
      onKeyDown={onKeyDown}
    >
      <canvas ref={canvasRef} className="world-map-canvas" style={{ width: size.width, height: size.height }} />
      <div className="world-map-pins">
        {clusters.map((c) => {
          const isSelected = c.ids.some((id) => selectedSet.has(id));
          const label = `${c.ids.length === 1 ? '1 entry' : `${c.ids.length} entries`} near ${c.label}`;
          // A pin shows the newest photo taken there, or a star when there's none.
          return (
            <button
              key={c.key}
              type="button"
              className={`${c.photo ? 'map-pin-photo' : 'map-pin-star'} ${isSelected ? 'is-selected' : ''}`}
              style={{ left: c.sx, top: c.sy }}
              onClick={() => onSelect(c.ids)}
              aria-label={label}
              title={c.label}
            >
              {c.photo ? <img src={c.photo.url} alt="" draggable={false} /> : <Star size={15} />}
              {c.ids.length > 1 && <span className="map-pin-count">{c.ids.length}</span>}
            </button>
          );
        })}
      </div>
      <div className="world-map-controls" style={{ top: insetTop + 8 }}>
        <button type="button" className="glass-btn" onClick={fitAll} aria-label="Show all places" title="Show all places">
          <LocationArrow size={18} />
        </button>
        <div className="glass-capsule is-vertical" role="group" aria-label="Zoom">
          <button type="button" className="capsule-btn" onClick={() => zoomCentre(1)} aria-label="Zoom in" title="Zoom in">
            <Plus size={18} />
          </button>
          <button type="button" className="capsule-btn" onClick={() => zoomCentre(-1)} aria-label="Zoom out" title="Zoom out">
            <Minus size={18} />
          </button>
        </div>
      </div>
      <span className="world-map-credit">Natural Earth · GeoNames</span>
    </div>
  );
}
