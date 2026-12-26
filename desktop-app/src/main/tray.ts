import { Menu, Tray, nativeImage } from 'electron';
import { sync } from './syncService.js';

/**
 * Linux only: the tray icon. Closing the window hides Journal here instead of
 * quitting, and the tray menu is how it's shown again or really quit.
 */
let tray: Tray | null = null;

export function createTray(iconPath: string, actions: { toggleWindow: () => void; quit: () => void }): void {
  const icon = nativeImage.createFromPath(iconPath);
  // A blank tray icon almost always means build/icons/*.png wasn't packaged.
  if (icon.isEmpty()) console.warn('[tray] icon missing at', iconPath);

  tray = new Tray(icon);
  tray.setToolTip('Journal');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show/Hide', click: actions.toggleWindow },
      // Straight to the sync engine, so it works while the window is hidden.
      { label: 'Sync Now', click: () => void sync().catch((err) => console.error('[tray] Sync failed:', err)) },
      { type: 'separator' },
      { label: 'Quit', click: actions.quit },
    ])
  );
  tray.on('click', actions.toggleWindow);
}

export function hasTray(): boolean {
  return tray !== null;
}

export function destroyTray(): void {
  tray?.destroy();
  tray = null;
}
