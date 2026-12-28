import { app, dialog } from 'electron';
import path from 'node:path';

/**
 * Where the journal lives. index.ts imports this before anything else, because
 * database.ts finds its file the moment it loads.
 *
 * Normally that's Electron's per-user data folder: %APPDATA%\Journal on Windows,
 * ~/.config/Journal on Linux. The Mac app has always used the folder named after
 * its original package name, so it keeps that one.
 */
if (process.platform === 'darwin') {
  app.setPath('userData', path.join(app.getPath('appData'), 'custom-journal-mac'));
}

// For trying changes: JOURNAL_USER_DATA=<folder> runs the app on a separate data
// folder, so the real journal is never opened. With it, JOURNAL_PICTURES=<folder>
// stands in for the Pictures folder that photo suggestions look through.
const override = process.env.JOURNAL_USER_DATA;
if (override) {
  app.setPath('userData', path.resolve(override));
  const pictures = process.env.JOURNAL_PICTURES;
  if (pictures) app.setPath('pictures', path.resolve(pictures));
}

// One copy of the app per data folder: two writing to the same journal could
// damage it. A second launch ends here, and the first shows its window instead
// (see 'second-instance' in index.ts).
if (!app.requestSingleInstanceLock()) process.exit(0);

/**
 * If the journal can't be opened (the disk is full, or its file is damaged), say
 * so and quit. Otherwise the app would go on without a window, and being the one
 * copy allowed to run, keep Journal from ever opening again.
 */
export function cannotStart(error: Error): void {
  console.error('[start] The journal could not be opened:', error);
  void app.whenReady().then(() => {
    dialog.showErrorBox(
      'Your journal couldn’t be opened',
      `If the disk is full, make some room and start Journal again.\n\nThe reason given: ${error.message}\nYour entries are kept in: ${app.getPath('userData')}`
    );
    app.exit(1);
  });
}
process.once('uncaughtException', cannotStart); // until the window is there (see index.ts)
