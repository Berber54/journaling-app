import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import { digestEntry } from '../lib/entryDigest';
import { fold } from '../lib/fold';
import { monthHeader } from '../lib/dates';
import { THIS_DEVICE, keys } from '../lib/platform';
import { EntryCard, orderedMedia } from './EntryCard';
import { entryMenuItems } from './EntryMenus';
import { Menu, pointRect, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import { ArrowUturnLeft, Bookmark, Butterfly, Ellipsis, Grid, MapPin, PhotoStack, Plus, Search, Share, Sparkles, Trash, Xmark } from './Icons';
import '../styles/timeline.css';

/** What the list is narrowed to inside the chosen journal, from the ••• menu. */
export type EntryFilter = 'all' | 'bookmarked' | 'media' | 'places';

const FILTER_TITLES: Record<EntryFilter, string> = {
  all: '',
  bookmarked: 'Bookmarked',
  media: 'Photos & Videos',
  places: 'Places',
};

const RECENTLY_DELETED_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "29 days" — what's left before a deleted entry is gone for good. */
function daysLeft(deletedAt: string, now = Date.now()): string {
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
  /** Shown first in the toolbar: the sidebar button, when the sidebar is hidden. */
  leading?: React.ReactNode;
  /** Names this list (which journal, which filter). */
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

function EmptyState({ icon, iconClass = '', title, text, children }: { icon: React.ReactNode; iconClass?: string; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <span className={`empty-state-icon ${iconClass}`}>{icon}</span>
      <span className="empty-state-title">{title}</span>
      <span className="empty-state-text">{text}</span>
      {children}
    </div>
  );
}

/** About how tall a card is, for months whose cards haven't been shown yet. */
const USUAL_CARD_HEIGHT = 190;

interface MonthProps {
  /** Its heading, if it has one. */
  label: string | null;
  /** What a screen reader calls it. */
  name: string;
  entryCount: number;
  /** On screen as soon as the list is. */
  isAtTop: boolean;
  renderCards: () => React.ReactNode;
}

/**
 * A month of the list. It has its cards only while it's near the screen; farther
 * away it's a gap of the same height. (With a few years of entries, building all
 * the cards at once would take seconds.)
 */
function Month({ label, name, entryCount, isAtTop, renderCards }: MonthProps) {
  const ref = useRef<HTMLElement | null>(null);
  const [gap, setGap] = useState(isAtTop ? 0 : entryCount * USUAL_CARD_HEIGHT); // in px; 0 while it has its cards
  useLayoutEffect(() => {
    const month = ref.current!;
    const watcher = new IntersectionObserver(
      (changes) => {
        const { isIntersecting, boundingClientRect } = changes[changes.length - 1];
        setGap(isIntersecting ? 0 : boundingClientRect.height);
      },
      { root: month.closest('.pane-scroll'), rootMargin: '1500px' }
    );
    watcher.observe(month);
    return () => watcher.disconnect();
  }, []);
  return (
    <section ref={ref} className="timeline-group" style={{ height: gap || undefined }} aria-label={name}>
      {label && <h2 className="timeline-month">{label}</h2>}
      {gap === 0 && renderCards()}
    </section>
  );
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
    const needle = fold(query);
    const list = entries
      .filter((e) => {
        if (deletedMode) return true;
        if (filter === 'bookmarked') return !!e.bookmarked;
        if (filter === 'media') return (mediaByEntry.get(e.id)?.length ?? 0) > 0;
        if (filter === 'places') return !!e.location;
        return true;
      })
      .filter((e) => !needle || digestEntry(e).haystack.includes(needle) || fold(`${e.location?.name ?? ''} ${e.location?.detail ?? ''}`).includes(needle));
    // Recently Deleted lists by deletion, most recent first.
    return deletedMode
      ? list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      : list.sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime());
  }, [entries, filter, mediaByEntry, query, deletedMode]);

  // Month sections, newest first. The current month needs no heading — it's
  // simply the top of the list, as in Journal (unless an entry is dated ahead).
  const groups = useMemo(() => {
    if (deletedMode) return [{ key: 'deleted', label: null as string | null, cardsBefore: 0, entries: visible }];
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${now.getMonth()}`;
    const out: { key: string; label: string | null; cardsBefore: number; entries: JournalEntry[] }[] = [];
    visible.forEach((e, i) => {
      const d = new Date(e.journal_date);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      let group = out[out.length - 1];
      if (!group || group.key !== key) {
        group = { key, label: key === thisMonth && !group ? null : monthHeader(d, now), cardsBefore: i, entries: [] };
        out.push(group);
      }
      group.entries.push(e);
    });
    return out;
  }, [visible, deletedMode]);

  // Another list starts at its top. (Closing an entry also runs this, but then it's still the same list.)
  const shownList = useRef(listKey);
  useLayoutEffect(() => {
    if (shownList.current === listKey) return;
    shownList.current = listKey;
    scrollRef.current?.scrollTo(0, 0);
  }, [listKey]);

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
      return entryMenuItems(entry, notebooks, notebookOf(entry).id, { onOpen, onToggleBookmark, onExport, onMove, onDelete });
    },
    [byId, deletedMode, notebooks, notebookOf, onOpen, onToggleBookmark, onExport, onMove, onDelete, onRestore, onPurge]
  );

  const openCardMenu = useCallback(
    (id: string, at: { x: number; y: number } | Element) => {
      // A right-click opens the menu at the pointer; the ••• button, under itself.
      const button = at instanceof Element ? at : null;
      setMenu({
        anchor: at instanceof Element ? rectOf(at) : pointRect(at.x, at.y),
        items: entryMenu(id),
        opener: button,
        placement: button ? 'bottom-end' : 'bottom-start',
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

  /** What an empty list shows, depending on why it's empty. */
  const emptyState = (): React.ReactNode => {
    if (searching) return <EmptyState icon={<Search size={44} strokeWidth={1.6} />} title="No Results" text={`No entries match “${query.trim()}”.`} />;
    if (deletedMode) return (
      <EmptyState
        icon={<Trash size={46} strokeWidth={1.6} />}
        title="No Recently Deleted Entries"
        text={`Deleted entries stay here for ${RECENTLY_DELETED_DAYS} days, then they’re gone for good.`}
      />
    );
    if (entries.length === 0) return (
      <EmptyState
        icon={<Butterfly size={76} />}
        iconClass="timeline-empty-mark"
        title="Start Journaling"
        text={`Write about your day, your thoughts, or the moments you want to remember. Your entries stay private on ${THIS_DEVICE}.`}
      >
        <div className="empty-state-actions">
          <button type="button" className="btn btn-primary btn-large" onClick={onNew}>
            <Plus size={18} strokeWidth={2.4} /> New Entry
          </button>
          <button type="button" className="btn btn-secondary btn-large" onClick={onSuggestions}>
            <Sparkles size={18} /> Suggestions
          </button>
        </div>
      </EmptyState>
    );
    if (filter === 'bookmarked') return (
      <EmptyState
        icon={<Bookmark size={46} strokeWidth={1.6} />}
        title="No Bookmarked Entries"
        text="Bookmark an entry from its ••• menu to keep it close at hand."
      />
    );
    if (filter === 'places') return (
      <EmptyState
        icon={<MapPin size={46} strokeWidth={1.6} />}
        title="No Entries with Places"
        text="Add a location to an entry with the pin in its toolbar."
      />
    );
    return (
      <EmptyState
        icon={<PhotoStack size={46} strokeWidth={1.6} />}
        title="No Photos or Videos"
        text="Entries with photos and videos will appear here."
      />
    );
  };

  return (
    <div className="pane timeline-pane">
      <div
        ref={scrollRef}
        className="pane-scroll"
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}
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
                  if (e.key === 'Escape' && !e.nativeEvent.isComposing && query) {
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

          {visible.length === 0 && emptyState()}

          {groups.map((group) => (
            <Month
              key={group.key}
              label={group.label}
              name={group.label ?? (deletedMode ? 'Recently deleted' : 'This month')}
              entryCount={group.entries.length}
              isAtTop={group.cardsBefore < 12}
              renderCards={() => group.entries.map((entry) => {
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
            />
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
