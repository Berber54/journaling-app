import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { app } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import * as mediaStore from './mediaStore.js';
import {
  DEFAULT_NOTEBOOK_ID,
  type EntryLocation,
  type JournalEntry,
  type JournalMedia,
  type MediaKind,
  type MediaRecord,
  type NewEntryInput,
  type Notebook,
  type NotebookInput,
} from '../shared/types.js';

// ─── Database Setup ──────────────────────────────────────────

const DB_PATH = path.join(app.getPath('userData'), 'local_journals.db');

// Ensure directory exists
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('busy_timeout = 5000');

// Initialize schema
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

// ─── Migration: image sync columns ───────────────────────────
// Older installs created journal_images with only (id, journal_id, data,
// created_at). Image bytes now sync (ARCHITECTURE §8), which needs the same
// bookkeeping journals have. Add the columns if they're missing and mark any
// pre-existing local images as pending so they upload to the server once.
{
  const cols = db.prepare('PRAGMA table_info(journal_images)').all() as { name: string }[];
  const has = (name: string) => cols.some((c) => c.name === name);
  if (!has('updated_at')) db.exec("ALTER TABLE journal_images ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''");
  if (!has('deleted')) db.exec('ALTER TABLE journal_images ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
  if (!has('synced')) db.exec('ALTER TABLE journal_images ADD COLUMN synced INTEGER NOT NULL DEFAULT 0');
  // Backfill updated_at for legacy rows; leaving synced=0 queues them to upload.
  db.exec("UPDATE journal_images SET updated_at = created_at WHERE updated_at = '' OR updated_at IS NULL");
  // Index the sync column here rather than in the schema block above: on an
  // upgrade the legacy table survives CREATE TABLE IF NOT EXISTS, so indexing
  // `synced` before the ALTER runs would throw and take the app down at launch.
  db.exec('CREATE INDEX IF NOT EXISTS idx_images_synced ON journal_images(synced)');
}

// ─── Backups ─────────────────────────────────────────────────
// Taken before any migration that changes the shape of a table that already
// holds entries. VACUUM INTO writes a complete, consistent copy of the
// database through SQLite itself (WAL included), so the copy opens on its own.
// It's synchronous, which a migration at startup needs.
const BACKUP_DIR = path.join(path.dirname(DB_PATH), 'backups');

function backupDatabase(reason: string): string | null {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const target = path.join(BACKUP_DIR, `local_journals-before-${reason}-${stamp}.db`);
    db.prepare('VACUUM INTO ?').run(target);
    console.log(`[database] Backup written to ${target}`);
    return target;
  } catch (err) {
    // A migration that can't be backed up must not run: better to start
    // without the new features than to change the only copy of the journal.
    console.error('[database] Backup failed:', err);
    return null;
  }
}

// ─── Migration: journals, bookmarks and places (protocol v3) ─
// Three columns on every entry, all additive: nothing already stored is
// rewritten. An existing journal is backed up first.
//   notebook_id — which journal it's filed in (NULL = the default Journal)
//   bookmarked  — 0/1, now synced (it used to be a local list in app_config)
//   location    — JSON EntryLocation, or NULL
let journalColumnsReady = true;
{
  const cols = (db.prepare('PRAGMA table_info(journals)').all() as { name: string }[]).map((c) => c.name);
  const missing = ['notebook_id', 'bookmarked', 'location'].filter((c) => !cols.includes(c));
  if (missing.length > 0) {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM journals').get() as { n: number };
    const backedUp = n === 0 || backupDatabase('journals-and-places') !== null;
    if (backedUp) {
      db.transaction(() => {
        if (missing.includes('notebook_id')) db.exec('ALTER TABLE journals ADD COLUMN notebook_id TEXT');
        if (missing.includes('bookmarked')) db.exec('ALTER TABLE journals ADD COLUMN bookmarked INTEGER NOT NULL DEFAULT 0');
        if (missing.includes('location')) db.exec('ALTER TABLE journals ADD COLUMN location TEXT');
      })();
      console.log(`[database] Added ${missing.join(', ')} to journals`);
    } else {
      journalColumnsReady = false;
    }
  }
  if (journalColumnsReady) {
    db.exec('CREATE INDEX IF NOT EXISTS idx_journals_notebook ON journals(notebook_id)');
  }
}

