import type { BrowserWindow } from 'electron';
import { getConfig } from './database.js';

/**
 * When leaving the window locks the journal.
 *
 * Leaving = the window loses focus or is minimised. By default the lock is
 * immediate; Settings → Lock can delay it ("Require Password: After 1 Minute"
 * etc., as Apple's Journal does), and the delay is cancelled if the window
 * comes back first. Alt+L and the Lock Journal command always lock at once —
 * they don't come through here.
 *
 * The app's own modal dialogs (file and colour pickers, the export save
 * dialog) also take focus away from the window. That isn't the user walking
 * off, so the renderer — or the export handler — places a hold first, and a
 * focus loss during the hold doesn't lock. The hold ends as soon as the window
 * has focus again, and never lasts longer than HOLD_LIMIT_MS whatever happens.
 */

/** app_config key: seconds between leaving the window and the lock ('0' = immediately). */
export const LOCK_AFTER_SETTING_KEY = 'lock_after';

const HOLD_LIMIT_MS = 10 * 60 * 1000;

let lockTimer: ReturnType<typeof setTimeout> | null = null;
let holdUntil = 0;

export function holdLockForDialog(): void {
  holdUntil = Date.now() + HOLD_LIMIT_MS;
}

function lockDelayMs(): number {
  const seconds = Number(getConfig(LOCK_AFTER_SETTING_KEY) ?? '0');
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
}

export function attachLockPolicy(win: BrowserWindow, sendLock: () => void): void {
  const clearTimer = () => {
    if (lockTimer) {
      clearTimeout(lockTimer);
      lockTimer = null;
    }
  };

  const onLeave = (reason: 'blur' | 'minimize') => {
    if (reason === 'blur' && Date.now() < holdUntil) return;
    clearTimer();
    const delay = lockDelayMs();
    if (delay === 0) {
      sendLock();
      return;
    }
    lockTimer = setTimeout(() => {
      lockTimer = null;
      sendLock();
    }, delay);
  };

  win.on('blur', () => onLeave('blur'));
  win.on('minimize', () => onLeave('minimize'));
  win.on('focus', () => {
    holdUntil = 0;
    clearTimer();
  });
  win.on('closed', clearTimer);
}
