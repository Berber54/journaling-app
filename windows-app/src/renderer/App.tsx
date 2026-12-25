import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import LockScreen from './components/LockScreen';
import Sidebar, { type CoverPhoto, type Section } from './components/Sidebar';
import EntryTimeline from './components/EntryTimeline';
import InsightsView from './components/InsightsView';
import JournalEditor, { type EditorCloseInfo, type EditorHandle } from './components/JournalEditor';
import Settings from './components/Settings';
import ExportPanel from './components/ExportPanel';
import { ConfirmDialog } from './components/Sheet';
import { SidebarLeft } from './components/Icons';
import { useJournals } from './hooks/useJournals';
import { useLock } from './hooks/useLock';
import { useSync } from './hooks/useSync';
import { useAppearance } from './hooks/useAppearance';
import { useBookmarks } from './hooks/useBookmarks';
import { useSetting } from './hooks/useSetting';
import { useMediaIndex } from './hooks/useMediaIndex';
import { sidebarInsights } from './lib/insights';
import { isEntryEmpty } from './lib/entryDigest';
import { nowISO } from './lib/utils';
import { SURFACE_COLORS, SYMBOL_COLORS, type ChromeSurface } from '../shared/themes';
import type { JournalEntry, JournalMedia } from '../shared/types';

/** app_config key holding whether the sidebar is collapsed (local to this device). */
const SIDEBAR_SETTING_KEY = 'sidebar_collapsed';
/** app_config key: 'false' hides entry text and photos in the list. */
const PREVIEWS_SETTING_KEY = 'show_previews';

