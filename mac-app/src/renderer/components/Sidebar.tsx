import React, { useMemo, useRef, useState } from 'react';
import { DEFAULT_NOTEBOOK_ID, type Notebook, type SyncStatus as SyncStatusData } from '../../shared/types';
import type { SidebarInsights } from '../lib/insights';
import { formatCount } from '../lib/insights';
import { notebookColor } from '../lib/notebooks';
import { Menu, pointRect, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import SyncStatus from './SyncStatus';
import { MapThumb } from './MapThumb';
import { distanceKm } from '../lib/geo';
import { JournalGlyph } from './JournalIcons';
import {
  Arrows,
  CalendarFill,
  Ellipsis,
  EntriesGlyph,
  Gear,
  Grid,
  Lock,
  MapPinFill,
  Pencil,
  Plus,
  Share,
  SidebarLeft,
  Sparkles,
  Trash,
} from './Icons';
import '../styles/sidebar.css';
import { LOCK_KEYS, keys } from '../lib/platform';

/** What the main pane shows. A journal is `nb:<id>`. */
export type Section = 'all' | 'insights' | 'places' | 'deleted' | `nb:${string}`;

interface SidebarProps {
  collapsed: boolean;
  section: Section;
  onSelectSection: (section: Section) => void;
  notebooks: Notebook[];
  counts: { all: number; deleted: number; byNotebook: Map<string, number> };
  insights: SidebarInsights;
  /** Every entry's place, for the Places card. */
  places: { lat: number; lon: number }[];
  sync: SyncStatusData;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onExportAll: () => void;
  onLock: () => void;
  onSyncNow: () => void;
  onSuggestions: () => void;
  onNewNotebook: () => void;
  onEditNotebook: (nb: Notebook) => void;
  onDeleteNotebook: (nb: Notebook) => void;
}

function streakUnit(value: number, unit: 'day' | 'week'): string {
  if (unit === 'week') return value === 1 ? 'Week Streak' : 'Weeks Streak';
  return value === 1 ? 'Day Streak' : 'Days Streak';
}

export default function Sidebar({
  collapsed,
  section,
  onSelectSection,
  notebooks,
  counts,
  insights,
  places,
  sync,
  onToggleSidebar,
  onOpenSettings,
  onExportAll,
  onLock,
  onSyncNow,
  onSuggestions,
  onNewNotebook,
  onEditNotebook,
  onDeleteNotebook,
}: SidebarProps) {
  // The card shows the latest place and whatever else is near it — a map of
  // somewhere, as on Journal's card, rather than the whole world with dots.
  const cardPlaces = useMemo(() => {
    const latest = places[0];
    if (!latest) return [];
    return places.filter((p) => distanceKm(latest.lat, latest.lon, p.lat, p.lon) < 900).slice(0, 12);
  }, [places]);

  const [menu, setMenu] = useState<{ anchor: AnchorRect; opener: Element | null; items: MenuEntry[]; label: string } | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);

  const menuItems: MenuEntry[] = [
    { label: 'New Journal…', icon: <Plus size={17} />, onSelect: onNewNotebook },
    { label: 'Suggestions…', icon: <Sparkles size={17} />, onSelect: onSuggestions },
    { kind: 'separator' },
    { label: 'Settings…', icon: <Gear size={17} />, shortcut: keys(','), onSelect: onOpenSettings },
    { label: 'Export Entries…', icon: <Share size={17} />, onSelect: onExportAll },
    { label: 'Sync Now', icon: <Arrows size={17} />, onSelect: onSyncNow, disabled: sync.syncing || !sync.online },
    { kind: 'separator' },
    { label: 'Lock Journal', icon: <Lock size={17} />, shortcut: LOCK_KEYS, onSelect: onLock },
  ];

  const notebookMenu = (nb: Notebook): MenuEntry[] => [
    { label: 'Edit Journal…', icon: <Pencil size={17} />, onSelect: () => onEditNotebook(nb) },
    ...(nb.id === DEFAULT_NOTEBOOK_ID
      ? []
      : [
          { kind: 'separator' } as MenuEntry,
          { label: 'Delete Journal…', icon: <Trash size={17} />, destructive: true, onSelect: () => onDeleteNotebook(nb) },
        ]),
  ];

  const { streak } = insights;

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`} aria-hidden={collapsed} inert={collapsed}>
      <div className="sidebar-inner">
        <div className="sidebar-toolbar titlebar-drag">
          <button
            ref={moreRef}
            type="button"
            className={`glass-btn ${menu ? 'is-active' : ''}`}
            onClick={(e) => {
              const el = e.currentTarget;
              setMenu((m) => (m ? null : { anchor: rectOf(el), opener: el, items: menuItems, label: 'Journal menu' }));
            }}
            aria-label="Journal menu"
            title="Journal menu"
          >
            <Ellipsis size={20} />
          </button>
          <button
            type="button"
            className="glass-btn"
            onClick={onToggleSidebar}
            aria-label="Hide sidebar"
            title={`Hide sidebar (${keys('\\')})`}
          >
            <SidebarLeft size={20} />
          </button>
        </div>

        <div className="sidebar-scroll">
          <button
            type="button"
            className={`insights-card ${section === 'insights' ? 'is-selected' : ''}`}
            onClick={() => onSelectSection('insights')}
            aria-label={`Insights: ${streak.value} ${streakUnit(streak.value, streak.unit)}`}
          >
            <span className="insights-card-label">Insights</span>
            <span className="insights-card-body">
              <span className="insights-card-streak">
                <span className="insights-card-number">{streak.value}</span>
                <span className="insights-card-unit">{streakUnit(streak.value, streak.unit)}</span>
              </span>
              <span className="insights-card-stats">
                <span className="insights-card-stat">
                  <span className="insights-card-stat-value">
                    <EntriesGlyph size={13} />
                    {formatCount(insights.entriesThisYear)}
                  </span>
                  <span className="insights-card-stat-label">
                    {insights.entriesThisYear === 1 ? 'Entry' : 'Entries'} This Year
                  </span>
                </span>
                <span className="insights-card-stat">
                  <span className="insights-card-stat-value">
                    <CalendarFill size={13} />
                    {formatCount(insights.daysJournaled)}
                  </span>
                  <span className="insights-card-stat-label">
                    {insights.daysJournaled === 1 ? 'Day' : 'Days'} Journaled
                  </span>
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            className={`places-card ${section === 'places' ? 'is-selected' : ''}`}
            onClick={() => onSelectSection('places')}
            aria-label={`Places: ${places.length}`}
          >
            <MapThumb points={cardPlaces} width={264} height={132} zoom={5.2} maxZoom={7} labels={3} className="places-card-map" />
            <span className="places-card-scrim" aria-hidden="true" />
            <span className="places-card-label">Places</span>
            <span className="places-card-count">
              <MapPinFill size={13} />
              {formatCount(places.length)}
            </span>
          </button>

          <div className="sidebar-section-header">
            <span>Journals</span>
            <button type="button" className="sidebar-add-btn" onClick={onNewNotebook} aria-label="New journal" title="New journal">
              <Plus size={15} strokeWidth={2.3} />
            </button>
          </div>
          <nav className="sidebar-nav" aria-label="Journals">
            <button
              type="button"
              className={`sidebar-row ${section === 'all' ? 'is-selected' : ''}`}
              onClick={() => onSelectSection('all')}
              aria-current={section === 'all' ? 'page' : undefined}
            >
              <span className="sidebar-row-icon is-gray"><Grid size={21} /></span>
              <span className="sidebar-row-label">All Entries</span>
              <span className="sidebar-row-count">{formatCount(counts.all)}</span>
            </button>
            {notebooks.map((nb) => {
              const key: Section = `nb:${nb.id}`;
              const selected = section === key;
              return (
                <div key={nb.id} className="sidebar-row-wrap">
                  <button
                    type="button"
                    className={`sidebar-row ${selected ? 'is-selected' : ''}`}
                    onClick={() => onSelectSection(key)}
                    onDoubleClick={() => onEditNotebook(nb)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setMenu({ anchor: pointRect(e.clientX, e.clientY), opener: null, items: notebookMenu(nb), label: `${nb.name} actions` });
                    }}
                    aria-current={selected ? 'page' : undefined}
                  >
                    <span className="sidebar-row-icon" style={{ color: notebookColor(nb.color) }}>
                      <JournalGlyph icon={nb.icon} size={nb.icon === 'butterfly' ? 21 : 19} />
                    </span>
                    <span className="sidebar-row-label">{nb.name}</span>
                    <span className="sidebar-row-count">{formatCount(counts.byNotebook.get(nb.id) ?? 0)}</span>
                  </button>
                  <button
                    type="button"
                    className="sidebar-row-more"
                    onClick={(e) => {
                      const el = e.currentTarget;
                      setMenu({ anchor: rectOf(el), opener: el, items: notebookMenu(nb), label: `${nb.name} actions` });
                    }}
                    aria-label={`${nb.name} actions`}
                    title="Edit journal"
                  >
                    <Ellipsis size={16} />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              className={`sidebar-row ${section === 'deleted' ? 'is-selected' : ''}`}
              onClick={() => onSelectSection('deleted')}
              aria-current={section === 'deleted' ? 'page' : undefined}
            >
              <span className="sidebar-row-icon is-accent"><Trash size={20} /></span>
              <span className="sidebar-row-label">Recently Deleted</span>
              <span className="sidebar-row-count">{counts.deleted > 0 ? formatCount(counts.deleted) : ''}</span>
            </button>
          </nav>
        </div>

        <footer className="sidebar-footer">
          <SyncStatus status={sync} />
          <button type="button" className="sidebar-footer-btn" onClick={onOpenSettings} aria-label="Settings" title={`Settings (${keys(',')})`}>
            <Gear size={18} />
          </button>
        </footer>
      </div>

      {menu && (
        <Menu
          anchor={menu.anchor}
          placement="bottom-start"
          items={menu.items}
          onClose={() => setMenu(null)}
          ignore={menu.opener}
          ariaLabel={menu.label}
        />
      )}
    </aside>
  );
}