if (!journalColumnsReady) {
  // Without the columns every query below would fail; refuse loudly rather
  // than limp along.
  throw new Error('Journal could not back up its database before upgrading it, so it did not upgrade it.');
}

// The default journal exists on every device under the same id, stamped with
// the epoch so that a rename made anywhere wins over this placeholder. It's
// marked synced: each device creates its own, so there's nothing to send until
// someone changes it.
const EPOCH = '1970-01-01T00:00:00.000Z';
db.prepare(
  `INSERT OR IGNORE INTO notebooks (id, name, color, icon, sort_order, created_at, updated_at, deleted, synced)
   VALUES (?, 'Journal', 'purple', 'butterfly', 0, ?, ?, 0, 1)`
).run(DEFAULT_NOTEBOOK_ID, EPOCH, EPOCH);

// ─── Migration: local bookmarks → the entries themselves ─────
// Version 1.1 kept bookmarks as a JSON list of ids in app_config. Each one is
// copied onto its entry and queued to sync. The entry's clock moves forward by
// a single millisecond — enough for the server to take this copy over an
// identical older one, never enough to beat a real edit made on another device.
{
  const row = db.prepare("SELECT value FROM app_config WHERE key = 'bookmarks'").get() as { value: string } | undefined;
  if (row) {
    let ids: string[] = [];
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (Array.isArray(parsed)) ids = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      /* unreadable list: nothing to carry over */
    }
    const mark = db.prepare(
      'UPDATE journals SET bookmarked = 1, synced = 0, updated_at = ? WHERE id = ? AND bookmarked = 0'
    );
    const read = db.prepare('SELECT updated_at FROM journals WHERE id = ?');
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

console.log(`[database] Local DB initialized at ${DB_PATH}`);

/** One millisecond later than `iso` — see the bookmark migration above. */
function nudge(iso: string): string {
  const t = new Date(iso).getTime();
  return new Date((Number.isFinite(t) ? t : Date.now()) + 1).toISOString();
}

// ─── Journal Row Type ────────────────────────────────────────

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
  location: string | null;
}

/** A stored location, or null if it's missing or not something we wrote. */
function parseLocation(raw: string | null): EntryLocation | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<EntryLocation>;
    if (typeof v.lat !== 'number' || typeof v.lon !== 'number' || !Number.isFinite(v.lat) || !Number.isFinite(v.lon)) {
      return null;
    }
    return {
      name: typeof v.name === 'string' ? v.name : '',
      detail: typeof v.detail === 'string' ? v.detail : '',
      lat: v.lat,
      lon: v.lon,
    };
  } catch {
    return null;
  }
}

/** Only well-formed locations are stored; anything else clears it. */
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

// ─── Journal CRUD ────────────────────────────────────────────

export function getAllJournals(): JournalEntry[] {
  const rows = db.prepare(
    'SELECT * FROM journals WHERE deleted = 0 ORDER BY journal_date DESC'
  ).all() as JournalRow[];
  return rows.map(rowToEntry);
}

export function getJournalById(id: string): JournalEntry | null {
  const row = db.prepare('SELECT * FROM journals WHERE id = ?').get(id) as JournalRow | undefined;
  return row ? rowToEntry(row) : null;
}

