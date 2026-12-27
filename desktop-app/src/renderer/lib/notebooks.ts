import { DEFAULT_NOTEBOOK_ID, type JournalEntry, type Notebook } from '../../shared/types';

/** The colours a journal can be, in picker order. Keys are what's stored and synced. */
export const NOTEBOOK_COLORS: { key: string; label: string; color: string }[] = [
  { key: 'purple', label: 'Purple', color: '#7b68ee' },
  { key: 'periwinkle', label: 'Periwinkle', color: '#7f93f7' },
  { key: 'blue', label: 'Blue', color: '#3d63d8' },
  { key: 'sky', label: 'Sky', color: '#2ea8de' },
  { key: 'teal', label: 'Teal', color: '#13b39b' },
  { key: 'green', label: 'Green', color: '#37a957' },
  { key: 'orange', label: 'Orange', color: '#f58d38' },
  { key: 'tan', label: 'Tan', color: '#d39a7c' },
  { key: 'coral', label: 'Coral', color: '#ee7979' },
  { key: 'red', label: 'Red', color: '#e5453d' },
  { key: 'pink', label: 'Pink', color: '#de7bcd' },
  { key: 'plum', label: 'Plum', color: '#a74c7b' },
  { key: 'slate', label: 'Slate', color: '#7891b3' },
  { key: 'graphite', label: 'Graphite', color: '#5e6169' },
];

const COLOR_BY_KEY = new Map(NOTEBOOK_COLORS.map((c) => [c.key, c.color]));

/** A colour key → CSS colour. Unknown keys (from a newer app) fall back to purple. */
export function notebookColor(key: string | undefined): string {
  return (key && COLOR_BY_KEY.get(key)) || NOTEBOOK_COLORS[0].color;
}

/** Stand-in used before the journal list has loaded. */
export const FALLBACK_NOTEBOOK: Notebook = {
  id: DEFAULT_NOTEBOOK_ID,
  name: 'Journal',
  color: 'purple',
  icon: 'butterfly',
  sort_order: 0,
  created_at: '1970-01-01T00:00:00.000Z',
  updated_at: '1970-01-01T00:00:00.000Z',
  deleted: false,
};

/**
 * The journal an entry shows up in. Entries with no journal, or filed in one
 * that has been deleted (or hasn't synced here yet), belong to the default.
 */
export function entryNotebookId(entry: JournalEntry, known: Map<string, Notebook>): string {
  const id = entry.notebook_id;
  return id && known.has(id) ? id : DEFAULT_NOTEBOOK_ID;
}
