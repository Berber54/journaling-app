// First, before anything opens the database: decides where the journal lives,
// and makes sure no other copy of the app has it open.
import { cannotStart } from './dataDir.js';
import { app, BrowserWindow, dialog, globalShortcut, nativeTheme, powerMonitor, protocol, type BrowserWindowConstructorOptions } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerIpcHandlers } from './ipcHandlers.js';
import { startNetworkMonitor, stopNetworkMonitor } from './networkMonitor.js';
import { getConfig } from './database.js';
import { MEDIA_SCHEME_PRIVILEGES, registerMediaProtocol } from './mediaProtocol.js';
import { attachLockPolicy, holdLockForDialog } from './lockPolicy.js';
import { createTray, destroyTray, hasTray } from './tray.js';
import { APPEARANCE_SETTING_KEY, SURFACE_COLORS, SYMBOL_COLORS, TITLEBAR_HEIGHT, resolveAppearance, resolveAppearanceMode } from '../shared/themes.js';

/**
 * The app's starting point: creates the window and handles the app's life
 * cycle. One build serves Windows, macOS and Linux; where they differ, it's
 * marked here.
 */
const IS_MAC = process.platform === 'darwin';
const IS_LINUX = process.platform === 'linux';
const APP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Lets <img> and <video> load journal-media:// URLs. Must happen before the app is ready.
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES]);

if (IS_LINUX) {
  // Wayland hands out global shortcuts only through this portal. Harmless on X11.
  app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');
}
// The Mac app is "Custom Journal", so it isn't mistaken for Apple's own Journal
// app. The name shows in menus ("Quit Journal"); the data folder is settled in dataDir.ts.
const APP_NAME = IS_MAC ? 'Custom Journal' : 'Journal';
app.setName(APP_NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.journal.app'); // taskbar grouping and pinning

/** Lock from any app: Alt+L, or ⌘L on a Mac. */
const LOCK_SHORTCUT = IS_MAC ? 'CommandOrControl+L' : 'Alt+L';

let mainWindow: BrowserWindow | null = null;
let isQuitting = false; // on Linux, closing the window only hides it unless this is set

function sendLock(): void {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('lock:lock');
}

function showWindow(): void {
  if (!mainWindow) return createWindow(); // on a Mac the app stays open without one
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

/**
 * The window opens on the lock screen in the saved appearance. Working it out
 * here, rather than in the page, keeps the first frame from flashing the wrong colour.
 */
function initialColors(): { color: string; symbolColor: string } {
  const mode = resolveAppearanceMode(getConfig(APPEARANCE_SETTING_KEY));
  const resolved = resolveAppearance(mode, nativeTheme.shouldUseDarkColors);
  return { color: SURFACE_COLORS[resolved].lock, symbolColor: SYMBOL_COLORS[resolved] };
}

/** The title bar: each system has its own look. */
function frameOptions(colors: { color: string; symbolColor: string }): BrowserWindowConstructorOptions {
  // Mac: no title bar; the traffic lights sit inset, centred on the 52px toolbar.
  if (IS_MAC) return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 20, y: 19 } };
  // Linux: the window manager's usual title bar.
  if (IS_LINUX) return { frame: true };
  // Windows: no title strip; the minimise/maximise/close buttons float over the
  // page's top-right corner, recoloured to match it (see window:set-chrome).
  return { titleBarStyle: 'hidden', titleBarOverlay: { ...colors, height: TITLEBAR_HEIGHT } };
}