export function createJournal(entry: NewEntryInput): JournalEntry {
  const id = uuidv4();
  const now = new Date().toISOString();
  const notebook = normalizeNotebookId(entry.notebook_id);

  db.prepare(
    `INSERT INTO journals (id, title, content, journal_date, created_at, updated_at, synced, notebook_id, location)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(id, entry.title, entry.content, entry.journal_date, now, now, notebook, encodeLocation(entry.location));

  return getJournalById(id)!;
}

/** The default journal is stored as NULL, so entries made by older apps and new ones agree. */
function normalizeNotebookId(id: string | null | undefined): string | null {
  if (!id || id === DEFAULT_NOTEBOOK_ID) return null;
  return id;
}

export function updateJournal(id: string, updates: Partial<JournalEntry>): JournalEntry {
  const existing = db.prepare('SELECT * FROM journals WHERE id = ?').get(id) as JournalRow | undefined;
  if (!existing) throw new Error(`Journal ${id} not found`);

  const now = new Date().toISOString();
  const title = updates.title ?? existing.title;
  const content = updates.content ?? existing.content;
  const journal_date = updates.journal_date ?? existing.journal_date;
  const updated_at = updates.updated_at ?? now;
  // `undefined` leaves a field alone; `null` (notebook, location) clears it.
  const notebook_id = updates.notebook_id !== undefined ? normalizeNotebookId(updates.notebook_id) : existing.notebook_id;
  const bookmarked = updates.bookmarked !== undefined ? (updates.bookmarked ? 1 : 0) : existing.bookmarked;
  const location = updates.location !== undefined ? encodeLocation(updates.location) : existing.location;

  db.prepare(
    `UPDATE journals SET title = ?, content = ?, journal_date = ?, updated_at = ?, synced = 0,
       notebook_id = ?, bookmarked = ?, location = ?
     WHERE id = ?`
  ).run(title, content, journal_date, updated_at, notebook_id, bookmarked, location, id);

  return getJournalById(id)!;
}

/**
 * Move an entry to Recently Deleted. It becomes a tombstone that still holds
 * its words and photos, so it can be recovered for RECENTLY_DELETED_DAYS; the
 * tombstone's updated_at is the moment of deletion, on whichever device it
 * happened.
 */
export function deleteJournal(id: string): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE journals SET deleted = 1, updated_at = ?, synced = 0 WHERE id = ?'
  ).run(now, id);
}

// ─── Recently Deleted ────────────────────────────────────────

export const RECENTLY_DELETED_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Recently Deleted only manages deletions made once it existed. Tombstones
 * from before it are left exactly as they were: the old app called them
 * permanent, and nothing here rewrites them.
 */
const RD_SINCE_KEY = 'recently_deleted_since';
if (!getConfigRaw(RD_SINCE_KEY)) {
  db.prepare('INSERT OR IGNORE INTO app_config (key, value) VALUES (?, ?)').run(RD_SINCE_KEY, new Date().toISOString());
}

function getConfigRaw(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

/** Tombstones that still hold something, deleted within the last 30 days. */
export function getDeletedJournals(): JournalEntry[] {
  const cutoff = new Date(Date.now() - RECENTLY_DELETED_DAYS * DAY_MS).toISOString();
  const rows = db.prepare(
    `SELECT * FROM journals
      WHERE deleted = 1 AND (title != '' OR content != '') AND updated_at >= ?
      ORDER BY updated_at DESC`
  ).all(cutoff) as JournalRow[];
  return rows.map(rowToEntry);
}

/** Back from Recently Deleted, into its journal — or the default one if that journal is gone. */
export function restoreJournal(id: string): JournalEntry | null {
  const row = db.prepare('SELECT * FROM journals WHERE id = ?').get(id) as JournalRow | undefined;
  if (!row || row.deleted !== 1) return row ? rowToEntry(row) : null;
  let notebook = row.notebook_id;
  if (notebook) {
    const nb = db.prepare('SELECT deleted FROM notebooks WHERE id = ?').get(notebook) as { deleted: number } | undefined;
    if (!nb || nb.deleted === 1) notebook = null;
  }
  db.prepare(
    'UPDATE journals SET deleted = 0, notebook_id = ?, updated_at = ?, synced = 0 WHERE id = ?'
  ).run(notebook, new Date().toISOString(), id);
  return getJournalById(id);
}

/**
 * Delete for good. The tombstone stays (it's how the deletion reaches other
 * devices) but everything in it is wiped, and so are its photos and videos —
 * here, on the server, and on every device that syncs.
 */
export function purgeJournal(id: string): void {
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      `UPDATE journals SET deleted = 1, title = '', content = '', location = NULL, bookmarked = 0,
         updated_at = ?, synced = 0
       WHERE id = ?`
    ).run(now, id);
  })();
  const media = db.prepare('SELECT id FROM journal_media WHERE journal_id = ? AND deleted = 0').all(id) as { id: string }[];
  for (const m of media) deleteMedia(m.id);
}

/** Entries deleted more than 30 days ago (since Recently Deleted existed) are purged. */
export function purgeExpiredDeletions(): number {
  const since = getConfigRaw(RD_SINCE_KEY) ?? new Date().toISOString();
  const cutoff = new Date(Date.now() - RECENTLY_DELETED_DAYS * DAY_MS).toISOString();
  const rows = db.prepare(
    `SELECT id FROM journals
      WHERE deleted = 1 AND (title != '' OR content != '') AND updated_at < ? AND updated_at >= ?`
  ).all(cutoff, since) as { id: string }[];
  for (const r of rows) purgeJournal(r.id);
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

function cleanNotebookInput(input: NotebookInput): NotebookInput {
  const short = (v: unknown, max: number, fallback: string) => {
    const t = typeof v === 'string' ? v.trim().slice(0, max) : '';
    return t || fallback;
  };
  return {
    name: short(input?.name, 80, 'Journal'),
    color: short(input?.color, 32, 'purple'),
    icon: short(input?.icon, 32, 'book'),
  };
}

/** Live journals, the default one first, then in the order they were made. */
export function getNotebooks(): Notebook[] {
  const rows = db.prepare(
    'SELECT * FROM notebooks WHERE deleted = 0 ORDER BY (id = ?) DESC, sort_order ASC, created_at ASC'
  ).all(DEFAULT_NOTEBOOK_ID) as NotebookRow[];
  return rows.map(rowToNotebook);
}

export function createNotebook(input: NotebookInput): Notebook {
  const { name, color, icon } = cleanNotebookInput(input);
  const id = uuidv4();
  const now = new Date().toISOString();
  const { next } = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM notebooks').get() as { next: number };
  db.prepare(
    `INSERT INTO notebooks (id, name, color, icon, sort_order, created_at, updated_at, deleted, synced)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`
  ).run(id, name, color, icon, next, now, now);
  return rowToNotebook(db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id) as NotebookRow);
}

export function updateNotebook(id: string, input: NotebookInput): Notebook {
  const existing = db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id) as NotebookRow | undefined;
  if (!existing || existing.deleted === 1) throw new Error(`Journal ${id} not found`);
  const { name, color, icon } = cleanNotebookInput(input);
  db.prepare(
    'UPDATE notebooks SET name = ?, color = ?, icon = ?, updated_at = ?, synced = 0 WHERE id = ?'
  ).run(name, color, icon, new Date().toISOString(), id);
  return rowToNotebook(db.prepare('SELECT * FROM notebooks WHERE id = ?').get(id) as NotebookRow);
}

/**
 * Delete a journal: its entries move to Recently Deleted (recoverable for 30
 * days, into the default journal), and the journal itself becomes a tombstone.
 * The default journal can't be deleted — it's where unfiled entries live.
 */
export function deleteNotebook(id: string): void {
  if (id === DEFAULT_NOTEBOOK_ID) throw new Error('The default journal can’t be deleted');
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(
      'UPDATE journals SET deleted = 1, updated_at = ?, synced = 0 WHERE notebook_id = ? AND deleted = 0'
    ).run(now, id);
    db.prepare('UPDATE notebooks SET deleted = 1, updated_at = ?, synced = 0 WHERE id = ?').run(now, id);
  })();
}

export function getPendingNotebooks(): Notebook[] {
  const rows = db.prepare('SELECT * FROM notebooks WHERE synced = 0').all() as NotebookRow[];
  return rows.map(rowToNotebook);
}

export function markNotebooksSynced(sent: { id: string; updated_at: string }[]): void {
  const stmt = db.prepare('UPDATE notebooks SET synced = 1 WHERE id = ? AND updated_at = ?');
  db.transaction(() => {
    for (const n of sent) stmt.run(n.id, n.updated_at);
  })();
}

/** Last write wins, as for entries. */
export function upsertNotebookFromServer(nb: Notebook): void {
  const existing = db.prepare('SELECT updated_at, synced FROM notebooks WHERE id = ?').get(nb.id) as
    | { updated_at: string; synced: number }
    | undefined;
  if (existing && existing.synced === 0 && new Date(existing.updated_at).getTime() > new Date(nb.updated_at).getTime()) {
    return; // a newer local change is on its way up
  }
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
 * The server has just been upgraded to v3. While it was older it threw away
 * every journal, bookmark and place it was sent, so send them again: journals
 * as they are (the server has none of them), and each entry carrying any of
 * the three nudged one millisecond forward so it beats the server's copy.
 */
export function requeueMetadataForUpgradedServer(): number {
  let count = 0;
  db.transaction(() => {
    db.prepare('UPDATE notebooks SET synced = 0 WHERE id != ? OR updated_at != ?').run(DEFAULT_NOTEBOOK_ID, EPOCH);
    const rows = db.prepare(
      `SELECT id, updated_at FROM journals
        WHERE notebook_id IS NOT NULL OR bookmarked = 1 OR location IS NOT NULL`
    ).all() as { id: string; updated_at: string }[];
    const stmt = db.prepare('UPDATE journals SET updated_at = ?, synced = 0 WHERE id = ?');
    for (const r of rows) stmt.run(nudge(r.updated_at), r.id);
    count = rows.length;
  })();
  return count;
}

// ─── Sync Helpers ────────────────────────────────────────────

export function getPendingSyncEntries(): JournalEntry[] {
  const rows = db.prepare(
    'SELECT * FROM journals WHERE synced = 0'
  ).all() as JournalRow[];
  return rows.map(rowToEntry);
}

export function getPendingSyncCount(): number {
  const result = db.prepare('SELECT COUNT(*) as count FROM journals WHERE synced = 0').get() as { count: number };
  return result.count;
}

export function upsertFromServer(entry: JournalEntry): void {
  const existing = db.prepare('SELECT * FROM journals WHERE id = ?').get(entry.id) as JournalRow | undefined;
  const now = new Date().toISOString();

  // A field the server didn't send (it predates v3) keeps the value here:
  // an old server must never be able to unfile, unbookmark or unplace an entry.
  const notebook_id =
    entry.notebook_id !== undefined ? normalizeNotebookId(entry.notebook_id) : existing?.notebook_id ?? null;
  const bookmarked =
    entry.bookmarked !== undefined ? (entry.bookmarked ? 1 : 0) : existing?.bookmarked ?? 0;
  const location = entry.location !== undefined ? encodeLocation(entry.location) : existing?.location ?? null;

  if (existing) {
    db.prepare(
      `UPDATE journals SET title = ?, content = ?, journal_date = ?,
       created_at = ?, updated_at = ?, deleted = ?, synced = 1, last_synced_at = ?,
       notebook_id = ?, bookmarked = ?, location = ?
       WHERE id = ?`
    ).run(
      entry.title, entry.content, entry.journal_date,
      entry.created_at, entry.updated_at, entry.deleted ? 1 : 0, now,
      notebook_id, bookmarked, location,
      entry.id
    );
  } else {
    db.prepare(
      `INSERT INTO journals (id, title, content, journal_date, created_at, updated_at, deleted, synced, last_synced_at,
         notebook_id, bookmarked, location)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      entry.id, entry.title, entry.content, entry.journal_date,
      entry.created_at, entry.updated_at, entry.deleted ? 1 : 0, now,
      notebook_id, bookmarked, location
    );
  }
}

