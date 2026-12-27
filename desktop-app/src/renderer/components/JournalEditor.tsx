import React, { useState, useEffect, useImperativeHandle, useLayoutEffect, useRef, useCallback } from 'react';
import type { EntryLocation, JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import type { EntryMeta } from '../hooks/useEntries';
import { useAutosave, type EntryText } from '../hooks/useAutosave';
import { useFigureEditing } from '../hooks/useFigureEditing';
import { contentAsHtml } from '../lib/entryDigest';
import { promptHtml } from '../lib/prompts';
import { locationFromPoint } from '../lib/geo';
import { notebookColor } from '../lib/notebooks';
import { longDate, timeOf } from '../lib/dates';
import { REDO_KEYS, THIS_DEVICE, keys } from '../lib/platform';
import {
  type FigureKind,
  type MediaSource,
  DEFAULT_LAYOUT,
  allFigures,
  createFigure,
  findFigure,
  hydrateMedia,
  referencedImageIds,
  serializeContent,
} from '../lib/docImages';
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
  /** Leave the entry as Done would: write everything, tidy files, report back via onClose. */
  close: () => Promise<void>;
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
  /** A brand-new entry: put the caret in the body as soon as it's ready. */
  autoFocus?: boolean;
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

function selectRange(range: Range) {
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** Focus an editable element with the caret at its start or end. */
function focusAt(root: HTMLElement, where: 'start' | 'end') {
  root.focus();
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(where === 'start');
  selectRange(range);
}

/** A colour used to mark, then strip, a "back to the default colour" request. */
const COLOR_RESET = '#010203';
const COLOR_RESET_RGB = 'rgb(1, 2, 3)';

/** Toolbar buttons that act on the text keep the caret where it is. */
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
  // App mounts a fresh editor for each entry (key={entry.id}), so the id never changes.
  const entryId = entry.id;
  const bookmarked = !!entry.bookmarked;
  const location = entry.location ?? null;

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
  /** The field Undo and Redo act on. */
  const lastFieldRef = useRef<'title' | 'body'>('body');
  /** The caret in the body, kept while a dialog or popover has the focus. */
  const savedRangeRef = useRef<Range | null>(null);

  // id → where to read each of this entry's files. The HTML only holds
  // placeholders (see docImages). The files stream in from journal-media://
  // URLs, so their bytes never pass through here; that's what makes video work.
  const mediaRef = useRef<Map<string, MediaSource>>(new Map());
  // Every photo and video seen in the entry this visit. Only these are deleted
  // when they leave it, never a file another device has just added.
  const sessionIdsRef = useRef<Set<string>>(new Set());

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
    if (!loadedRef.current || !root) return entry.title.trim() === '' && entry.content.trim() === '';
    const text = (root.textContent ?? '').replace(/\u00a0/g, ' ').trim();
    return titleValRef.current.trim() === '' && text === '' && allFigures(root).length === 0;
  }, [entry.title, entry.content]);

  // ─── Saving ────────────────────────────────────────────────────
  const { saveState, edited, queueSave, flushSave, savedRef, pendingRef } = useAutosave(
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
    refreshOverlay,
    onPointerDown: handleContentPointerDown,
    beginDrag,
    beginResize,
    updateSelected,
    removeFigure,
  } = useFigureEditing(contentRef, surfaceRef, () => {
    refreshBodyState();
    queueSave();
  });

  /**
   * Delete the files of photos and videos taken out of the entry this visit.
   * Done on leaving rather than on every save, so an Undo straight after
   * removing a photo still has a photo to bring back.
   */
  const cleanupMedia = useCallback(async () => {
    const stillUsed = referencedImageIds(savedRef.current.content);
    let changed = false;
    for (const id of Array.from(sessionIdsRef.current)) {
      if (stillUsed.has(id)) continue;
      sessionIdsRef.current.delete(id);
      if (!mediaRef.current.has(id)) continue;
      mediaRef.current.delete(id);
      try {
        await window.electronAPI.mediaDelete(id);
        changed = true;
      } catch {
        /* best effort: a leftover row does no harm */
      }
    }
    if (changed) onMediaChangedRef.current();
  }, [savedRef]);

  /** Leaving the entry: everything written, then unused files tidied away. */
  const finalize = useCallback(async () => {
    await flushSave();
    // A failed write leaves the old version on disk, which may still use the files: keep them all.
    if (pendingRef.current) return;
    await cleanupMedia();
  }, [flushSave, cleanupMedia, pendingRef]);

  // Locking writes at once too. Alt-tabbing away locks the journal, so the
  // words typed just before it must already be on disk.
  useEffect(
    () =>
      window.electronAPI.onLockTriggered(() => {
        void flushSave();
        setPopover(null);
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

      // Entries from before photos could be placed kept them in a gallery under
      // the text. Add any the text doesn't mention at the end, so nothing is
      // lost, and save that.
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
    // If the list of files can't be read, the text still opens: every photo
    // shows as unavailable, and nothing is moved or deleted.
    window.electronAPI.mediaList(entryId).then(load, () => load([]));
    return () => { active = false; };
    // Runs once: App mounts a new editor for each entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new entry: straight into the body, as in Journal.
  useEffect(() => {
    if (loaded && autoFocus && contentRef.current) focusAt(contentRef.current, 'end');
  }, [loaded, autoFocus]);

  // A sync brought a newer version of this entry from another device. Our own
  // saves come back unchanged and are ignored. While edits are queued they
  // win: they're written with a newer time, which is also what sync keeps.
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
    const root = contentRef.current;
    if (entry.content !== saved.content && root) {
      savedRef.current = { ...savedRef.current, content: entry.content };
      root.innerHTML = contentAsHtml(entry.content);
      hydrateMedia(root, mediaRef.current);
      for (const id of referencedImageIds(root)) sessionIdsRef.current.add(id);
      setSelectedId(null);
      refreshBodyState();
    }
  }, [entry.title, entry.content, entry.journal_date, refreshBodyState, savedRef, pendingRef, setSelectedId]);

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
    if (!root || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (root.contains(range.startContainer)) savedRangeRef.current = range.cloneRange();
  }, []);

  /** Focus the body, putting back the remembered caret if the focus had gone elsewhere. */
  const focusBody = useCallback(() => {
    const root = contentRef.current;
    if (!root) return;
    const sel = window.getSelection();
    const inside = !!sel && sel.rangeCount > 0 && root.contains(sel.getRangeAt(0).startContainer);
    root.focus({ preventScroll: true });
    const range = savedRangeRef.current;
    if (!inside && range && root.contains(range.startContainer)) selectRange(range);
  }, []);

  const runCommand = useCallback((command: string, value?: string) => {
    if (!loadedRef.current) return;
    focusBody();
    document.execCommand(command, false, value);
    syncActiveFormats();
    refreshBodyState();
    queueSave();
  }, [focusBody, syncActiveFormats, refreshBodyState, queueSave]);

  /** Back to the text's own colour: colour the selection with a marker, then strip the marker. */
  const clearColor = useCallback(() => {
    const root = contentRef.current;
    if (!root || !loadedRef.current) return;
    focusBody();
    document.execCommand('foreColor', false, COLOR_RESET);
    const unwrap = (el: HTMLElement) => el.replaceWith(...Array.from(el.childNodes));
    root.querySelectorAll<HTMLElement>('span[style], font[color]').forEach((el) => {
      if (el.tagName === 'FONT') {
        if (el.getAttribute('color')?.toLowerCase() === COLOR_RESET) unwrap(el);
      } else if (el.style.color === COLOR_RESET_RGB) {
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

  // ─── Photos and videos ─────────────────────────────────────────
  /** Put a new photo or video at the remembered caret (or the end), with somewhere to type after it. */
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
      // The main process copies the file from its path. Reading a video in
      // here would mean holding the whole thing in memory, twice over.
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
      } catch (err: any) {
        setMediaError(`“${file.name}” couldn’t be added: ${err?.message ?? 'unknown error'}`);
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

  /** Open a file or colour dialog. It takes the focus from the window, which mustn't lock the journal. */
  const openPicker = async (input: HTMLInputElement | null) => {
    if (!loadedRef.current || !input) return;
    rememberSelection();
    await window.electronAPI.lockHoldForDialog();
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
    if (!e.dataTransfer.files.length) return; // dragging text around stays as it is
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

  // ─── Typing ────────────────────────────────────────────────────
  const handleTitleChange = (value: string) => {
    titleValRef.current = value;
    setTitle(value);
    queueSave();
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    if (contentRef.current && loadedRef.current) focusAt(contentRef.current, 'start');
  };

  const handleContentInput = () => {
    // A photo can also be removed by ordinary editing (select all and type, Undo…).
    if (selectedId && contentRef.current && !findFigure(contentRef.current, selectedId)) setSelectedId(null);
    refreshBodyState();
    refreshOverlay();
    queueSave();
  };

  // Text copied from a web page or a word processor brings its own fonts,
  // sizes, backgrounds and remote images. Journal pastes just the words;
  // formatting is one click away in Aa.
  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) document.execCommand('insertText', false, text);
  };

  const handleDateChange = (iso: string) => {
    dateValRef.current = iso;
    setJournalDate(iso);
    queueSave();
  };

  /** Write a prompt in at the caret (or the end), then carry on under it. */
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
    const lead = root.textContent?.trim() ? '<div><br></div>' : '';
    document.execCommand('insertHTML', false, lead + promptHtml(prompt));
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

  const close = useCallback(async () => {
    const empty = isEntryEmptyNow();
    setPopover(null);
    await finalize();
    onClose({ empty });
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
    { label: 'Export Entry…', icon: <Share size={17} />, onSelect: () => { void flushSave().then(onExport); } },
    { kind: 'separator' },
    ...moveItems(notebooks, notebook.id, (id) => onUpdateMeta({ notebook_id: id })),
    { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: onRequestDelete },
  ];

  const statusLabel = saveState === 'error' ? 'Not saved yet — retrying' : saveState === 'saving' ? 'Saving…' : 'Saved';
  const locationLabel = location ? `Location: ${location.name}` : 'Add location';

  return (
    <div className="pane editor-pane">
      <div className="pane-scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}>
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
                onClick={(e) => togglePopover('location', e.currentTarget)}
                disabled={!loaded}
              >
                {location ? <MapPinFill size={19} /> : <MapPin size={20} />}
              </ToolButton>
              <ToolButton label="Change date" className={`capsule-btn ${activeIf('date')}`} onClick={(e) => togglePopover('date', e.currentTarget)}>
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
            <ToolButton ref={moreBtnRef} label="More" className={`glass-btn ${activeIf('more')}`} onClick={(e) => togglePopover('more', e.currentTarget)}>
              <Ellipsis size={20} />
            </ToolButton>
            <ToolButton label="Done" className="accent-round-btn" onClick={() => { void close(); }}>
              <Check size={19} strokeWidth={2.6} />
            </ToolButton>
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
            <button type="button" className="editor-date" onClick={(e) => togglePopover('date', e.currentTarget)} title="Change date">
              {longDate(journalDate)}
              <span className="editor-date-time"> at {timeOf(journalDate)}</span>
            </button>
            <span className="editor-journal" style={{ color: notebookColor(notebook.color) }} title={`In ${notebook.name}`}>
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
            <button type="button" className="editor-place" onClick={(e) => togglePopover('location', e.currentTarget)} title="Change or remove location">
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
        <Menu anchor={popover.anchor} placement="bottom-end" items={moreItems} onClose={() => setPopover(null)} ignore={popover.opener} ariaLabel="Entry actions" />
      )}
    </div>
  );
}
