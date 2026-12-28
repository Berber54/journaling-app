import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import * as mediaStore from './mediaStore.js';
import {
  DEFAULT_NOTEBOOK_ID,
  type EntryClosing,
  type EntryLocation,
  type JournalEntry,
  type JournalMedia,
  type MediaKind,
  type MediaRecord,
  type NewEntryInput,
  type Notebook,
  type NotebookInput,
} from '../shared/types.js';

/**
 * The local database: every entry, journal, photo record and setting on this
 * device, in one SQLite file. (The photo and video files themselves are kept
 * by mediaStore.ts.) Two ideas run through it:
 *
 * - `synced = 0` marks a row changed here and not yet sent to the server.
 * - Deleting only marks a row `deleted` — a "tombstone" — so that the deletion
 *   reaches the other devices too.
 */

const DB_PATH = path.join(app.getPath('userData'), 'local_journals.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL'); // what's saved is on the disk itself, so a power cut can't undo it
db.pragma('busy_timeout = 5000');

/**
 * In SQL, change_time(updated_at) is the new `updated_at` for a change made now.
 * It's always later than the old one, even if that came from a device whose clock
 * runs ahead. Otherwise the old version would win the next sync, undoing the change.
 */
db.function('change_time', (previous) => new Date(Math.max(Date.now(), (Date.parse(String(previous)) || 0) + 1)).toISOString());

// `journals` holds entries (see the naming note in shared/types.ts).
// `journal_images` is from version 1 and only read by upgrade step 6.
db.exec(`
  CREATE TABLE IF NOT EXISTS journals (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    journal_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    synced INTEGER NOT NULL DEFAULT 0,
    last_synced_at TEXT,
    notebook_id TEXT,
    bookmarked INTEGER NOT NULL DEFAULT 0,
    location TEXT
  );

  CREATE TABLE IF NOT EXISTS notebooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'purple',
    icon TEXT NOT NULL DEFAULT 'book',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    synced INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS journal_images (
    id TEXT PRIMARY KEY,
    journal_id TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT '',
    deleted INTEGER NOT NULL DEFAULT 0,
    synced INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS journal_media (
    id TEXT PRIMARY KEY,
    journal_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'image',
    mime TEXT NOT NULL DEFAULT 'application/octet-stream',
    bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    synced INTEGER NOT NULL DEFAULT 0,
    uploaded INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_journals_updated ON journals(updated_at);
  CREATE INDEX IF NOT EXISTS idx_journals_synced ON journals(synced);
  CREATE INDEX IF NOT EXISTS idx_images_journal ON journal_images(journal_id);
  CREATE INDEX IF NOT EXISTS idx_media_journal ON journal_media(journal_id);
  CREATE INDEX IF NOT EXISTS idx_media_synced ON journal_media(synced);
`);

// ─── Upgrading a database made by an older version ───────────
// Each step checks whether it's needed, so they all run at every start.

/** The default journal's timestamps, so a rename made on any device wins over it. */
const EPOCH = '1970-01-01T00:00:00.000Z';
/** When Recently Deleted arrived (see step 5). */
const RECENTLY_DELETED_SINCE = 'recently_deleted_since';

