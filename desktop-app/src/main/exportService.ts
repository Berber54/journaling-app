import fsp from 'node:fs/promises';
import path from 'node:path';
import { BrowserWindow, dialog, shell } from 'electron';
import { getAllEntries, getMedia, getNotebooks } from './database.js';
import { renderEntryHtml } from './entryText.js';
import * as mediaStore from './mediaStore.js';
import { DEFAULT_NOTEBOOK_ID, type ExportOptions, type ExportResult, type JournalEntry, type JournalMedia, type MediaKind } from '../shared/types.js';

/**
 * Export: entries written out as plain files (Markdown, text or JSON), to keep
 * as a copy or hand to another app. Everything comes from this device — no
 * server needed. Entries are stored as HTML, so entryText.ts turns them into
 * text first; photos and videos can be copied into a media/ folder alongside.
 */

/** An attachment as the export sees it. */
interface ExportMedia {
  record: JournalMedia;
  /** Where it was copied, relative to the export folder; null if it wasn't. */
  relPath: string | null;
  /** Wanted, but not downloaded to this device yet. */
  missing: boolean;
}

/** Journal names by id, so each entry can say which journal it's from. */
type JournalNames = Map<string, string>;

const FORMATS: Record<ExportOptions['format'], { ext: string; filter: Electron.FileFilter }> = {
  markdown: { ext: '.md', filter: { name: 'Markdown', extensions: ['md'] } },
  text: { ext: '.txt', filter: { name: 'Text', extensions: ['txt'] } },
  json: { ext: '.json', filter: { name: 'JSON', extensions: ['json'] } },
};

export async function exportJournals(parent: BrowserWindow | null, options: ExportOptions): Promise<ExportResult> {
  const canceled: ExportResult = { canceled: true, path: '', entryCount: 0, fileCount: 0, missingMediaCount: 0 };

  // Oldest first, the order a journal reads best in.
  const wanted = options.ids === null ? null : new Set(options.ids);
  const entries = getAllEntries()
    .filter((e) => wanted === null || wanted.has(e.id))
    .sort((a, b) => new Date(a.journal_date).getTime() - new Date(b.journal_date).getTime());
  if (entries.length === 0) throw new Error('No entries selected to export.');
  const journals: JournalNames = new Map(getNotebooks().map((n) => [n.id, n.name]));

  const { ext } = FORMATS[options.format];
  const baseName = `journal-export-${timeStamp(new Date())}`;
  // One file without attachments is a plain "save as"; anything else is a folder of files.
  const singleFile = options.layout === 'single' && !options.includeMedia;
  let root: string;
  let singleFilePath = '';
  if (singleFile) {
    const chosen = await chooseSaveFile(parent, baseName + ext, options.format);
    if (chosen === null) return canceled;
    singleFilePath = chosen;
    root = path.dirname(chosen);
  } else {
    const chosen = await chooseFolder(parent);
    if (chosen === null) return canceled;
    root = await makeNewFolder(chosen, baseName);
  }

  // Attachments first, so the text can name the files that were really copied.
  const media = new Map<string, ExportMedia>();
  const mediaNames = new Set<string>();
  let missingMediaCount = 0;
  for (const entry of entries) {
    for (const record of getMedia(entry.id)) {
      if (!options.includeMedia) {
        media.set(record.id, { record, relPath: null, missing: false });
      } else if (!record.available) {
        media.set(record.id, { record, relPath: null, missing: true });
        missingMediaCount += 1;
      } else {
        const name = uniqueName(mediaNames, fileStem(entry), EXT_BY_MIME[record.mime.toLowerCase()] ?? '.bin');
        media.set(record.id, { record, relPath: `media/${name}`, missing: false });
      }
    }
  }
  if (options.includeMedia) {
    await fsp.mkdir(path.join(root, 'media'), { recursive: true });
    for (const { record, relPath } of media.values()) {
      if (relPath) await fsp.copyFile(mediaStore.finalPath(record.id), path.join(root, relPath));
    }
  }

  if (options.layout === 'single') {
    const target = singleFile ? singleFilePath : path.join(root, baseName + ext);
    await fsp.writeFile(target, renderBundle(entries, media, options.format, journals), 'utf8');
    return { canceled: false, path: singleFile ? target : root, entryCount: entries.length, fileCount: 1, missingMediaCount };
  }

  const names = new Set<string>();
  for (const entry of entries) {
    const body =
      options.format === 'json'
        ? JSON.stringify(renderJson(entry, media, journals), null, 2)
        : options.format === 'markdown'
          ? renderMarkdown(entry, media, '#', journals)
          : renderPlainText(entry, media, journals);
    await fsp.writeFile(path.join(root, uniqueName(names, fileStem(entry), ext)), body, 'utf8');
  }
  return { canceled: false, path: root, entryCount: entries.length, fileCount: entries.length, missingMediaCount };
}

