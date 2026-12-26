import { useCallback, useEffect, useState } from 'react';
import type { JournalMedia } from '../../shared/types';

/**
 * Every entry's photos and videos, keyed by entry id — what the entry cards
 * draw their collages from. Refreshed after a sync (files arrive, or are
 * deleted elsewhere) and whenever the editor closes, since it may have added
 * or removed attachments.
 */
export function useMediaIndex() {
  const [mediaByEntry, setMediaByEntry] = useState<Map<string, JournalMedia[]>>(() => new Map());

  const refreshMedia = useCallback(async () => {
    const all = await window.electronAPI.mediaListAll();
    const next = new Map<string, JournalMedia[]>();
    for (const media of all) {
      const list = next.get(media.journal_id);
      if (list) list.push(media);
      else next.set(media.journal_id, [media]);
    }
    setMediaByEntry(next);
  }, []);

  useEffect(() => { refreshMedia(); }, [refreshMedia]);

  useEffect(() => {
    return window.electronAPI.onJournalsChanged(() => { refreshMedia(); });
  }, [refreshMedia]);

  return { mediaByEntry, refreshMedia };
}
