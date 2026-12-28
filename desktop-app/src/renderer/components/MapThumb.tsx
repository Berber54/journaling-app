import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { project } from '../lib/geo';
import { fitView, renderMapImage, toScreen } from '../lib/mapRender';
import { Star } from './Icons';

const pageTheme = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');

function onThemeChange(callback: () => void): () => void {
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

/**
 * The page's resolved appearance, kept current (useAppearance writes it). Also
 * for the list under an open entry: it's looked at again when the list comes back.
 */
export const usePageTheme = () => useSyncExternalStore(onThemeChange, pageTheme);

interface MapThumbProps {
  points: { lat: number; lon: number }[];
  width: number;
  height: number;
  /** Zoom used when there's a single point (or none). */
  zoom?: number;
  maxZoom?: number;
  labels?: number;
  /** Draw a pin on each point (at most a few). */
  pins?: boolean;
  /** The size of a heading over the top-left corner, for town names to keep clear of. */
  heading?: { w: number; h: number };
  className?: string;
  children?: React.ReactNode;
}

/**
 * A still map: the sidebar's Places card, the map tile on an entry card, the
 * preview in the location picker. Rendered once to an image and cached.
 */
export function MapThumb({ points, width, height, zoom = 6, maxZoom = 8, labels = 5, pins = true, heading, className = '', children }: MapThumbProps) {
  const theme = usePageTheme();
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');
  const { view, pinsAt } = useMemo(() => {
    let part = { cx: 0.5, cy: 0.42, zoom: 0.6 }; // the whole world, with no points
    if (points.length === 1) {
      const { x, y } = project(points[0].lon, points[0].lat);
      part = { cx: x, cy: y, zoom };
    } else if (points.length > 1) {
      part = fitView(points, width, height, 26, maxZoom);
    }
    const view = { ...part, width, height };
    const pinsAt = points.slice(0, pins ? 12 : 0).map((p) => {
      const { x, y } = project(p.lon, p.lat);
      return toScreen({ ...view, dpr: 1 }, x, y);
    });
    return { view, pinsAt };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, width, height, zoom, maxZoom, pins]);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const avoid = pinsAt.map(({ sx, sy }) => ({ x: sx - 14, y: sy - 14, w: 28, h: 28 }));
    if (heading) avoid.push({ x: 0, y: 0, ...heading });
    renderMapImage(view, theme, labels, avoid).then((url) => {
      if (active) setSrc(url);
    });
    return () => { active = false; };
  }, [view, pinsAt, theme, labels, heading]);

  return (
    <div className={`map-thumb ${className}`} style={{ width, height }}>
      {src && <img src={src} alt="" draggable={false} />}
      {pinsAt.map(({ sx, sy }, i) => (
        <span key={i} className="map-thumb-pin" style={{ left: sx, top: sy }} aria-hidden="true">
          <Star size={11} />
        </span>
      ))}
      {children}
    </div>
  );
}