export default function App() {
  const { entries, create, update, remove } = useJournals();
  const {
    locked,
    hasPin,
    loading: lockLoading,
    bioAvailable,
    unlock,
    unlockWithBiometric,
    setPin,
    refreshBiometric,
  } = useLock();
  const syncStatus = useSync();
  const { mode: appearance, resolved, setMode: setAppearance } = useAppearance();
  const { bookmarks, toggleBookmark } = useBookmarks();
  const [previewsSetting, setPreviewsSetting] = useSetting(PREVIEWS_SETTING_KEY, 'true');
  const showPreviews = previewsSetting !== 'false';
  const { mediaByEntry, refreshMedia } = useMediaIndex();

  const [section, setSection] = useState<Section>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Entry ids ticked when the export sheet opens; null means it's shut.
  const [exportSelection, setExportSelection] = useState<string[] | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Nothing of the journal is put on the page until it has been unlocked once.
  // After that it stays mounted (hidden) under the lock screen, so an open
  // entry survives a lock with its caret, scroll and undo history intact —
  // and can never lose a word to being torn down mid-save.
  const [everUnlocked, setEverUnlocked] = useState(false);

  const editorRef = useRef<EditorHandle | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const timelineScroll = useRef(0);
  // Entries made with "+" this session. Closed with nothing in them, they're
  // discarded — Journal doesn't keep blank entries either.
  const freshIds = useRef<Set<string>>(new Set());
  const autoFocusId = useRef<string | null>(null);

  const live = useMemo(() => entries.filter((e) => !e.deleted), [entries]);
  const editingEntry = editingId ? live.find((e) => e.id === editingId) ?? null : null;
  // What the lists, counts and Insights show: a just-made entry stays out of
  // them until something is written in it (it's discarded if nothing is).
  const listed = useMemo(
    () => live.filter((e) => !(freshIds.current.has(e.id) && isEntryEmpty(e))),
    [live]
  );

  useEffect(() => {
    if (!locked) setEverUnlocked(true);
  }, [locked]);

  // The open entry vanished (deleted on another device): back to the list.
  useEffect(() => {
    if (editingId && !live.some((e) => e.id === editingId)) setEditingId(null);
  }, [editingId, live]);

  // ─── Window chrome ─────────────────────────────────────────────
  // The caption buttons are painted by Windows over the page's top-right
  // corner; keep them on the same colour as whatever is under them.
  const surface: ChromeSurface = lockLoading || locked ? 'lock' : editingEntry ? 'editor' : 'page';
  useEffect(() => {
    void window.electronAPI.windowSetChrome({
      color: SURFACE_COLORS[resolved][surface],
      symbolColor: SYMBOL_COLORS[resolved],
    });
  }, [resolved, surface]);

  // ─── Sidebar ───────────────────────────────────────────────────
  useEffect(() => {
    let active = true;
    window.electronAPI.settingsGet(SIDEBAR_SETTING_KEY).then((value) => {
      if (active) setSidebarCollapsed(value === 'true');
    });
    return () => { active = false; };
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      window.electronAPI.settingsSet(SIDEBAR_SETTING_KEY, next ? 'true' : 'false');
      return next;
    });
  }, []);

  // ─── Navigation ────────────────────────────────────────────────
  /** Leave the open entry the way Done does (saved, tidied, blank ones dropped). */
  const leaveEditor = useCallback(async () => {
    if (editorRef.current) await editorRef.current.close();
  }, []);

  const selectSection = useCallback(async (next: Section) => {
    await leaveEditor();
    setSection(next);
  }, [leaveEditor]);

  const openEntry = useCallback((id: string) => {
    autoFocusId.current = null;
    setEditingId(id);
  }, []);

  const handleNewEntry = useCallback(async () => {
    await leaveEditor();
    const entry = await create({ title: '', content: '', journal_date: nowISO() });
    freshIds.current.add(entry.id);
    autoFocusId.current = entry.id;
    if (section === 'insights') setSection('all');
    setEditingId(entry.id);
  }, [leaveEditor, create, section]);

  const handleEditorClose = useCallback(({ empty }: EditorCloseInfo) => {
    const id = editingId;
    setEditingId(null);
    if (id && empty && freshIds.current.has(id)) {
      freshIds.current.delete(id);
      void remove(id);
    }
    void refreshMedia();
  }, [editingId, remove, refreshMedia]);

  const handleSave = useCallback(async (id: string, updates: Partial<JournalEntry>) => {
    await update(id, updates);
  }, [update]);

  const confirmDelete = useCallback(async () => {
    const id = pendingDelete;
    setPendingDelete(null);
    if (!id) return;
    freshIds.current.delete(id);
    // Write the open entry's last words first, so the delete is the final word.
    if (editingId === id) await leaveEditor();
    await remove(id);
    if (bookmarks.has(id)) toggleBookmark(id);
    void refreshMedia();
  }, [pendingDelete, editingId, leaveEditor, remove, bookmarks, toggleBookmark, refreshMedia]);

  const openExportAll = useCallback(() => {
    setExportSelection(listed.map((e) => e.id));
  }, [listed]);

  // ─── Keyboard ──────────────────────────────────────────────────
  const sheetOpen = settingsOpen || exportSelection !== null || pendingDelete !== null;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // A sheet is modal: nothing behind it should react to shortcuts.
      if (locked || sheetOpen || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault();
        void handleNewEntry();
      } else if (key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (key === 'f' && !editingId) {
        e.preventDefault();
        if (section === 'insights') setSection('all');
        requestAnimationFrame(() => searchRef.current?.focus());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locked, sheetOpen, toggleSidebar, handleNewEntry, editingId, section]);

  // Files dropped anywhere but the editor would make Chromium navigate the
  // whole window to them. The editor handles its own drops first.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);

  // ─── Sidebar figures ───────────────────────────────────────────
  const counts = useMemo(
    () => ({ all: listed.length, bookmarked: listed.filter((e) => bookmarks.has(e.id)).length }),
    [listed, bookmarks]
  );
  const insights = useMemo(() => sidebarInsights(listed), [listed]);
  const { cover, photoCount } = useMemo(() => {
    const dateOf = new Map(listed.map((e) => [e.id, new Date(e.journal_date).getTime()]));
    let count = 0;
    let bestImage: { at: number; media: JournalMedia } | null = null;
    let bestVideo: { at: number; media: JournalMedia } | null = null;
    for (const [entryId, list] of mediaByEntry) {
      const at = dateOf.get(entryId);
      if (at === undefined) continue;
      count += list.length;
      for (const media of list) {
        if (!media.available) continue;
        if (media.kind === 'image') {
          if (!bestImage || at > bestImage.at) bestImage = { at, media };
        } else if (!bestVideo || at > bestVideo.at) {
          bestVideo = { at, media };
        }
      }
    }
    const pick = bestImage ?? bestVideo;
    const coverPhoto: CoverPhoto | null = pick ? { url: pick.media.url, kind: pick.media.kind } : null;
    return { cover: showPreviews ? coverPhoto : null, photoCount: count };
  }, [listed, mediaByEntry, showPreviews]);

  if (lockLoading) {
    return <div className="app-splash" />;
  }

  const sidebarButton = sidebarCollapsed ? (
    <button type="button" className="glass-btn" onClick={toggleSidebar} aria-label="Show sidebar" title="Show sidebar (Ctrl+\)">
      <SidebarLeft size={20} />
    </button>
  ) : null;

  const lockScreen = locked ? (
    <LockScreen
      hasPin={hasPin}
      bioAvailable={bioAvailable}
      onUnlock={unlock}
      onSetPin={setPin}
      onBiometric={unlockWithBiometric}
    />
  ) : null;

  // (`!locked` covers the render between the first unlock and the effect
  // that records it, which would otherwise be a blank frame.)
  if (!everUnlocked && locked) return lockScreen;

  return (
    <>
      <div className={`app-shell ${locked ? 'is-locked' : ''}`} inert={locked} aria-hidden={locked}>
        <Sidebar
          collapsed={sidebarCollapsed}
          section={section}
          onSelectSection={(s) => { void selectSection(s); }}
          counts={counts}
          insights={insights}
          cover={cover}
          photoCount={photoCount}
          sync={syncStatus}
          onToggleSidebar={toggleSidebar}
          onOpenSettings={() => setSettingsOpen(true)}
          onExportAll={openExportAll}
          onLock={() => { void window.electronAPI.lock(); }}
          onSyncNow={() => { void syncStatus.triggerSync(); }}
        />

        <main className="app-main">
          {editingEntry ? (
            <JournalEditor
              key={editingEntry.id}
              ref={editorRef}
              entry={editingEntry}
              bookmarked={bookmarks.has(editingEntry.id)}
              autoFocus={autoFocusId.current === editingEntry.id}
              leading={sidebarButton}
              onSave={handleSave}
              onClose={handleEditorClose}
              onToggleBookmark={() => toggleBookmark(editingEntry.id)}
              onExport={() => setExportSelection([editingEntry.id])}
              onRequestDelete={() => setPendingDelete(editingEntry.id)}
              onMediaChanged={() => { void refreshMedia(); }}
            />
          ) : section === 'insights' ? (
            <InsightsView entries={listed} mediaByEntry={mediaByEntry} leading={sidebarButton} onOpen={openEntry} />
          ) : (
            <EntryTimeline
              entries={listed}
              collection={section}
              onSelectCollection={(c) => setSection(c)}
              mediaByEntry={mediaByEntry}
              bookmarks={bookmarks}
              showPreviews={showPreviews}
              query={query}
              onQueryChange={setQuery}
              searchRef={searchRef}
              leading={sidebarButton}
              scrollMemory={timelineScroll}
              onOpen={openEntry}
              onNew={() => { void handleNewEntry(); }}
              onToggleBookmark={toggleBookmark}
              onExport={(ids) => setExportSelection(ids)}
              onDelete={(id) => setPendingDelete(id)}
            />
          )}
        </main>

        {settingsOpen && (
          <Settings
            onClose={() => setSettingsOpen(false)}
            appearance={appearance}
            onAppearanceChange={(m) => { void setAppearance(m); }}
            showPreviews={showPreviews}
            onShowPreviewsChange={(v) => setPreviewsSetting(v ? 'true' : 'false')}
            syncStatus={syncStatus}
            onExport={() => {
              setSettingsOpen(false);
              openExportAll();
            }}
            onBiometricChanged={() => { void refreshBiometric(); }}
          />
        )}

        {exportSelection && (
          <ExportPanel entries={listed} initialSelection={exportSelection} onClose={() => setExportSelection(null)} />
        )}

        {pendingDelete && (
          <ConfirmDialog
            title="Delete Entry?"
            message="This entry will be deleted from this PC, and from your other devices when they next sync. This can’t be undone."
            confirmLabel="Delete"
            destructive
            onConfirm={() => { void confirmDelete(); }}
            onCancel={() => setPendingDelete(null)}
          />
        )}
      </div>
      {lockScreen}
    </>
  );
}