/**
 * Mark the versions that were sent as synced — and only those. An entry saved
 * again while the request was in flight has a newer updated_at, so it stays
 * pending and goes up with the next sync instead of being silently skipped.
 */
export function markEntriesSynced(sent: { id: string; updated_at: string }[]): void {
  const now = new Date().toISOString();
  const stmt = db.prepare('UPDATE journals SET synced = 1, last_synced_at = ? WHERE id = ? AND updated_at = ?');
  const transaction = db.transaction(() => {
    for (const e of sent) {
      stmt.run(now, e.id, e.updated_at);
    }
  });
  transaction();
}

// ─── Media (images + video) ──────────────────────────────────
// Metadata lives here, the bytes live on disk in the media store. That split is
// what lets an entry hold video: nothing base64-encodes a file into SQLite or
// into a sync payload any more (protocol v2 — ARCHITECTURE §8).

interface MediaRow {
  id: string;
  journal_id: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  sha256: string;
  created_at: string;
  updated_at: string;
  deleted: number;
  /** Has this row's metadata been pushed to the server? */
  synced: number;
  /** Has the server confirmed it holds every byte? */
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

// `available` is read from the filesystem rather than a column: the bytes are
// either fully here or they are not, and the file itself is the only honest
// answer to that.
function rowToJournalMedia(row: MediaRow): JournalMedia {
  return {
    id: row.id,
    journal_id: row.journal_id,
    kind: row.kind,
    mime: row.mime,
    bytes: row.bytes,
    url: `journal-media://${row.id}`,
    available: mediaStore.hasComplete(row.id),
    created_at: row.created_at,
  };
}

/** Register a file that has already been copied into the media store. */
export function addMedia(journalId: string, imported: mediaStore.ImportedMedia): JournalMedia {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO journal_media
       (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0)`
  ).run(imported.id, journalId, imported.kind, imported.mime, imported.bytes, imported.sha256, now, now);
  return rowToJournalMedia(getMediaRow(imported.id)!);
}

/** Where a fully-downloaded attachment's bytes are, or null. */
export function mediaFilePath(id: string): string | null {
  const row = getMediaRow(id);
  if (!row || row.deleted === 1 || !mediaStore.hasComplete(id)) return null;
  return mediaStore.finalPath(id);
}

export function getMediaRow(id: string): MediaRow | null {
  return (db.prepare('SELECT * FROM journal_media WHERE id = ?').get(id) as MediaRow | undefined) ?? null;
}

export function getMedia(journalId: string): JournalMedia[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE journal_id = ? AND deleted = 0 ORDER BY created_at ASC'
  ).all(journalId) as MediaRow[];
  return rows.map(rowToJournalMedia);
}

/** Every live attachment, for the photo collages on the entry cards. Read-only. */
export function getAllMedia(): JournalMedia[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE deleted = 0 ORDER BY created_at ASC'
  ).all() as MediaRow[];
  return rows.map(rowToJournalMedia);
}

/**
 * Soft delete: keep a tombstone so the removal reaches every device, and drop
 * the local bytes straight away — the user asked for the file to be gone.
 */
export function deleteMedia(id: string): void {
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE journal_media SET deleted = 1, bytes = 0, sha256 = \'\', updated_at = ?, synced = 0 WHERE id = ?'
  ).run(now, id);
  mediaStore.removeLocal(id);
}

// ─── Media sync helpers ──────────────────────────────────────

/** Metadata waiting to be pushed. Small records, so no batching is needed. */
export function getPendingSyncMedia(): MediaRecord[] {
  const rows = db.prepare('SELECT * FROM journal_media WHERE synced = 0 ORDER BY updated_at ASC').all() as MediaRow[];
  return rows.map(rowToRecord);
}

/** As markEntriesSynced: a record changed mid-request stays pending. */
export function markMediaSynced(sent: { id: string; updated_at: string }[]): void {
  const stmt = db.prepare('UPDATE journal_media SET synced = 1 WHERE id = ? AND updated_at = ?');
  const transaction = db.transaction(() => {
    for (const m of sent) stmt.run(m.id, m.updated_at);
  });
  transaction();
}

export function upsertMediaFromServer(record: MediaRecord): void {
  const existing = getMediaRow(record.id);

  if (existing) {
    db.prepare(
      `UPDATE journal_media
         SET journal_id = ?, kind = ?, mime = ?, bytes = ?, sha256 = ?,
             created_at = ?, updated_at = ?, deleted = ?, synced = 1,
             uploaded = ?
       WHERE id = ?`
    ).run(
      record.journal_id, record.kind, record.mime, record.bytes, record.sha256,
      record.created_at, record.updated_at, record.deleted ? 1 : 0,
      // The server is telling us about this file, so it has the bytes — unless
      // it's a tombstone, where there are none to have.
      record.deleted ? 0 : 1,
      record.id
    );
  } else {
    db.prepare(
      `INSERT INTO journal_media
         (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    ).run(
      record.id, record.journal_id, record.kind, record.mime, record.bytes, record.sha256,
      record.created_at, record.updated_at, record.deleted ? 1 : 0, record.deleted ? 0 : 1
    );
  }

