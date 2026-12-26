import type { BrowserWindow } from 'electron';
import { getConfig } from './database.js';

/**
 * When leaving the window locks the journal. Leaving means the window loses
 * focus or is minimised. The lock is immediate unless Settings sets a delay
 * ("Require Password: After 1 Minute", as in Apple's Journal), which is
 * cancelled if the window comes back first. The lock shortcut and the Lock
 * command lock at once and don't come through here.
 *
 * The app's own dialogs (file picker, save dialog) also take focus from the
 * window. That isn't the user leaving, so a "hold" is placed first, and losing
 * focus during it doesn't lock. The hold ends when the window has focus again,
 * and lasts at most 10 minutes.
 */

/** app_config key: seconds between leaving the window and the lock ('0' = immediately). */
const LOCK_AFTER_SETTING_KEY = 'lock_after';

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
