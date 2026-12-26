import { app } from 'electron';
import path from 'node:path';

/**
 * Point the app at a scratch data folder when JOURNAL_USER_DATA is set.
 *
 * Lets a development build run against throwaway entries without opening, or
 * writing to, the real journal in %APPDATA%\Journal. Unset (the normal case) it
 * does nothing.
 *
 * This must be the first import in index.ts: database.ts resolves its file path
 * the moment it is loaded, so the override has to be in place before then.
 */
const override = process.env.JOURNAL_USER_DATA;
if (override) {
  app.setPath('userData', path.resolve(override));
  // A stand-in Pictures folder for photo suggestions, so a test run never
  // looks through the real one. Only honoured alongside JOURNAL_USER_DATA.
  const pictures = process.env.JOURNAL_PICTURES;
  if (pictures) app.setPath('pictures', path.resolve(pictures));
}
