// First, before anything touches the database: honours JOURNAL_USER_DATA.
import './devDataDir.js';
import { app, BrowserWindow, globalShortcut, nativeTheme, protocol } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerIpcHandlers } from './ipcHandlers.js';
import { startNetworkMonitor, stopNetworkMonitor } from './networkMonitor.js';
import { closeDatabase, getConfig } from './database.js';
import { MEDIA_SCHEME_PRIVILEGES, registerMediaProtocol } from './mediaProtocol.js';
import { attachLockPolicy } from './lockPolicy.js';
import {
  APPEARANCE_SETTING_KEY,
  SURFACE_COLORS,
  resolveAppearance,
  resolveAppearanceMode,
} from '../shared/themes.js';

// Has to happen before the app is ready, so it sits at module scope.
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;

// No app.setName() here: the app's name decides where macOS keeps its data
// (~/Library/Application Support/<name>), so changing it would leave an
// existing journal behind.

// The window is destroyed when the user closes it and re-created when the dock
// icon is clicked, but `ipcMain.handle()` throws if a channel is registered a
// second time — so the IPC handlers are registered exactly once and given this
// live view of whichever window currently exists.
const activeWindow = new Proxy({} as BrowserWindow, {
  get(_target, prop) {
    if (!mainWindow) {
      // Callers guard with `isDestroyed()` before sending; with no window at
      // all the honest answer is "don't send".
      return prop === 'isDestroyed' ? () => true : undefined;
    }
    const value = (mainWindow as unknown as Record<string | symbol, unknown>)[prop];
    return typeof value === 'function' ? value.bind(mainWindow) : value;
  },
});

/**
 * The window opens on the lock screen, in the saved appearance — resolved here
 * rather than by the renderer, so the first frame is already the right colour.
 */
function initialBackground(): string {
  const mode = resolveAppearanceMode(getConfig(APPEARANCE_SETTING_KEY));
  // nativeTheme is left on 'system', so this is macOS's own light/dark choice —
  // the same thing the renderer's prefers-color-scheme query sees.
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
    // ─── Mac-specific: no title bar, traffic lights inset in the toolbar ───
    // Centred on the 52px toolbar row, as in Journal's own window.
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 20, y: 19 },
    backgroundColor: initialBackground(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
    icon: path.join(__dirname, '..', '..', 'build', 'icon.icns'),
    show: false,
    title: 'Custom Journal',
  });

  // Show the window once its first frame is painted, so it never flashes
  // blank. 'ready-to-show' waits for a paint Chromium judges visually
  // non-empty, a heuristic a sparse screen can fail — so once the page has
  // loaded, show it shortly afterwards regardless.
  let revealed = false;
  const reveal = () => {
    if (revealed || !mainWindow || mainWindow.isDestroyed()) return;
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

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ─── App Lifecycle ───────────────────────────────────────────

app.whenReady().then(() => {
  // Before the window exists, so the first paint can already resolve media URLs.
  registerMediaProtocol();

  createWindow();

  // ─── Mac-specific: ⌘L locks from anywhere ──────────────────
  globalShortcut.register('CommandOrControl+L', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendLock();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  registerIpcHandlers(activeWindow);
  startNetworkMonitor();
});

// ─── Mac-specific: closing the window doesn't quit ───────────
// macOS apps stay running in the dock.
app.on('window-all-closed', () => {
  // Do NOT call app.quit() on macOS.
});

// ─── Mac-specific: re-create the window when the dock icon is clicked ───
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
    // No re-registration: the handlers registered at startup already follow
    // the new window through `activeWindow`.
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopNetworkMonitor();
  closeDatabase();
});

export { mainWindow };
