import { useCallback, useEffect, useRef, useState } from 'react';

/** app_config key: JSON array of bookmarked entry ids. */
const BOOKMARKS_KEY = 'bookmarks';

/**
 * Bookmarked entries, as in Apple's Journal.
 *
 * Kept in this device's app_config beside the other local preferences rather
 * than in the journals table: bookmarking an entry never rewrites the entry
 * itself, so it can't disturb sync or the journal data in any way. The flip
 * side is that bookmarks don't travel to your other devices.
 */
export function useBookmarks() {
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => new Set());
  const current = useRef(bookmarks);

  useEffect(() => {
    let active = true;
    window.electronAPI.settingsGet(BOOKMARKS_KEY).then((raw) => {
      if (!active || !raw) return;
      try {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const next = new Set(parsed.filter((x): x is string => typeof x === 'string'));
          current.current = next;
          setBookmarks(next);
        }
      } catch {
        /* a hand-edited, unreadable value just means no bookmarks */
      }
    });
    return () => { active = false; };
  }, []);

  const toggleBookmark = useCallback((id: string) => {
    const next = new Set(current.current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    current.current = next;
    setBookmarks(next);
    window.electronAPI.settingsSet(BOOKMARKS_KEY, JSON.stringify([...next]));
  }, []);

  return { bookmarks, toggleBookmark };
}
