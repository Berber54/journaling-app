import React, { useEffect, useMemo, useState } from 'react';
import { project } from '../lib/geo';
import { fitView, renderMapImage, toScreen } from '../lib/mapRender';
import { Star } from './Icons';

/** The page's resolved appearance, kept current (useAppearance writes it). */
export function usePageTheme(): 'light' | 'dark' {
  const read = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
  const [theme, setTheme] = useState<'light' | 'dark'>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return theme;
}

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
  className?: string;
  children?: React.ReactNode;
}

/**
 * A still map: the sidebar's Places card, the map tile on an entry card, the
 * preview in the location picker. Rendered once to an image and cached.
 */
export function MapThumb({ points, width, height, zoom = 6, maxZoom = 8, labels = 5, pins = true, className = '', children }: MapThumbProps) {
  const theme = usePageTheme();
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join(';');
  const view = useMemo(() => {
    if (points.length <= 1) {
      const p = points[0] ? project(points[0].lon, points[0].lat) : { x: 0.5, y: 0.42 };
      return { cx: p.x, cy: p.y, zoom: points.length ? zoom : 0.6 };
    }
    return fitView(points, width, height, 26, maxZoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, width, height, zoom, maxZoom]);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    renderMapImage({ ...view, width, height }, theme, labels).then((url) => {
      if (active) setSrc(url);
    });
    return () => { active = false; };
  }, [view, width, height, theme, labels]);

  const shown = pins ? points.slice(0, 12) : [];
  return (
    <div className={`map-thumb ${className}`} style={{ width, height }}>
      {src && <img src={src} alt="" draggable={false} />}
      {shown.map((p, i) => {
        const w = project(p.lon, p.lat);
        const { sx, sy } = toScreen({ ...view, width, height, dpr: 1 }, w.x, w.y);
        return (
          <span key={i} className="map-thumb-pin" style={{ left: sx, top: sy }} aria-hidden="true">
            <Star size={11} />
          </span>
        );
      })}
      {children}
    </div>
  );
}
