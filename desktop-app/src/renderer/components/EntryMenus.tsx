import type { JournalEntry, Notebook } from '../../shared/types';
import { notebookColor } from '../lib/notebooks';
import { JournalGlyph } from './JournalIcons';
import type { MenuEntry } from './Popover';
import { Bookmark, BookmarkFill, Pencil, Share, Trash } from './Icons';

/** The menu rows shared by an entry card's ••• menu (timeline and Places) and the editor's. */

export function bookmarkItem(marked: boolean, onSelect: () => void): MenuEntry {
  return {
    label: marked ? 'Remove Bookmark' : 'Bookmark',
    icon: marked ? <BookmarkFill size={17} /> : <Bookmark size={17} />,
    onSelect,
  };
}

/** The "Journal" section: one row per journal, the current one ticked. Hidden with only one journal. */
export function moveItems(notebooks: Notebook[], current: string, onMove: (notebookId: string) => void): MenuEntry[] {
  if (notebooks.length < 2) return [];
  return [
    { kind: 'header', label: 'Journal' },
    ...notebooks.map(
      (nb): MenuEntry => ({
        label: nb.name,
        icon: (
          <span style={{ color: notebookColor(nb.color), display: 'inline-flex' }}>
            <JournalGlyph icon={nb.icon} size={16} />
          </span>
        ),
        checked: nb.id === current,
        onSelect: () => { if (nb.id !== current) onMove(nb.id); },
      })
    ),
    { kind: 'separator' },
  ];
}

export interface EntryActions {
  onOpen: (id: string) => void;
  onToggleBookmark: (id: string) => void;
  onExport: (ids: string[]) => void;
  onMove: (id: string, notebookId: string) => void;
  onDelete: (id: string) => void;
}

/** An entry card's ••• menu. */
export function entryMenuItems(entry: JournalEntry, notebooks: Notebook[], notebookId: string, actions: EntryActions): MenuEntry[] {
  const id = entry.id;
  return [
    { label: 'Edit Entry', icon: <Pencil size={17} />, onSelect: () => actions.onOpen(id) },
    bookmarkItem(!!entry.bookmarked, () => actions.onToggleBookmark(id)),
    { label: 'Export Entry…', icon: <Share size={17} />, onSelect: () => actions.onExport([id]) },
    { kind: 'separator' },
    ...moveItems(notebooks, notebookId, (nb) => actions.onMove(id, nb)),
    { label: 'Delete Entry', icon: <Trash size={17} />, destructive: true, onSelect: () => actions.onDelete(id) },
  ];
}
