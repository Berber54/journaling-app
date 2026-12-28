import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

const db: Database.Database = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL'); // what's stored is on the disk itself, so a power cut can't undo it
db.pragma('busy_timeout = 5000');

// ─── Tables ──────────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );

  -- A row for each time the server was started: the first and the latest time
  -- nextStamp() gave out while it ran (see below).
  CREATE TABLE IF NOT EXISTS sync_runs (
    run INTEGER PRIMARY KEY,
    first TEXT NOT NULL,
    last TEXT NOT NULL
  );
`);

/** The tables that sync, each with the columns of its own. */
const SYNCED_TABLES = {
  // Entries. (An entry is called a journal everywhere on the server.)
  // `bookmarked` is NULL if only an app or server older than version 1.1 has stored
  // it: then its journal (notebook_id), bookmark and place aren't known here.
  journals: `
    title TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    journal_date TEXT NOT NULL,
    notebook_id TEXT,
    bookmarked INTEGER,
    location TEXT`,
  // The journals that entries are filed in, "notebooks" in code.
  notebooks: `
    name TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT 'purple',
    icon TEXT NOT NULL DEFAULT 'book',
    sort_order INTEGER NOT NULL DEFAULT 0`,
  // What photos and videos exist. Their bytes are files under config.mediaPath.
  media: `
    journal_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'image',
    mime TEXT NOT NULL DEFAULT 'application/octet-stream',
    bytes INTEGER NOT NULL DEFAULT 0,
    sha256 TEXT NOT NULL DEFAULT ''`,
  // Version 1's photos, as base64 text. Only version 1 apps still use it.
  journal_images: `
    journal_id TEXT NOT NULL,
    data TEXT NOT NULL DEFAULT ''`,
};

export type SyncedTable = keyof typeof SYNCED_TABLES;

/**
 * Every synced table also has the same bookkeeping columns:
 *
 *   updated_at  when the record was edited, by the clock of the device it was
 *               edited on. If two copies differ, the later one wins.
 *   changed_at  when it last changed *here*, by this server's clock. A device is
 *               sent whatever changed since its last sync. It can't go by
 *               updated_at: an entry written offline on Monday that arrives on
 *               Friday would look too old to send to anyone.
 *   deleted     1 once it's deleted. The row stays, so every device hears of it.
 *
 * An id only has to be unique within an account, so the same journal can be
 * synced to two accounts.
 */
function createTable(table: SyncedTable): void {
  db.exec(`
    CREATE TABLE ${table} (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      ${SYNCED_TABLES[table]},
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      changed_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, id)
    );
    CREATE INDEX idx_${table}_changed ON ${table}(user_id, changed_at);
  `);
}

// ─── The sync clock ──────────────────────────────────────────

const thisRun = db.prepare('SELECT COALESCE(MAX(run), 0) + 1 FROM sync_runs').pluck().get() as number;

/**
 * The time to put on the next change stored here. It's always later than every
 * one before it, even if the computer's clock has gone back (a Raspberry Pi's
 * can, after a power cut), so "everything changed since X" never skips a change.
 */
export function nextStamp(): string {
  const last = db.prepare('SELECT MAX(last) FROM sync_runs').pluck().get() as string | null;
  const stamp = new Date(Math.max(Date.now(), last ? Date.parse(last) + 1 : 0)).toISOString();
  db.prepare(
    `INSERT INTO sync_runs (run, first, last) VALUES (@thisRun, @stamp, @stamp)
     ON CONFLICT (run) DO UPDATE SET last = @stamp`
  ).run({ thisRun, stamp });
  return stamp;
}

/**
 * Did this server give out this time, as far as it remembers? If not, the device
 * has it from another server, or from this one before it was put back from a
 * backup: the time between the backup and the restore belongs to no run.
 */
export function gaveOut(time: string): boolean {
  return db.prepare('SELECT 1 FROM sync_runs WHERE ? BETWEEN first AND last').get(time) !== undefined;
}

// ─── Making the tables, or upgrading an older version's ──────
// Tables made before version 1.2 have no changed_at, and their ids are unique
// across every account. SQLite can't change a table's key, so each old table is
// renamed, its rows are copied into a new one, and then it's dropped. All of it
// is one transaction, after a backup: if anything fails, nothing has changed.

const columnsOf = (table: string) => (db.pragma(`table_info(${table})`) as { name: string }[]).map((c) => c.name);
const countRows = (table: string) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get() as number;

function backUp(): void {
  const dir = path.join(path.dirname(config.dbPath), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `journals-before-v1.2-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  db.prepare('VACUUM INTO ?').run(target); // if this throws, the server doesn't start
  console.log(`[database] Backup written to ${target}`);
}

/**
 * Which upgraded rows are sent to every device once more, so that anything an
 * older server failed to pass on arrives at last. Not a file still being
 * uploaded (told about it again, an older app would think its upload was done),
 * and not version 1's photos, which are large and which no newer app reads.
 */
const SEND_AGAIN: Record<SyncedTable, string> = {
  journals: '1',
  notebooks: '1',
  media: 'deleted = 1 OR file_exists(user_id, id)',
  journal_images: '0',
};
db.function('file_exists', (userId, id) => (fs.existsSync(path.join(config.mediaPath, String(userId), String(id))) ? 1 : 0));

const tables = Object.keys(SYNCED_TABLES) as SyncedTable[];
const outdated = tables.filter((table) => columnsOf(table).length > 0 && !columnsOf(table).includes('changed_at'));
if (outdated.some((table) => countRows(table) > 0)) backUp();

db.pragma('foreign_keys = OFF'); // so that every row is copied exactly as it is
db.transaction(() => {
  for (const table of tables) {
    if (columnsOf(table).length === 0) createTable(table);
    if (!outdated.includes(table)) continue;

    const columns = columnsOf(table).join(', ');
    db.exec(`ALTER TABLE ${table} RENAME TO old_${table}`);
    createTable(table);
    db.exec(`INSERT INTO ${table} (${columns}, changed_at) SELECT ${columns}, updated_at FROM old_${table}`);
    if (countRows(table) !== countRows(`old_${table}`)) throw new Error(`Upgrading ${table} would have lost rows, so it was undone`);
    db.prepare(`UPDATE ${table} SET changed_at = ? WHERE ${SEND_AGAIN[table]}`).run(nextStamp());
    db.exec(`DROP TABLE old_${table}`);
    console.log(`[database] Upgraded ${table} (${countRows(table)} rows)`);
  }
  // The times that devices have so far were given out by the older version.
  if (outdated.length > 0) db.exec("UPDATE sync_runs SET first = ''");
})();
db.pragma('foreign_keys = ON');

console.log(`[database] Connected to SQLite at ${config.dbPath}`);

export default db;