function createWindow(): void {
  const colors = initialColors();
  const win = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    ...frameOptions(colors),
    backgroundColor: colors.color,
    webPreferences: {
      preload: path.join(APP_ROOT, 'dist', 'preload', 'index.cjs'), // .cts compiles to .cjs
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: !app.isPackaged, // they'd show what's behind the lock screen
    },
    // Linux needs the window icon given; Windows and macOS show the app's own.
    icon: IS_LINUX ? path.join(APP_ROOT, 'build', 'icons', '256x256.png') : undefined,
    show: false,
    title: APP_NAME,
  });
  mainWindow = win;

  // Show the window once it has painted, so it never flashes blank. Chromium's
  // 'ready-to-show' can miss a sparse first screen, hence the fallback.
  // On Linux, --hidden (used for autostart) leaves it in the tray instead.
  const startHidden = IS_LINUX && process.argv.includes('--hidden');
  let revealed = false;
  const reveal = () => {
    if (startHidden || revealed || win.isDestroyed()) return;
    revealed = true;
    win.show();
  };
  win.once('ready-to-show', reveal);
  win.webContents.once('did-finish-load', () => setTimeout(reveal, 500));

  if (process.env.NODE_ENV === 'development' || process.argv.includes('--dev')) {
    win.loadURL('http://localhost:5173');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadFile(path.join(APP_ROOT, 'dist', 'renderer', 'index.html'));
  }

  // The page never goes anywhere else, whatever an entry's HTML may hold.
  win.webContents.on('will-navigate', (event) => {
    if (event.url !== win.webContents.getURL()) event.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // The page crashed (out of memory, say): start it afresh, at the lock screen, rather
  // than leave the window blank. Not if it crashes again right away, though.
  let lastCrash = -Infinity;
  win.webContents.on('render-process-gone', (_event, { reason }) => {
    console.error('[window] The page crashed:', reason);
    if (!win.isDestroyed() && performance.now() - lastCrash > 10_000) win.reload();
    lastCrash = performance.now();
  });

  attachLockPolicy(win, sendLock);

  // The page objects to being closed: the last words written can't be saved (see JournalEditor.tsx).
  win.webContents.on('will-prevent-unload', (event) => {
    showWindow();
    holdLockForDialog();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Your latest words couldn’t be saved.',
      detail: 'Is the disk full? Keep Journal open and make some room, and they’ll be saved by themselves. If you close it now, they’re lost.',
      buttons: ['Keep Open', 'Close Anyway'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) event.preventDefault(); // overrules the page: the window closes
    else isQuitting = false;
  });

  // Linux: closing hides to the tray (and locks, since it's out of sight).
  win.on('close', (event) => {
    if (IS_LINUX && hasTray() && !isQuitting) {
      event.preventDefault();
      win.hide();
      sendLock();
    }
  });
  win.on('closed', () => {
    mainWindow = null;
  });
}

function toggleWindow(): void {
  if (mainWindow?.isVisible()) {
    mainWindow.hide();
    sendLock();
  } else {
    showWindow();
  }
}

function start(): void {
  registerMediaProtocol(); // before the first paint can ask for a photo
  registerIpcHandlers(() => mainWindow);
  createWindow();
  if (IS_LINUX) {
    createTray(path.join(APP_ROOT, 'build', 'icons', '32x32.png'), {
      toggleWindow,
      quit: () => {
        isQuitting = true;
        app.quit();
      },
    });
  }
  const registered = globalShortcut.register(LOCK_SHORTCUT, () => {
    sendLock();
    showWindow();
  });
  // On Wayland without the portal; locking on blur, minimise and the tray still work.
  if (!registered) console.warn(`[shortcut] ${LOCK_SHORTCUT} not registered`);
  // A sleeping computer is an unattended one. (And lockPolicy's countdown stands still meanwhile.)
  powerMonitor.on('suspend', sendLock);
  startNetworkMonitor();

  app.on('second-instance', showWindow); // launched again while running
  app.on('activate', showWindow); // Mac: its dock icon was clicked
}

app.whenReady().then(() => {
  start();
  process.off('uncaughtException', cannotStart); // from here on, one thing going wrong doesn't end the app
}).catch(cannotStart);

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  // A Mac app stays in the dock; on Linux the tray keeps it running.
  if (IS_MAC || (IS_LINUX && hasTray())) return;
  app.quit();
});

// The database isn't closed here, as a sync may still be finishing: better-sqlite3
// closes it at the very end, when nothing can run any more.
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopNetworkMonitor();
  destroyTray();
});
