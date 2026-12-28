import { app } from 'electron';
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