  // Deleted elsewhere — reclaim the space here too.
  if (record.deleted) mediaStore.removeLocal(record.id);
}

/** Files whose bytes this device holds but the server does not yet. */
export function getMediaNeedingUpload(): MediaRecord[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE deleted = 0 AND uploaded = 0 AND bytes > 0 ORDER BY created_at ASC'
  ).all() as MediaRow[];
  // Only offer files we can actually read in full; a half-downloaded file has
  // nothing to contribute.
  return rows.filter((row) => mediaStore.localBytes(row.id) === row.bytes).map(rowToRecord);
}

/** Files that exist on the server but aren't (fully) on this device yet. */
export function getMediaNeedingDownload(): MediaRecord[] {
  const rows = db.prepare(
    'SELECT * FROM journal_media WHERE deleted = 0 AND bytes > 0 AND uploaded = 1 ORDER BY created_at ASC'
  ).all() as MediaRow[];
  return rows.filter((row) => mediaStore.localBytes(row.id) !== row.bytes).map(rowToRecord);
}

export function markMediaUploaded(id: string): void {
  db.prepare('UPDATE journal_media SET uploaded = 1 WHERE id = ?').run(id);
}

/** Metadata still to push. Counted in the pending badge alongside entries. */
export function getPendingMediaCount(): number {
  const result = db.prepare('SELECT COUNT(*) as count FROM journal_media WHERE synced = 0').get() as { count: number };
  return result.count;
}

