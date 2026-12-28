import { app, BrowserWindow, ipcMain } from 'electron';
import bcrypt from 'bcrypt';
import * as db from './database.js';
import { checkBiometricAvailability, verifyBiometric } from './biometric.js';
import { readPhotoMeta } from './exif.js';
import { exportJournals, revealExport } from './exportService.js';
import { holdLockForDialog } from './lockPolicy.js';
import { importFile } from './mediaStore.js';
import { PHOTO_SUGGESTIONS_SETTING_KEY, recentPhotoMoments } from './photoSuggestions.js';
import { getSyncStatus, login, onEntriesChanged, onStatusChange, register, sync } from './syncService.js';
import { TITLEBAR_HEIGHT } from '../shared/themes.js';
import type { EntryClosing, WindowChrome } from '../shared/types.js';

type Handler = (...args: any[]) => unknown;

/**
 * A sync can move hundreds of photos, one after another, and telling the page
 * means looking at every photo's file. So the first change is passed on at once,
 * and the next ones at most twice a second.
 */
function atMostTwiceASecond(tell: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastTime = -Infinity;
  return () => {
    timer ??= setTimeout(() => {
      timer = null;
      lastTime = performance.now();
      tell();
    }, Math.max(0, lastTime + 500 - performance.now()));
  };
}

/**
 * Everything the page can ask of the main process. Each channel name has a
 * matching function in preload/index.cts, which is how the page calls it.
 * `getWindow` returns the current window (on a Mac it can be closed and re-opened).
 */
