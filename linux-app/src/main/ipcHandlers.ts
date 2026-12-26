import { app, ipcMain, BrowserWindow } from 'electron';
import bcrypt from 'bcrypt';
import {
  getAllJournals,
  getJournalById,
  createJournal,
  updateJournal,
  deleteJournal,
  getConfig,
  setConfig,
  getAllConfig,
  addMedia,
  getMedia,
  getAllMedia,
  deleteMedia,
  mediaFilePath,
  getDeletedJournals,
  restoreJournal,
  purgeJournal,
  purgeExpiredDeletions,
  getNotebooks,
  createNotebook,
  updateNotebook,
  deleteNotebook,
} from './database.js';
import { readPhotoMeta } from './exif.js';
import { PHOTO_SUGGESTIONS_SETTING_KEY, recentPhotoMoments } from './photoSuggestions.js';
import { importFile } from './mediaStore.js';
import { sync, login, register, getSyncStatus, onStatusChange, onJournalsChanged } from './syncService.js';
import { checkBiometricAvailability, verifyBiometric } from './biometric.js';
import { exportJournals, revealExport } from './exportService.js';
import type { ExportOptions, NewEntryInput, NotebookInput, WindowChrome } from '../shared/types.js';
import { TITLEBAR_HEIGHT } from '../shared/themes.js';
import { holdLockForDialog } from './lockPolicy.js';

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const BCRYPT_ROUNDS = 12;

// ─── macOS: the dock badge shows how many entries haven't synced ───
function updateDockBadge(pendingCount: number): void {
  if (process.platform !== 'darwin' || !app.dock) return;
  app.dock.setBadge(pendingCount > 0 ? pendingCount.toString() : '');
}

// Debounce timer for sync-after-save
let syncDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function debouncedSync(): void {
  // Refresh the badge from the new pending count straight away: a sync that is
  // offline or not set up returns before it reports a status change, which is
  // exactly when the badge matters (entries with no server to go to).
  updateDockBadge(getSyncStatus().pendingCount);

  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    sync().catch(err => console.error('[ipc] Debounced sync failed:', err));
  }, 3000);
}