/** Show a finished export in Explorer / Finder / the file manager. */
export function revealExport(target: string): void {
  if (target) shell.showItemInFolder(target);
}

// ─── Rendering ───────────────────────────────────────────────

/**
 * An entry's text, with `describe` naming each photo and video where it is.
 * Any the text doesn't mention (as in entries from version 1) go at the end.
 */
function renderBody(
  entry: JournalEntry,
  media: Map<string, ExportMedia>,
  markdown: boolean,
  describe: (kind: MediaKind, file: ExportMedia | undefined) => string
): string {
  const mentioned = new Set<string>();
  const text = renderEntryHtml(entry.content, {
    markdown,
    figure: (id, kind) => {
      mentioned.add(id);
      return describe(kind, media.get(id));
    },
  });
  const others = [...media.values()].filter(({ record }) => record.journal_id === entry.id && !mentioned.has(record.id));
  return [text, ...others.map((file) => describe(file.record.kind, file))].filter(Boolean).join('\n\n');
}

function renderMarkdown(entry: JournalEntry, media: Map<string, ExportMedia>, heading: string, journals: JournalNames): string {
  const body = renderBody(entry, media, true, (kind, file) => {
    const label = kind === 'video' ? 'Video' : 'Photo';
    if (file?.missing) return `_[${label} — not downloaded to this device]_`;
    if (!file?.relPath) return `_[${label}]_`;
    const url = encodeURI(file.relPath);
    return kind === 'video' ? `[${label}](${url})` : `![${label}](${url})`;
  });
  const meta = metaLine(entry, journals);
  const date = `*${longDate(entry.journal_date)}*`;
  return [`${heading} ${entry.title || 'Untitled'}`, '', meta ? `${date}  \n${meta}` : date, '', body || '_(empty entry)_', ''].join('\n');
}

function renderPlainText(entry: JournalEntry, media: Map<string, ExportMedia>, journals: JournalNames): string {
  const body = renderBody(entry, media, false, (kind, file) => {
    const label = kind === 'video' ? 'video' : 'photo';
    if (file?.missing) return `[${label}: not downloaded to this device]`;
    return file?.relPath ? `[${label}: ${file.relPath}]` : `[${label}]`;
  });
  const meta = metaLine(entry, journals);
  return [entry.title || 'Untitled', longDate(entry.journal_date), ...(meta ? [meta] : []), '', body || '(empty entry)', ''].join('\n');
}

function renderJson(entry: JournalEntry, media: Map<string, ExportMedia>, journals: JournalNames): Record<string, unknown> {
  return {
    id: entry.id,
    title: entry.title || 'Untitled',
    date: entry.journal_date,
    created_at: entry.created_at,
    updated_at: entry.updated_at,
    journal: journalName(entry, journals),
    bookmarked: !!entry.bookmarked,
    location: entry.location ?? null,
    // The text to read, plus the original HTML so nothing is lost.
    text: renderBody(entry, media, false, (kind) => (kind === 'video' ? '[video]' : '[photo]')),
    html: entry.content,
    media: [...media.values()]
      .filter((m) => m.record.journal_id === entry.id)
      .map((m) => ({ id: m.record.id, kind: m.record.kind, mime: m.record.mime, bytes: m.record.bytes, file: m.relPath })),
  };
}

