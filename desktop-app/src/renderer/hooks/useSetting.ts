import { useCallback, useEffect, useState } from 'react';

/** One app_config value as React state. Writes are applied at once, then stored. */
export function useSetting(key: string, fallback: string): [string, (value: string) => void] {
  const [value, setValue] = useState(fallback);

  useEffect(() => {
    let active = true;
    window.electronAPI.settingsGet(key).then((saved) => {
      if (active && saved !== null) setValue(saved);
    });
    return () => { active = false; };
  }, [key]);

  const update = useCallback((next: string) => {
    setValue(next);
    window.electronAPI.settingsSet(key, next);
  }, [key]);

  return [value, update];
}
