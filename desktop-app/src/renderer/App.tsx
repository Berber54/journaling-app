import { Activity, useState, useCallback, useEffect, useMemo, useRef } from 'react';
import LockScreen from './components/LockScreen';
import Sidebar, { type Section } from './components/Sidebar';
import EntryTimeline, { type EntryFilter } from './components/EntryTimeline';
import { entryMenuItems } from './components/EntryMenus';
import InsightsView from './components/InsightsView';
import PlacesView from './components/PlacesView';
import JournalEditor, { type EditorCloseInfo, type EditorHandle } from './components/JournalEditor';
import Settings from './components/Settings';
import ExportPanel from './components/ExportPanel';
import NotebookSheet from './components/NotebookSheet';
import SuggestionsSheet, { type MomentPick } from './components/SuggestionsSheet';
import { ConfirmDialog } from './components/Sheet';
import { Menu, pointRect, rectOf, type AnchorRect, type MenuEntry } from './components/Popover';
import { SidebarLeft } from './components/Icons';
import { useEntries, type EntryMeta } from './hooks/useEntries';
import { useNotebooks } from './hooks/useNotebooks';
import { useLock } from './hooks/useLock';
import { useSync } from './hooks/useSync';
import { useAppearance } from './hooks/useAppearance';
import { useSetting } from './hooks/useSetting';
import { useMediaQuery } from './hooks/useMediaQuery';
import { useMediaIndex } from './hooks/useMediaIndex';
import { useToday } from './hooks/useToday';
import { sidebarInsights } from './lib/insights';
import { isEntryEmpty } from './lib/entryDigest';
import { promptHtml } from './lib/prompts';
import { entryNotebookId, FALLBACK_NOTEBOOK } from './lib/notebooks';
import { SURFACE_COLORS, SYMBOL_COLORS, type ChromeSurface } from '../shared/themes';
import { DEFAULT_NOTEBOOK_ID, type JournalEntry, type Notebook } from '../shared/types';
import { THIS_DEVICE, commandKeyHeld, keys } from './lib/platform';

/** app_config key holding whether the sidebar is collapsed (local to this device). */
const SIDEBAR_SETTING_KEY = 'sidebar_collapsed';
/** No room for the sidebar beside a page. The window can't be made this narrow: it takes zooming in (Ctrl +). */
const CRAMPED = '(max-width: 840px)';
/** app_config key: 'false' hides entry text and photos in the list. */
const PREVIEWS_SETTING_KEY = 'show_previews';
/** app_config key: 'true' lets Suggestions look at the Pictures folder. */
const PHOTO_SUGGESTIONS_KEY = 'suggest_photos';

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => void | Promise<void>;
}