export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  /** Tell the page something happened (a sync pulled entries, it's time to lock…). */
  const notify = (channel: string, ...args: unknown[]) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  };

  // Channels that change the journal: saved here at once, then synced shortly after.
  const changes: Record<string, Handler> = {
    'entry:create': db.createEntry,
    'entry:update': db.updateEntry,
    'entry:delete': db.deleteEntry,
    'entry:restore': db.restoreEntry,
    'entry:purge': db.purgeEntry,
    'notebook:create': db.createNotebook,
    'notebook:update': db.updateNotebook,
    'notebook:delete': db.deleteNotebook,
    // The page sends a file path, not bytes, so a video never crosses over;
    // copying it in keeps the entry's copy even if the original is moved.
    'media:add': async (journalId: string, sourcePath: string) => db.addMedia(journalId, await importFile(sourcePath)),
    'media:delete': db.deleteMedia,
  };
  for (const [channel, change] of Object.entries(changes)) {
    ipcMain.handle(channel, async (_event, ...args) => {
      const result = await change(...args);
      syncSoon();
      return result;
    });
  }

  // Everything else just answers.
  const answers: Record<string, Handler> = {
    'entry:list': db.getAllEntries,
    'entry:list-deleted': db.getDeletedEntries,
    'notebook:list': db.getNotebooks,
    'media:list': db.getMedia,
    'media:list-all': db.getAllMedia,
    // Where a photo was taken, read from the file itself — used to offer the entry a place.
    'media:geotag': (id: string) => photoPosition(typeof id === 'string' ? db.mediaFilePath(id) : null),
    'file:geotag': (file: string) => photoPosition(typeof file === 'string' && /\.jpe?g$/i.test(file) ? file : null),
    // The Pictures folder is read only once the user has switched suggestions on.
    'suggestions:recent-photos': () => (db.getConfig(PHOTO_SUGGESTIONS_SETTING_KEY) === 'true' ? recentPhotoMoments() : []),
    'settings:get': db.getConfig,
    'settings:set': db.setConfig,
    'sync:trigger': () => sync(),
    'sync:get-status': getSyncStatus,
    'auth:login': login,
    'auth:register': register,
    'auth:is-configured': () => !!(db.getConfig('auth_token') && db.getConfig('server_url')),
    'lock:lock': () => notify('lock:lock'),
    'lock:unlock': async (password: string) => {
      const hash = db.getConfig('pin_hash');
      return { success: !!hash && (await bcrypt.compare(password, hash)) };
    },
    'lock:set-pin': async (password: string) => db.setConfig('pin_hash', await bcrypt.hash(password, 12)),
    'lock:has-pin': () => db.getConfig('pin_hash') !== null,
    'lock:hold-for-dialog': () => holdLockForDialog(),
    'biometric:available': () => checkBiometricAvailability(),
    'biometric:verify': (reason?: string) => {
      // The prompt has to come from the app in front: on Windows only the
      // foreground process may bring the Hello prompt forward.
      const win = getWindow();
      if (win && !win.isDestroyed()) {
        win.show();
        win.focus();
        win.moveTop();
      }
      return verifyBiometric(reason);
    },
    'export:reveal': revealExport,
    'window:set-chrome': (chrome: WindowChrome) => setWindowChrome(getWindow(), chrome),
    'app:version': () => app.getVersion(),
  };
  for (const [channel, answer] of Object.entries(answers)) {
    ipcMain.handle(channel, (_event, ...args) => answer(...args));
  }

  // The blocking call, sent only while the window closes: better-sqlite3 is
  // synchronous, so once returnValue is set the words are on disk.
  ipcMain.on('entry:close-sync', (event, id: string, closing: EntryClosing) => {
    try {
      db.closeEntry(id, closing);
      event.returnValue = { ok: true };
    } catch (err) {
      console.error('[ipc] Saving while closing failed:', err);
      event.returnValue = { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('export:run', (event, options) => {
    // The save dialog takes focus; that isn't the user walking away, so don't lock.
    holdLockForDialog();
    // Parented to the window that asked — Electron needs a real BrowserWindow here.
    return exportJournals(BrowserWindow.fromWebContents(event.sender), options);
  });

  onStatusChange(atMostTwiceASecond(() => {
    notify('sync:on-status-change', getSyncStatus());
    updateDockBadge();
  }));
  onEntriesChanged(atMostTwiceASecond(() => notify('entry:changed')));

  // Recently Deleted keeps entries for 30 days: checked at launch, then every 6 hours.
  const purgeExpired = () => {
    try {
      if (db.purgeExpiredDeletions() > 0) {
        syncSoon();
        notify('entry:changed');
      }
    } catch (err) {
      console.error('[ipc] Purging expired deletions failed:', err);
    }
  };
  purgeExpired();
  setInterval(purgeExpired, 6 * 60 * 60 * 1000);

  // And a sync every 5 minutes, whatever happens. Also on coming back to the
  // window: an entry left open here may have been added to on another device, and
  // going on in the old version would replace the new one.
  setInterval(() => void sync(), 5 * 60 * 1000);
  app.on('browser-window-focus', () => void sync());

  console.log('[ipc] All handlers registered');
}

/** Sync 3 seconds after the last change, so a burst of edits goes up together. */
let syncTimer: ReturnType<typeof setTimeout> | null = null;
function syncSoon(): void {
  // The badge updates at once: a sync with no server returns before reporting status.
  updateDockBadge();
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => void sync(), 3000);
}

/** macOS: the dock icon shows how many changes haven't synced yet, once there's a server to sync with. */
function updateDockBadge(): void {
  const waiting = db.getConfig('auth_token') ? db.getPendingCount() : 0;
  app.dock?.setBadge(waiting > 0 ? String(waiting) : '');
}

async function photoPosition(file: string | null): Promise<{ lat: number; lon: number } | null> {
  if (!file) return null;
  const { lat, lon } = await readPhotoMeta(file);
  return lat !== null && lon !== null ? { lat, lon } : null;
}

/**
 * The page reports the colour of what it's showing (list, editor, lock screen).
 * On Windows the caption buttons drawn over the page are recoloured to match;
 * every platform gets it as the window's background.
 */
function setWindowChrome(win: BrowserWindow | null, chrome: WindowChrome): void {
  const hex = /^#[0-9a-f]{6}$/i;
  if (!win || win.isDestroyed() || !chrome || !hex.test(chrome.color) || !hex.test(chrome.symbolColor)) return;
  if (process.platform === 'win32') {
    try {
      win.setTitleBarOverlay({ color: chrome.color, symbolColor: chrome.symbolColor, height: TITLEBAR_HEIGHT });
    } catch {
      // A window made without the overlay — nothing to recolour.
    }
  }
  win.setBackgroundColor(chrome.color);
}
