import React, { useState, useEffect, useImperativeHandle, useLayoutEffect, useRef, useCallback } from 'react';
import { contentAsHtml, escapeHtml } from '../../shared/entryHtml';
import type { EntryLocation, JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import type { EntryMeta } from '../hooks/useEntries';
import { useAutosave, type EntryText, type SaveState } from '../hooks/useAutosave';
import { useFigureEditing } from '../hooks/useFigureEditing';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { promptHtml } from '../lib/prompts';
import { locationFromPoint } from '../lib/geo';
import { notebookColor } from '../lib/notebooks';
import { longDate, timeOf } from '../lib/dates';
import { commandKeyHeld, IS_MAC, keys, REDO_KEYS, THIS_DEVICE } from '../lib/platform';
import {
  type FigureKind,
  type MediaSource,
  DEFAULT_LAYOUT,
  allFigures,
  canShowPhoto,
  createFigure,
  figureAround,
  findFigure,
  hydrateMedia,
  referencedImageIds,
  serializeContent,
  writeFigure,
} from '../lib/docImages';
import { caretBesidePhoto, dropRangeAt, focusAt, keepLineBelow, lineBelow, mindingPhotos, rangeOfWords, revealCaret, selectRange, splitItemUnderPhoto, toggleList } from '../lib/caret';
import DateTimePicker from './DateTimePicker';
import LocationPicker from './LocationPicker';
import PromptsPopover from './PromptsPopover';
import FormatPopover, { NO_FORMATS, type ActiveFormats } from './FormatPopover';
import ImageOverlay from './ImageOverlay';
import { JournalGlyph } from './JournalIcons';
import { bookmarkItem, moveItems } from './EntryMenus';
import { Menu, rectOf, type AnchorRect, type MenuEntry } from './Popover';
import {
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
import '../styles/editor.css';

/** What App can ask of an open editor. */
export interface EditorHandle {
  /** Leave the entry as Done would: write everything, tidy files, report back via onClose. False if it has to stay open. */
  close: () => Promise<boolean>;
}

export interface EditorCloseInfo {
  /** Nothing written, no title, no photos. A brand-new entry left like this is discarded. */
  empty: boolean;
}

interface JournalEditorProps {
  ref?: React.Ref<EditorHandle>;
  entry: JournalEntry;
  /** The journal it's filed in, and every journal it could move to. */
  notebook: Notebook;
  notebooks: Notebook[];
  /** Just made with "+": the caret goes straight into the body, and left blank it's thrown away. */
  isNew?: boolean;
  /** Shown first in the toolbar: the sidebar button, when the sidebar is hidden. */
  leading?: React.ReactNode;
  onSave: (id: string, updates: Partial<JournalEntry>) => Promise<void>;
  onClose: (info: EditorCloseInfo) => void;
  onToggleBookmark: () => void;
  /** Bookmark, journal or place changed: saved apart from the words. */
  onUpdateMeta: (meta: Partial<EntryMeta>) => void;
  onExport: () => void;
  onRequestDelete: () => void;
  /** Photos or videos were added or removed, so the entry list's collages are out of date. */
  onMediaChanged: () => void;
}

type PopoverState = { kind: 'date' | 'format' | 'more' | 'location' | 'prompts'; anchor: AnchorRect; opener: Element | null };

/** An entry's files as the editor looks them up: id → where to read it. */
function toMediaMap(files: JournalMedia[]): Map<string, MediaSource> {
  return new Map(files.map((f) => [f.id, { url: f.url, kind: f.kind, available: f.available }]));
}

/**
 * The text last copied or cut in an entry, as HTML, so it can be pasted back
 * with its formatting and photos. The clipboard only gets a mark to recognise
 * it by: any web page can write to the clipboard, so HTML found there can't be
 * trusted.
 */
let lastCopy = { mark: '', html: '' };
const COPY_MARK = 'application/x-journal-copy';

const STATUS_LABELS: Record<SaveState, string> = { saving: 'Saving…', saved: 'Saved', error: 'Not saved yet — retrying' };

/** Above this many lines, pasted text goes in all at once (see insertText). */
const MANY_LINES = 50;

/**
 * Write plain text at the caret. The browser types it in line by line, so it
 * takes on the bold or the list around it. For hundreds of lines that would
 * take seconds, up to minutes: those go in at once, as plain lines.
 */
function insertText(text: string): void {
  const lines = text.split(/\r\n?|\n/); // Windows ends a line with \r\n
  if (lines.length <= MANY_LINES) {
    document.execCommand('insertText', false, lines.join('\n'));
    return;
  }
  const [first, ...others] = lines.map((line) => escapeHtml(line) || '<br>');
  document.execCommand('insertHTML', false, first + others.map((line) => `<div>${line}</div>`).join(''));
}

/** For buttons: a click leaves the caret in the text. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** An icon button, named for screen readers and in its tooltip. */
function ToolButton({ label, title = label, ...props }: React.ComponentProps<'button'> & { label: string }) {
  return <button type="button" aria-label={label} title={title} {...props} />;
}

export default function JournalEditor({
  ref,
  entry,
  notebook,
  notebooks,
  isNew = false,
  leading,
  onSave,
  onClose,
  onToggleBookmark,
  onUpdateMeta,
  onExport,
  onRequestDelete,
  onMediaChanged,
}: JournalEditorProps) {
  // App mounts a fresh editor for each entry (key={entry.id}), so the id never changes.
  const entryId = entry.id;
  const bookmarked = !!entry.bookmarked;
  const location = entry.location ?? null;
  useReturnFocus(); // to the card it was opened from, if that was with the keyboard

  const [title, setTitle] = useState(entry.title);
  const [journalDate, setJournalDate] = useState(entry.journal_date);
  // Nothing is editable until the entry's HTML is in place: typing into the
  // empty page first would be overwritten, or worse, saved over the entry.
  const [loaded, setLoaded] = useState(false);
  const [activeFormats, setActiveFormats] = useState<ActiveFormats>(NO_FORMATS);
  const [popover, setPopover] = useState<PopoverState | null>(null);
  const [scrolled, setScrolled] = useState(false);
  // Shown above the text when a file can't be added; quieter than a dialog.
  const [mediaError, setMediaError] = useState<string | null>(null);
  // Where this entry's photos were taken, offered by the location picker.
  const [photoPoints, setPhotoPoints] = useState<{ lat: number; lon: number }[]>([]);

  const titleRef = useRef<HTMLInputElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const colorInputRef = useRef<HTMLInputElement | null>(null);
  const locationBtnRef = useRef<HTMLButtonElement | null>(null);
  const moreBtnRef = useRef<HTMLButtonElement | null>(null);

  // Current values for code that runs outside a render (saves, event handlers).
  const loadedRef = useRef(false);
  const titleValRef = useRef(entry.title);
  const dateValRef = useRef(entry.journal_date);
  const locationRef = useRef<EntryLocation | null>(location);
  locationRef.current = location;
  const onUpdateMetaRef = useRef(onUpdateMeta);
  onUpdateMetaRef.current = onUpdateMeta;
  const onMediaChangedRef = useRef(onMediaChanged);
  onMediaChangedRef.current = onMediaChanged;
  /** The field that has or last had the focus: Undo and Redo act on it. Null until one has. */
  const lastFieldRef = useRef<'title' | 'body' | null>(null);
  /** The caret in the body, kept while a dialog or popover has the focus. */
  const savedRangeRef = useRef<Range | null>(null);

  // id → where to read each of this entry's files. The HTML only holds
  // placeholders (see docImages). The files stream in from journal-media://
  // URLs, so their bytes never pass through here; that's what makes video work.
  const mediaRef = useRef<Map<string, MediaSource>>(new Map());
  // Every photo and video seen in the entry this visit. Only these are deleted
  // when they leave it, never a file another device has just added.
  const sessionIdsRef = useRef<Set<string>>(new Set());
  /** How many files are being copied in right now. */
  const importingRef = useRef(0);
  /** Text of this entry is being dragged (as opposed to text from another app). */
  const draggingOwnText = useRef(false);

  // ─── The body ──────────────────────────────────────────────────
  /** Show or hide the placeholder (CSS :empty can't see past the <br> an emptied editor keeps). */
  const refreshBodyState = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const text = (root.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    const empty = text === '' && !root.querySelector('figure, img, video, ul, ol, hr, table');
    root.dataset.empty = empty ? 'true' : 'false';
  }, []);

  const isEntryEmptyNow = useCallback(() => {
    const root = contentRef.current;
    if (importingRef.current > 0) return false; // its photo or video is still on the way in
    if (!loadedRef.current || !root) return entry.title.trim() === '' && entry.content.trim() === '';
    const text = (root.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    return titleValRef.current.trim() === '' && text === '' && allFigures(root).length === 0;
  }, [entry.title, entry.content]);

  // ─── Saving ────────────────────────────────────────────────────
  const { saveState, editedRef, queueSave, flushSave, takeUnsaved, isSettled, savedRef } = useAutosave(
    entryId,
    { title: entry.title, content: entry.content, journal_date: entry.journal_date },
    onSave,
    (): EntryText | null => {
      const root = contentRef.current;
      if (!loadedRef.current || !root) return null;
      return { title: titleValRef.current, content: serializeContent(root), journal_date: dateValRef.current };
    }
  );

  const {
    selectedId,
    setSelectedId,
    overlay,
    dropIndicator,
    onPointerDown: handleContentPointerDown,
    beginDrag,
    beginResize,
    updateSelected,
    removeFigure,
    undoRemoval,
  } = useFigureEditing(contentRef, surfaceRef, () => {
    refreshBodyState();
    queueSave();
  });

  /**
   * The photos and videos taken out of the entry this visit. Their files are
   * deleted on leaving it rather than on every save, so an Undo straight after
   * removing a photo still has a photo to bring back.
   */
  const takeRemovedMedia = useCallback((): string[] => {
    if (!editedRef.current) return []; // an entry that was only read never loses a file
    const stillUsed = referencedImageIds(savedRef.current.content);
    const removed = [...sessionIdsRef.current].filter((id) => !stillUsed.has(id) && mediaRef.current.has(id));
    for (const id of removed) sessionIdsRef.current.delete(id);
    return removed;
  }, [savedRef, editedRef]);

  /** Leaving the entry: everything written, then unused files tidied away. False if the words can't be written. */
  const finalize = useCallback(async (): Promise<boolean> => {
    do {
      // (The old version, still on disk, may use the files: they're all kept.)
      if (!(await flushSave())) return false;
    } while (!isSettled()); // something was typed meanwhile
    const removed = takeRemovedMedia();
    // Best effort: a leftover file does no harm.
    await Promise.allSettled(removed.map((id) => window.electronAPI.mediaDelete(id)));
    if (removed.length > 0) onMediaChangedRef.current();
    return true;
  }, [flushSave, isSettled, takeRemovedMedia]);

  // The window is closing. Ordinary calls might not finish before the page is
  // gone, so all that's left to do goes into one that blocks until it's done.
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const discard = isNew && isEntryEmptyNow();
      const unsaved = takeUnsaved();
      const removedMedia = takeRemovedMedia();
      const { ok } = window.electronAPI.entryCloseSync(entryId, { unsaved, removedMedia, discard });
      if (ok || discard || !unsaved) return;
      // These words are nowhere but here. Go on as before, and keep the window open (index.ts asks what to do).
      queueSave();
      for (const id of removedMedia) sessionIdsRef.current.add(id);
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [entryId, isNew, isEntryEmptyNow, queueSave, takeUnsaved, takeRemovedMedia]);

  // Locking writes at once too. Alt-tabbing away locks the journal, so the
  // words typed just before it must already be on disk.
  useEffect(
    () =>
      window.electronAPI.onLockTriggered(() => {
        void flushSave();
        setSelectedId(null);
      }),
    [flushSave, setSelectedId]
  );

  // Closing the editor for any other reason (another entry opened, this one
  // deleted on another device…) writes what's pending too. A layout-effect
  // cleanup runs while the page is still there to read.
  const finalizeRef = useRef(finalize);
  finalizeRef.current = finalize;
  useLayoutEffect(() => () => { void finalizeRef.current(); }, []);

  // Mark the selected figure, so CSS can hand a video's clicks to its own
  // controls. An unselected video ignores clicks: the first click selects and
  // drags it like a photo instead of hitting the scrubber.
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    for (const fig of allFigures(root)) fig.classList.toggle('doc-image-selected', fig.dataset.imageId === selectedId);
  }, [selectedId, loaded, entry.content]);

  // ─── Loading ───────────────────────────────────────────────────
  useEffect(() => {
    let active = true;
    const load = (files: JournalMedia[]) => {
      const root = contentRef.current;
      if (!active || !root) return;
      mediaRef.current = toMediaMap(files);
      root.innerHTML = contentAsHtml(entry.content);

      // Files the text doesn't mention go at the end: photos from Suggestions,
      // and the gallery that entries had under the text before photos could be
      // placed in it. A new entry is saved with them. Any other entry is only
      // saved once it's edited: reading one should never change it.
      const referenced = referencedImageIds(root);
      const strays = files.filter((file) => !referenced.has(file.id));
      for (const file of strays) {
        root.appendChild(createFigure(file.id, file.kind, { layout: DEFAULT_LAYOUT }));
        root.appendChild(document.createElement('br'));
      }

      hydrateMedia(root, mediaRef.current);
      keepLineBelow(root);
      sessionIdsRef.current = referencedImageIds(root);
      loadedRef.current = true;
      setLoaded(true);
      refreshBodyState();
      if (strays.length > 0 && isNew) queueSave();
    };
    // If the list of files can't be read, the text still opens: every photo
    // shows as unavailable, and nothing is moved or deleted.
    window.electronAPI.mediaList(entryId).then(load, () => load([]));
    return () => { active = false; };
    // Runs once: App mounts a new editor for each entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new entry: straight into the body, as in Journal.
  useEffect(() => {
    if (loaded && isNew && contentRef.current) focusAt(contentRef.current, 'end');
  }, [loaded, isNew]);

  // A sync brought a newer version of this entry from another device. Our own
  // saves come back unchanged and are ignored. While we have edits queued or on
  // their way to the database, ours win: they get a newer time, which is also
  // what sync keeps. (With two saves on their way, the answer to the first is
  // our own older text, and must not replace what's on the page.)
  useEffect(() => {
    if (!loaded || !isSettled()) return;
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
    const root = contentRef.current;
    if (entry.content !== saved.content && root) {
      savedRef.current = { ...savedRef.current, content: entry.content };
      // A photo on our page that the other version doesn't have wasn't taken out
      // by us, so it isn't ours to delete.
      for (const id of referencedImageIds(root)) sessionIdsRef.current.delete(id);
      root.innerHTML = contentAsHtml(entry.content);
      hydrateMedia(root, mediaRef.current);
      keepLineBelow(root);
      for (const id of referencedImageIds(root)) sessionIdsRef.current.add(id);
      savedRangeRef.current = null; // the words the caret was in are gone
      if (document.activeElement === root) focusAt(root, 'end');
      setSelectedId(null);
      refreshBodyState();
    }
  }, [loaded, entry.title, entry.content, entry.journal_date, refreshBodyState, savedRef, isSettled, setSelectedId]);

  // When a sync brings files down (or deletes them), look again. This turns a
  // "still downloading" placeholder into the photo without reopening the entry.
  useEffect(
    () =>
      window.electronAPI.onEntriesChanged(async () => {
        const root = contentRef.current;
        if (!root || !loadedRef.current) return;
        mediaRef.current = toMediaMap(await window.electronAPI.mediaList(entryId));
        hydrateMedia(root, mediaRef.current);
      }),
    [entryId]
  );

  // Make foreColor and the like write inline styles rather than old <font> tags.
  useEffect(() => {
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      /* not supported */
    }
  }, []);

  // ─── Formatting and the caret ──────────────────────────────────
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
      /* the selection is outside the editor */
    }
  }, []);

  /** Remember the caret, so a photo or a format lands where the user was writing. */
  const rememberSelection = useCallback(() => {
    const root = contentRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.rangeCount === 0 || !lastFieldRef.current) return; // (see focusBody)
    const range = sel.getRangeAt(0);
    const isInPhoto = figureAround(range.startContainer) || figureAround(range.endContainer);
    if (root.contains(range.startContainer) && !isInPhoto) savedRangeRef.current = range.cloneRange();
  }, []);

  /** Focus the body. If the caret isn't in it, it goes where it's remembered to be, or to the end. */
  const focusBody = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const sel = window.getSelection();
    // In an entry just opened with a click, the browser already has a caret at the start. It isn't the user's.
    const inside = !!lastFieldRef.current && !!sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).startContainer);
    root.focus({ preventScroll: true });
    if (inside) return;
    const range = savedRangeRef.current;
    if (range && root.contains(range.startContainer)) selectRange(range);
    else focusAt(root, 'end');
  }, []);

  // Ctrl+A: the entry's words. Also when it was only just opened and nothing
  // has the focus yet; that would select every label in the window.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const root = contentRef.current;
      const isSelectAll = commandKeyHeld(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a';
      if (!isSelectAll || !root || root.closest('[inert]') || (e.target !== root && e.target !== document.body)) return;
      e.preventDefault();
      const words = rangeOfWords(root);
      if (!words) return;
      root.focus({ preventScroll: true });
      selectRange(words);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  const runCommand = useCallback((command: string, value?: string) => {
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    focusBody();
    if (command.endsWith('List')) toggleList(root, command);
    else document.execCommand(command, false, value);
    syncActiveFormats();
    refreshBodyState();
    queueSave();
  }, [focusBody, syncActiveFormats, refreshBodyState, queueSave]);

  const runHistory = (command: 'undo' | 'redo') => {
    if (command === 'undo' && undoRemoval()) return;
    if (lastFieldRef.current === 'title' && titleRef.current) titleRef.current.focus();
    else focusBody();
    document.execCommand(command);
  };

  // ─── Photos and videos ─────────────────────────────────────────
  /** Carry on writing under a photo. */
  const moveCaretBelow = (root: HTMLElement, fig: HTMLElement) => {
    const range = lineBelow(root, fig);
    savedRangeRef.current = range.cloneRange();
    if (document.activeElement === root) selectRange(range);
  };

  /** Put a new photo or video in at the remembered caret, or at the end. Any text that's selected stays. */
  const insertFigure = (imageId: string, kind: FigureKind) => {
    const root = contentRef.current;
    if (!root) return;
    const range = document.createRange();
    const saved = savedRangeRef.current;
    if (saved && root.contains(saved.endContainer)) range.setStart(saved.endContainer, saved.endOffset);
    else range.setStart(root, root.childNodes.length);

    const fig = createFigure(imageId, kind);
    // Put in as an edit, Undo can take it out again. That needs the focus to be
    // in the text; a video may finish copying when it's somewhere else.
    if (document.activeElement === root) {
      selectRange(range);
      document.execCommand('insertHTML', false, fig.outerHTML);
    }
    if (!findFigure(root, imageId)) range.insertNode(fig);

    sessionIdsRef.current.add(imageId);
    hydrateMedia(root, mediaRef.current);
    moveCaretBelow(root, findFigure(root, imageId)!);
  };

  const addFiles = async (files: File[]) => {
    if (!loadedRef.current || files.length === 0) return;
    setMediaError(null);
    focusBody(); // also when it was in the title: what's typed next goes under the photo
    let lastId: string | null = null;
    for (const file of files) {
      // The main process copies the file from its path. Reading a video in
      // here would mean holding the whole thing in memory, twice over.
      const sourcePath = window.electronAPI.mediaPathForFile(file);
      if (!sourcePath) {
        setMediaError(`“${file.name}” couldn’t be read from disk — try copying it to ${THIS_DEVICE} first.`);
        continue;
      }
      if (!file.type.startsWith('video/') && !(await canShowPhoto(file))) {
        setMediaError(`“${file.name}” isn’t a kind of photo Journal can show. Save it as a JPEG and add that.`);
        continue;
      }
      importingRef.current++;
      try {
        const saved = await window.electronAPI.mediaAdd(entryId, sourcePath);
        mediaRef.current.set(saved.id, { url: saved.url, kind: saved.kind, available: saved.available });
        insertFigure(saved.id, saved.kind);
        lastId = saved.id;
        // A photo taken with location on gives an entry with no place its place,
        // as Journal does. It's read from the file; nothing is looked up online.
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
      } catch (err) {
        setMediaError(`“${file.name}” couldn’t be added: ${(err as Error).message}`);
      } finally {
        importingRef.current--;
      }
    }
    if (lastId) {
      setSelectedId(lastId);
      refreshBodyState();
      queueSave();
      onMediaChangedRef.current();
    }
  };

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // so the same file can be chosen again
    void addFiles(files);
  };

  /** Open a file or colour dialog. */
  const openPicker = async (input: HTMLInputElement | null) => {
    if (!loadedRef.current || !input) return;
    rememberSelection();
    // One that takes the focus from the window mustn't lock the journal. (Only
    // the Mac's colour picker does; elsewhere it opens within the window.)
    if (input.type === 'file' || IS_MAC) await window.electronAPI.lockHoldForDialog();
    input.click();
  };

  // Photos and videos dragged in from the file manager land where they're
  // dropped. (Without this, Chromium would open the file in place of the app.)
  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    const root = contentRef.current;
    const files = Array.from(e.dataTransfer.files);
    const intoBody = !!root && root.contains(e.target as Node);
    const isOwnText = draggingOwnText.current;
    draggingOwnText.current = false;
    // Moving text around within the entry, or into the title, needs no help.
    if (files.length === 0 && (!intoBody || isOwnText)) return;
    e.preventDefault();
    const range = root && dropRangeAt(root, e.clientX, e.clientY);
    if (range) savedRangeRef.current = range;

    if (files.length === 0) {
      // Text from another app: just the words, as when pasting.
      if (!root || !range) return;
      root.focus();
      selectRange(range);
      insertText(e.dataTransfer.getData('text/plain'));
      return;
    }
    const media = files.filter((f) => /^(image|video)\//.test(f.type));
    if (media.length === 0) setMediaError('Only photos and videos can be added to an entry.');
    else void addFiles(media);
  };

  // ─── Typing ────────────────────────────────────────────────────
  const handleTitleChange = (value: string) => {
    titleValRef.current = value;
    setTitle(value);
    queueSave();
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.shiftKey || !['Enter', 'ArrowDown', 'Tab'].includes(e.key)) return;
    if (e.nativeEvent.isComposing) return; // choosing a word while typing Japanese, say
    e.preventDefault();
    if (contentRef.current && loadedRef.current) focusAt(contentRef.current, 'start');
  };

  /** A click beside the page leaves the caret in the text, as it does on a Mac. */
  const handlePageMouseDown = (e: React.MouseEvent) => {
    if (!(e.target as Element).closest('button, input, [contenteditable="true"]')) e.preventDefault();
  };

  const handleContentMouseDown = (e: React.MouseEvent) => {
    const root = contentRef.current;
    if (!root || !loadedRef.current || e.button !== 0 || e.shiftKey || figureAround(e.target)) return;
    const range = caretBesidePhoto(root, e.clientX, e.clientY);
    if (!range) return;
    e.preventDefault();
    root.focus({ preventScroll: true });
    selectRange(range);
  };

  const handleContentKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Enter' && splitItemUnderPhoto(e.currentTarget)) {
      e.preventDefault();
      queueSave(); // once more: the first time, the photo still counted as a letter
    }
    if (e.key === 'Tab') { // indents, rather than going to the next button. (Shift+Tab does go back to the title.)
      e.preventDefault();
      if (window.getSelection()?.isCollapsed) insertText('\t');
    }
  };

  const handleContentInput = (e: React.FormEvent<HTMLDivElement>) => {
    // Moving a photo along with a line, the browser writes styles of its own on it. Back to the photo's size.
    for (const fig of allFigures(e.currentTarget)) if (fig.style.display) writeFigure(fig, {});
    setSelectedId(null); // Backspace is for the text again, not for the photo just added
    refreshBodyState();
    queueSave();
  };

  const handleCopy = (e: React.ClipboardEvent) => {
    const root = contentRef.current;
    const sel = window.getSelection();
    if (!root || !sel || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const copied = document.createElement('div');
    copied.append(range.cloneContents());
    // Copying part of a list, or of a bold or coloured stretch, leaves its <ul> or <span> behind: put it back.
    const { commonAncestorContainer: inside } = range;
    for (let el = inside; el !== root; el = el.parentNode!) {
      const isPartOfList = el === inside && (el instanceof HTMLUListElement || el instanceof HTMLOListElement);
      if (!isPartOfList && !(el instanceof HTMLSpanElement)) continue;
      const around = el.cloneNode() as HTMLElement;
      around.append(...copied.childNodes);
      copied.append(around);
    }
    lastCopy = { mark: crypto.randomUUID(), html: serializeContent(copied) };
    e.preventDefault();
    e.clipboardData.setData(COPY_MARK, lastCopy.mark);
    e.clipboardData.setData('text/html', lastCopy.html);
    e.clipboardData.setData('text/plain', sel.toString());
    if (e.type === 'cut') document.execCommand('delete');
  };

  // Text copied from a web page or a word processor brings its own fonts,
  // sizes, backgrounds and remote images. Journal pastes just the words;
  // formatting is one click away in Aa.
  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const isOwn = lastCopy.mark && e.clipboardData.getData(COPY_MARK) === lastCopy.mark;
    if (isOwn) pasteOwn(lastCopy.html);
    else insertText(e.clipboardData.getData('text/plain'));
    revealCaret(e.currentTarget);
  };

  const pasteOwn = (html: string) => {
    const root = contentRef.current;
    if (!root) return;
    const pasted = new DOMParser().parseFromString(html, 'text/html').body;
    // A photo can be moved within its entry this way, but it can't be in it
    // twice, or in another entry: its file belongs to this one.
    for (const fig of allFigures(pasted)) {
      const id = fig.dataset.imageId ?? '';
      const isOurs = mediaRef.current.has(id);
      if (!isOurs) setMediaError('Photos and videos can’t be pasted from another entry. Add them with the photo button.');
      if (!isOurs || findFigure(root, id)) fig.remove();
    }
    document.execCommand('insertHTML', false, pasted.innerHTML);
    hydrateMedia(root, mediaRef.current);
    const last = pasted.lastElementChild;
    const lastFigure = last === pasted.lastChild && last instanceof HTMLElement ? findFigure(root, last.dataset.imageId ?? '') : null;
    if (lastFigure) moveCaretBelow(root, lastFigure);
  };

  const handleDateChange = (iso: string) => {
    dateValRef.current = iso;
    setJournalDate(iso);
    queueSave();
  };

  /** Write a prompt in under the line with the caret (or at the end), then carry on under it. */
  const insertPrompt = (prompt: string) => {
    setPopover(null);
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    const saved = savedRangeRef.current;
    if (saved && root.contains(saved.startContainer)) {
      root.focus();
      selectRange(saved);
    } else {
      focusAt(root, 'end');
    }
    const sel = window.getSelection()!;
    if (sel.anchorNode instanceof Text) mindingPhotos(root, () => sel.modify('move', 'forward', 'paragraphboundary'));
    // Pressing Enter once or twice is the way out of a list.
    const isInList = () => document.queryCommandState('insertUnorderedList') || document.queryCommandState('insertOrderedList');
    for (let enters = 0; enters < 4 && isInList(); enters++) {
      if (!splitItemUnderPhoto(root)) document.execCommand('insertParagraph');
    }
    const lead = root.textContent?.trim() ? '<div><br></div>' : '';
    document.execCommand('insertHTML', false, lead + promptHtml(prompt));
    revealCaret(root);
    refreshBodyState();
    queueSave();
  };

  // ─── Popovers and leaving ──────────────────────────────────────
  /** The location picker offers the places the entry's photos were taken. */
  const loadPhotoPoints = async () => {
    const ids = [...mediaRef.current.entries()].filter(([, m]) => m.kind === 'image' && m.available).map(([id]) => id);
    const points = await Promise.all(ids.slice(0, 12).map((id) => window.electronAPI.mediaGeotag(id)));
    setPhotoPoints(points.filter((p): p is { lat: number; lon: number } => p !== null));
  };

  const togglePopover = (kind: PopoverState['kind'], opener: HTMLElement | null) => {
    if (!opener) return;
    if (kind === 'format' || kind === 'prompts') rememberSelection();
    if (kind === 'format') syncActiveFormats();
    if (kind === 'location') void loadPhotoPoints();
    setPopover((prev) => (prev?.kind === kind ? null : { kind, anchor: rectOf(opener), opener }));
  };
  const activeIf = (kind: PopoverState['kind']) => (popover?.kind === kind ? 'is-active' : '');

  const close = useCallback(async (): Promise<boolean> => {
    const empty = isEntryEmptyNow();
    setPopover(null);
    if (!(await finalize())) return false;
    onClose({ empty });
    return true;
  }, [isEntryEmptyNow, finalize, onClose]);

  useImperativeHandle(ref, () => ({ close }), [close]);

  const moreItems: MenuEntry[] = [
    bookmarkItem(bookmarked, onToggleBookmark),
    // From the menu, the calendar opens under the toolbar: the date line may be scrolled away.
    { label: 'Change Date…', icon: <Calendar size={17} />, onSelect: () => togglePopover('date', moreBtnRef.current) },
    {
      label: location ? 'Edit Location…' : 'Add Location…',
      icon: <MapPin size={17} />,
      onSelect: () => togglePopover('location', locationBtnRef.current ?? moreBtnRef.current),
    },
    // The export reads the database, so the latest words go in first.
    { label: 'Export Entry…', icon: <Share size={17} />, disabled: isNew && isEntryEmptyNow(), onSelect: () => { void flushSave().then((written) => { if (written) onExport(); }); } },
    { kind: 'separator' },
    ...moveItems(notebooks, notebook.id, (id) => onUpdateMeta({ notebook_id: id })),
    { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: onRequestDelete },
  ];

  const statusLabel = saveState && STATUS_LABELS[saveState];
  const locationLabel = location ? `Location: ${location.name}` : 'Add location';

  return (
    <div className="pane editor-pane">
      <div className="pane-scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)} onMouseDown={handlePageMouseDown}>
        <header className={`pane-toolbar titlebar-drag ${scrolled ? 'is-scrolled' : ''}`}>
          <div className="toolbar-start">
            {leading}
            <ToolButton label="Back to entries" className="glass-btn" onClick={() => { void close(); }}>
              <ChevronLeft size={20} strokeWidth={2.2} />
            </ToolButton>
            <div className="glass-capsule" role="group" aria-label="History">
              <ToolButton label="Undo" title={`Undo (${keys('Z')})`} className="capsule-btn" onMouseDown={keepFocus} onClick={() => runHistory('undo')}>
                <Undo size={19} />
              </ToolButton>
              <ToolButton label="Redo" title={`Redo (${REDO_KEYS})`} className="capsule-btn" onMouseDown={keepFocus} onClick={() => runHistory('redo')}>
                <Redo size={19} />
              </ToolButton>
            </div>
          </div>

          <div className="toolbar-center">
            <div className="glass-capsule" role="group" aria-label="Add to entry">
              <ToolButton label="Add photos" className="capsule-btn" onMouseDown={keepFocus} onClick={() => { void openPicker(fileInputRef.current); }} disabled={!loaded}>
                <Photo size={20} />
              </ToolButton>
              <ToolButton label="Add videos" className="capsule-btn" onMouseDown={keepFocus} onClick={() => { void openPicker(videoInputRef.current); }} disabled={!loaded}>
                <Video size={21} />
              </ToolButton>
              <ToolButton
                ref={locationBtnRef}
                label={locationLabel}
                className={`capsule-btn ${activeIf('location')} ${location ? 'has-value' : ''}`}
                onMouseDown={keepFocus}
                onClick={(e) => togglePopover('location', e.currentTarget)}
                disabled={!loaded}
              >
                {location ? <MapPinFill size={19} /> : <MapPin size={20} />}
              </ToolButton>
              <ToolButton label="Change date" className={`capsule-btn hide-when-narrow ${activeIf('date')}`} onMouseDown={keepFocus} onClick={(e) => togglePopover('date', e.currentTarget)}>
                <Calendar size={19} />
              </ToolButton>
            </div>
          </div>

          <div className="toolbar-end">
            <ToolButton label="Format text" className={`glass-btn ${activeIf('format')}`} onMouseDown={keepFocus} onClick={(e) => togglePopover('format', e.currentTarget)} disabled={!loaded}>
              <span className="aa-glyph">Aa</span>
            </ToolButton>
            <ToolButton label="Writing prompts" className={`glass-btn ${activeIf('prompts')}`} onMouseDown={keepFocus} onClick={(e) => togglePopover('prompts', e.currentTarget)} disabled={!loaded}>
              <PromptPen size={20} />
            </ToolButton>
            <ToolButton ref={moreBtnRef} label="More" className={`glass-btn ${activeIf('more')}`} onMouseDown={keepFocus} onClick={(e) => togglePopover('more', e.currentTarget)}>
              <Ellipsis size={20} />
            </ToolButton>
            <ToolButton label="Done" className="accent-round-btn" onClick={() => { void close(); }}>
              <Check size={19} strokeWidth={2.6} />
            </ToolButton>
          </div>
        </header>

        <div className="editor-page" onDragOver={handleDragOver} onDrop={handleDrop}>
          <div className="editor-notices" role="alert">
            {saveState === 'error' && (
              <div className="editor-banner">
                Your latest words couldn’t be saved. Is the disk full? Journal keeps trying, so leave this entry open.
              </div>
            )}
            {mediaError && (
              <div className="editor-banner">
                <span>{mediaError}</span>
                <button type="button" onClick={() => setMediaError(null)} aria-label="Dismiss">
                  <Xmark size={14} strokeWidth={2.4} />
                </button>
              </div>
            )}
          </div>

          <div className="editor-dateline">
            <button type="button" className="editor-date" onMouseDown={keepFocus} onClick={(e) => togglePopover('date', e.currentTarget)} title="Change date">
              {longDate(journalDate)}
              <span className="editor-date-time"> at {timeOf(journalDate)}</span>
            </button>
            <span className="editor-journal" style={{ color: notebookColor(notebook.color) }} title={`In ${notebook.name}`}>
              <JournalGlyph icon={notebook.icon} size={13} />
              {notebooks.length > 1 && <span className="editor-journal-name">{notebook.name}</span>}
            </span>
            <span className={`editor-status is-${saveState ?? 'saved'}`} aria-live="polite">
              {saveState === 'error' ? (
                <button type="button" className="editor-retry" onClick={() => { void flushSave(); }}>
                  {statusLabel}
                </button>
              ) : (
                statusLabel
              )}
            </span>
          </div>

          {location && (
            <button type="button" className="editor-place" onMouseDown={keepFocus} onClick={(e) => togglePopover('location', e.currentTarget)} title="Change or remove location">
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
              onKeyDown={handleContentKeyDown}
              onInput={handleContentInput}
              onCopy={handleCopy}
              onCut={handleCopy}
              onPaste={handlePaste}
              onDragStart={() => { draggingOwnText.current = true; }}
              onDragEnd={() => { draggingOwnText.current = false; }}
              onKeyUp={() => { syncActiveFormats(); rememberSelection(); }}
              onMouseDown={handleContentMouseDown}
              onMouseUp={() => { syncActiveFormats(); rememberSelection(); }}
              onFocus={() => { lastFieldRef.current = 'body'; syncActiveFormats(); }}
              onBlur={rememberSelection}
              onPointerDown={handleContentPointerDown}
            />

            {dropIndicator && <div className="doc-image-drop" style={dropIndicator} />}

            {overlay && selectedId && (
              <ImageOverlay
                rect={overlay.rect}
                state={overlay.state}
                kind={mediaRef.current.get(selectedId)?.kind ?? 'image'}
                onDragStart={(e) => {
                  e.preventDefault();
                  beginDrag(selectedId, e.clientX, e.clientY);
                }}
                onResizeStart={(corner, e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  beginResize(selectedId, corner, e.clientX);
                }}
                onLayoutChange={(layout) => updateSelected({ layout })}
                onAlignChange={(align) => updateSelected({ align })}
                onDelete={() => removeFigure(selectedId)}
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
        <DateTimePicker anchor={popover.anchor} value={journalDate} onChange={handleDateChange} onClose={() => setPopover(null)} ignore={popover.opener} />
      )}

      {popover?.kind === 'format' && (
        <FormatPopover
          anchor={popover.anchor}
          active={activeFormats}
          onCommand={runCommand}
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
        <Menu anchor={popover.anchor} placement="bottom-end" items={moreItems} onClose={() => setPopover(null)} ignore={popover.opener} ariaLabel="Entry actions" />
      )}
    </div>
  );
}