// 1. Sync columns for version 1's journal_images. Indexed only after they exist.
{
  const columns = columnsOf('journal_images');
  if (!columns.includes('updated_at')) db.exec("ALTER TABLE journal_images ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  if (!columns.includes('deleted')) db.exec('ALTER TABLE journal_images ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
  if (!columns.includes('synced')) db.exec('ALTER TABLE journal_images ADD COLUMN synced INTEGER NOT NULL DEFAULT 0');
  db.exec("UPDATE journal_images SET updated_at = created_at WHERE updated_at = '' OR updated_at IS NULL");
  db.exec('CREATE INDEX IF NOT EXISTS idx_images_synced ON journal_images(synced)');
}

// 2. Journals, bookmarks and places (sync protocol v3) added three columns to
//    every entry. A database that holds entries is backed up first.
{
  const columns = columnsOf('journals');
  const missing = ['notebook_id', 'bookmarked', 'location'].filter((c) => !columns.includes(c));
  if (missing.length > 0) {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM journals').get() as { n: number };
    if (n > 0 && !backupDatabase('journals-and-places')) {
      // Better not to start than to change the only copy of someone's journal.
      throw new Error('Journal could not back up its database before upgrading it, so it did not upgrade it.');
    }
    db.transaction(() => {
      if (missing.includes('notebook_id')) db.exec('ALTER TABLE journals ADD COLUMN notebook_id TEXT');
      if (missing.includes('bookmarked')) db.exec('ALTER TABLE journals ADD COLUMN bookmarked INTEGER NOT NULL DEFAULT 0');
      if (missing.includes('location')) db.exec('ALTER TABLE journals ADD COLUMN location TEXT');
    })();
    console.log(`[database] Added ${missing.join(', ')} to journals`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_journals_notebook ON journals(notebook_id)');
}

// 3. The default journal, under the same id on every device. Marked synced:
//    every device makes its own, so there's nothing to send until it changes.
db.prepare(
  `INSERT OR IGNORE INTO notebooks (id, name, color, icon, sort_order, created_at, updated_at, deleted, synced)
   VALUES (?, 'Journal', 'purple', 'butterfly', 0, ?, ?, 0, 1)`
).run(DEFAULT_NOTEBOOK_ID, EPOCH, EPOCH);

// 4. Version 1.1 kept bookmarks as a list of ids in app_config. Each moves onto
//    its entry, which then syncs.
{
  const list = getConfig('bookmarks');
  if (list !== null) {
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(list);
      if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      // An unreadable list has nothing to carry over.
    }
    const read = db.prepare('SELECT updated_at FROM journals WHERE id = ?');
    const mark = db.prepare('UPDATE journals SET bookmarked = 1, synced = 0, updated_at = ? WHERE id = ? AND bookmarked = 0');
    db.transaction(() => {
      for (const id of ids) {
        const entry = read.get(id) as { updated_at: string } | undefined;
        if (entry) mark.run(nudge(entry.updated_at), id);
      }
      db.prepare("DELETE FROM app_config WHERE key = 'bookmarks'").run();
    })();
    if (ids.length > 0) console.log(`[database] Moved ${ids.length} bookmark(s) onto their entries`);
  }
}

// 5. Recently Deleted manages only deletions made after it arrived: older ones
//    were permanent, and stay as they were.
if (!getConfig(RECENTLY_DELETED_SINCE)) {
  db.prepare('INSERT OR IGNORE INTO app_config (key, value) VALUES (?, ?)').run(RECENTLY_DELETED_SINCE, new Date().toISOString());
}

// 6. Version 1 stored photos as base64 text in journal_images. Each becomes a
//    file in the media store with a journal_media row. The old rows are kept:
//    they're the only copy an older version of the app could read.
{
  const legacy = db.prepare(
    `SELECT i.* FROM journal_images i LEFT JOIN journal_media m ON m.id = i.id WHERE m.id IS NULL`
  ).all() as { id: string; journal_id: string; data: string; created_at: string; updated_at: string; deleted: number }[];
  const insert = db.prepare(
    `INSERT INTO journal_media (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
  );
  let migrated = 0;
  let tombstones = 0;
  for (const row of legacy) {
    const updatedAt = row.updated_at || row.created_at;
    if (row.deleted === 1 || !row.data) {
      insert.run(row.id, row.journal_id, 'image', 'application/octet-stream', 0, '', row.created_at, updatedAt, 1);
      tombstones++;
      continue;
    }
    const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(row.data);
    if (!match) {
      console.warn(`[media] Legacy image ${row.id} is not a readable data URL — left alone`);
      continue;
    }
    const [, rawMime, isBase64, payload] = match;
    const mime = rawMime || 'application/octet-stream';
    const bytes = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
    const sha256 = mediaStore.writeBlobSync(row.id, bytes);
    insert.run(row.id, row.journal_id, mediaStore.kindForMime(mime), mime, bytes.length, sha256, row.created_at, updatedAt, 0);
    migrated++;
  }
  if (legacy.length > 0) {
    console.log(`[media] Migrated ${migrated} stored image(s) to the media store` + (tombstones > 0 ? `, ${tombstones} tombstone(s)` : ''));
  }
}

// 7. Tidy the media folder: files of deleted photos that couldn't be removed at
//    the time (another program had them open), and copies cut short when the app closed.
{
  const rows = db.prepare('SELECT id, deleted FROM journal_media').all() as { id: string; deleted: number }[];
  mediaStore.tidyUp(new Map(rows.map((row) => [row.id, row.deleted === 1])));
}

console.log(`[database] Local DB initialized at ${DB_PATH}`);

function columnsOf(table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
}

/**
 * A complete copy of the database in backups/, taken before an upgrade.
 * VACUUM INTO writes it through SQLite itself, so the copy is consistent.
 * Returns null if it failed.
 */
function backupDatabase(reason: string): string | null {
  try {
    const dir = path.join(path.dirname(DB_PATH), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(dir, `local_journals-before-${reason}-${stamp}.db`);
    db.prepare('VACUUM INTO ?').run(target);
    console.log(`[database] Backup written to ${target}`);
    return target;
  } catch (err) {
    console.error('[database] Backup failed:', err);
    return null;
  }
}

/**
 * One millisecond later than `iso`: enough for the server to take this copy over
 * an identical older one, never enough to beat a real edit on another device.
 */
function nudge(iso: string): string {
  const t = new Date(iso).getTime();
  return new Date((Number.isFinite(t) ? t : Date.now()) + 1).toISOString();
}

const now = () => new Date().toISOString();

// ─── Entries ─────────────────────────────────────────────────

interface JournalRow {
  id: string;
  title: string;
  content: string;
  journal_date: string;
  created_at: string;
  updated_at: string;
  deleted: number;
  synced: number;
  last_synced_at: string | null;
  notebook_id: string | null;
  bookmarked: number;
  /** JSON of an EntryLocation. */
  location: string | null;
}

function rowToEntry(row: JournalRow): JournalEntry {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    journal_date: row.journal_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted: row.deleted === 1,
    notebook_id: row.notebook_id ?? null,
    bookmarked: row.bookmarked === 1,
    location: parseLocation(row.location),
  };
}

/** A stored location, or null if it's missing or malformed. */
function parseLocation(raw: string | null): EntryLocation | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<EntryLocation>;
    if (typeof v.lat !== 'number' || typeof v.lon !== 'number' || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) {
      return null;
    }
    return { name: typeof v.name === 'string' ? v.name : '', detail: typeof v.detail === 'string' ? v.detail : '', lat: v.lat, lon: v.lon };
  } catch {
    return null;
  }
}

/** Only a well-formed location is stored; anything else clears it. */
function encodeLocation(loc: EntryLocation | null | undefined): string | null {
  if (!loc || !Number.isFinite(loc.lat) || !Number.isFinite(loc.lon)) return null;
  if (Math.abs(loc.lat) > 90 || Math.abs(loc.lon) > 180) return null;
  return JSON.stringify({
    name: String(loc.name ?? '').slice(0, 200),
    detail: String(loc.detail ?? '').slice(0, 200),
    lat: Math.round(loc.lat * 1e6) / 1e6,
    lon: Math.round(loc.lon * 1e6) / 1e6,
  });
}

/** The default journal is stored as NULL, so entries from older versions agree with new ones. */
function notebookColumn(id: string | null | undefined): string | null {
  return !id || id === DEFAULT_NOTEBOOK_ID ? null : id;
}

function getEntryRow(id: string): JournalRow | undefined {
  return db.prepare('SELECT * FROM journals WHERE id = ?').get(id) as JournalRow | undefined;
}

function getEntry(id: string): JournalEntry | null {
  const row = getEntryRow(id);
  return row ? rowToEntry(row) : null;
}

/** Every entry not in Recently Deleted, newest first. */
export function getAllEntries(): JournalEntry[] {
  return (db.prepare('SELECT * FROM journals WHERE deleted = 0 ORDER BY journal_date DESC').all() as JournalRow[]).map(rowToEntry);
}

export function createEntry(entry: NewEntryInput): JournalEntry {
  const id = uuidv4();
  const time = now();
  db.prepare(
    `INSERT INTO journals (id, title, content, journal_date, created_at, updated_at, synced, notebook_id, location)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, entry.title, entry.content, entry.journal_date, time, time, notebookColumn(entry.notebook_id), encodeLocation(entry.location));
  return getEntry(id)!;
}

/** Change some fields. A field left `undefined` is kept; `null` clears a journal or place. */
export function updateEntry(id: string, updates: Partial<JournalEntry>): JournalEntry {
  const existing = getEntryRow(id);
  if (!existing) throw new Error('This entry no longer exists');
  db.prepare(
    `UPDATE journals SET title = ?, content = ?, journal_date = ?, updated_at = change_time(updated_at), synced = 0,
       notebook_id = ?, bookmarked = ?, location = ?
     WHERE id = ?`
  ).run(
    updates.title ?? existing.title,
    updates.content ?? existing.content,
    updates.journal_date ?? existing.journal_date,
    updates.notebook_id !== undefined ? notebookColumn(updates.notebook_id) : existing.notebook_id,
    updates.bookmarked !== undefined ? (updates.bookmarked ? 1 : 0) : existing.bookmarked,
    updates.location !== undefined ? encodeLocation(updates.location) : existing.location,
    id
  );
  return getEntry(id)!;
}

/** Finish with an entry that was open when the window closed. */
export function closeEntry(id: string, { unsaved, removedMedia, discard }: EntryClosing): void {
  db.transaction(() => {
    if (discard) return purgeEntry(id);
    if (unsaved) updateEntry(id, unsaved);
    for (const mediaId of removedMedia) deleteMedia(mediaId);
  })();
}

/** Move to Recently Deleted: a tombstone that keeps its words and photos for 30 days. */
export function deleteEntry(id: string): void {
  db.prepare('UPDATE journals SET deleted = 1, updated_at = change_time(updated_at), synced = 0 WHERE id = ?').run(id);
}

// ─── Recently Deleted ────────────────────────────────────────

const RECENTLY_DELETED_DAYS = 30;

function recentlyDeletedCutoff(): string {
  return new Date(Date.now() - RECENTLY_DELETED_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** SQL: an entry that still holds something. One deleted for good is empty. */
const HOLDS_SOMETHING = `(title != '' OR content != '' OR location IS NOT NULL
  OR EXISTS (SELECT 1 FROM journal_media m WHERE m.journal_id = journals.id AND m.deleted = 0))`;

/** Entries deleted within the last 30 days, newest first. */
export function getDeletedEntries(): JournalEntry[] {
  const rows = db.prepare(
    `SELECT * FROM journals
      WHERE deleted = 1 AND ${HOLDS_SOMETHING} AND updated_at >= ?
      ORDER BY updated_at DESC`
  ).all(recentlyDeletedCutoff()) as JournalRow[];
  return rows.map(rowToEntry);
}

/** Back into its journal — or the default one, if that journal is gone. */
export function restoreEntry(id: string): JournalEntry | null {
  const row = getEntryRow(id);
  if (!row || row.deleted !== 1) return row ? rowToEntry(row) : null;
  let notebook = row.notebook_id;
  if (notebook) {
    const nb = db.prepare('SELECT deleted FROM notebooks WHERE id = ?').get(notebook) as { deleted: number } | undefined;
    if (!nb || nb.deleted === 1) notebook = null;
  }
  db.prepare('UPDATE journals SET deleted = 0, notebook_id = ?, updated_at = change_time(updated_at), synced = 0 WHERE id = ?').run(notebook, id);
  return getEntry(id);
}

/**
 * Delete for good. The tombstone stays (that's how the deletion reaches other
 * devices), but its words, place and bookmark are erased, and its photos and
 * videos are deleted — here, on the server and on every device.
 */
export function purgeEntry(id: string): void {
  db.transaction(() => {
    db.prepare(
      `UPDATE journals SET deleted = 1, title = '', content = '', location = NULL, bookmarked = 0,
         updated_at = change_time(updated_at), synced = 0
       WHERE id = ?`
    ).run(id);
    const media = db.prepare('SELECT id FROM journal_media WHERE journal_id = ? AND deleted = 0').all(id) as { id: string }[];
    for (const m of media) deleteMedia(m.id);
  })();
}

/** Delete for good whatever has been in Recently Deleted for 30 days. Returns how many. */
export function purgeExpiredDeletions(): number {
  const since = getConfig(RECENTLY_DELETED_SINCE) ?? now();
  const rows = db.prepare(
    `SELECT id FROM journals
      WHERE deleted = 1 AND ${HOLDS_SOMETHING} AND updated_at < ? AND updated_at >= ?`
  ).all(recentlyDeletedCutoff(), since) as { id: string }[];
  for (const r of rows) purgeEntry(r.id);
  if (rows.length > 0) console.log(`[database] Permanently deleted ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} after ${RECENTLY_DELETED_DAYS} days`);
  return rows.length;
}

// ─── Journals (notebooks) ────────────────────────────────────

interface NotebookRow {
  id: string;
  name: string;
  color: string;
  icon: string;
  sort_order: number;
  created_at: string;
  updated_at: string;
  deleted: number;
  synced: number;
}

function rowToNotebook(row: NotebookRow): Notebook {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    sort_order: row.sort_order,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted: row.deleted === 1,
  };
}

function getNotebook(id: string): Notebook {
  return rowToNotebook(db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id) as NotebookRow);
}

/** Trimmed and length-limited, with defaults for anything missing. */
function cleanNotebookInput(input: NotebookInput): NotebookInput {
  const text = (v: unknown, max: number, fallback: string) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || fallback;
  return { name: text(input?.name, 80, 'Journal'), color: text(input?.color, 32, 'purple'), icon: text(input?.icon, 32, 'book') };
}

/** Journals not deleted: the default one first, then in the order they were made. */
export function getNotebooks(): Notebook[] {
  const rows = db.prepare(
    'SELECT * FROM notebooks WHERE deleted = 0 ORDER BY (id = ?) DESC, sort_order ASC, created_at ASC'
  ).all(DEFAULT_NOTEBOOK_ID) as NotebookRow[];
  return rows.map(rowToNotebook);
}

export function createNotebook(input: NotebookInput): Notebook {
  const { name, color, icon } = cleanNotebookInput(input);
  const id = uuidv4();
  const time = now();
  const { next } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM notebooks').get() as { next: number };
  db.prepare(
    `INSERT INTO notebooks (id, name, color, icon, sort_order, created_at, updated_at, deleted, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`
  ).run(id, name, color, icon, next, time, time);
  return getNotebook(id);
}

export function updateNotebook(id: string, input: NotebookInput): Notebook {
  const existing = db.prepare('SELECT deleted FROM notebooks WHERE id = ?').get(id) as { deleted: number } | undefined;
  if (!existing || existing.deleted === 1) throw new Error('This journal no longer exists');
  const { name, color, icon } = cleanNotebookInput(input);
  db.prepare('UPDATE notebooks SET name = ?, color = ?, icon = ?, updated_at = change_time(updated_at), synced = 0 WHERE id = ?').run(name, color, icon, id);
  return getNotebook(id);
}

/**
 * Its entries move to Recently Deleted (restored into the default journal),
 * and the journal becomes a tombstone. The default journal can't be deleted.
 */
export function deleteNotebook(id: string): void {
  if (id === DEFAULT_NOTEBOOK_ID) throw new Error('The default journal can’t be deleted');
  db.transaction(() => {
    db.prepare('UPDATE journals SET deleted = 1, updated_at = change_time(updated_at), synced = 0 WHERE notebook_id = ? AND deleted = 0').run(id);
    db.prepare('UPDATE notebooks SET deleted = 1, updated_at = change_time(updated_at), synced = 0 WHERE id = ?').run(id);
  })();
}

// ─── Sync: everything ────────────────────────────────────────

/** The tables that sync. */
const SYNCED_TABLES = ['journals', 'notebooks', 'journal_media'] as const;
type SyncedTable = (typeof SYNCED_TABLES)[number];

/** Run `work` in one transaction: if anything in it fails, none of it is stored. */
export function inTransaction<T>(work: () => T): T {
  return db.transaction(work)();
}

/** How many changes made here wait to be sent. */
export function getPendingCount(): number {
  const count = (table: SyncedTable) => db.prepare(`SELECT COUNT(*) FROM ${table} WHERE synced = 0`).pluck().get() as number;
  return SYNCED_TABLES.reduce((sum, table) => sum + count(table), 0);
}

/**
 * Is our copy newer than this one from the server? It was changed while the sync
 * was on its way, or the server was restored from a backup. Then ours stays, and
 * waits to be sent.
 */
function oursIsNewer(table: SyncedTable, theirs: { id: string; updated_at: string }): boolean {
  const ours = db.prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).pluck().get(theirs.id) as string | undefined;
  if (ours === undefined || !(Date.parse(ours) > Date.parse(theirs.updated_at))) return false;
  db.prepare(`UPDATE ${table} SET synced = 0 WHERE id = ?`).run(theirs.id);
  return true;
}

/**
 * The server has just told us everything it has for this account. Whatever was
 * synced before but isn't there went to another server or account (or this server
 * has lost it), so queue it to be sent. Returns how many.
 */
export function requeueMissingFromServer(onServer: Record<SyncedTable, { id: string }[]>): number {
  let missing = 0;
  for (const table of SYNCED_TABLES) {
    const has = new Set(onServer[table].map((record) => record.id));
    const requeue = db.prepare(`UPDATE ${table} SET synced = 0 WHERE id = ?`);
    // The default journal, if it was never changed, is on every device anyway.
    const synced = db.prepare(`SELECT id FROM ${table} WHERE synced = 1 AND updated_at != ?`).pluck().all(EPOCH) as string[];
    for (const id of synced.filter((id) => !has.has(id))) {
      requeue.run(id);
      missing++;
    }
  }
  // It may lack files too. An upload starts by asking whether the server has the
  // file already, so queue every one that's all here.
  const uploadAgain = db.prepare('UPDATE journal_media SET uploaded = 0 WHERE id = ?');
  for (const media of getAllMedia()) if (media.available) uploadAgain.run(media.id);
  return missing;
}

// ─── Sync: entries and journals ──────────────────────────────

export function getPendingEntries(): JournalEntry[] {
  return (db.prepare('SELECT * FROM journals WHERE synced = 0').all() as JournalRow[]).map(rowToEntry);
}

/**
 * Store an entry that came from the server. If the server doesn't know its
 * journal, bookmark and place, ours are kept: it leaves them out, or (some, just
 * upgraded from before they existed) has all three empty.
 */
export function upsertEntryFromServer(entry: JournalEntry, serverJustUpgraded: boolean): void {
  if (oursIsNewer('journals', entry)) return;
  const existing = getEntryRow(entry.id);
  const isUnknown = entry.bookmarked === undefined || (serverJustUpgraded && !entry.notebook_id && !entry.bookmarked && !entry.location);
  const { notebook_id, bookmarked, location } = isUnknown && existing
    ? existing
    : { notebook_id: notebookColumn(entry.notebook_id), bookmarked: entry.bookmarked ? 1 : 0, location: encodeLocation(entry.location) };
  db.prepare(
    `INSERT INTO journals (id, title, content, journal_date, created_at, updated_at, deleted, synced, last_synced_at,
       notebook_id, bookmarked, location)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, content = excluded.content,
       journal_date = excluded.journal_date, created_at = excluded.created_at, updated_at = excluded.updated_at,
       deleted = excluded.deleted, synced = 1, last_synced_at = excluded.last_synced_at,
       notebook_id = excluded.notebook_id, bookmarked = excluded.bookmarked, location = excluded.location`
  ).run(
    entry.id, entry.title, entry.content, entry.journal_date, entry.created_at, entry.updated_at,
    entry.deleted ? 1 : 0, now(), notebook_id, bookmarked, location
  );
}

/**
 * Mark exactly the versions that were sent as synced. An entry saved again
 * while the request was on its way has a newer updated_at, so it stays pending.
 */
export function markEntriesSynced(sent: { id: string; updated_at: string }[]): void {
  const time = now();
  const mark = db.prepare('UPDATE journals SET synced = 1, last_synced_at = ? WHERE id = ? AND updated_at = ?');
  db.transaction(() => sent.forEach((e) => mark.run(time, e.id, e.updated_at)))();
}

export function getPendingNotebooks(): Notebook[] {
  return (db.prepare('SELECT * FROM notebooks WHERE synced = 0').all() as NotebookRow[]).map(rowToNotebook);
}

export function markNotebooksSynced(sent: { id: string; updated_at: string }[]): void {
  const mark = db.prepare('UPDATE notebooks SET synced = 1 WHERE id = ? AND updated_at = ?');
  db.transaction(() => sent.forEach((n) => mark.run(n.id, n.updated_at)))();
}

/** Store a journal that came from the server. */
export function upsertNotebookFromServer(nb: Notebook): void {
  if (oursIsNewer('notebooks', nb)) return;
  const { name, color, icon } = cleanNotebookInput(nb);
  db.prepare(
    `INSERT INTO notebooks (id, name, color, icon, sort_order, created_at, updated_at, deleted, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color, icon = excluded.icon,
       sort_order = excluded.sort_order, created_at = excluded.created_at, updated_at = excluded.updated_at,
       deleted = excluded.deleted, synced = 1`
  ).run(nb.id, name, color, icon, Number.isFinite(nb.sort_order) ? nb.sort_order : 0, nb.created_at, nb.updated_at, nb.deleted ? 1 : 0);
}

/**
 * The server has just been upgraded to protocol v3. While it was older it
 * dropped every journal, bookmark and place it was sent, so send them again:
 * the journals, and every entry that has any of the three (nudged forward, so
 * it beats the server's copy). Returns how many entries.
 */
export function requeueMetadataForUpgradedServer(): number {
  return db.transaction(() => {
    db.prepare('UPDATE notebooks SET synced = 0 WHERE id != ? OR updated_at != ?').run(DEFAULT_NOTEBOOK_ID, EPOCH);
    const rows = db.prepare(
      'SELECT id, updated_at FROM journals WHERE notebook_id IS NOT NULL OR bookmarked = 1 OR location IS NOT NULL'
    ).all() as { id: string; updated_at: string }[];
    const requeue = db.prepare('UPDATE journals SET updated_at = ?, synced = 0 WHERE id = ?');
    for (const r of rows) requeue.run(nudge(r.updated_at), r.id);
    return rows.length;
  })();
}

// ─── Photos and videos ───────────────────────────────────────
// A row here describes an attachment; the file itself is in the media store.

interface MediaRow {
  id: string;
  /** The entry it belongs to. */
  journal_id: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  sha256: string;
  created_at: string;
  updated_at: string;
  deleted: number;
  /** Has this row been sent to the server? */
  synced: number;
  /** Does the server have the whole file? */
  uploaded: number;
}

function rowToRecord(row: MediaRow): MediaRecord {
  return {
    id: row.id,
    journal_id: row.journal_id,
    kind: row.kind,
    mime: row.mime,
    bytes: row.bytes,
    sha256: row.sha256,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted: row.deleted === 1,
  };
}

function rowToJournalMedia(row: MediaRow): JournalMedia {
  return {
    id: row.id,
    journal_id: row.journal_id,
    kind: row.kind,
    mime: row.mime,
    bytes: row.bytes,
    url: `journal-media://${row.id}`,
    // Whether the file is all here: the file itself is the only reliable answer.
    available: mediaStore.hasComplete(row.id),
    created_at: row.created_at,
  };
}

export function getMediaRow(id: string): MediaRow | null {
  return (db.prepare('SELECT * FROM journal_media WHERE id = ?').get(id) as MediaRow | undefined) ?? null;
}

/** Record a file that has just been copied into the media store. */
export function addMedia(journalId: string, imported: mediaStore.ImportedMedia): JournalMedia {
  const entry = getEntryRow(journalId);
  if (!entry || entry.deleted === 1) {
    mediaStore.removeLocal(imported.id);
    throw new Error('The entry was deleted before the file was added');
  }
  const time = now();
  db.prepare(
    `INSERT INTO journal_media (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)`
  ).run(imported.id, journalId, imported.kind, imported.mime, imported.bytes, imported.sha256, time, time);
  return rowToJournalMedia(getMediaRow(imported.id)!);
}

/** Where an attachment's file is, or null if it isn't (all) on this device. */
export function mediaFilePath(id: string): string | null {
  const row = getMediaRow(id);
  if (!row || row.deleted === 1 || !mediaStore.hasComplete(id)) return null;
  return mediaStore.finalPath(id);
}

/** One entry's attachments, oldest first. */
export function getMedia(journalId: string): JournalMedia[] {
  const rows = db.prepare('SELECT * FROM journal_media WHERE journal_id = ? AND deleted = 0 ORDER BY created_at ASC').all(journalId) as MediaRow[];
  return rows.map(rowToJournalMedia);
}

export function getAllMedia(): JournalMedia[] {
  return (db.prepare('SELECT * FROM journal_media WHERE deleted = 0 ORDER BY created_at ASC').all() as MediaRow[]).map(rowToJournalMedia);
}

/** A tombstone, so the removal reaches every device — and the file here goes at once. */
export function deleteMedia(id: string): void {
  db.prepare("UPDATE journal_media SET deleted = 1, bytes = 0, sha256 = '', updated_at = change_time(updated_at), synced = 0 WHERE id = ?").run(id);
  removeFile(id);
}

/** Delete a photo or video's file, and version 1's copy in the database. */
function removeFile(id: string): void {
  mediaStore.removeLocal(id);
  db.prepare("UPDATE journal_images SET data = '', deleted = 1 WHERE id = ?").run(id);
}

// ─── Sync: photos and videos ─────────────────────────────────

/** Rows not yet sent to the server. */
export function getPendingMedia(): MediaRecord[] {
  return (db.prepare('SELECT * FROM journal_media WHERE synced = 0 ORDER BY updated_at ASC').all() as MediaRow[]).map(rowToRecord);
}

/** As markEntriesSynced: a row changed while the request was on its way stays pending. */
export function markMediaSynced(sent: { id: string; updated_at: string }[]): void {
  const mark = db.prepare('UPDATE journal_media SET synced = 1 WHERE id = ? AND updated_at = ?');
  db.transaction(() => sent.forEach((m) => mark.run(m.id, m.updated_at)))();
}

/** Store a row that came from the server. */
export function upsertMediaFromServer(record: MediaRecord): void {
  if (oursIsNewer('journal_media', record)) return;
  const existing = getMediaRow(record.id);
  // A file that's all here may still be on its way up, so keep our own note of
  // that. Any other file has to come from the server.
  const uploaded = existing && existing.sha256 === record.sha256 && mediaStore.hasComplete(record.id) ? existing.uploaded : 1;
  db.prepare(
    `INSERT INTO journal_media (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(id) DO UPDATE SET journal_id = excluded.journal_id, kind = excluded.kind, mime = excluded.mime,
       bytes = excluded.bytes, sha256 = excluded.sha256, created_at = excluded.created_at,
       updated_at = excluded.updated_at, deleted = excluded.deleted, synced = 1, uploaded = excluded.uploaded`
  ).run(
    record.id, record.journal_id, record.kind, record.mime, record.bytes, record.sha256,
    record.created_at, record.updated_at, record.deleted ? 1 : 0, uploaded
  );
  // Deleted on another device: free the space here too.
  if (record.deleted) removeFile(record.id);
}

/** Files this device has in full that the server doesn't yet. */
export function getMediaNeedingUpload(): MediaRecord[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE deleted = 0 AND uploaded = 0 AND bytes > 0 ORDER BY created_at ASC'
  ).all() as MediaRow[];
  return rows.filter((row) => mediaStore.localBytes(row.id) === row.bytes).map(rowToRecord);
}

/** Files the server has that aren't (all) on this device yet. */
export function getMediaNeedingDownload(): MediaRecord[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE deleted = 0 AND bytes > 0 AND uploaded = 1 ORDER BY created_at ASC'
  ).all() as MediaRow[];
  return rows.filter((row) => mediaStore.localBytes(row.id) !== row.bytes).map(rowToRecord);
}

export function markMediaUploaded(id: string): void {
  db.prepare('UPDATE journal_media SET uploaded = 1 WHERE id = ?').run(id);
}

/** Files still to upload or download. */
export function getPendingTransferCount(): number {
  return getMediaNeedingUpload().length + getMediaNeedingDownload().length;
}

// ─── Settings ────────────────────────────────────────────────

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setConfig(key: string, value: string): void {
  db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?').run(key, value, value);
}

export function deleteConfig(key: string): void {
  db.prepare('DELETE FROM app_config WHERE key = ?').run(key);
}

export function closeDatabase(): void {
  db.close();
}
