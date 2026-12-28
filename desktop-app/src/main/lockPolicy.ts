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
 * window. That isn't the user leaving, so before one opens the lock is held:
 * losing the focus just after that doesn't lock. If the window hasn't got the
 * focus back after 10 minutes, the user has left with the dialog open, and the
 * journal locks.
 */

/** app_config key: seconds between leaving the window and the lock ('0' = immediately). */
const LOCK_AFTER_SETTING_KEY = 'lock_after';

/** How soon after it's asked for a dialog takes the focus, and how long it may keep it. */
const DIALOG_OPENS_WITHIN_MS = 10 * 1000;
const DIALOG_LIMIT_MS = 10 * 60 * 1000;

let lockTimer: ReturnType<typeof setTimeout> | null = null;
let heldUntil = 0;

export function holdLockForDialog(): void {
  heldUntil = performance.now() + DIALOG_OPENS_WITHIN_MS;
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
    clearTimer();
    const isDialog = reason === 'blur' && performance.now() < heldUntil;
    const delay = lockDelayMs() + (isDialog ? DIALOG_LIMIT_MS : 0);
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
    heldUntil = 0;
    clearTimer();
  });
  win.on('closed', clearTimer);
}
