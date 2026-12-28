import { useCallback, useEffect, useRef, useState } from 'react';
import type { JournalEntry } from '../../shared/types';
import { commandKeyHeld } from '../lib/platform';

/** The parts of an entry the editor writes. */
export type EntryText = Pick<JournalEntry, 'title' | 'content' | 'journal_date'>;

export type SaveState = 'saved' | 'saving' | 'error';

/** How long typing has to pause before the entry is written. */
const SAVE_DELAY_MS = 600;
/** After a failed write, try again this soon (the edits stay queued). */
const RETRY_DELAY_MS = 3000;

/**
 * Saving the open entry. An edit is written once typing pauses — and at once
 * whenever the user steps away: switching windows, minimising, Ctrl+S (and, in
 * the editor, locking, leaving the entry and closing the window). That's what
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
  /** Null until something is changed this visit. */
  const [saveState, setSaveState] = useState<SaveState | null>(null);
  const editedRef = useRef(false);
  /** What was last handed to the database. */
  const savedRef = useRef<EntryText>(initial);
  /** Edits not handed over yet: the whole entry as it was at the last edit. */
  const pendingRef = useRef<EntryText | null>(null);
  /** How many saves the database hasn't answered yet, and a promise for when it has: did the latest one work? */
  const inFlight = useRef(0);
  const answered = useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const captureRef = useRef(capture);
  captureRef.current = capture;
  const flushRef = useRef<() => Promise<boolean>>(async () => true);

  const stopTimer = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const schedule = (delay: number) => {
    timer.current = setTimeout(() => {
      timer.current = null;
      void flushRef.current();
    }, delay);
  };

  const persist = useCallback(async (payload: EntryText): Promise<boolean> => {
    savedRef.current = payload;
    inFlight.current++;
    try {
      await onSaveRef.current(entryId, payload);
      if (!pendingRef.current) setSaveState('saved');
      return true;
    } catch (err) {
      console.error('[editor] Save failed; will retry.', err);
      if (savedRef.current !== payload) return false; // a newer version has been handed over since
      pendingRef.current ??= payload;
      setSaveState('error');
      if (!timer.current) schedule(RETRY_DELAY_MS);
      return false;
    } finally {
      inFlight.current--;
    }
  }, [entryId]);

  /** Write any unsaved edits now, and wait for those already on their way. False if they can't be written. */
  const flushSave = useCallback((): Promise<boolean> => {
    stopTimer();
    const payload = pendingRef.current;
    pendingRef.current = null;
    if (payload) answered.current = Promise.all([persist(payload), answered.current]).then(([written]) => written);
    return answered.current;
  }, [persist]);
  flushRef.current = flushSave;

  /** Note the entry as it stands and schedule the write. */
  const queueSave = useCallback(() => {
    const payload = captureRef.current();
    if (!payload) return;
    pendingRef.current = payload;
    editedRef.current = true;
    setSaveState((state) => (state === 'error' ? state : 'saving')); // an error stays until a save works
    stopTimer();
    schedule(SAVE_DELAY_MS);
  }, []);

  /** Hand over the unsaved edits, if any, to be written another way (the window is closing). */
  const takeUnsaved = useCallback((): EntryText | null => {
    stopTimer();
    const payload = pendingRef.current;
    pendingRef.current = null;
    if (payload) savedRef.current = payload;
    return payload;
  }, []);

  /** Is everything typed so far safely in the database? */
  const isSettled = useCallback(() => pendingRef.current === null && inFlight.current === 0, []);

  useEffect(() => {
    const onBlur = () => { void flushSave(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flushSave();
    };
    // Ctrl+S: nothing is ever more than a moment from saved, but the habit is strong.
    const onKeyDown = (e: KeyboardEvent) => {
      if (commandKeyHeld(e) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [flushSave]);

  return { saveState, editedRef, queueSave, flushSave, takeUnsaved, isSettled, savedRef };
}
