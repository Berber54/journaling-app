import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import {
  APPEARANCE_SETTING_KEY,
  DEFAULT_APPEARANCE,
  resolveAppearance,
  resolveAppearanceMode,
  type AppearanceMode,
  type ResolvedAppearance,
} from '../../shared/themes';

const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Light / Dark / Automatic. The resolved mode is stamped on <html> as
 * `data-theme`; the palettes are in styles/global.css. Automatic follows
 * Windows live — flipping the system theme repaints the app immediately.
 * The choice is stored in app_config and stays on this device.
 */
export function useAppearance() {
  const [mode, setModeState] = useState<AppearanceMode>(DEFAULT_APPEARANCE);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(DARK_QUERY).matches);

  useEffect(() => {
    let active = true;
    window.electronAPI.settingsGet(APPEARANCE_SETTING_KEY).then((saved) => {
      if (active) setModeState(resolveAppearanceMode(saved));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const query = window.matchMedia(DARK_QUERY);
    const onChange = () => setSystemDark(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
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
