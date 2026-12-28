import { useState, useEffect, useCallback } from 'react';

/**
 * Whether to offer fingerprint or face unlock: the computer has it, the user
 * hasn't switched it off, and a password exists to fall back on.
 */
async function biometricOffered(pinExists: boolean): Promise<boolean> {
  if (!pinExists) return false;
  const [osBio, pref] = await Promise.all([
    window.electronAPI.biometricAvailable(),
    window.electronAPI.settingsGet('biometric_enabled'),
  ]);
  return osBio && pref !== 'false';
}

/** The lock screen's state. The journal always starts locked. */
export function useLock() {
  const [locked, setLocked] = useState(true);
  const [hasPin, setHasPin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bioAvailable, setBioAvailable] = useState(false);

  useEffect(() => {
    void (async () => {
      const pinExists = await window.electronAPI.hasPin();
      setHasPin(pinExists);
      setBioAvailable(await biometricOffered(pinExists));
      setLoading(false);
    })();
    // The main process also locks (the lock shortcut, or leaving the window).
    // An open popover hears of it too: let it close first, and give the focus
    // back to the text for the lock screen to find.
    return window.electronAPI.onLockTriggered(() => queueMicrotask(() => setLocked(true)));
  }, []);

  const unlock = useCallback(async (password: string): Promise<boolean> => {
    const { success } = await window.electronAPI.unlock(password);
    if (success) setLocked(false);
    return success;
  }, []);

  const unlockWithBiometric = useCallback(async (): Promise<boolean> => {
    const ok = await window.electronAPI.biometricVerify('Unlock your journal');
    if (ok) setLocked(false);
    return ok;
  }, []);

  /** First run: set the password and go straight in. */
  const setPin = useCallback(async (password: string) => {
    await window.electronAPI.setPin(password);
    setHasPin(true);
    setBioAvailable(await biometricOffered(true));
    setLocked(false);
  }, []);

  /** Check again whether to offer fingerprint or face unlock (after Settings switches it). */
  const refreshBiometric = useCallback(async () => {
    setBioAvailable(await biometricOffered(await window.electronAPI.hasPin()));
  }, []);

  return { locked, hasPin, loading, bioAvailable, unlock, unlockWithBiometric, setPin, refreshBiometric };
}