export function registerIpcHandlers(mainWindow: BrowserWindow): void {

  // ─── Journal Handlers ──────────────────────────────────────

  ipcMain.handle('journal:get-all', () => {
    return getAllJournals();
  });

  ipcMain.handle('journal:get-by-id', (_event, id: string) => {
    return getJournalById(id);
  });

  ipcMain.handle('journal:create', (_event, entry: NewEntryInput) => {
    const created = createJournal(entry);
    debouncedSync();
    return created;
  });

  ipcMain.handle('journal:update', (_event, id: string, updates: any) => {
    const updated = updateJournal(id, updates);
    debouncedSync();
    return updated;
  });

  // The blocking twin of journal:update, sent only while the window unloads.
  // better-sqlite3 is synchronous, so by the time returnValue is set the row is
  // on disk and the closing renderer can be torn down without losing anything.
  ipcMain.on('journal:update-sync', (event, id: string, updates: any) => {
    try {
      updateJournal(id, updates);
      debouncedSync();
      event.returnValue = { ok: true };
    } catch (err: any) {
      console.error('[ipc] Synchronous save failed:', err);
      event.returnValue = { ok: false, error: String(err?.message ?? err) };
    }
  });

  ipcMain.handle('journal:delete', (_event, id: string) => {
    deleteJournal(id);
    debouncedSync();
  });

  // ─── Recently Deleted ──────────────────────────────────────

  ipcMain.handle('journal:get-deleted', () => getDeletedJournals());

  ipcMain.handle('journal:restore', (_event, id: string) => {
    const restored = restoreJournal(id);
    debouncedSync();
    return restored;
  });

  ipcMain.handle('journal:purge', (_event, id: string) => {
    purgeJournal(id);
    debouncedSync();
  });

  // Thirty days in Recently Deleted, then gone — checked at launch and every
  // few hours, for an app that's left running.
  const purgeExpired = () => {
    try {
      if (purgeExpiredDeletions() > 0) {
        debouncedSync();
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('journal:changed');
      }
    } catch (err) {
      console.error('[ipc] Purging expired deletions failed:', err);
    }
  };
  purgeExpired();
  setInterval(purgeExpired, 6 * 60 * 60 * 1000);

  // ─── Journals (notebooks) ──────────────────────────────────

  ipcMain.handle('notebook:list', () => getNotebooks());

  ipcMain.handle('notebook:create', (_event, input: NotebookInput) => {
    const created = createNotebook(input);
    debouncedSync();
    return created;
  });

  ipcMain.handle('notebook:update', (_event, id: string, input: NotebookInput) => {
    const updated = updateNotebook(id, input);
    debouncedSync();
    return updated;
  });

  ipcMain.handle('notebook:delete', (_event, id: string) => {
    deleteNotebook(id);
    debouncedSync();
  });

  // ─── Media Handlers (images + video) ───────────────────────

  // The renderer hands over a path, not bytes: a video has no business crossing
  // the IPC bridge, and copying it here keeps the entry's own copy stable even
  // if the user later moves or deletes the original file.
  ipcMain.handle('media:add', async (_event, journalId: string, sourcePath: string) => {
    const imported = await importFile(sourcePath);
    const media = addMedia(journalId, imported);
    debouncedSync(); // metadata first, then the bytes follow
    return media;
  });

  ipcMain.handle('media:list', (_event, journalId: string) => {
    return getMedia(journalId);
  });

  ipcMain.handle('media:list-all', () => {
    return getAllMedia();
  });

  ipcMain.handle('media:delete', (_event, id: string) => {
    deleteMedia(id);
    debouncedSync(); // propagate the tombstone so it's removed everywhere
  });

  // A photo's own GPS position, read from the file on this device. Used to
  // offer (or fill in) the entry's place; never stored or synced by itself.
  ipcMain.handle('media:geotag', async (_event, id: string) => {
    const file = typeof id === 'string' ? mediaFilePath(id) : null;
    if (!file) return null;
    const meta = await readPhotoMeta(file);
    return meta.lat !== null && meta.lon !== null ? { lat: meta.lat, lon: meta.lon } : null;
  });

  ipcMain.handle('file:geotag', async (_event, sourcePath: string) => {
    if (typeof sourcePath !== 'string' || !/\.jpe?g$/i.test(sourcePath)) return null;
    const meta = await readPhotoMeta(sourcePath);
    return meta.lat !== null && meta.lon !== null ? { lat: meta.lat, lon: meta.lon } : null;
  });

  // ─── Suggestions ───────────────────────────────────────────

  // Reads the Pictures folder only once the user has turned this on in
  // Settings; checked here too, so no other caller can start it.
  ipcMain.handle('suggestions:recent-photos', async () => {
    if (getConfig(PHOTO_SUGGESTIONS_SETTING_KEY) !== 'true') return [];
    return recentPhotoMoments();
  });

  // ─── Sync Handlers ─────────────────────────────────────────

  ipcMain.handle('sync:trigger', async () => {
    return sync();
  });

  ipcMain.handle('sync:get-status', () => {
    return getSyncStatus();
  });

  // Forward sync status changes to renderer
  onStatusChange((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('sync:on-status-change', status);
    }
    updateDockBadge(status.pendingCount);
  });

  // Tell the renderer to reload its journal list after a sync pulls new data
  onJournalsChanged(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('journal:changed');
    }
  });

  // ─── Lock Handlers ─────────────────────────────────────────

  ipcMain.handle('lock:lock', () => {
    // The renderer listens for 'lock:lock' event via onLockTriggered
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lock:lock');
    }
  });

  ipcMain.handle('lock:unlock', async (_event, pin: string) => {
    const pinHash = getConfig('pin_hash');
    if (!pinHash) return { success: false };

    const valid = await bcrypt.compare(pin, pinHash);
    return { success: valid };
  });

  ipcMain.handle('lock:set-pin', async (_event, pin: string) => {
    const hash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
    setConfig('pin_hash', hash);
  });

  ipcMain.handle('lock:has-pin', () => {
    return getConfig('pin_hash') !== null;
  });

  ipcMain.handle('lock:is-locked', () => {
    // The lock state is managed in the renderer; this is a fallback
    return true;
  });

  ipcMain.handle('lock:hold-for-dialog', () => {
    holdLockForDialog();
  });

  // ─── Biometric Handlers (Windows Hello / Touch ID) ──────────

  ipcMain.handle('biometric:available', () => {
    return checkBiometricAvailability();
  });

  ipcMain.handle('biometric:verify', (_event, reason?: string) => {
    // Bring our window to the foreground first. Windows grants the child
    // PowerShell process the right to foreground the Hello prompt only when
    // it is spawned by the current foreground process — this guarantees that.
    // (On a Mac the Touch ID sheet is presented by this app, so a window left
    // in the background would leave nothing visible to respond to.)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
      mainWindow.moveTop();
    }
    return verifyBiometric(reason);
  });

  // ─── Export Handlers ───────────────────────────────────────

  // Writing files needs a save/folder dialog, which belongs to the window, and
  // reads the local database directly — so it all lives in the main process.
  ipcMain.handle('export:run', async (event, options: ExportOptions) => {
    // The save/folder dialog takes focus from the window; that isn't the user
    // walking away, so it mustn't lock the journal behind the dialog.
    holdLockForDialog();
    // Parent the dialog to the window that asked. Not `mainWindow`: on a Mac
    // that's a stand-in following whichever window exists, and Electron reads
    // anything that isn't a real BrowserWindow as the dialog's options instead.
    return exportJournals(BrowserWindow.fromWebContents(event.sender), options);
  });

  ipcMain.handle('export:reveal', (_event, target: string) => {
    revealExport(target);
  });

  // ─── Settings Handlers ─────────────────────────────────────

  ipcMain.handle('settings:get', (_event, key: string) => {
    return getConfig(key);
  });

  ipcMain.handle('settings:set', (_event, key: string, value: string) => {
    setConfig(key, value);
  });

  ipcMain.handle('settings:get-all', () => {
    return getAllConfig();
  });

  // ─── Auth Handlers ─────────────────────────────────────────

  ipcMain.handle('auth:login', async (_event, serverUrl: string, username: string, password: string) => {
    return login(serverUrl, username, password);
  });

  ipcMain.handle('auth:register', async (_event, serverUrl: string, username: string, password: string) => {
    return register(serverUrl, username, password);
  });

  ipcMain.handle('auth:is-configured', () => {
    const token = getConfig('auth_token');
    const serverUrl = getConfig('server_url');
    return !!(token && serverUrl);
  });

  // ─── Window chrome ─────────────────────────────────────────

  // The caption buttons are drawn by the main process on top of the page, so
  // the renderer reports what it is showing (list, editor, lock screen) and
  // the buttons are recoloured to sit on it seamlessly.
  ipcMain.handle('window:set-chrome', (_event, chrome: WindowChrome) => {
    if (!chrome || !HEX_COLOR.test(chrome.color) || !HEX_COLOR.test(chrome.symbolColor)) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      // Only Windows draws caption buttons over the page; a Mac's traffic
      // lights and Linux's title bar look after themselves.
      if (process.platform === 'win32') {
        try {
          mainWindow.setTitleBarOverlay({
            color: chrome.color,
            symbolColor: chrome.symbolColor,
            height: TITLEBAR_HEIGHT,
          });
        } catch {
          // A window made without the overlay (the Mac or Linux build run on
          // Windows for testing) — nothing to recolour.
        }
      }
      mainWindow.setBackgroundColor(chrome.color);
    }
  });

  ipcMain.handle('app:version', () => app.getVersion());

  // ─── Periodic Sync (every 5 minutes) ──────────────────────

  setInterval(() => {
    sync().catch(err => console.error('[ipc] Periodic sync failed:', err));
  }, 5 * 60 * 1000);

  console.log('[ipc] All handlers registered');
}