/** Every entry in one file, with a short header saying what it is. */
function renderBundle(entries: JournalEntry[], media: Map<string, ExportMedia>, format: ExportOptions['format'], journals: JournalNames): string {
  if (format === 'json') {
    const bundle = { exported_at: new Date().toISOString(), entry_count: entries.length, entries: entries.map((e) => renderJson(e, media, journals)) };
    return JSON.stringify(bundle, null, 2);
  }
  const first = dateStamp(entries[0].journal_date);
  const span = entries.length === 1 ? first : `${first} to ${dateStamp(entries[entries.length - 1].journal_date)}`;
  const summary = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}, ${span}, oldest first.\n`;
  if (format === 'markdown') {
    return [`# Journal export\n\n${summary}`, ...entries.map((e) => renderMarkdown(e, media, '##', journals))].join('\n---\n\n');
  }
  return [`JOURNAL EXPORT\n${summary}`, ...entries.map((e) => renderPlainText(e, media, journals))].join(`\n${'='.repeat(60)}\n\n`);
}

function journalName(entry: JournalEntry, journals: JournalNames): string {
  return journals.get(entry.notebook_id || DEFAULT_NOTEBOOK_ID) ?? journals.get(DEFAULT_NOTEBOOK_ID) ?? 'Journal';
}

/** "Lucerne, Switzerland · Travel · Bookmarked" — whichever of those apply. */
function metaLine(entry: JournalEntry, journals: JournalNames): string {
  const parts: string[] = [];
  if (entry.location) parts.push(entry.location.detail ? `${entry.location.name}, ${entry.location.detail}` : entry.location.name);
  if (journals.size > 1) parts.push(journalName(entry, journals)); // only worth saying with more than one
  if (entry.bookmarked) parts.push('Bookmarked');
  return parts.join(' · ');
}

// ─── Names and dates ─────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

/** An entry's local date, YYYY-MM-DD. */
function dateStamp(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'undated' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function timeStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

function longDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** "2026-05-01-a-day-at-the-lake", in any alphabet */
function fileStem(entry: JournalEntry): string {
  const words = entry.title.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-');
  const slug = [...words].slice(0, 60).join('').replace(/^-+|-+$/g, '');
  return `${dateStamp(entry.journal_date)}-${slug || 'untitled'}`;
}

/** Make a folder, adding -2, -3… to the name if there's one already (two exports in the same minute). */
async function makeNewFolder(parent: string, name: string): Promise<string> {
  for (let n = 1; ; n++) {
    const folder = path.join(parent, n === 1 ? name : `${name}-${n}`);
    try {
      await fsp.mkdir(folder);
      return folder;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
  }
}

/** Claim a file name, adding -2, -3… if it's taken. */
function uniqueName(taken: Set<string>, stem: string, ext: string): string {
  let name = stem + ext;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${stem}-${n}${ext}`;
  taken.add(name.toLowerCase());
  return name;
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif',
  'image/bmp': '.bmp', 'image/svg+xml': '.svg', 'image/heic': '.heic', 'image/heif': '.heif',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/ogg': '.ogv',
  'video/x-matroska': '.mkv', 'video/x-msvideo': '.avi',
};

// ─── Dialogs ─────────────────────────────────────────────────
// Electron takes the parent window as an optional first argument.

async function chooseSaveFile(parent: BrowserWindow | null, defaultName: string, format: ExportOptions['format']): Promise<string | null> {
  const options = { defaultPath: defaultName, filters: [FORMATS[format].filter] };
  const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
  return result.canceled || !result.filePath ? null : result.filePath;
}

async function chooseFolder(parent: BrowserWindow | null): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title: 'Choose where to put the export folder',
    buttonLabel: 'Export here',
    properties: ['openDirectory', 'createDirectory'],
  };
  const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
  return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
}
