import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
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
  /** A sheet is open on top of it. */
  covered: boolean;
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

/** The room "Places" and the count take up on their card. */
const PLACES_CARD_HEADING = { w: 90, h: 62 };

/** One of the two small figures on the Insights card. */
function CardStat({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <span className="insights-card-stat">
      <span className="insights-card-stat-value">
        {icon}
        {formatCount(value)}
      </span>
      <span className="insights-card-stat-label">{label}</span>
    </span>
  );
}

/** A row in the Journals list. */
function SidebarRow({
  selected,
  icon,
  iconClass = '',
  iconColor,
  label,
  count,
  ...button
}: { selected: boolean; icon: ReactNode; iconClass?: string; iconColor?: string; label: string; count: string } & ComponentProps<'button'>) {
  return (
    <button type="button" className={`sidebar-row ${selected ? 'is-selected' : ''}`} aria-current={selected ? 'page' : undefined} {...button}>
      <span className={`sidebar-row-icon ${iconClass}`} style={iconColor ? { color: iconColor } : undefined}>
        {icon}
      </span>
      <span className="sidebar-row-label">{label}</span>
      <span className="sidebar-row-count">{count}</span>
    </button>
  );
}

export default function Sidebar({
  collapsed,
  covered,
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
  const openNotebookMenu = (nb: Notebook, anchor: AnchorRect, opener: Element | null) =>
    setMenu({ anchor, opener, items: notebookMenu(nb), label: `${nb.name} actions` });

  const { streak } = insights;

  return (
    <aside className={`sidebar ${collapsed ? 'is-collapsed' : ''}`} aria-hidden={collapsed} inert={collapsed || covered}>
      <div className="sidebar-inner">
        <div className="sidebar-toolbar titlebar-drag">
          <button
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
                <CardStat
                  icon={<EntriesGlyph size={13} />}
                  value={insights.entriesThisYear}
                  label={`${insights.entriesThisYear === 1 ? 'Entry' : 'Entries'} This Year`}
                />
                <CardStat
                  icon={<CalendarFill size={13} />}
                  value={insights.daysJournaled}
                  label={`${insights.daysJournaled === 1 ? 'Day' : 'Days'} Journaled`}
                />
              </span>
            </span>
          </button>

          <button
            type="button"
            className={`places-card ${section === 'places' ? 'is-selected' : ''}`}
            onClick={() => onSelectSection('places')}
            aria-label={`Places: ${places.length}`}
          >
            <MapThumb points={cardPlaces} width={264} height={132} zoom={5.2} maxZoom={7} labels={3} heading={PLACES_CARD_HEADING} className="places-card-map" />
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
            <SidebarRow
              selected={section === 'all'}
              onClick={() => onSelectSection('all')}
              icon={<Grid size={21} />}
              iconClass="is-gray"
              label="All Entries"
              count={formatCount(counts.all)}
            />
            {notebooks.map((nb) => (
              <div key={nb.id} className="sidebar-row-wrap">
                <SidebarRow
                  selected={section === `nb:${nb.id}`}
                  onClick={() => onSelectSection(`nb:${nb.id}`)}
                  onDoubleClick={() => onEditNotebook(nb)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openNotebookMenu(nb, pointRect(e.clientX, e.clientY), null);
                  }}
                  icon={<JournalGlyph icon={nb.icon} size={nb.icon === 'butterfly' ? 21 : 19} />}
                  iconColor={notebookColor(nb.color)}
                  label={nb.name}
                  count={formatCount(counts.byNotebook.get(nb.id) ?? 0)}
                />
                <button
                  type="button"
                  className="sidebar-row-more"
                  onClick={(e) => openNotebookMenu(nb, rectOf(e.currentTarget), e.currentTarget)}
                  aria-label={`${nb.name} actions`}
                  title="Edit journal"
                >
                  <Ellipsis size={16} />
                </button>
              </div>
            ))}
            <SidebarRow
              selected={section === 'deleted'}
              onClick={() => onSelectSection('deleted')}
              icon={<Trash size={20} />}
              iconClass="is-accent"
              label="Recently Deleted"
              count={counts.deleted > 0 ? formatCount(counts.deleted) : ''}
            />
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