/** Files whose bytes still have to move, in either direction. */
export function getPendingTransferCount(): number {
  return getMediaNeedingUpload().length + getMediaNeedingDownload().length;
}

// ─── Migration: v1 base64 images → media store ───────────────
// v1 kept image bytes as base64 text in `journal_images`. Move each one into the
// media store as a file and give it a media row, so old photos and new videos
// are the same kind of thing from here on.
//
// The original rows are left in place: they cost disk, but they are also the
// only copy an older build of the app could read, and destroying them to save
// space is not a trade this migration gets to make on the user's behalf.
function migrateLegacyImagesToMedia(): void {
  const legacy = db.prepare(`
    SELECT i.* FROM journal_images i
    LEFT JOIN journal_media m ON m.id = i.id
    WHERE m.id IS NULL
  `).all() as { id: string; journal_id: string; data: string; created_at: string; updated_at: string; deleted: number }[];

  if (legacy.length === 0) return;

  const insert = db.prepare(
    `INSERT INTO journal_media
       (id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted, synced, uploaded)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`
  );

  let migrated = 0;
  let tombstoned = 0;

  for (const row of legacy) {
    if (row.deleted === 1 || !row.data) {
      insert.run(row.id, row.journal_id, 'image', 'application/octet-stream', 0, '',
        row.created_at, row.updated_at || row.created_at, 1);
      tombstoned++;
      continue;
    }

    const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(row.data);
    if (!match) {
      console.warn(`[media] Legacy image ${row.id} is not a readable data URL — left alone`);
      continue;
    }

    const [, rawMime, isBase64, payload] = match;
    const mime = rawMime || 'application/octet-stream';
    const buf = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
    const sha256 = mediaStore.writeBlobSync(row.id, buf);

    insert.run(row.id, row.journal_id, mediaStore.kindForMime(mime), mime, buf.length, sha256,
      row.created_at, row.updated_at || row.created_at, 0);
    migrated++;
  }

  console.log(
    `[media] Migrated ${migrated} stored image(s) to the media store` +
      (tombstoned > 0 ? `, ${tombstoned} tombstone(s)` : '')
  );
}

migrateLegacyImagesToMedia();

// ─── App Config ──────────────────────────────────────────────

export function getConfig(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setConfig(key: string, value: string): void {
  db.prepare(
    'INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?'
  ).run(key, value, value);
}

export function getAllConfig(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM app_config').all() as { key: string; value: string }[];
  const config: Record<string, string> = {};
  for (const row of rows) {
    config[row.key] = row.value;
  }
  return config;
}

export function closeDatabase(): void {
  db.close();
}
