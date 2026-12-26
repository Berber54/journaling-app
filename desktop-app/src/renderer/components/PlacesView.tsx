import React, { useCallback, useMemo, useState } from 'react';
import type { JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import { digestEntry } from '../lib/entryDigest';
import WorldMap, { type MapPinData } from './WorldMap';
import { EntryCard, orderedMedia } from './EntryCard';
import { MapPin, Xmark } from './Icons';
import '../styles/places.css';

interface PlacesViewProps {
  entries: JournalEntry[];
  mediaByEntry: Map<string, JournalMedia[]>;
  notebookOf: (entry: JournalEntry) => Notebook;
  showPreviews: boolean;
  leading?: React.ReactNode;
  onOpen: (id: string) => void;
  onMenu: (id: string, anchor: { x: number; y: number } | Element) => void;
}

const PANEL_WIDTH = 380;

/** Journal's Places: every entry with a location, on a map. */
export default function PlacesView({ entries, mediaByEntry, notebookOf, showPreviews, leading, onOpen, onMenu }: PlacesViewProps) {
  const [selected, setSelected] = useState<string[] | null>(null);

  const placed = useMemo(() => entries.filter((e) => e.location), [entries]);

  const pins: MapPinData[] = useMemo(
    () =>
      placed.map((e) => {
        const media = orderedMedia(digestEntry(e).figureIds, mediaByEntry.get(e.id));
        const photo = showPreviews ? media.find((m) => m.kind === 'image' && m.available) ?? null : null;
        return {
          id: e.id,
          lat: e.location!.lat,
          lon: e.location!.lon,
          photo,
          label: e.location!.name,
          time: new Date(e.journal_date).getTime(),
        };
      }),
    [placed, mediaByEntry, showPreviews]
  );

  const panelEntries = useMemo(() => {
    if (!selected) return [];
    const ids = new Set(selected);
    return placed
      .filter((e) => ids.has(e.id))
      .sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime());
  }, [selected, placed]);

  const handleSelect = useCallback((ids: string[] | null) => setSelected(ids && ids.length ? ids : null), []);
  const placeNames = [...new Set(panelEntries.map((e) => e.location!.name))];

  return (
    <div className="pane places-pane">
      <header className="pane-toolbar titlebar-drag places-toolbar">
        <div className="toolbar-start">{leading}</div>
        <div className="toolbar-center">
          <span className="places-title-chip">
            <MapPin size={15} strokeWidth={2.2} /> Places
          </span>
        </div>
        <div className="toolbar-end" />
      </header>

      <WorldMap
        pins={pins}
        selected={selected}
        onSelect={handleSelect}
        insetRight={panelEntries.length ? PANEL_WIDTH + 24 : 0}
        insetTop={52}
      />

      {placed.length === 0 && (
        <div className="places-empty" role="status">
          <span className="places-empty-icon"><MapPin size={34} strokeWidth={1.8} /></span>
          <span className="places-empty-title">No Places Yet</span>
          <span className="places-empty-text">
            Give an entry a location with the pin in its toolbar, or add a photo that was taken with location on —
            it will appear here.
          </span>
        </div>
      )}

      {panelEntries.length > 0 && (
        <aside className="places-panel" style={{ width: PANEL_WIDTH }} aria-label="Entries at this place">
          <header className="places-panel-header">
            <div>
              <div className="places-panel-title">{placeNames.length === 1 ? placeNames[0] : `${placeNames.length} Places`}</div>
              <div className="places-panel-sub">
                {panelEntries.length === 1 ? '1 Entry' : `${panelEntries.length} Entries`}
              </div>
            </div>
            <button type="button" className="glass-btn" onClick={() => setSelected(null)} aria-label="Close" title="Close">
              <Xmark size={15} strokeWidth={2.3} />
            </button>
          </header>
          <div className="places-panel-list">
            {panelEntries.map((entry) => {
              const digest = digestEntry(entry);
              return (
                <EntryCard
                  key={entry.id}
                  entry={entry}
                  digest={digest}
                  media={orderedMedia(digest.figureIds, mediaByEntry.get(entry.id))}
                  notebook={notebookOf(entry)}
                  showPreview={showPreviews}
                  compact
                  onOpen={onOpen}
                  onMenu={onMenu}
                />
              );
            })}
          </div>
        </aside>
      )}
    </div>
  );
}
