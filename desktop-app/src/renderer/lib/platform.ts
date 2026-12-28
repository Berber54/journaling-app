/**
 * The few words and shortcuts that differ between Windows, macOS and Linux.
 *
 * The screens themselves are the same on all three, so the apps can share one
 * renderer; whatever names the computer or a key goes through here instead.
 */
export type Platform = 'windows' | 'mac' | 'linux';

export const PLATFORM: Platform = (() => {
  const p = typeof window !== 'undefined' ? window.electronAPI?.platform : undefined;
  return p === 'darwin' ? 'mac' : p === 'linux' ? 'linux' : 'windows';
})();

export const IS_MAC = PLATFORM === 'mac';

/** "this PC", "this Mac" or "this computer", as in "stays on this PC". */
export const THIS_DEVICE = IS_MAC ? 'this Mac' : PLATFORM === 'linux' ? 'this computer' : 'this PC';

/** Whose light/dark setting "Automatic" follows. */
export const SYSTEM_APPEARANCE_OWNER = IS_MAC ? 'macOS’' : PLATFORM === 'linux' ? 'your desktop’s' : 'Windows’';

/** The built-in face/fingerprint unlock (Linux has none, so it never shows). */
export const BIOMETRIC_NAME = IS_MAC ? 'Touch ID' : 'Windows Hello';
export const BIOMETRIC_DETAIL = IS_MAC ? 'Unlock with your fingerprint' : 'Unlock with your face, fingerprint or PIN';

/** "Journal for Windows" and so on, for Settings › About. */
export const APP_EDITION = IS_MAC ? 'Journal for Mac' : PLATFORM === 'linux' ? 'Journal for Linux' : 'Journal for Windows';

/** A command shortcut as the platform writes it: ⌘N on a Mac, Ctrl+N elsewhere. */
export function keys(key: string): string {
  return IS_MAC ? `⌘${key}` : `Ctrl+${key}`;
}

/** Is that key held? On a Mac Ctrl isn't it: Ctrl+N and Ctrl+F move the caret there. */
export const commandKeyHeld = (e: KeyboardEvent) => (IS_MAC ? e.metaKey : e.ctrlKey);

/** Redo isn't Ctrl+Y on a Mac. */
export const REDO_KEYS = IS_MAC ? '⇧⌘Z' : 'Ctrl+Y';

/** The lock-now shortcut, which works from any app. */
export const LOCK_KEYS = IS_MAC ? '⌘L' : 'Alt+L';
