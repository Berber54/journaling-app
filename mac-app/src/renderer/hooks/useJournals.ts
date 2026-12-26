import { useState, useEffect, useCallback } from 'react';
import type { JournalEntry, NewEntryInput } from '../../shared/types';

/** The parts of an entry that can change without touching its words. */
export type EntryMeta = Pick<JournalEntry, 'notebook_id' | 'bookmarked' | 'location'>;

export function useJournals() {
  const [entries, setEntries] = useState<JournalEntry[]>([]);
  // Recently Deleted: tombstones that still hold their words.
  const [deleted, setDeleted] = useState<JournalEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const [all, gone] = await Promise.all([
      window.electronAPI.journalGetAll(),
      window.electronAPI.journalGetDeleted(),
    ]);
    setEntries(all);
    setDeleted(gone);
    setLoading(false);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Reload when a background sync pulls entries from the server (e.g. changes
  // made on another device, or the initial pull right after login).
  useEffect(() => {
    const unsubscribe = window.electronAPI.onJournalsChanged(() => { refresh(); });
    return unsubscribe;
  }, [refresh]);

  const create = useCallback(async (data: NewEntryInput) => {
    const entry = await window.electronAPI.journalCreate(data);
    setEntries(prev => [entry, ...prev]);
    return entry;
  }, []);

  const update = useCallback(async (id: string, updates: Partial<JournalEntry>) => {
    const entry = await window.electronAPI.journalUpdate(id, updates);
    setEntries(prev => prev.map(e => e.id === id ? entry : e));
    return entry;
  }, []);

  /**
   * Bookmark, journal or place. Only those fields are merged into the list:
   * the row that comes back may hold older words than an open editor is about
   * to save, and handing those to the editor could put them back on screen.
   */
  const updateMeta = useCallback(async (id: string, meta: Partial<EntryMeta>) => {
    setEntries(prev => prev.map(e => (e.id === id ? { ...e, ...meta } : e)));
    const entry = await window.electronAPI.journalUpdate(id, meta);
    setEntries(prev =>
      prev.map(e =>
        e.id === id
          ? {
              ...e,
              notebook_id: entry.notebook_id,
              bookmarked: entry.bookmarked,
              location: entry.location,
              updated_at: entry.updated_at,
            }
          : e
      )
    );
    return entry;
  }, []);

  const remove = useCallback(async (id: string) => {
    await window.electronAPI.journalDelete(id);
    setEntries(prev => prev.filter(e => e.id !== id));
    setDeleted(await window.electronAPI.journalGetDeleted());
  }, []);

  /** Throw away an entry that was never written in — it skips Recently Deleted. */
  const discard = useCallback(async (id: string) => {
    await window.electronAPI.journalPurge(id);
    setEntries(prev => prev.filter(e => e.id !== id));
  }, []);

  const restore = useCallback(async (id: string) => {
    await window.electronAPI.journalRestore(id);
    await refresh();
  }, [refresh]);

  const purge = useCallback(async (id: string) => {
    await window.electronAPI.journalPurge(id);
    setDeleted(prev => prev.filter(e => e.id !== id));
  }, []);

  return { entries, deleted, loading, refresh, create, update, updateMeta, remove, discard, restore, purge };
}
