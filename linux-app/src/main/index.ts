// First, before anything touches the database: honours JOURNAL_USER_DATA.
import './devDataDir.js';
import { app, BrowserWindow, globalShortcut, nativeTheme, protocol, Tray, Menu, nativeImage } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerIpcHandlers } from './ipcHandlers.js';
import { startNetworkMonitor, stopNetworkMonitor } from './networkMonitor.js';
import { closeDatabase, getConfig } from './database.js';
import { MEDIA_SCHEME_PRIVILEGES, registerMediaProtocol } from './mediaProtocol.js';
import { attachLockPolicy } from './lockPolicy.js';
import { sync } from './syncService.js';
import {
  APPEARANCE_SETTING_KEY,
  SURFACE_COLORS,
  resolveAppearance,
  resolveAppearanceMode,
} from '../shared/themes.js';

// Has to happen before the app is ready, so it sits at module scope.
// Without it every placed photo and video renders as a broken element.
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES]);

// ─── Linux-specific: Wayland global shortcuts ────────────────
// Wayland compositors don't hand out global key grabs directly; Electron has to
// go through the XDG global-shortcuts portal, which is behind a feature flag.
// Harmless on X11. Must be set before the app is ready.
app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ICON_DIR = path.join(__dirname, '..', '..', 'build', 'icons');

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
// Close-to-tray means a plain close is not a quit. This is the only thing that
// tells the two apart.
let isQuitting = false;

// ─── Linux-specific: WM_CLASS / desktop integration ──────────
// app.setAppUserModelId is Windows-only. And setName() does NOT set WM_CLASS on
// Linux — that comes from the executable name (linux.executableName: journal).
app.setName('Journal');

/**
 * The window opens on the lock screen, in the saved appearance — resolved here
 * rather than by the renderer, so the first frame is already the right colour.
 */
function initialBackground(): string {
  const mode = resolveAppearanceMode(getConfig(APPEARANCE_SETTING_KEY));
  // nativeTheme is left on 'system', so this follows the desktop's own
  // light/dark preference — what the renderer's prefers-color-scheme sees.
  const resolved = resolveAppearance(mode, nativeTheme.shouldUseDarkColors);
  return SURFACE_COLORS[resolved].lock;
}

function sendLock(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lock:lock');
  }
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    frame: true, // Standard window frame on Linux — the WM owns the decorations
    backgroundColor: initialBackground(),
    webPreferences: {
      // .cts compiles to .cjs — NOT .js. Get this wrong and the preload never
      // loads, window.electronAPI is undefined, and the UI dies on first call.
      preload: path.join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // Needed for better-sqlite3 in the main process
    },
    icon: path.join(ICON_DIR, '256x256.png'),
    show: false,
    title: 'Journal',
  });

  // Show the window once its first frame is painted, so it never flashes
  // blank. 'ready-to-show' waits for a paint Chromium judges visually
  // non-empty, a heuristic a sparse screen can fail — so once the page has
  // loaded, show it shortly afterwards regardless.
  // ─── Linux-specific: --hidden starts in the tray (autostart) ──
  const startHidden = process.argv.includes('--hidden');
  let revealed = false;
  const reveal = () => {
    if (startHidden || revealed || !mainWindow || mainWindow.isDestroyed()) return;
    revealed = true;
    mainWindow.show();
  };
  mainWindow.once('ready-to-show', reveal);
  mainWindow.webContents.once('did-finish-load', () => setTimeout(reveal, 500));

  if (process.env.NODE_ENV === 'development' || process.argv.includes('--dev')) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  // ─── Lock on focus loss / minimize (optionally delayed) ──
  attachLockPolicy(mainWindow, sendLock);

  // ─── Linux-specific: minimize to tray on close ─────────────
  mainWindow.on('close', (event) => {
    // Only a real quit takes the window down. Without the isQuitting guard the
    // tray's own Quit item is cancelled by this handler and the app never exits.
    if (tray && !isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
      // Out of sight is out of reach: lock now, whatever the delay setting.
      sendLock();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── Linux-specific: System Tray ─────────────────────────────

function toggleWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
    sendLock();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
}

function createTray(): void {
  const icon = nativeImage.createFromPath(path.join(ICON_DIR, '32x32.png'));
  if (icon.isEmpty()) {
    // Blank tray icon almost always means build/icons/*.png didn't get packaged.
    console.warn('[tray] icon missing at', ICON_DIR);
  }

  tray = new Tray(icon);
  tray.setToolTip('Journal');

  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show/Hide', click: toggleWindow },
      {
        label: 'Sync Now',
        // Calling sync() straight from the main process — no IPC round trip,
        // and it works while the window is hidden.
        click: () => {
          sync().catch((err) => console.error('[tray] Sync failed:', err));
        },
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ])
  );

  tray.on('click', toggleWindow);
}

// ─── App Lifecycle ───────────────────────────────────────────

// ─── Linux-specific: single instance ─────────────────────────
// The app lives in the tray, so launching it again from the app menu (or from
// the autostart entry) would otherwise open a second window on the same
// database. Hand off to the running copy instead.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Before the window exists, so the first paint can already resolve
    // journal-media:// URLs.
    registerMediaProtocol();

    createWindow();
    createTray();

    // Alt+L to lock. Returns false on Wayland if the portal isn't available —
    // blur-lock, minimize-lock and the tray still work in that case.
    const registered = globalShortcut.register('Alt+L', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        sendLock();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    if (!registered) {
      console.warn('[shortcut] Alt+L not registered (Wayland without the global-shortcuts portal?)');
    }

    registerIpcHandlers(mainWindow!);
    startNetworkMonitor();
  });
}

app.on('before-quit', () => {
  // Any quit (tray Quit, Ctrl+Q, logout) must get past close-to-tray.
  isQuitting = true;
});

app.on('window-all-closed', () => {
  // With a tray the window can close while the app keeps running. Without one
  // (tray creation failed, or no StatusNotifierItem host) fall back to quitting.
  if (!tray) app.quit();
});

app.on('will-quit', () => {
  // Single teardown point. On Linux the tray means window-all-closed is not
  // the end of life, so closing the database there would pull it out from
  // under a running app.
  globalShortcut.unregisterAll();
  stopNetworkMonitor();
  closeDatabase();
  tray?.destroy();
  tray = null;
});

export { mainWindow };
