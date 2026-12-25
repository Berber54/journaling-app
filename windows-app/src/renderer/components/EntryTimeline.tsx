import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry, JournalMedia } from '../../shared/types';
import { digestEntry, foldForSearch } from '../lib/entryDigest';
import { monthHeader } from '../lib/dates';
import { EntryCard } from './EntryCard';
import { Menu, pointRect, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import {
  Bookmark,
  BookmarkFill,
  Butterfly,
  Ellipsis,
  Grid,
  Pencil,
  PhotoStack,
  Plus,
  Search,
  Share,
  Trash,
  Xmark,
} from './Icons';
import '../styles/timeline.css';

export type Collection = 'all' | 'bookmarked' | 'media';

const TITLES: Record<Collection, string> = {
  all: 'All Entries',
  bookmarked: 'Bookmarked',
  media: 'Photos & Videos',
};

interface EntryTimelineProps {
  entries: JournalEntry[];
  collection: Collection;
  onSelectCollection: (c: Collection) => void;
  mediaByEntry: Map<string, JournalMedia[]>;
  bookmarks: Set<string>;
  showPreviews: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  /** Shown first in the toolbar — the sidebar button, when the sidebar is hidden. */
  leading?: React.ReactNode;
  /** Where the list was scrolled to, kept across opening and closing entries. */
  scrollMemory: React.MutableRefObject<number>;
  onOpen: (id: string) => void;
  onNew: () => void;
  onToggleBookmark: (id: string) => void;
  onExport: (ids: string[]) => void;
  onDelete: (id: string) => void;
}

/**
 * Photos and videos in the order the entry shows them, then any the text
 * doesn't place (an older entry's gallery) — what the card collage draws.
 */
function orderedMedia(figureIds: string[], media: JournalMedia[] | undefined): JournalMedia[] {
  if (!media || media.length === 0) return [];
  const byId = new Map(media.map((m) => [m.id, m]));
  const out: JournalMedia[] = [];
  for (const id of figureIds) {
    const m = byId.get(id);
    if (m) {
      out.push(m);
      byId.delete(id);
    }
  }
  return out.concat([...byId.values()]);
}

export default function EntryTimeline({
  entries,
  collection,
  onSelectCollection,
  mediaByEntry,
  bookmarks,
  showPreviews,
  query,
  onQueryChange,
  searchRef,
  leading,
  scrollMemory,
  onOpen,
  onNew,
  onToggleBookmark,
  onExport,
  onDelete,
}: EntryTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState<{ anchor: AnchorRect; items: MenuEntry[]; opener: Element | null; placement: 'bottom-start' | 'bottom-end' } | null>(null);

  const visible = useMemo(() => {
    const needle = foldForSearch(query.trim());
    return entries
      .filter((e) => !e.deleted)
      .filter((e) => {
        if (collection === 'bookmarked') return bookmarks.has(e.id);
        if (collection === 'media') return (mediaByEntry.get(e.id)?.length ?? 0) > 0;
        return true;
      })
      .filter((e) => !needle || digestEntry(e).haystack.includes(needle))
      .sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime());
  }, [entries, collection, bookmarks, mediaByEntry, query]);

  // Month sections, newest first. The current month needs no heading — it's
  // simply the top of the list, as in Journal.
  const groups = useMemo(() => {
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
  }, [visible]);

  // Come back to the same place in the list after closing an entry.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = scrollMemory.current;
    setScrolled(el.scrollTop > 2);
    // Only on mount: switching collections resets the memory explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastCollection = useRef(collection);
  useLayoutEffect(() => {
    if (lastCollection.current === collection) return;
    lastCollection.current = collection;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    scrollMemory.current = 0;
  }, [collection, scrollMemory]);

  const entryMenu = useCallback(
    (id: string): MenuEntry[] => {
      const marked = bookmarks.has(id);
      return [
        { label: 'Edit Entry', icon: <Pencil size={17} />, onSelect: () => onOpen(id) },
        {
          label: marked ? 'Remove Bookmark' : 'Bookmark',
          icon: marked ? <BookmarkFill size={17} /> : <Bookmark size={17} />,
          onSelect: () => onToggleBookmark(id),
        },
        { label: 'Export Entry…', icon: <Share size={17} />, onSelect: () => onExport([id]) },
        { kind: 'separator' },
        { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: () => onDelete(id) },
      ];
    },
    [bookmarks, onOpen, onToggleBookmark, onExport, onDelete]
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
    const items: MenuEntry[] = [
      { kind: 'header', label: 'Show' },
      { label: 'All Entries', icon: <Grid size={17} />, checked: collection === 'all', onSelect: () => onSelectCollection('all') },
      { label: 'Bookmarked', icon: <Bookmark size={17} />, checked: collection === 'bookmarked', onSelect: () => onSelectCollection('bookmarked') },
      { label: 'Photos & Videos', icon: <PhotoStack size={17} />, checked: collection === 'media', onSelect: () => onSelectCollection('media') },
      { kind: 'separator' },
      {
        label: visible.length === 1 ? 'Export This Entry…' : `Export ${visible.length} Entries…`,
        icon: <Share size={17} />,
        disabled: visible.length === 0,
        onSelect: () => onExport(visible.map((e) => e.id)),
      },
    ];
    setMenu((m) => (m?.opener === opener ? null : { anchor: rectOf(opener), items, opener, placement: 'bottom-end' }));
  };

  const title = TITLES[collection];
  const countLabel = `${visible.length.toLocaleString('en-US')} ${visible.length === 1 ? 'Entry' : 'Entries'}`;
  const searching = query.trim() !== '';

  const totalLive = entries.filter((e) => !e.deleted).length;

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
    } else if (totalLive === 0) {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon timeline-empty-mark"><Butterfly size={76} /></span>
          <span className="empty-state-title">Start Journaling</span>
          <span className="empty-state-text">
            Write about your day, your thoughts, or the moments you want to remember. Your entries stay private on
            this PC.
          </span>
          <button type="button" className="btn btn-primary btn-large" onClick={onNew}>
            <Plus size={18} strokeWidth={2.4} /> New Entry
          </button>
        </div>
      );
    } else if (collection === 'bookmarked') {
      empty = (
        <div className="empty-state">
          <span className="empty-state-icon"><Bookmark size={46} strokeWidth={1.6} /></span>
          <span className="empty-state-title">No Bookmarked Entries</span>
          <span className="empty-state-text">Bookmark an entry from its ••• menu to keep it close at hand.</span>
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
            <span className="toolbar-title">{title}</span>
          </div>
          <div className="toolbar-end">
            <button
              type="button"
              className={`glass-btn ${menu && menu.opener && menu.items[0]?.kind === 'header' ? 'is-active' : ''}`}
              onClick={(e) => openFilterMenu(e.currentTarget)}
              aria-label="Filter and export"
              title="Filter and export"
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
            <h1 className="large-title">{searching ? 'Results' : title}</h1>
            <p className="large-subtitle">{countLabel}</p>
          </div>

          {empty}

          {groups.map((group) => (
            <section key={group.key} className="timeline-group" aria-label={group.label ?? 'This month'}>
              {group.label && <h2 className="timeline-month">{group.label}</h2>}
              {group.entries.map((entry) => {
                const digest = digestEntry(entry);
                return (
                  <EntryCard
                    key={entry.id}
                    entry={entry}
                    digest={digest}
                    media={orderedMedia(digest.figureIds, mediaByEntry.get(entry.id))}
                    bookmarked={bookmarks.has(entry.id)}
                    showPreview={showPreviews}
                    onOpen={onOpen}
                    onMenu={openCardMenu}
                  />
                );
              })}
            </section>
          ))}
        </div>
      </div>

      <button type="button" className="fab" onClick={onNew} aria-label="New entry" title="New entry (Ctrl+N)">
        <Plus size={26} strokeWidth={2.4} />
      </button>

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
