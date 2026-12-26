import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import { digestEntry, foldForSearch } from '../lib/entryDigest';
import { monthHeader } from '../lib/dates';
import { notebookColor } from '../lib/notebooks';
import { EntryCard, orderedMedia } from './EntryCard';
import { JournalGlyph } from './JournalIcons';
import { Menu, pointRect, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import {
  ArrowUturnLeft,
  Bookmark,
  BookmarkFill,
  Butterfly,
  Ellipsis,
  Grid,
  MapPin,
  Pencil,
  PhotoStack,
  Plus,
  Search,
  Share,
  Sparkles,
  Trash,
  Xmark,
} from './Icons';
import '../styles/timeline.css';
import { THIS_DEVICE, keys } from '../lib/platform';

/** What the list is narrowed to inside the chosen journal, from the ••• menu. */
export type EntryFilter = 'all' | 'bookmarked' | 'media' | 'places';

const FILTER_TITLES: Record<EntryFilter, string> = {
  all: '',
  bookmarked: 'Bookmarked',
  media: 'Photos & Videos',
  places: 'Places',
};

export const RECENTLY_DELETED_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "29 days" — what's left before a deleted entry is gone for good. */
export function daysLeft(deletedAt: string, now = Date.now()): string {
  const left = Math.ceil((new Date(deletedAt).getTime() + RECENTLY_DELETED_DAYS * DAY_MS - now) / DAY_MS);
  const n = Math.max(1, Math.min(RECENTLY_DELETED_DAYS, left));
  return n === 1 ? '1 day' : `${n} days`;
}

interface EntryTimelineProps {
  mode: 'entries' | 'deleted';
  entries: JournalEntry[];
  /** "All Entries", or the journal's name. */
  title: string;
  filter: EntryFilter;
  onFilterChange: (f: EntryFilter) => void;
  mediaByEntry: Map<string, JournalMedia[]>;
  notebooks: Notebook[];
  notebookOf: (entry: JournalEntry) => Notebook;
  showPreviews: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  /** Shown first in the toolbar — the sidebar button, when the sidebar is hidden. */
  leading?: React.ReactNode;
  /** Where the list was scrolled to, kept across opening and closing entries. */
  scrollMemory: React.MutableRefObject<number>;
  /** Changes when the list is a different one (journal, filter): scroll resets. */
  listKey: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onSuggestions: () => void;
  onToggleBookmark: (id: string) => void;
  onMove: (id: string, notebookId: string) => void;
  onExport: (ids: string[]) => void;
  onDelete: (id: string) => void;
  onRestore: (ids: string[]) => void;
  onPurge: (ids: string[]) => void;
}

/** "Journal" menu section: one checked row per journal. */
export function moveItems(notebooks: Notebook[], current: string, onMove: (notebookId: string) => void): MenuEntry[] {
  if (notebooks.length < 2) return [];
  return [
    { kind: 'header', label: 'Journal' },
    ...notebooks.map(
      (nb): MenuEntry => ({
        label: nb.name,
        icon: (
          <span style={{ color: notebookColor(nb.color), display: 'inline-flex' }}>
            <JournalGlyph icon={nb.icon} size={16} />
          </span>
        ),
        checked: nb.id === current,
        onSelect: () => { if (nb.id !== current) onMove(nb.id); },
      })
    ),
    { kind: 'separator' },
  ];
}

export default function EntryTimeline({
  mode,
  entries,
  title,
  filter,
  onFilterChange,
  mediaByEntry,
  notebooks,
  notebookOf,
  showPreviews,
  query,
  onQueryChange,
  searchRef,
  leading,
  scrollMemory,
  listKey,
  onOpen,
  onNew,
  onSuggestions,
  onToggleBookmark,
  onMove,
  onExport,
  onDelete,
  onRestore,
  onPurge,
}: EntryTimelineProps) {
  const deletedMode = mode === 'deleted';
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState<{ anchor: AnchorRect; items: MenuEntry[]; opener: Element | null; placement: 'bottom-start' | 'bottom-end'; filter?: boolean } | null>(null);

  const visible = useMemo(() => {
    const needle = foldForSearch(query.trim());
    const list = entries
      .filter((e) => {
        if (deletedMode) return true;
        if (filter === 'bookmarked') return !!e.bookmarked;
        if (filter === 'media') return (mediaByEntry.get(e.id)?.length ?? 0) > 0;
        if (filter === 'places') return !!e.location;
        return true;
      })
      .filter((e) => !needle || digestEntry(e).haystack.includes(needle) || foldForSearch(e.location?.name ?? '').includes(needle));
    // Recently Deleted lists by deletion, most recent first.
    return deletedMode
      ? list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      : list.sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime());
  }, [entries, filter, mediaByEntry, query, deletedMode]);

  // Month sections, newest first. The current month needs no heading — it's
  // simply the top of the list, as in Journal.
  const groups = useMemo(() => {
    if (deletedMode) return [{ key: 'deleted', label: null as string | null, entries: visible }];
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${now.getMonth()}`;
    const out: { key: string; label: string | null; entries: JournalEntry[] }[] = [];
    for (const e of visible) {
      const d = new Date(e.journal_date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let group = out[out.length - 1];
      if (!group || group.key !== key) {
        group = { key, label: key === thisMonth ? null : monthHeader(d, now), entries: [] };
        out.push(group);
      }
      group.entries.push(e);
    }
    return out;
  }, [visible, deletedMode]);

  // Come back to the same place in the list after closing an entry.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = scrollMemory.current;
    setScrolled(el.scrollTop > 2);
    // Only on mount: switching lists resets the memory explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastKey = useRef(listKey);
  useLayoutEffect(() => {
    if (lastKey.current === listKey) return;
    lastKey.current = listKey;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    scrollMemory.current = 0;
  }, [listKey, scrollMemory]);

  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);

  const entryMenu = useCallback(
    (id: string): MenuEntry[] => {
      const entry = byId.get(id);
      if (!entry) return [];
      if (deletedMode) {
        return [
          { label: 'Recover', icon: <ArrowUturnLeft size={17} />, onSelect: () => onRestore([id]) },
          { kind: 'separator' },
          { label: 'Delete Now', icon: <Trash size={17} />, destructive: true, onSelect: () => onPurge([id]) },
        ];
      }
      const marked = !!entry.bookmarked;
      return [
        { label: 'Edit Entry', icon: <Pencil size={17} />, onSelect: () => onOpen(id) },
        {
          label: marked ? 'Remove Bookmark' : 'Bookmark',
          icon: marked ? <BookmarkFill size={17} /> : <Bookmark size={17} />,
          onSelect: () => onToggleBookmark(id),
        },
        { label: 'Export Entry…', icon: <Share size={17} />, onSelect: () => onExport([id]) },
        { kind: 'separator' },
        ...moveItems(notebooks, notebookOf(entry).id, (nb) => onMove(id, nb)),
        { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: () => onDelete(id) },
      ];
    },
    [byId, deletedMode, notebooks, notebookOf, onOpen, onToggleBookmark, onExport, onMove, onDelete, onRestore, onPurge]
  );

  const openCardMenu = useCallback(
    (id: string, at: { x: number; y: number } | Element) => {
      const isPoint = !(at instanceof Element);
      setMenu({
        anchor: isPoint ? pointRect((at as { x: number; y: number }).x, (at as { x: number; y: number }).y) : rectOf(at as Element),
        items: entryMenu(id),
        opener: isPoint ? null : (at as Element),
        placement: isPoint ? 'bottom-start' : 'bottom-end',
      });
    },
    [entryMenu]
  );

  const openFilterMenu = (opener: HTMLElement) => {
    const ids = visible.map((e) => e.id);
    const items: MenuEntry[] = deletedMode
      ? [
          { label: 'Recover All', icon: <ArrowUturnLeft size={17} />, disabled: ids.length === 0, onSelect: () => onRestore(ids) },
          { kind: 'separator' },
          { label: 'Delete All', icon: <Trash size={17} />, destructive: true, disabled: ids.length === 0, onSelect: () => onPurge(ids) },
        ]
      : [
          { kind: 'header', label: 'Show' },
          { label: 'All Entries', icon: <Grid size={17} />, checked: filter === 'all', onSelect: () => onFilterChange('all') },
          { label: 'Bookmarked', icon: <Bookmark size={17} />, checked: filter === 'bookmarked', onSelect: () => onFilterChange('bookmarked') },
          { label: 'Photos & Videos', icon: <PhotoStack size={17} />, checked: filter === 'media', onSelect: () => onFilterChange('media') },
          { label: 'Places', icon: <MapPin size={17} />, checked: filter === 'places', onSelect: () => onFilterChange('places') },
          { kind: 'separator' },
          {
            label: visible.length === 1 ? 'Export This Entry…' : `Export ${visible.length} Entries…`,
            icon: <Share size={17} />,
            disabled: visible.length === 0,
            onSelect: () => onExport(ids),
          },
        ];
    setMenu((m) => (m?.opener === opener ? null : { anchor: rectOf(opener), items, opener, placement: 'bottom-end', filter: true }));
  };

  const heading = deletedMode ? 'Recently Deleted' : filter === 'all' ? title : FILTER_TITLES[filter];
  const countLabel = `${visible.length.toLocaleString('en-US')} ${visible.length === 1 ? 'Entry' : 'Entries'}`;
  const searching = query.trim() !== '';
  const now = Date.now();

  let empty: React.ReactNode = null;
  if (visible.length === 0) {
    if (searching) {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><Search size={44} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Results</span>
          <span className="empty-state-text">No entries match “{query.trim()}”.</span>
        </div>
      );
    } else if (deletedMode) {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><Trash size={46} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Recently Deleted Entries</span>
          <span className="empty-state-text">Deleted entries stay here for {RECENTLY_DELETED_DAYS} days, then they’re gone for good.</span>
        </div>
      );
    } else if (entries.length === 0) {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon timeline-empty-mark"><Butterfly size={76} /></span>
          <span className="empty-state-title">Start Journaling</span>
          <span className="empty-state-text">
            Write about your day, your thoughts, or the moments you want to remember. Your entries stay private on{' '}
            {THIS_DEVICE}.
          </span>
          <div className="empty-state-actions">
            <button type="button" className="btn btn-primary btn-large" onClick={onNew}>
              <Plus size={18} strokeWidth={2.4} /> New Entry
            </button>
            <button type="button" className="btn btn-secondary btn-large" onClick={onSuggestions}>
              <Sparkles size={18} /> Suggestions
            </button>
          </div>
        </div>
      );
    } else if (filter === 'bookmarked') {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><Bookmark size={46} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Bookmarked Entries</span>
          <span className="empty-state-text">Bookmark an entry from its ••• menu to keep it close at hand.</span>
        </div>
      );
    } else if (filter === 'places') {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><MapPin size={46} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Entries with Places</span>
          <span className="empty-state-text">Add a location to an entry with the pin in its toolbar.</span>
        </div>
      );
    } else {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><PhotoStack size={46} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Photos or Videos</span>
          <span className="empty-state-text">Entries with photos and videos will appear here.</span>
        </div>
      );
    }
  }

  return (
    <div className="pane timeline-pane">
      <div
        ref={scrollRef}
        className="pane-scroll"
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          scrollMemory.current = top;
          setScrolled(top > 2);
        }}
      >
        <header className={`pane-toolbar titlebar-drag ${scrolled ? 'is-scrolled' : ''}`}>
          <div className="toolbar-start">{leading}</div>
          <div className="toolbar-center">
            <span className="toolbar-title">{heading}</span>
          </div>
          <div className="toolbar-end">
            {!deletedMode && (
              <button
                type="button"
                className="glass-btn"
                onClick={onSuggestions}
                aria-label="Journaling suggestions"
                title="Journaling suggestions"
              >
                <Sparkles size={19} />
              </button>
            )}
            <button
              type="button"
              className={`glass-btn ${menu?.filter ? 'is-active' : ''}`}
              onClick={(e) => openFilterMenu(e.currentTarget)}
              aria-label={deletedMode ? 'Recover or delete' : 'Filter and export'}
              title={deletedMode ? 'Recover or delete' : 'Filter and export'}
            >
              <Ellipsis size={20} />
            </button>
            <label className="search-field">
              <Search size={17} strokeWidth={2.1} />
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="Search"
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && query) {
                    e.preventDefault();
                    onQueryChange('');
                  }
                }}
                aria-label="Search entries"
                spellCheck={false}
              />
              {query && (
                <button type="button" className="search-clear" onClick={() => onQueryChange('')} aria-label="Clear search">
                  <Xmark size={11} strokeWidth={3} />
                </button>
              )}
            </label>
          </div>
        </header>

        <div className="timeline-column">
          <div className="timeline-heading">
            <h1 className="large-title">{searching ? 'Results' : heading}</h1>
            <p className="large-subtitle">
              {deletedMode && !searching
                ? `${countLabel} · Entries are deleted for good after ${RECENTLY_DELETED_DAYS} days`
                : countLabel}
            </p>
          </div>

          {empty}

          {groups.map((group) => (
            <section key={group.key} className="timeline-group" aria-label={group.label ?? (deletedMode ? 'Recently deleted' : 'This month')}>
              {group.label && <h2 className="timeline-month">{group.label}</h2>}
              {group.entries.map((entry) => {
                const digest = digestEntry(entry);
                return (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    digest={digest}
                    media={orderedMedia(digest.figureIds, mediaByEntry.get(entry.id))}
                    notebook={notebookOf(entry)}
                    showPreview={showPreviews}
                    deletedNote={deletedMode ? daysLeft(entry.updated_at, now) : undefined}
                    onOpen={onOpen}
                    onMenu={openCardMenu}
                  />
                );
              })}
            </section>
          ))}
        </div>
      </div>

      {!deletedMode && (
        <button type="button" className="fab" onClick={onNew} aria-label="New entry" title={`New entry (${keys('N')})`}>
          <Plus size={26} strokeWidth={2.4} />
        </button>
      )}

      {menu && (
        <Menu
          anchor={menu.anchor}
          placement={menu.placement}
          items={menu.items}
          onClose={() => setMenu(null)}
          ignore={menu.opener}
        />
      )}
    </div>
  );
}
