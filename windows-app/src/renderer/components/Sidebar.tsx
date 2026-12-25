import React, { useRef, useState } from 'react';
import type { SyncStatus as SyncStatusData } from '../../shared/types';
import type { SidebarInsights } from '../lib/insights';
import { formatCount } from '../lib/insights';
import { Menu, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import SyncStatus from './SyncStatus';
import {
  Arrows,
  BookmarkFill,
  CalendarFill,
  Ellipsis,
  EntriesGlyph,
  Gear,
  Grid,
  Lock,
  Photo,
  Play,
  Share,
  SidebarLeft,
} from './Icons';
import '../styles/sidebar.css';

export type Section = 'all' | 'bookmarked' | 'media' | 'insights';

export interface CoverPhoto {
  url: string;
  kind: 'image' | 'video';
}

interface SidebarProps {
  collapsed: boolean;
  section: Section;
  onSelectSection: (section: Section) => void;
  counts: { all: number; bookmarked: number };
  insights: SidebarInsights;
  cover: CoverPhoto | null;
  photoCount: number;
  sync: SyncStatusData;
  onToggleSidebar: () => void;
  onOpenSettings: () => void;
  onExportAll: () => void;
  onLock: () => void;
  onSyncNow: () => void;
}

function streakUnit(value: number, unit: 'day' | 'week'): string {
  if (unit === 'week') return value === 1 ? 'Week Streak' : 'Weeks Streak';
  return value === 1 ? 'Day Streak' : 'Days Streak';
}

export default function Sidebar({
  collapsed,
  section,
  onSelectSection,
  counts,
  insights,
  cover,
  photoCount,
  sync,
  onToggleSidebar,
  onOpenSettings,
  onExportAll,
  onLock,
  onSyncNow,
}: SidebarProps) {
  const [menu, setMenu] = useState<{ anchor: AnchorRect; opener: Element } | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);

  const menuItems: MenuEntry[] = [
    { label: 'Settings…', icon: <Gear size={17} />, shortcut: 'Ctrl+,', onSelect: onOpenSettings },
    { label: 'Export Entries…', icon: <Share size={17} />, onSelect: onExportAll },
    { label: 'Sync Now', icon: <Arrows size={17} />, onSelect: onSyncNow, disabled: sync.syncing || !sync.online },
    { kind: 'separator' },
    { label: 'Lock Journal', icon: <Lock size={17} />, shortcut: 'Alt+L', onSelect: onLock },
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
              setMenu((m) => (m ? null : { anchor: rectOf(el), opener: el }));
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
            title="Hide sidebar (Ctrl+\)"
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
            className={`photos-card ${section === 'media' ? 'is-selected' : ''} ${cover ? '' : 'is-empty'}`}
            onClick={() => onSelectSection('media')}
            aria-label={`Photos and videos: ${photoCount}`}
          >
            {cover &&
              (cover.kind === 'video' ? (
                <video className="photos-card-media" src={`${cover.url}#t=0.1`} muted preload="metadata" tabIndex={-1} />
              ) : (
                <img className="photos-card-media" src={cover.url} alt="" draggable={false} />
              ))}
            <span className="photos-card-scrim" aria-hidden="true" />
            <span className="photos-card-label">Photos</span>
            <span className="photos-card-count">
              {cover?.kind === 'video' ? <Play size={12} /> : <Photo size={14} strokeWidth={2.1} />}
              {formatCount(photoCount)}
            </span>
          </button>

          <div className="sidebar-section-header">Journals</div>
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
            <button
              type="button"
              className={`sidebar-row ${section === 'bookmarked' ? 'is-selected' : ''}`}
              onClick={() => onSelectSection('bookmarked')}
              aria-current={section === 'bookmarked' ? 'page' : undefined}
            >
              <span className="sidebar-row-icon is-accent"><BookmarkFill size={19} /></span>
              <span className="sidebar-row-label">Bookmarked</span>
              <span className="sidebar-row-count">{formatCount(counts.bookmarked)}</span>
            </button>
          </nav>
        </div>

        <footer className="sidebar-footer">
          <SyncStatus status={sync} />
          <button type="button" className="sidebar-footer-btn" onClick={onOpenSettings} aria-label="Settings" title="Settings (Ctrl+,)">
            <Gear size={18} />
          </button>
        </footer>
      </div>

      {menu && (
        <Menu
          anchor={menu.anchor}
          placement="bottom-start"
          items={menuItems}
          onClose={() => setMenu(null)}
          ignore={menu.opener}
          ariaLabel="Journal menu"
        />
      )}
    </aside>
  );
}