export default function App() {
  const { entries, deleted, create, update, updateMeta, remove, discard, restore, purge, refresh } = useEntries();
  const { notebooks, byId: notebookById, create: createNotebook, save: saveNotebook, remove: removeNotebook } = useNotebooks();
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
  const [previewsSetting, setPreviewsSetting] = useSetting(PREVIEWS_SETTING_KEY, 'true');
  const showPreviews = previewsSetting !== 'false';
  const [photoSuggestSetting, setPhotoSuggestSetting] = useSetting(PHOTO_SUGGESTIONS_KEY, 'false');
  const photoSuggestions = photoSuggestSetting === 'true';
  const { mediaByEntry, refreshMedia } = useMediaIndex();

  const [section, setSection] = useState<Section>('all');
  const [filter, setFilter] = useState<EntryFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  // The sidebar is as the user left it. Where there's no room, it's closed unless they open it there.
  const [sidebarSetting, setSidebarSetting] = useSetting(SIDEBAR_SETTING_KEY, 'false');
  const cramped = useMediaQuery(CRAMPED);
  const [openAnyway, setOpenAnyway] = useState(false);
  const sidebarCollapsed = cramped ? !openAnyway : sidebarSetting === 'true';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  // The journal sheet: undefined = shut, null = a new journal, else the one being edited.
  const [notebookSheet, setNotebookSheet] = useState<Notebook | null | undefined>(undefined);
  // Entry ids ticked when the export sheet opens; null means it's shut.
  const [exportSelection, setExportSelection] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [placesMenu, setPlacesMenu] = useState<{ anchor: AnchorRect; items: MenuEntry[]; opener: Element | null } | null>(null);
  const [query, setQuery] = useState('');
  // Nothing of the journal is put on the page until it has been unlocked once.
  // After that it stays mounted (hidden) under the lock screen, so an open
  // entry survives a lock with its caret, scroll and undo history intact —
  // and can never lose a word to being torn down mid-save.
  const [everUnlocked, setEverUnlocked] = useState(false);

  const editorRef = useRef<EditorHandle | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  // Entries just made with "+", until they're closed. Closed with nothing in
  // them, they're discarded — Journal doesn't keep blank entries either.
  const freshIds = useRef<Set<string>>(new Set());

  const live = useMemo(() => entries.filter((e) => !e.deleted), [entries]);
  const editingEntry = editingId ? live.find((e) => e.id === editingId) ?? null : null;
  // What the lists, counts and Insights show: a just-made entry stays out of
  // them until something is written in it (it's discarded if nothing is).
  // Listed again at midnight, so streaks and "this month" are counted anew.
  const today = useToday();
  const listed = useMemo(
    () => live.filter((e) => !(freshIds.current.has(e.id) && isEntryEmpty(e))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [live, today]
  );

  const notebookOf = useCallback(
    (entry: JournalEntry): Notebook => notebookById.get(entryNotebookId(entry, notebookById)) ?? notebookById.get(DEFAULT_NOTEBOOK_ID) ?? FALLBACK_NOTEBOOK,
    [notebookById]
  );

  // The journal a section is showing (null for All Entries and the special views).
  const scopedNotebook = section.startsWith('nb:') ? notebookById.get(section.slice(3)) ?? null : null;

  useEffect(() => {
    if (!locked) setEverUnlocked(true);
  }, [locked]);

  // A journal deleted (here or on another device) while it was showing.
  useEffect(() => {
    if (section.startsWith('nb:') && !notebookById.has(section.slice(3))) setSection('all');
  }, [section, notebookById]);

  // The open entry vanished (deleted on another device): back to the list.
  useEffect(() => {
    if (editingId && !live.some((e) => e.id === editingId)) setEditingId(null);
  }, [editingId, live]);

  // ─── Window chrome ─────────────────────────────────────────────
  // Windows draws its caption buttons over the page's top-right corner: keep
  // them on the colour of whatever is under them (the window background too).
  const surface: ChromeSurface = lockLoading || locked ? 'lock' : editingEntry ? 'editor' : 'page';
  useEffect(() => {
    void window.electronAPI.windowSetChrome({
      color: SURFACE_COLORS[resolved][surface],
      symbolColor: SYMBOL_COLORS[resolved],
    });
  }, [resolved, surface]);

  const toggleSidebar = useCallback(() => {
    if (cramped) setOpenAnyway((open) => !open);
    else setSidebarSetting(sidebarCollapsed ? 'false' : 'true');
  }, [cramped, sidebarCollapsed, setSidebarSetting]);

  // Something failed that nothing else reports (a new entry on a full disk, say):
  // tell the user, and list what's really stored.
  useEffect(() => {
    const onFailure = (event: PromiseRejectionEvent) => {
      setFailure(event.reason instanceof Error ? event.reason.message : String(event.reason));
      refresh().catch(() => {});
    };
    window.addEventListener('unhandledrejection', onFailure);
    return () => window.removeEventListener('unhandledrejection', onFailure);
  }, [refresh]);

  // ─── Navigation ────────────────────────────────────────────────
  /**
   * Leave the open entry the way Done does (saved, tidied, blank ones dropped).
   * False if its words can't be saved: then it stays open, and says so.
   */
  const leaveEditor = useCallback(async () => !editorRef.current || editorRef.current.close(), []);

  const selectSection = useCallback(async (next: Section) => {
    if (!(await leaveEditor())) return;
    if (next !== section) setFilter('all');
    setSection(next);
  }, [leaveEditor, section]);

  const openEntry = useCallback(async (id: string) => {
    if (editingId && editingId !== id && !(await leaveEditor())) return;
    setEditingId(id);
  }, [editingId, leaveEditor]);

  /** New entries go into the journal on screen, or the default one. */
  const targetNotebook = scopedNotebook && scopedNotebook.id !== DEFAULT_NOTEBOOK_ID ? scopedNotebook.id : null;

  /** Making an entry takes a moment: only one at a time, however fast Ctrl+N is pressed. */
  const isStarting = useRef(false);

  /**
   * Make an entry and open it. `prepare` runs in between — for attachments,
   * which have to be in place before the editor loads so it can lay them out.
   */
  const startEntry = useCallback(async (
    init: Partial<Parameters<typeof create>[0]> = {},
    prepare?: (entry: JournalEntry) => Promise<void>
  ) => {
    if (isStarting.current) return;
    isStarting.current = true;
    try {
      if (!(await leaveEditor())) return;
      const entry = await create({ title: '', content: '', journal_date: new Date().toISOString(), notebook_id: targetNotebook, ...init });
      freshIds.current.add(entry.id);
      if (prepare) await prepare(entry);
      if (section === 'insights' || section === 'places' || section === 'deleted') setSection('all');
      setEditingId(entry.id);
    } finally {
      isStarting.current = false;
    }
  }, [leaveEditor, create, section, targetNotebook]);

  const handleNewEntry = useCallback(() => { void startEntry(); }, [startEntry]);

  const handleEditorClose = useCallback(({ empty }: EditorCloseInfo) => {
    const id = editingId;
    setEditingId(null);
    // Closed once with something in it, it's an entry like any other.
    if (id && freshIds.current.delete(id) && empty) void discard(id);
    void refreshMedia();
  }, [editingId, discard, refreshMedia]);

  const handleSave = useCallback(async (id: string, updates: Partial<JournalEntry>) => {
    await update(id, updates);
  }, [update]);

  const setMeta = useCallback((id: string, meta: Partial<EntryMeta>) => {
    void updateMeta(id, meta);
  }, [updateMeta]);

  const toggleBookmark = useCallback((id: string) => {
    const entry = live.find((e) => e.id === id);
    if (entry) setMeta(id, { bookmarked: !entry.bookmarked });
  }, [live, setMeta]);

  const moveEntry = useCallback((id: string, notebookId: string) => {
    setMeta(id, { notebook_id: notebookId === DEFAULT_NOTEBOOK_ID ? null : notebookId });
  }, [setMeta]);

  const requestDelete = useCallback((id: string) => {
    setConfirm({
      title: 'Delete Entry?',
      message: `This entry will move to Recently Deleted on ${THIS_DEVICE} and your other devices. You can recover it there for 30 days.`,
      confirmLabel: 'Delete',
      action: async () => {
        freshIds.current.delete(id);
        // Write the open entry's last words first, so the delete is the final word.
        if (editingId === id) await leaveEditor();
        await remove(id);
        void refreshMedia();
      },
    });
  }, [editingId, leaveEditor, remove, refreshMedia]);

  const restoreEntries = useCallback(async (ids: string[]) => {
    for (const id of ids) await restore(id);
    void refreshMedia();
  }, [restore, refreshMedia]);

  const purgeEntries = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setConfirm({
      title: ids.length === 1 ? 'Delete Entry Now?' : `Delete ${ids.length} Entries Now?`,
      message: `${ids.length === 1 ? 'This entry' : 'These entries'}, with ${ids.length === 1 ? 'its' : 'their'} photos and videos, will be deleted for good from ${THIS_DEVICE} and your other devices. This can’t be undone.`,
      confirmLabel: 'Delete',
      action: async () => {
        for (const id of ids) await purge(id);
        void refreshMedia();
      },
    });
  }, [purge, refreshMedia]);

  const openExportAll = useCallback(() => {
    setExportSelection(listed.map((e) => e.id));
  }, [listed]);

  // ─── Journals ──────────────────────────────────────────────────
  const saveNotebookSheet = useCallback(async (input: { name: string; color: string; icon: string }) => {
    const editing = notebookSheet;
    setNotebookSheet(undefined);
    if (editing) {
      await saveNotebook(editing.id, input);
    } else {
      const nb = await createNotebook(input);
      if (!(await leaveEditor())) return;
      setFilter('all');
      setSection(`nb:${nb.id}`);
    }
  }, [notebookSheet, saveNotebook, createNotebook, leaveEditor]);

  const requestDeleteNotebook = useCallback((nb: Notebook) => {
    const count = listed.filter((e) => notebookOf(e).id === nb.id).length;
    setConfirm({
      title: `Delete “${nb.name}”?`,
      message:
        count === 0
          ? `This journal will be deleted from ${THIS_DEVICE} and your other devices.`
          : `This journal will be deleted, and its ${count === 1 ? 'entry moves' : `${count} entries move`} to Recently Deleted, where ${count === 1 ? 'it' : 'they'} can be recovered for 30 days.`,
      confirmLabel: 'Delete Journal',
      action: async () => {
        if (editingEntry && notebookOf(editingEntry).id === nb.id) await leaveEditor();
        await removeNotebook(nb.id);
        if (section === `nb:${nb.id}`) setSection('all');
        await refresh();
      },
    });
  }, [listed, notebookOf, editingEntry, leaveEditor, removeNotebook, section, refresh]);

  // ─── Suggestions ───────────────────────────────────────────────
  const startFromPrompt = useCallback(async (prompt: string) => {
    setSuggestionsOpen(false);
    await startEntry({ content: promptHtml(prompt) });
  }, [startEntry]);

  const startFromMoment = useCallback(async (moment: MomentPick) => {
    setSuggestionsOpen(false);
    // Dated when the first photo was taken, filed and placed like any entry.
    const first = moment.photos[0];
    await startEntry({ journal_date: first ? first.takenAt : new Date().toISOString(), location: moment.location }, async (entry) => {
      // Attached before the editor opens: it lays out every attachment the
      // text doesn't mention yet, in order, then saves.
      for (const photo of moment.photos) {
        try {
          await window.electronAPI.mediaAdd(entry.id, photo.path);
        } catch (err) {
          console.error('[suggestions] Could not add photo', err);
        }
      }
    });
    void refreshMedia();
  }, [startEntry, refreshMedia]);

  // ─── Keyboard ──────────────────────────────────────────────────
  const sheetOpen =
    settingsOpen || suggestionsOpen || notebookSheet !== undefined || exportSelection !== null || confirm !== null || failure !== null;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // A sheet is modal: nothing behind it should react to shortcuts.
      if (locked || sheetOpen || !commandKeyHeld(e) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (key === 'n' && !e.shiftKey) {
        e.preventDefault();
        if (!e.repeat) handleNewEntry(); // not again and again while the keys are held
      } else if (key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      } else if (key === 'f' && !editingId) {
        e.preventDefault();
        if (section === 'insights' || section === 'places') setSection('all');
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
  const counts = useMemo(() => {
    const byNotebook = new Map<string, number>();
    for (const e of listed) {
      const id = entryNotebookId(e, notebookById);
      byNotebook.set(id, (byNotebook.get(id) ?? 0) + 1);
    }
    return { all: listed.length, deleted: deleted.length, byNotebook };
  }, [listed, deleted, notebookById]);
  const insights = useMemo(() => sidebarInsights(listed), [listed]);
  const places = useMemo(
    () => listed.filter((e) => e.location).map((e) => ({ lat: e.location!.lat, lon: e.location!.lon })),
    [listed]
  );

  const timelineEntries = useMemo(() => {
    if (section === 'deleted') return deleted;
    if (scopedNotebook) return listed.filter((e) => notebookOf(e).id === scopedNotebook.id);
    return listed;
  }, [section, deleted, scopedNotebook, listed, notebookOf]);

  const placesCardMenu = useCallback((id: string, at: { x: number; y: number } | Element) => {
    const entry = listed.find((e) => e.id === id);
    if (!entry) return;
    setPlacesMenu({
      anchor: at instanceof Element ? rectOf(at) : pointRect(at.x, at.y),
      opener: at instanceof Element ? at : null,
      items: entryMenuItems(entry, notebooks, notebookOf(entry).id, {
        onOpen: (entryId) => { void openEntry(entryId); },
        onToggleBookmark: toggleBookmark,
        onExport: setExportSelection,
        onMove: moveEntry,
        onDelete: requestDelete,
      }),
    });
  }, [listed, openEntry, toggleBookmark, notebooks, notebookOf, moveEntry, requestDelete]);

  if (lockLoading) {
    return <div className="app-splash" />;
  }

  const sidebarButton = sidebarCollapsed ? (
    <button type="button" className="glass-btn" onClick={toggleSidebar} aria-label="Show sidebar" title={`Show sidebar (${keys('\\')})`}>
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

  const timelineTitle = scopedNotebook ? scopedNotebook.name : 'All Entries';

  return (
    <>
      <div className={`app-shell ${locked ? 'is-locked' : ''}`} inert={locked} aria-hidden={locked}>
        <Sidebar
          collapsed={sidebarCollapsed}
          covered={sheetOpen}
          section={section}
          onSelectSection={(s) => { void selectSection(s); }}
          notebooks={notebooks}
          counts={counts}
          insights={insights}
          places={places}
          sync={syncStatus}
          onToggleSidebar={toggleSidebar}
          onOpenSettings={() => setSettingsOpen(true)}
          onExportAll={openExportAll}
          onLock={() => { void window.electronAPI.lock(); }}
          onSyncNow={() => { void syncStatus.triggerSync(); }}
          onSuggestions={() => setSuggestionsOpen(true)}
          onNewNotebook={() => setNotebookSheet(null)}
          onEditNotebook={(nb) => setNotebookSheet(nb)}
          onDeleteNotebook={requestDeleteNotebook}
        />

        <main className="app-main" inert={sheetOpen}>
          {/* The page an entry was opened from waits underneath, so that closing the
              entry comes back to the same place in the list, the map or the calendar. */}
          <Activity mode={editingEntry ? 'hidden' : 'visible'}>
            {section === 'insights' ? (
              <InsightsView
                entries={listed}
                mediaByEntry={mediaByEntry}
                showPreviews={showPreviews}
                leading={sidebarButton}
                onOpen={(id) => { void openEntry(id); }}
              />
            ) : section === 'places' ? (
              <PlacesView
                entries={listed}
                mediaByEntry={mediaByEntry}
                notebookOf={notebookOf}
                showPreviews={showPreviews}
                leading={sidebarButton}
                onOpen={(id) => { void openEntry(id); }}
                onMenu={placesCardMenu}
              />
            ) : (
              <EntryTimeline
                mode={section === 'deleted' ? 'deleted' : 'entries'}
                entries={timelineEntries}
                title={timelineTitle}
                filter={filter}
                onFilterChange={setFilter}
                mediaByEntry={mediaByEntry}
                notebooks={notebooks}
                notebookOf={notebookOf}
                showPreviews={showPreviews}
                query={query}
                onQueryChange={setQuery}
                searchRef={searchRef}
                leading={sidebarButton}
                listKey={`${section}|${filter}`}
                onOpen={(id) => { void openEntry(id); }}
                onNew={handleNewEntry}
                onSuggestions={() => setSuggestionsOpen(true)}
                onToggleBookmark={toggleBookmark}
                onMove={moveEntry}
                onExport={(ids) => setExportSelection(ids)}
                onDelete={requestDelete}
                onRestore={(ids) => { void restoreEntries(ids); }}
                onPurge={purgeEntries}
              />
            )}
          </Activity>

          {editingEntry && (
            <JournalEditor
              key={editingEntry.id}
              ref={editorRef}
              entry={editingEntry}
              notebook={notebookOf(editingEntry)}
              notebooks={notebooks}
              isNew={freshIds.current.has(editingEntry.id)}
              leading={sidebarButton}
              onSave={handleSave}
              onClose={handleEditorClose}
              onToggleBookmark={() => toggleBookmark(editingEntry.id)}
              onUpdateMeta={(meta) => setMeta(editingEntry.id, meta)}
              onExport={() => setExportSelection([editingEntry.id])}
              onRequestDelete={() => requestDelete(editingEntry.id)}
              onMediaChanged={() => { void refreshMedia(); }}
            />
          )}
        </main>

        {placesMenu && (
          <Menu
            anchor={placesMenu.anchor}
            placement="bottom-end"
            items={placesMenu.items}
            onClose={() => setPlacesMenu(null)}
            ignore={placesMenu.opener}
          />
        )}

        {settingsOpen && (
          <Settings
            onClose={() => setSettingsOpen(false)}
            appearance={appearance}
            onAppearanceChange={(m) => { void setAppearance(m); }}
            showPreviews={showPreviews}
            onShowPreviewsChange={(v) => setPreviewsSetting(v ? 'true' : 'false')}
            photoSuggestions={photoSuggestions}
            onPhotoSuggestionsChange={(v) => setPhotoSuggestSetting(v ? 'true' : 'false')}
            syncStatus={syncStatus}
            onExport={() => {
              setSettingsOpen(false);
              openExportAll();
            }}
            onBiometricChanged={() => { void refreshBiometric(); }}
          />
        )}

        {suggestionsOpen && (
          <SuggestionsSheet
            entries={listed}
            showPreviews={showPreviews}
            photosEnabled={photoSuggestions}
            onEnablePhotos={() => setPhotoSuggestSetting('true')}
            onPrompt={(p) => { void startFromPrompt(p); }}
            onMoment={(m) => { void startFromMoment(m); }}
            onOpenEntry={(id) => {
              setSuggestionsOpen(false);
              void openEntry(id);
            }}
            onBlank={() => {
              setSuggestionsOpen(false);
              handleNewEntry();
            }}
            onClose={() => setSuggestionsOpen(false)}
          />
        )}

        {notebookSheet !== undefined && (
          <NotebookSheet
            notebook={notebookSheet}
            onSave={(input) => { void saveNotebookSheet(input); }}
            onClose={() => setNotebookSheet(undefined)}
          />
        )}

        {exportSelection && (
          <ExportPanel entries={listed} showPreviews={showPreviews} initialSelection={exportSelection} onClose={() => setExportSelection(null)} />
        )}

        {confirm && (
          <ConfirmDialog
            title={confirm.title}
            message={confirm.message}
            confirmLabel={confirm.confirmLabel}
            destructive
            onConfirm={() => {
              const action = confirm.action;
              setConfirm(null);
              void action();
            }}
            onCancel={() => setConfirm(null)}
          />
        )}

        {failure && (
          <ConfirmDialog
            title="That Didn’t Work"
            message={`If the disk is full, make some room and try again. (${failure})`}
            cancelLabel="OK"
            onCancel={() => setFailure(null)}
          />
        )}
      </div>
      {lockScreen}
    </>
  );
}
