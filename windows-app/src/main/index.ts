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
  SYMBOL_COLORS,
  TITLEBAR_HEIGHT,
  resolveAppearance,
  resolveAppearanceMode,
} from '../shared/themes.js';

// Has to happen before the app is ready, so it sits at module scope.
protocol.registerSchemesAsPrivileged([MEDIA_SCHEME_PRIVILEGES]);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;

// Set app user model ID for Windows taskbar grouping and pinning
app.setName('Journal');
app.setAppUserModelId('com.journal.app');

/**
 * The window opens on the lock screen, in the saved appearance. Resolving it
 * here — rather than waiting for the renderer — is what keeps the first frame,
 * and the caption buttons over it, from flashing the wrong colour.
 */
function initialChrome(): { color: string; symbolColor: string } {
  const mode = resolveAppearanceMode(getConfig(APPEARANCE_SETTING_KEY));
  // nativeTheme is left on 'system', so this is Windows' own light/dark choice —
  // the same thing the renderer's prefers-color-scheme query sees.
  const resolved = resolveAppearance(mode, nativeTheme.shouldUseDarkColors);
  return { color: SURFACE_COLORS[resolved].lock, symbolColor: SYMBOL_COLORS[resolved] };
}

function sendLock(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('lock:lock');
  }
}

function createWindow(): void {
  const chrome = initialChrome();

  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 860,
    minHeight: 600,
    // Like a Mac app: no Windows title strip. The page runs to the top edge and
    // the system caption buttons float over its top-right corner, coloured to
    // match whatever the page is showing (see window:set-chrome).
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: chrome.color,
      symbolColor: chrome.symbolColor,
      height: TITLEBAR_HEIGHT,
    },
    backgroundColor: chrome.color,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // Needed for better-sqlite3 in preload
    },
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    show: false,
    title: 'Journal',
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

  // Load renderer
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

  // Register global shortcut: Alt+L to lock
  globalShortcut.register('Alt+L', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      sendLock();
      // Bring window to front so user sees the lock screen
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // Register IPC handlers and start network monitor
  registerIpcHandlers(mainWindow!);
  startNetworkMonitor();
});

app.on('window-all-closed', () => {
  globalShortcut.unregisterAll();
  stopNetworkMonitor();
  closeDatabase();
  app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

export { mainWindow };
