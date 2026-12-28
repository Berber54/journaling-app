import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  APPEARANCE_SETTING_KEY,
  DEFAULT_APPEARANCE,
  resolveAppearance,
  resolveAppearanceMode,
  type AppearanceMode,
  type ResolvedAppearance,
} from '../../shared/themes';
import { useMediaQuery } from './useMediaQuery';

/**
 * Light / Dark / Automatic. The resolved mode is stamped on <html> as
 * `data-theme`; the palettes are in styles/global.css. Automatic follows the
 * system setting live: switching it repaints the app at once.
 * The choice is stored in app_config and stays on this device.
 */
export function useAppearance() {
  const [mode, setModeState] = useState<AppearanceMode>(DEFAULT_APPEARANCE);
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');

  useEffect(() => {
    let active = true;
    window.electronAPI.settingsGet(APPEARANCE_SETTING_KEY).then((saved) => {
      if (active) setModeState(resolveAppearanceMode(saved));
    });
    return () => { active = false; };
  }, []);

  const resolved: ResolvedAppearance = resolveAppearance(mode, systemDark);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolved;
  }, [resolved]);

  const setMode = useCallback(async (next: AppearanceMode) => {
    setModeState(next);
    await window.electronAPI.settingsSet(APPEARANCE_SETTING_KEY, next);
  }, []);

  return { mode, resolved, setMode };
}
