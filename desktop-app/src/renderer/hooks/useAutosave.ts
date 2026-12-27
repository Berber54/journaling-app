import { useCallback, useEffect, useRef, useState } from 'react';
import type { JournalEntry } from '../../shared/types';

/** The parts of an entry the editor writes. */
export type EntryText = Pick<JournalEntry, 'title' | 'content' | 'journal_date'>;

export type SaveState = 'saved' | 'saving' | 'error';

/** How long typing has to pause before the entry is written. */
const SAVE_DELAY_MS = 600;
/** After a failed write, try again this soon (the edits stay queued). */
const RETRY_DELAY_MS = 3000;

/**
 * Saving the open entry. An edit is written once typing pauses — and at once
 * whenever the user steps away: switching windows, minimising, Ctrl+S, closing
 * the window (and, in the editor, locking and leaving the entry). That's what
 * keeps the last words typed before an alt-tab.
 *
 * `capture` returns the entry as it stands right now, or null if it isn't
 * loaded yet. The snapshot is taken at the moment of the edit, so a save can
 * happen from anywhere later without reading the page again.
 */
export function useAutosave(
  entryId: string,
  initial: EntryText,
  onSave: (id: string, updates: Partial<JournalEntry>) => Promise<void>,
  capture: () => EntryText | null
) {
  const [saveState, setSaveState] = useState<SaveState>('saved');
  // The status only shows once something has been changed this visit.
  const [edited, setEdited] = useState(false);
  /** What was last handed to the database. */
  const savedRef = useRef<EntryText>(initial);
  /** Edits not handed over yet: the whole entry as it was at the last edit. */
  const pendingRef = useRef<EntryText | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const schedule = (delay: number) => {
    timer.current = setTimeout(() => {
      timer.current = null;
      void flushRef.current();
    }, delay);
  };

  const persist = useCallback(async (payload: EntryText) => {
    savedRef.current = payload;
    try {
      await onSaveRef.current(entryId, { ...payload, updated_at: new Date().toISOString() });
      if (!pendingRef.current) setSaveState('saved');
    } catch (err) {
      console.error('[editor] Save failed; will retry.', err);
      // Queue it again, unless newer edits have replaced it.
      if (!pendingRef.current) pendingRef.current = payload;
      setSaveState('error');
      if (!timer.current) schedule(RETRY_DELAY_MS);
    }
  }, [entryId]);

  /** Write any unsaved edits now. Cheap when there are none. */
  const flushSave = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const payload = pendingRef.current;
    if (!payload) return;
    pendingRef.current = null;
    await persist(payload);
  }, [persist]);
  flushRef.current = flushSave;

  /** Note the entry as it stands and schedule the write. */
  const queueSave = useCallback(() => {
    const payload = captureRef.current();
    if (!payload) return;
    pendingRef.current = payload;
    setSaveState('saving');
    setEdited(true);
    if (timer.current) clearTimeout(timer.current);
    schedule(SAVE_DELAY_MS);
  }, []);

  useEffect(() => {
    const onBlur = () => { void flushSave(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flushSave();
    };
    // Closing the window: an ordinary save might not finish before the page is
    // gone, so this one blocks until the row is on disk.
    const onBeforeUnload = () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      const payload = pendingRef.current;
      if (!payload) return;
      pendingRef.current = null;
      savedRef.current = payload;
      const result = window.electronAPI.entryUpdateSync(entryId, { ...payload, updated_at: new Date().toISOString() });
      if (!result.ok) console.error('[editor] Final save failed:', result.error);
    };
    // Ctrl+S: nothing is ever more than a moment from saved, but the habit is strong.
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [entryId, flushSave]);

  return { saveState, edited, queueSave, flushSave, savedRef, pendingRef };
}
