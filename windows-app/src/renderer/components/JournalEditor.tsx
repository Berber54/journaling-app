import React, { useState, useEffect, useImperativeHandle, useLayoutEffect, useRef, useCallback } from 'react';
import type { EntryLocation, JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import type { EntryMeta } from '../hooks/useJournals';
import { locationFromPoint } from '../lib/geo';
import { notebookColor } from '../lib/notebooks';
import DateTimePicker from './DateTimePicker';
import LocationPicker from './LocationPicker';
import PromptsPopover from './PromptsPopover';
import { JournalGlyph } from './JournalIcons';
import { moveItems } from './EntryTimeline';
import FormatPopover, { NO_FORMATS, type ActiveFormats } from './FormatPopover';
import ImageOverlay, { type Corner, type OverlayRect } from './ImageOverlay';
import { Menu, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import {
  Bookmark,
  BookmarkFill,
  Calendar,
  Check,
  ChevronLeft,
  Ellipsis,
  MapPin,
  MapPinFill,
  Photo,
  PromptPen,
  Redo,
  Share,
  Trash,
  Undo,
  Video,
  Xmark,
} from './Icons';
import {
  type FigureKind,
  type FigureState,
  type ImageAlign,
  type ImageLayout,
  type MediaSource,
  DEFAULT_LAYOUT,
  MAX_WIDTH,
  MIN_WIDTH,
  allFigures,
  createFigure,
  findFigure,
  hydrateMedia,
  isFloating,
  readFigure,
  referencedImageIds,
  serializeContent,
  writeFigure,
} from '../lib/docImages';
import { longDate, timeOf } from '../lib/dates';
import '../styles/editor.css';
import { REDO_KEYS, THIS_DEVICE, keys } from '../lib/platform';

/** IPC payload → what hydrateMedia needs, keyed by id. */
function toMediaMap(files: JournalMedia[]): Map<string, MediaSource> {
  return new Map(files.map((f) => [f.id, { url: f.url, kind: f.kind, available: f.available }]));
}

/** Figure ids in stored HTML, read through an inert document (nothing loads). */
function idsInHtml(html: string): Set<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const ids = new Set<string>();
  doc.querySelectorAll('figure.doc-image').forEach((fig) => {
    const id = fig.getAttribute('data-image-id');
    if (id) ids.add(id);
  });
  return ids;
}

// Older entries were stored as plain text (no HTML). Detect that so we can
// preserve their line breaks when loading them into the rich-text surface.
const looksLikeHtml = (s: string) => /<[a-z][\s\S]*>/i.test(s);
const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (s: string) =>
  looksLikeHtml(s) ? s : escapeHtml(s).replace(/\n/g, '<br>');

/**
 * How long typing has to pause before the entry is written to disk. Every way
 * of leaving the entry — switching windows, locking, minimising, closing the
 * window, Done, opening something else — writes at once regardless, so this
 * only decides how often a steady stream of typing touches the disk.
 */
const SAVE_DELAY_MS = 600;
/** After a failed write, try again this soon (edits stay queued meanwhile). */
const RETRY_DELAY_MS = 3000;

const DRAG_THRESHOLD = 4; // px before a click on an image turns into a drag

/** foreColor value used to find, then strip, a "default colour" request. */
const COLOR_RESET = '#010203';
const COLOR_RESET_RGB = 'rgb(1, 2, 3)';

interface Payload {
  title: string;
  content: string;
  journal_date: string;
}

/** What App can ask of an open editor. */
export interface EditorHandle {
  /** Leave the entry as Done would: write everything, tidy files, report back via onClose. */
  close: () => Promise<void>;
}

export interface EditorCloseInfo {
  /** Nothing written, no title, no photos — a brand-new entry left like this is discarded. */
  empty: boolean;
}

interface JournalEditorProps {
  ref?: React.Ref<EditorHandle>;
  entry: JournalEntry;
  /** The journal it's filed in, and every journal it could move to. */
  notebook: Notebook;
  notebooks: Notebook[];
  /** A brand-new entry: put the caret in the body as soon as it's ready. */
  autoFocus?: boolean;
  /** Shown first in the toolbar — the sidebar button, when the sidebar is hidden. */
  leading?: React.ReactNode;
  onSave: (id: string, updates: Partial<JournalEntry>) => Promise<void>;
  onClose: (info: EditorCloseInfo) => void;
  onToggleBookmark: () => void;
  /** Bookmark, journal or place changed — saved apart from the words. */
  onUpdateMeta: (meta: Partial<EntryMeta>) => void;
  onExport: () => void;
  onRequestDelete: () => void;
  /** Photos or videos were added or removed — the entry list's collages are stale. */
  onMediaChanged: () => void;
}

interface DragState {
  imageId: string;
  fig: HTMLElement;
  mode: 'flow' | 'free';
  startX: number;
  startY: number;
  grabX: number; // pointer offset inside the figure (free mode)
  grabY: number;
  moved: boolean;
  dropRange: Range | null;
}

interface ResizeState {
  imageId: string;
  fig: HTMLElement;
  corner: Corner;
  startX: number;
  startWidthPx: number;
  columnWidth: number;
}

interface DropIndicator {
  left: number;
  top: number;
  width: number;
  height: number;
}

type PopoverState = { kind: 'date' | 'format' | 'more' | 'location' | 'prompts'; anchor: AnchorRect; opener: Element | null };

/** Prompts go into the entry in the accent colour, as Journal shows them. */
const PROMPT_STYLE = 'color: rgb(123, 104, 238); font-weight: 600;';



/** Toolbar buttons that act on the text keep the caret where it is. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export default function JournalEditor({
  ref,
  entry,
  notebook,
  notebooks,
  autoFocus = false,
  leading,
  onSave,
  onClose,
  onToggleBookmark,
  onUpdateMeta,
  onExport,
  onRequestDelete,
  onMediaChanged,
}: JournalEditorProps) {
  // App mounts a fresh editor per entry (key={entry.id}), so the id is fixed.
  const entryId = entry.id;
  const bookmarked = !!entry.bookmarked;
  const location = entry.location ?? null;
  // GPS positions of this entry's photos, read when the location picker opens.
  const [photoPoints, setPhotoPoints] = useState<{ lat: number; lon: number }[]>([]);
  const locationRef = useRef<EntryLocation | null>(location);
  locationRef.current = location;
  const onUpdateMetaRef = useRef(onUpdateMeta);
  onUpdateMetaRef.current = onUpdateMeta;
  const locationBtnRef = useRef<HTMLButtonElement | null>(null);

  const [title, setTitle] = useState(entry.title);
  const [journalDate, setJournalDate] = useState(entry.journal_date);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  // The save status only appears once something has been changed this visit.
  const [edited, setEdited] = useState(false);
  // Nothing is editable until the entry's HTML is in place: typing into the
  // empty surface first would be overwritten — or, worse, saved over the entry.
  const [loaded, setLoaded] = useState(false);
  const [activeFormats, setActiveFormats] = useState<ActiveFormats>(NO_FORMATS);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [scrolled, setScrolled] = useState(false);

  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<{ rect: OverlayRect; state: FigureState } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  // Shown above the text when a file can't be added — quieter than a dialog.
  const [mediaError, setMediaError] = useState<string | null>(null);

  const titleRef = useRef<HTMLInputElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const dateLineRef = useRef<HTMLButtonElement | null>(null);
  const formatBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);

  // id → where to read each of this entry's files. The document HTML only
  // stores placeholders; the URL and kind are looked up from here (see
  // docImages). Bytes never come through here — a journal-media:// URL lets
  // Chromium stream them, which is what makes video viable.
  const mediaRef = useRef<Map<string, MediaSource>>(new Map());
  // Every attachment this session has seen in the document. Only these can be
  // cleaned up when they leave it — never a file another device just added.
  const sessionIdsRef = useRef<Set<string>>(new Set());

  // ─── Save state ────────────────────────────────────────────────
  // savedRef: what was last handed to the database. pendingRef: edits not yet
  // handed over — always the complete, current entry, captured at the moment
  // of the edit, so it can be written from anywhere (even while unmounting)
  // without reading the page again.
  const savedRef = useRef<Payload>({ title: entry.title, content: entry.content, journal_date: entry.journal_date });
  const pendingRef = useRef<Payload | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);
  const titleValRef = useRef(entry.title);
  const dateValRef = useRef(entry.journal_date);
  const lastFieldRef = useRef<'title' | 'body'>('body');

  // Where to drop a newly uploaded image — the file dialog steals the selection.
  const savedRangeRef = useRef<Range | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);

  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onMediaChangedRef = useRef(onMediaChanged);
  onMediaChangedRef.current = onMediaChanged;
  const flushRef = useRef<() => Promise<void>>(async () => {});

  const persist = useCallback(async (payload: Payload) => {
    savedRef.current = payload;
    try {
      await onSaveRef.current(entryId, { ...payload, updated_at: new Date().toISOString() });
      if (!pendingRef.current) setSaveState('saved');
    } catch (err) {
      console.error('[editor] Save failed; will retry.', err);
      // Re-queue unless newer edits already superseded this snapshot.
      if (!pendingRef.current) pendingRef.current = payload;
      setSaveState('error');
      if (!saveTimer.current) {
        saveTimer.current = setTimeout(() => {
          saveTimer.current = null;
          void flushRef.current();
        }, RETRY_DELAY_MS);
      }
    }
  }, [entryId]);

  /** Write any unsaved edits right now. Cheap when there are none. */
  const flushSave = useCallback(async () => {
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const payload = pendingRef.current;
    if (!payload) return;
    pendingRef.current = null;
    await persist(payload);
  }, [persist]);
  flushRef.current = flushSave;

  /** Capture the entry as it stands and schedule the write. */
  const queueSave = useCallback(() => {
    const root = contentRef.current;
    if (!loadedRef.current || !root) return;
    pendingRef.current = {
      title: titleValRef.current,
      content: serializeContent(root),
      journal_date: dateValRef.current,
    };
    setSaveState('saving');
    setEdited(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      void flushRef.current();
    }, SAVE_DELAY_MS);
  }, []);

  /**
   * Delete the files of photos and videos removed from the entry during this
   * session. Done when leaving the entry rather than on every save, so an
   * Undo straight after removing a photo still has a photo to bring back.
   */
  const cleanupMedia = useCallback(async () => {
    const onDisk = idsInHtml(savedRef.current.content);
    let changed = false;
    for (const id of Array.from(sessionIdsRef.current)) {
      if (onDisk.has(id)) continue;
      sessionIdsRef.current.delete(id);
      if (!mediaRef.current.has(id)) continue;
      mediaRef.current.delete(id);
      try {
        await window.electronAPI.mediaDelete(id);
        changed = true;
      } catch {
        /* best-effort — the row is harmless if it lingers */
      }
    }
    if (changed) onMediaChangedRef.current();
  }, []);

  /** Leaving the entry: everything written, then unused files tidied away. */
  const finalize = useCallback(async () => {
    await flushSave();
    // A failed write leaves the old version on disk, which may still point at
    // the files — keep them all.
    if (pendingRef.current) return;
    await cleanupMedia();
  }, [flushSave, cleanupMedia]);

  // Every way of stepping away writes immediately. Window blur is the one that
  // matters most: alt-tabbing away locks the journal, and the words typed in
  // the last moment before it must already be on disk.
  useEffect(() => {
    const onBlur = () => { void flushSave(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void flushSave();
    };
    // Closing the window: an async write might not finish before the page is
    // torn down, so this one blocks until the row is on disk.
    const onBeforeUnload = () => {
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const payload = pendingRef.current;
      if (!payload) return;
      pendingRef.current = null;
      savedRef.current = payload;
      const result = window.electronAPI.journalUpdateSync(entryId, {
        ...payload,
        updated_at: new Date().toISOString(),
      });
      if (!result.ok) console.error('[editor] Final save failed:', result.error);
    };
    const offLock = window.electronAPI.onLockTriggered(() => {
      void flushSave();
      setPopover(null);
      setSelectedImageId(null);
    });
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      offLock();
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [entryId, flushSave]);

  // Unmounting for any other reason (another entry opened, the entry deleted
  // on another device…) writes what's pending too. A layout-effect cleanup runs
  // while the surface is still attached.
  const finalizeRef = useRef(finalize);
  finalizeRef.current = finalize;
  useLayoutEffect(() => () => { void finalizeRef.current(); }, []);

  // ─── Body bookkeeping ──────────────────────────────────────────
  /** Placeholder visibility — :empty can't see past the <br> an emptied editor keeps. */
  const refreshBodyState = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const text = (root.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    const empty = text === '' && !root.querySelector('figure, img, video, ul, ol, hr, table');
    root.dataset.empty = empty ? 'true' : 'false';
  }, []);

  const isEntryEmptyNow = useCallback(() => {
    const root = contentRef.current;
    if (!loadedRef.current || !root) {
      return entry.title.trim() === '' && entry.content.trim() === '';
    }
    const text = (root.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    return titleValRef.current.trim() === '' && text === '' && allFigures(root).length === 0;
  }, [entry.title, entry.content]);

  // ─── Overlay geometry ──────────────────────────────────────────
  // The overlay lives inside the scrolling surface, so it tracks the image
  // without listening for scroll — it only has to follow reflow.
  const refreshOverlay = useCallback(() => {
    const root = contentRef.current;
    const surface = surfaceRef.current;
    if (!root || !surface || !selectedImageId) {
      setOverlay(null);
      return;
    }
    const fig = findFigure(root, selectedImageId);
    if (!fig) {
      setOverlay(null);
      return;
    }
    const f = fig.getBoundingClientRect();
    const s = surface.getBoundingClientRect();
    setOverlay({
      rect: { left: f.left - s.left, top: f.top - s.top, width: f.width, height: f.height },
      state: readFigure(fig),
    });
  }, [selectedImageId]);

  useLayoutEffect(() => { refreshOverlay(); }, [refreshOverlay]);

  useEffect(() => {
    if (!selectedImageId) return;
    const onResize = () => refreshOverlay();
    window.addEventListener('resize', onResize);
    const observer = new ResizeObserver(onResize);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      observer.disconnect();
    };
  }, [selectedImageId, refreshOverlay]);

  // Mark the selected figure so CSS can hand pointer events to a video's own
  // controls. Unselected video ignores clicks, so the first click selects and
  // drags the figure like any image rather than hitting the scrubber.
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    for (const fig of allFigures(root)) {
      fig.classList.toggle('doc-image-selected', fig.dataset.imageId === selectedImageId);
    }
  }, [selectedImageId, loaded, entry.content]);

  // ─── Loading the entry into the surface ────────────────────────
  useEffect(() => {
    let active = true;
    const load = (files: JournalMedia[]) => {
      const root = contentRef.current;
      if (!active || !root) return;
      mediaRef.current = toMediaMap(files);

      root.innerHTML = toHtml(entry.content);

      // Entries written before media were placeable kept them in a gallery
      // below the text. Re-attach any that the document doesn't reference yet
      // so nothing is lost, then persist the migration.
      const referenced = referencedImageIds(root);
      const strays = files.filter((file) => !referenced.has(file.id));
      for (const file of strays) {
        root.appendChild(createFigure(file.id, file.kind, { layout: DEFAULT_LAYOUT }));
        root.appendChild(document.createElement('br'));
      }

      hydrateMedia(root, mediaRef.current);
      sessionIdsRef.current = referencedImageIds(root);
      loadedRef.current = true;
      setLoaded(true);
      refreshBodyState();
      if (strays.length > 0) queueSave();
    };
    // If the attachment list can't be read, still open the text: every figure
    // then shows as unavailable, and nothing is migrated or cleaned up.
    window.electronAPI.mediaList(entryId).then(load, () => load([]));
    return () => { active = false; };
    // Runs once per mount; App remounts the editor for each entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // New entry: straight into the body, as in Journal.
  useEffect(() => {
    if (!loaded || !autoFocus) return;
    const root = contentRef.current;
    if (!root) return;
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [loaded, autoFocus]);

  // The same entry changed underneath us — a sync brought a newer version from
  // another device. Our own saves echo back unchanged and are ignored. While
  // local edits are queued they win: they'll be written with a newer
  // timestamp, which is also what sync's last-write-wins will keep.
  useEffect(() => {
    if (!loadedRef.current || pendingRef.current) return;
    const saved = savedRef.current;
    if (entry.title !== saved.title) {
      savedRef.current = { ...savedRef.current, title: entry.title };
      titleValRef.current = entry.title;
      setTitle(entry.title);
    }
    if (entry.journal_date !== saved.journal_date) {
      savedRef.current = { ...savedRef.current, journal_date: entry.journal_date };
      dateValRef.current = entry.journal_date;
      setJournalDate(entry.journal_date);
    }
    if (entry.content !== saved.content && contentRef.current) {
      savedRef.current = { ...savedRef.current, content: entry.content };
      contentRef.current.innerHTML = toHtml(entry.content);
      hydrateMedia(contentRef.current, mediaRef.current);
      for (const id of referencedImageIds(contentRef.current)) sessionIdsRef.current.add(id);
      setSelectedImageId(null);
      refreshBodyState();
    }
  }, [entry.title, entry.content, entry.journal_date, refreshBodyState]);

  // When a sync brings files down (or tombstones them), re-read this entry's
  // media and re-hydrate. This is what turns a "still downloading" placeholder
  // into the finished photo or a playable video without reopening the entry.
  useEffect(() => {
    return window.electronAPI.onJournalsChanged(async () => {
      const root = contentRef.current;
      if (!root || !loadedRef.current) return;
      mediaRef.current = toMediaMap(await window.electronAPI.mediaList(entryId));
      hydrateMedia(root, mediaRef.current);
    });
  }, [entryId]);

  // Make foreColor / etc. emit inline CSS spans rather than legacy <font> tags.
  useEffect(() => {
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      /* not supported — ignore */
    }
  }, []);

  // Ctrl+S: nothing is ever more than a moment from saved, but the habit is
  // strong — make it write immediately.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flushSave]);

  const syncActiveFormats = useCallback(() => {
    try {
      setActiveFormats({
        bold: document.queryCommandState('bold'),
        italic: document.queryCommandState('italic'),
        underline: document.queryCommandState('underline'),
        strikeThrough: document.queryCommandState('strikeThrough'),
        unorderedList: document.queryCommandState('insertUnorderedList'),
        orderedList: document.queryCommandState('insertOrderedList'),
      });
    } catch {
      /* selection outside the editor — ignore */
    }
  }, []);

  /** Remember the caret so an upload or a format lands where the user was writing. */
  const rememberSelection = useCallback(() => {
    const root = contentRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (root.contains(range.startContainer)) savedRangeRef.current = range.cloneRange();
  }, []);

  /** Focus the body, putting back the last selection if focus had moved away. */
  const focusBody = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const sel = window.getSelection();
    const inside = !!sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).startContainer);
    root.focus({ preventScroll: true });
    const range = savedRangeRef.current;
    if (!inside && sel && range && root.contains(range.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
  }, []);

  // ─── Photos and videos ─────────────────────────────────────────
  const insertFigure = (imageId: string, kind: FigureKind) => {
    const root = contentRef.current;
    if (!root) return;
    const fig = createFigure(imageId, kind);
    const range = savedRangeRef.current;

    if (range && root.contains(range.startContainer)) {
      range.deleteContents();
      range.insertNode(fig);
    } else {
      root.appendChild(fig);
    }

    // Always leave somewhere to type after the image.
    if (!fig.nextSibling) fig.after(document.createElement('br'));

    const after = document.createRange();
    after.setStartAfter(fig);
    after.collapse(true);
    savedRangeRef.current = after.cloneRange();

    sessionIdsRef.current.add(imageId);
    hydrateMedia(root, mediaRef.current);
  };

  const addFiles = async (files: File[]) => {
    if (!loadedRef.current || files.length === 0) return;
    setMediaError(null);
    let lastId: string | null = null;
    for (const file of files) {
      // Hand over the path and let the main process copy the file. Reading a
      // video into the renderer to base64 it would mean holding the whole
      // thing in memory twice over.
      const sourcePath = window.electronAPI.mediaPathForFile(file);
      if (!sourcePath) {
        setMediaError(`“${file.name}” couldn’t be read from disk — try copying it to ${THIS_DEVICE} first.`);
        continue;
      }
      try {
        const saved = await window.electronAPI.mediaAdd(entryId, sourcePath);
        mediaRef.current.set(saved.id, { url: saved.url, kind: saved.kind, available: saved.available });
        insertFigure(saved.id, saved.kind);
        lastId = saved.id;
        // A photo taken with location on gives a place-less entry its place,
        // as Journal does. Read from the file here; nothing is looked up online.
        if (saved.kind === 'image' && !locationRef.current) {
          const point = await window.electronAPI.fileGeotag(sourcePath);
          if (point && !locationRef.current) {
            const place = await locationFromPoint(point.lat, point.lon);
            // Still none? (One may have been picked while the name was found.)
            if (!locationRef.current) {
              locationRef.current = place;
              onUpdateMetaRef.current({ location: place });
            }
          }
        }
      } catch (err: any) {
        setMediaError(`“${file.name}” couldn’t be added: ${err?.message ?? 'unknown error'}`);
      }
    }

    if (lastId) {
      setSelectedImageId(lastId);
      refreshBodyState();
      queueSave();
      onMediaChangedRef.current();
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // allow re-selecting the same file
    void addFiles(files);
  };

  /** Opening a system dialog takes focus from the window — that mustn't lock the journal. */
  const openPicker = async (input: HTMLInputElement | null) => {
    if (!loadedRef.current || !input) return;
    rememberSelection();
    await window.electronAPI.lockHoldForDialog();
    input.click();
  };

  const removeImage = useCallback((imageId: string) => {
    const root = contentRef.current;
    if (!root) return;
    findFigure(root, imageId)?.remove();
    setSelectedImageId(null);
    refreshBodyState();
    queueSave(); // the file itself is tidied away when the entry is closed
  }, [queueSave, refreshBodyState]);

  // ─── Image selection, dragging and resizing ────────────────────
  const figureFromEvent = (target: EventTarget | null): HTMLElement | null => {
    if (!(target instanceof Node)) return null;
    const el = target instanceof HTMLElement ? target : target.parentElement;
    return el?.closest<HTMLElement>('figure.doc-image') ?? null;
  };

  const beginDrag = useCallback((imageId: string, clientX: number, clientY: number) => {
    const root = contentRef.current;
    const fig = root ? findFigure(root, imageId) : null;
    if (!fig) return;
    const rect = fig.getBoundingClientRect();
    dragRef.current = {
      imageId,
      fig,
      mode: isFloating(readFigure(fig).layout) ? 'free' : 'flow',
      startX: clientX,
      startY: clientY,
      grabX: clientX - rect.left,
      grabY: clientY - rect.top,
      moved: false,
      dropRange: null,
    };
  }, []);

  const beginResize = useCallback((imageId: string, corner: Corner, clientX: number) => {
    const root = contentRef.current;
    const fig = root ? findFigure(root, imageId) : null;
    if (!fig || !root) return;
    resizeRef.current = {
      imageId,
      fig,
      corner,
      startX: clientX,
      startWidthPx: fig.getBoundingClientRect().width,
      columnWidth: root.clientWidth || 1,
    };
  }, []);

  // A single window-level pointer session drives both dragging and resizing.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const resize = resizeRef.current;
      if (resize) {
        const dx = e.clientX - resize.startX;
        const grow = resize.corner === 'ne' || resize.corner === 'se' ? dx : -dx;
        const width = ((resize.startWidthPx + grow) / resize.columnWidth) * 100;
        writeFigure(resize.fig, { width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)) });
        refreshOverlay();
        return;
      }

      const drag = dragRef.current;
      const root = contentRef.current;
      if (!drag || !root) return;

      if (!drag.moved) {
        const far = Math.abs(e.clientX - drag.startX) > DRAG_THRESHOLD
          || Math.abs(e.clientY - drag.startY) > DRAG_THRESHOLD;
        if (!far) return;
        drag.moved = true;
        drag.fig.classList.add('doc-image-dragging');
      }

      if (drag.mode === 'free') {
        const box = root.getBoundingClientRect();
        const x = ((e.clientX - drag.grabX - box.left) / (box.width || 1)) * 100;
        const y = e.clientY - drag.grabY - box.top;
        writeFigure(drag.fig, { x, y: Math.max(0, y) });
        refreshOverlay();
        return;
      }

      // Flow modes: show where in the text the image would land.
      const range = document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null;
      if (!range || !root.contains(range.startContainer) || drag.fig.contains(range.startContainer)) return;
      drag.dropRange = range;

      const state = readFigure(drag.fig);
      if (state.layout === 'wrap') {
        const box = root.getBoundingClientRect();
        writeFigure(drag.fig, { align: e.clientX < box.left + box.width / 2 ? 'left' : 'right' });
      }

      const surface = surfaceRef.current;
      if (!surface) return;
      const s = surface.getBoundingClientRect();
      const caret = range.getBoundingClientRect();
      const line = caret.height > 0 ? caret : (range.startContainer.parentElement?.getBoundingClientRect() ?? caret);
      if (state.layout === 'break') {
        const box = root.getBoundingClientRect();
        setDropIndicator({
          left: box.left - s.left,
          top: line.top - s.top,
          width: box.width,
          height: 2,
        });
      } else {
        setDropIndicator({
          left: caret.left - s.left,
          top: line.top - s.top,
          width: 2,
          height: line.height || 20,
        });
      }
    };

    const onUp = () => {
      const resize = resizeRef.current;
      if (resize) {
        resizeRef.current = null;
        refreshOverlay();
        queueSave();
        return;
      }

      const drag = dragRef.current;
      dragRef.current = null;
      setDropIndicator(null);
      if (!drag) return;

      drag.fig.classList.remove('doc-image-dragging');
      if (!drag.moved) return;

      if (drag.mode === 'flow' && drag.dropRange) {
        const range = drag.dropRange;
        drag.fig.remove();
        range.insertNode(drag.fig);
        if (!drag.fig.nextSibling) drag.fig.after(document.createElement('br'));
      }
      refreshOverlay();
      queueSave();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [queueSave, refreshOverlay]);

  const handleContentPointerDown = (e: React.PointerEvent) => {
    const fig = figureFromEvent(e.target);
    if (!fig || !fig.dataset.imageId) {
      if (selectedImageId) setSelectedImageId(null);
      return;
    }
    e.preventDefault(); // don't drop a caret inside the figure
    setSelectedImageId(fig.dataset.imageId);
    beginDrag(fig.dataset.imageId, e.clientX, e.clientY);
  };

  // Deselect on a click elsewhere; Delete/Backspace removes the selected image.
  useEffect(() => {
    if (!selectedImageId) return;

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.doc-image-overlay')) return;
      // Clicking another image is handled by the surface's own pointer handler.
      if (figureFromEvent(target)) return;
      setSelectedImageId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedImageId(null);
        return;
      }
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      removeImage(selectedImageId);
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedImageId, removeImage]);

  const updateSelectedFigure = useCallback((patch: Partial<FigureState>) => {
    const root = contentRef.current;
    const fig = root && selectedImageId ? findFigure(root, selectedImageId) : null;
    if (!fig || !root) return;

    // Switching to a free-floating layout: seed the offsets from where the
    // image currently sits, so it doesn't jump to the corner.
    if (patch.layout && isFloating(patch.layout) && !isFloating(readFigure(fig).layout)) {
      const box = root.getBoundingClientRect();
      const f = fig.getBoundingClientRect();
      patch = {
        ...patch,
        x: ((f.left - box.left) / (box.width || 1)) * 100,
        y: Math.max(0, f.top - box.top),
      };
    }
    writeFigure(fig, patch);
    refreshOverlay();
    queueSave();
  }, [selectedImageId, refreshOverlay, queueSave]);

  // ─── Text editing ──────────────────────────────────────────────
  const handleTitleChange = (value: string) => {
    titleValRef.current = value;
    setTitle(value);
    queueSave();
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    root.focus();
    const range = document.createRange();
    range.selectNodeContents(root);
    range.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const handleContentInput = () => {
    // A figure can be removed by ordinary editing (select-all + type, undo…).
    if (selectedImageId && contentRef.current && !findFigure(contentRef.current, selectedImageId)) {
      setSelectedImageId(null);
    }
    refreshBodyState();
    refreshOverlay();
    queueSave();
  };

  // Rich text from a web page or a word processor brings its own fonts, sizes,
  // backgrounds and remote images along. Journal pastes the words; formatting
  // is one click away in Aa.
  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) document.execCommand('insertText', false, text);
  };

  // Photos and videos dragged in from Explorer land where they're dropped.
  // (Without this, Chromium would navigate the whole window to the file.)
  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!e.dataTransfer.files.length) return; // dragging text around stays native
    e.preventDefault();
    const media = Array.from(e.dataTransfer.files).filter((f) => /^(image|video)\//.test(f.type));
    if (media.length === 0) {
      setMediaError('Only photos and videos can be added to an entry.');
      return;
    }
    const range = document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null;
    if (range && contentRef.current?.contains(range.startContainer)) savedRangeRef.current = range;
    void addFiles(media);
  };

  const handleDateChange = (iso: string) => {
    dateValRef.current = iso;
    setJournalDate(iso);
    queueSave();
  };

  const runCommand = useCallback((command: string, value?: string) => {
    if (!loadedRef.current) return;
    focusBody();
    document.execCommand(command, false, value);
    syncActiveFormats();
    refreshBodyState();
    queueSave();
  }, [focusBody, syncActiveFormats, refreshBodyState, queueSave]);

  /** Back to the text's own colour: tag the selection, then strip the tag. */
  const clearColor = useCallback(() => {
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    focusBody();
    document.execCommand('foreColor', false, COLOR_RESET);
    const unwrap = (el: HTMLElement) => {
      el.replaceWith(...Array.from(el.childNodes));
    };
    root.querySelectorAll<HTMLElement>('span[style], font[color]').forEach((el) => {
      if (el.tagName === 'FONT') {
        if (el.getAttribute('color')?.toLowerCase() === COLOR_RESET) unwrap(el);
        return;
      }
      if (el.style.color === COLOR_RESET_RGB) {
        el.style.removeProperty('color');
        if (!el.getAttribute('style')?.trim()) unwrap(el);
      }
    });
    syncActiveFormats();
    queueSave();
  }, [focusBody, syncActiveFormats, queueSave]);

  const runHistory = (command: 'undo' | 'redo') => {
    if (lastFieldRef.current === 'title' && titleRef.current) titleRef.current.focus();
    else focusBody();
    document.execCommand(command);
  };

  /** Write a prompt in at the caret (or the end), then carry on below it. */
  const insertPrompt = (prompt: string) => {
    setPopover(null);
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    root.focus();
    const sel = window.getSelection();
    const saved = savedRangeRef.current;
    if (saved && root.contains(saved.startContainer)) {
      sel?.removeAllRanges();
      sel?.addRange(saved);
    } else {
      const range = document.createRange();
      range.selectNodeContents(root);
      range.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
    const lead = root.textContent?.trim() ? '<div><br></div>' : '';
    document.execCommand(
      'insertHTML',
      false,
      `${lead}<div><span style="${PROMPT_STYLE}">${escapeHtml(prompt)}</span></div><div><br></div>`
    );
    refreshBodyState();
    queueSave();
  };

  /** The location picker offers the places the entry's photos were taken. */
  const loadPhotoPoints = async () => {
    const ids = [...mediaRef.current.entries()].filter(([, m]) => m.kind === 'image' && m.available).map(([id]) => id);
    const points = (await Promise.all(ids.slice(0, 12).map((id) => window.electronAPI.mediaGeotag(id)))).filter(
      (p): p is { lat: number; lon: number } => p !== null
    );
    setPhotoPoints(points);
  };

  const togglePopover = (kind: PopoverState['kind'], opener: HTMLElement | null) => {
    if (!opener) return;
    if (kind === 'format' || kind === 'prompts') {
      rememberSelection();
      if (kind === 'format') syncActiveFormats();
    }
    if (kind === 'location') void loadPhotoPoints();
    setPopover((prev) => (prev?.kind === kind ? null : { kind, anchor: rectOf(opener), opener }));
  };

  const close = useCallback(async () => {
    const empty = isEntryEmptyNow();
    setPopover(null);
    await finalize();
    onClose({ empty });
  }, [isEntryEmptyNow, finalize, onClose]);

  useImperativeHandle(ref, () => ({ close }), [close]);

  const moreItems: MenuEntry[] = [
    {
      label: bookmarked ? 'Remove Bookmark' : 'Bookmark',
      icon: bookmarked ? <BookmarkFill size={17} /> : <Bookmark size={17} />,
      onSelect: onToggleBookmark,
    },
    {
      label: 'Change Date…',
      icon: <Calendar size={17} />,
      // From the menu, the calendar opens under the toolbar — the date line
      // may be scrolled out of view.
      onSelect: () => togglePopover('date', moreBtnRef.current),
    },
    {
      label: location ? 'Edit Location…' : 'Add Location…',
      icon: <MapPin size={17} />,
      onSelect: () => togglePopover('location', locationBtnRef.current ?? moreBtnRef.current),
    },
    {
      label: 'Export Entry…',
      icon: <Share size={17} />,
      // The export reads the database, so the latest words go in first.
      onSelect: () => { void flushSave().then(onExport); },
    },
    { kind: 'separator' },
    ...moveItems(notebooks, notebook.id, (id) => onUpdateMeta({ notebook_id: id })),
    { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: onRequestDelete },
  ];

  const statusLabel =
    saveState === 'error' ? 'Not saved yet — retrying' : saveState === 'saving' ? 'Saving…' : 'Saved';

  return (
    <div className="pane editor-pane">
      <div className="pane-scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}>
        <header className={`pane-toolbar titlebar-drag ${scrolled ? 'is-scrolled' : ''}`}>
          <div className="toolbar-start">
            {leading}
            <button
              type="button"
              className="glass-btn"
              onClick={() => { void close(); }}
              aria-label="Back to entries"
              title="Back to entries"
            >
              <ChevronLeft size={20} strokeWidth={2.2} />
            </button>
            <div className="glass-capsule" role="group" aria-label="History">
              <button type="button" className="capsule-btn" onMouseDown={keepFocus} onClick={() => runHistory('undo')} aria-label="Undo" title={`Undo (${keys('Z')})`}>
                <Undo size={19} />
              </button>
              <button type="button" className="capsule-btn" onMouseDown={keepFocus} onClick={() => runHistory('redo')} aria-label="Redo" title={`Redo (${REDO_KEYS})`}>
                <Redo size={19} />
              </button>
            </div>
          </div>

          <div className="toolbar-center">
            <div className="glass-capsule" role="group" aria-label="Add to entry">
              <button
                type="button"
                className="capsule-btn"
                onMouseDown={keepFocus}
                onClick={() => { void openPicker(fileInputRef.current); }}
                disabled={!loaded}
                aria-label="Add photos"
                title="Add photos"
              >
                <Photo size={20} />
              </button>
              <button
                type="button"
                className="capsule-btn"
                onMouseDown={keepFocus}
                onClick={() => { void openPicker(videoInputRef.current); }}
                disabled={!loaded}
                aria-label="Add videos"
                title="Add videos"
              >
                <Video size={21} />
              </button>
              <button
                ref={locationBtnRef}
                type="button"
                className={`capsule-btn ${popover?.kind === 'location' ? 'is-active' : ''} ${location ? 'has-value' : ''}`}
                onClick={(e) => togglePopover('location', e.currentTarget)}
                disabled={!loaded}
                aria-label={location ? `Location: ${location.name}` : 'Add location'}
                title={location ? `Location: ${location.name}` : 'Add location'}
              >
                {location ? <MapPinFill size={19} /> : <MapPin size={20} />}
              </button>
              <button
                type="button"
                className={`capsule-btn ${popover?.kind === 'date' ? 'is-active' : ''}`}
                onClick={(e) => togglePopover('date', e.currentTarget)}
                aria-label="Change date"
                title="Change date"
              >
                <Calendar size={19} />
              </button>
            </div>
          </div>

          <div className="toolbar-end">
            <button
              ref={formatBtnRef}
              type="button"
              className={`glass-btn ${popover?.kind === 'format' ? 'is-active' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => togglePopover('format', e.currentTarget)}
              disabled={!loaded}
              aria-label="Format text"
              title="Format text"
            >
              <span className="aa-glyph">Aa</span>
            </button>
            <button
              type="button"
              className={`glass-btn ${popover?.kind === 'prompts' ? 'is-active' : ''}`}
              onMouseDown={keepFocus}
              onClick={(e) => togglePopover('prompts', e.currentTarget)}
              disabled={!loaded}
              aria-label="Writing prompts"
              title="Writing prompts"
            >
              <PromptPen size={20} />
            </button>
            <button
              ref={moreBtnRef}
              type="button"
              className={`glass-btn ${popover?.kind === 'more' ? 'is-active' : ''}`}
              onClick={(e) => togglePopover('more', e.currentTarget)}
              aria-label="More"
              title="More"
            >
              <Ellipsis size={20} />
            </button>
            <button
              type="button"
              className="accent-round-btn"
              onClick={() => { void close(); }}
              aria-label="Done"
              title="Done"
            >
              <Check size={19} strokeWidth={2.6} />
            </button>
          </div>
        </header>

        <div className="editor-page" onDragOver={handleDragOver} onDrop={handleDrop}>
          {mediaError && (
            <div className="editor-banner" role="alert">
              <span>{mediaError}</span>
              <button type="button" onClick={() => setMediaError(null)} aria-label="Dismiss">
                <Xmark size={14} strokeWidth={2.4} />
              </button>
            </div>
          )}

          <div className="editor-dateline">
            <button
              ref={dateLineRef}
              type="button"
              className="editor-date"
              onClick={(e) => togglePopover('date', e.currentTarget)}
              title="Change date"
            >
              {longDate(journalDate)}
              <span className="editor-date-time"> at {timeOf(journalDate)}</span>
            </button>
            <span
              className="editor-journal"
              style={{ color: notebookColor(notebook.color) }}
              title={`In ${notebook.name}`}
            >
              <JournalGlyph icon={notebook.icon} size={13} />
              {notebooks.length > 1 && <span className="editor-journal-name">{notebook.name}</span>}
            </span>
            <span className={`editor-status is-${saveState}`} aria-live="polite">
              {!edited && saveState === 'saved' ? null : saveState === 'error' ? (
                <button type="button" className="editor-retry" onClick={() => { void flushSave(); }}>
                  {statusLabel}
                </button>
              ) : (
                statusLabel
              )}
            </span>
          </div>

          {location && (
            <button
              type="button"
              className="editor-place"
              onClick={(e) => togglePopover('location', e.currentTarget)}
              title="Change or remove location"
            >
              <MapPinFill size={13} />
              <span className="editor-place-name">{location.name}</span>
              {location.detail && <span className="editor-place-detail">{location.detail}</span>}
            </button>
          )}

          <input
            ref={titleRef}
            className="editor-title"
            type="text"
            value={title}
            readOnly={!loaded}
            onChange={(e) => handleTitleChange(e.target.value)}
            onKeyDown={handleTitleKeyDown}
            onFocus={() => { lastFieldRef.current = 'title'; }}
            placeholder="Title"
            aria-label="Title"
            spellCheck
          />

          <div className="editor-surface" ref={surfaceRef}>
            <div
              ref={contentRef}
              className="editor-content"
              contentEditable={loaded}
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Entry"
              data-placeholder="Start writing…"
              spellCheck
              onInput={handleContentInput}
              onPaste={handlePaste}
              onKeyUp={() => { syncActiveFormats(); rememberSelection(); }}
              onMouseUp={() => { syncActiveFormats(); rememberSelection(); }}
              onFocus={() => { lastFieldRef.current = 'body'; syncActiveFormats(); }}
              onBlur={rememberSelection}
              onPointerDown={handleContentPointerDown}
            />

            {dropIndicator && (
              <div
                className="doc-image-drop"
                style={{
                  left: dropIndicator.left,
                  top: dropIndicator.top,
                  width: dropIndicator.width,
                  height: dropIndicator.height,
                }}
              />
            )}

            {overlay && selectedImageId && (
              <ImageOverlay
                rect={overlay.rect}
                state={overlay.state}
                kind={mediaRef.current.get(selectedImageId)?.kind ?? 'image'}
                onDragStart={(e) => {
                  e.preventDefault();
                  beginDrag(selectedImageId, e.clientX, e.clientY);
                }}
                onResizeStart={(corner, e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  beginResize(selectedImageId, corner, e.clientX);
                }}
                onLayoutChange={(layout: ImageLayout) => updateSelectedFigure({ layout })}
                onAlignChange={(align: ImageAlign) => updateSelectedFigure({ align })}
                onDelete={() => removeImage(selectedImageId)}
              />
            )}
          </div>
        </div>
      </div>

      <input ref={fileInputRef} type="file" accept="image/*" multiple hidden onChange={handleFilesSelected} />
      <input ref={videoInputRef} type="file" accept="video/*" multiple hidden onChange={handleFilesSelected} />
      <input
        ref={colorInputRef}
        type="color"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => runCommand('foreColor', e.target.value)}
      />

      {popover?.kind === 'date' && (
        <DateTimePicker
          anchor={popover.anchor}
          value={journalDate}
          onChange={handleDateChange}
          onClose={() => setPopover(null)}
          ignore={popover.opener}
        />
      )}

      {popover?.kind === 'format' && (
        <FormatPopover
          anchor={popover.anchor}
          active={activeFormats}
          onCommand={runCommand}
          onDefaultColor={clearColor}
          onPickCustomColor={() => { void openPicker(colorInputRef.current); }}
          onClose={() => setPopover(null)}
          ignore={popover.opener}
        />
      )}

      {popover?.kind === 'location' && (
        <LocationPicker
          anchor={popover.anchor}
          current={location}
          photoPoints={photoPoints}
          onPick={(next) => {
            setPopover(null);
            locationRef.current = next;
            onUpdateMeta({ location: next });
          }}
          onClose={() => setPopover(null)}
          ignore={popover.opener}
        />
      )}

      {popover?.kind === 'prompts' && (
        <PromptsPopover
          anchor={popover.anchor}
          hasPhotos={mediaRef.current.size > 0}
          hasPlace={!!location}
          onPick={insertPrompt}
          onClose={() => setPopover(null)}
          ignore={popover.opener}
        />
      )}

      {popover?.kind === 'more' && (
        <Menu
          anchor={popover.anchor}
          placement="bottom-end"
          items={moreItems}
          onClose={() => setPopover(null)}
          ignore={popover.opener}
          ariaLabel="Entry actions"
        />
      )}
    </div>
  );
}
