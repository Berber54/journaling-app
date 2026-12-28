import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { EntryLocation } from '../../shared/types';
import { fold } from '../lib/fold';
import { loadGazetteer, locationFromPoint, placeDetail, searchPlaces, type Gazetteer } from '../lib/geo';
import { Popover, type AnchorRect } from './Popover';
import { MapThumb } from './MapThumb';
import { MapPin, Pencil, Photo, Search, Trash } from './Icons';
import { THIS_DEVICE } from '../lib/platform';

interface LocationPickerProps {
  anchor: AnchorRect;
  current: EntryLocation | null;
  /** GPS positions read from the entry's own photos. */
  photoPoints: { lat: number; lon: number }[];
  onPick: (location: EntryLocation | null) => void;
  onClose: () => void;
  ignore?: Element | null;
}

/**
 * Where an entry was written. Search runs over the town list that ships with
 * the app, so typing a place never sends it anywhere; photos taken with
 * location on are offered first.
 */
export default function LocationPicker({ anchor, current, photoPoints, onPick, onClose, ignore }: LocationPickerProps) {
  const [query, setQuery] = useState('');
  const [gazetteer, setGazetteer] = useState<Gazetteer | null>(null);
  const [fromPhotos, setFromPhotos] = useState<EntryLocation[]>([]);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let live = true;
    loadGazetteer().then((g) => live && setGazetteer(g));
    return () => { live = false; };
  }, []);

  const pointsKey = photoPoints.map((p) => `${p.lat},${p.lon}`).join(';');
  useEffect(() => {
    let live = true;
    Promise.all(photoPoints.slice(0, 6).map((p) => locationFromPoint(p.lat, p.lon))).then((list) => {
      if (!live) return;
      const seen = new Set<string>();
      setFromPhotos(list.filter((l) => !seen.has(l.name) && seen.add(l.name)));
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointsKey]);

  const results = useMemo(() => (gazetteer && query.trim() ? searchPlaces(gazetteer, query, 7) : []), [gazetteer, query]);
  const trimmed = query.trim();
  const canRename = !!current && trimmed.length > 0 && trimmed !== current.name;

  type Option = { key: string; label: string; detail: string; icon: React.ReactNode; pick: () => void };
  const rename: Option[] = canRename
    ? [{
        key: 'rename',
        label: `Rename to “${trimmed}”`,
        detail: 'Keeps the spot on the map',
        icon: <Pencil size={16} />,
        pick: () => onPick({ ...current, name: trimmed.slice(0, 200) }),
      }]
    : [];
  const towns: Option[] = results.map((p) => ({
    key: `${p.name}|${p.lat}|${p.lon}`,
    label: p.name,
    detail: placeDetail(p),
    icon: <MapPin size={16} />,
    pick: () => onPick({ name: p.name, detail: placeDetail(p), lat: p.lat, lon: p.lon }),
  }));
  // Enter picks the first option: the town, if its name was typed in full ("Paris" or "Paris, Texas").
  const isTownName = results.length > 0 && fold(results[0].name) === fold(trimmed.split(',')[0]);
  const options: Option[] = [
    ...(isTownName ? [...towns, ...rename] : [...rename, ...towns]),
    ...(!trimmed
      ? fromPhotos.map((l) => ({
          key: `photo|${l.lat}|${l.lon}`,
          label: l.name,
          detail: l.detail ? `From a photo · ${l.detail}` : 'From a photo',
          icon: <Photo size={16} />,
          pick: () => onPick(l),
        }))
      : []),
  ];

  useEffect(() => { setActive(0); }, [query]);

  /** Highlight another option with the arrow keys, scrolling to it if need be. */
  const moveTo = (index: number) => {
    const next = Math.max(0, Math.min(options.length - 1, index));
    setActive(next);
    listRef.current?.children[next]?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <Popover anchor={anchor} placement="bottom-start" onClose={onClose} ignore={ignore} className="location-picker" ariaLabel="Location">
      {current && (
        <div className="location-current">
          <MapThumb points={[current]} width={292} height={110} zoom={7.5} labels={4} />
          <div className="location-current-row">
            <div className="location-current-text">
              <span className="location-current-name">{current.name}</span>
              {current.detail && <span className="location-current-detail">{current.detail}</span>}
            </div>
            <button type="button" className="btn btn-secondary btn-small" onClick={() => onPick(null)} title="Remove location">
              <Trash size={14} /> Remove
            </button>
          </div>
        </div>
      )}

      <label className="location-search">
        <Search size={16} strokeWidth={2.1} />
        <input
          data-autofocus
          type="search"
          value={query}
          placeholder={current ? 'Search to change, or type a new name' : 'Search for a town or city'}
          aria-label="Search places"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              moveTo(active + 1);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              moveTo(active - 1);
            } else if (e.key === 'Enter' && !e.nativeEvent.isComposing && options[active]) {
              e.preventDefault();
              options[active].pick();
            }
          }}
        />
      </label>

      <div ref={listRef} className="location-results" role="listbox" aria-label="Places">
        {options.map((o, i) => (
          <button
            key={o.key}
            type="button"
            role="option"
            aria-selected={i === active}
            className={`location-option ${i === active ? 'is-active' : ''}`}
            onMouseMove={() => setActive(i)} // not onMouseEnter: that also comes when the list changes under a resting mouse
            onClick={o.pick}
          >
            <span className="location-option-icon">{o.icon}</span>
            <span className="location-option-text">
              <span className="location-option-label">{o.label}</span>
              {o.detail && <span className="location-option-detail">{o.detail}</span>}
            </span>
          </button>
        ))}
        {trimmed && gazetteer && options.length === 0 && (
          <div className="location-none">No towns match “{trimmed}”.</div>
        )}
        {!trimmed && options.length === 0 && !current && (
          <div className="location-none">Type a town or city. Photos taken with location on are suggested here.</div>
        )}
      </div>
      <div className="location-credit">Places from GeoNames · stays on {THIS_DEVICE}</div>
    </Popover>
  );
}
