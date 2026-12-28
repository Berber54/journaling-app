import db, { gaveOut, nextStamp, type SyncedTable } from '../database.js';
import type {
  ConflictRecord,
  EntryLocation,
  ImageRow,
  JournalEntry,
  JournalRow,
  MediaRecord,
  MediaRow,
  NotebookRecord,
  NotebookRow,
  SyncImage,
  SyncRequest,
  SyncResponse,
} from '../types.js';
import { kindForMime, parseDataUrl, removeBlob, writeBlob } from './mediaService.js';

/**
 * The sync protocol. A device sends what changed on it since its last sync and
 * gets back what changed here. Every kind of record is reconciled the same
 * way, "last write wins": whichever copy has the later `updated_at` is kept.
 *
 * Every protocol version is still accepted, so an old app keeps syncing:
 *   v1  photos travel inside the payload, base64-encoded (`images`)
 *   v2  photos and videos are `media` records; their bytes move over /api/media
 *   v3  adds journals (`notebooks`) and each entry's journal, bookmark and place
 */

// ─── Stored rows ↔ what travels ──────────────────────────────

function parseLocation(raw: string | null): EntryLocation | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as EntryLocation;
    return Number.isFinite(v.lat) && Number.isFinite(v.lon)
      ? { name: String(v.name ?? ''), detail: String(v.detail ?? ''), lat: v.lat, lon: v.lon }
      : null;
  } catch {
    return null;
  }
}

function encodeLocation(loc: EntryLocation | null | undefined): string | null {
  return loc ? JSON.stringify({ name: loc.name, detail: loc.detail, lat: loc.lat, lon: loc.lon }) : null;
}

/** A stored entry as it goes out: with its journal, bookmark and place, if they're known (older apps ignore them). */
export function entryFromRow(row: JournalRow): JournalEntry {
  const entry = {
    id: row.id,
    title: row.title,
    content: row.content,
    journal_date: row.journal_date,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted: row.deleted === 1,
  };
  if (row.bookmarked === null) return entry;
  return { ...entry, notebook_id: row.notebook_id, bookmarked: row.bookmarked === 1, location: parseLocation(row.location) };
}

function notebookFromRow(row: NotebookRow): NotebookRecord {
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

function imageFromRow(row: ImageRow): SyncImage {
  return {
    id: row.id,
    journal_id: row.journal_id,
    data: row.data,
    created_at: row.created_at,
    updated_at: row.updated_at,
    deleted: row.deleted === 1,
  };
}

function mediaFromRow(row: MediaRow): MediaRecord {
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

// ─── Reconciling ─────────────────────────────────────────────

/** Which copy is newer under last-write-wins (null when they're the same age). */
function newerSide(clientUpdatedAt: string, serverUpdatedAt: string): 'client' | 'server' | null {
  const client = new Date(clientUpdatedAt).getTime();
  const server = new Date(serverUpdatedAt).getTime();
  return client > server ? 'client' : server > client ? 'server' : null;
}

/**
 * Reconcile one kind of record. Each one the device sent is stored if it's newer
 * than ours. Returns the rows the device needs: our copies of the others, and
 * everything else that changed here since its last sync (all of it, on its first).
 */
function merge<Sent extends { id: string; updated_at: string }, Row extends { id: string; updated_at: string }>(
  table: SyncedTable,
  userId: string,
  sent: Sent[],
  since: string | null,
  store: (record: Sent, ours: Row | undefined) => void
): Row[] {
  const find = db.prepare(`SELECT * FROM ${table} WHERE user_id = ? AND id = ?`);
  const answer: Row[] = [];
  for (const record of sent) {
    const ours = find.get(userId, record.id) as Row | undefined;
    if (!ours || newerSide(record.updated_at, ours.updated_at) === 'client') store(record, ours);
    else answer.push(ours); // even if both are the same age: they may differ, and shouldn't afterwards
  }

  const sentIds = new Set(sent.map((record) => record.id));
  const changed = db.prepare(`SELECT * FROM ${table} WHERE user_id = ? AND changed_at > ?`).all(userId, since ?? '') as Row[];
  return [...answer, ...changed.filter((row) => !sentIds.has(row.id))];
}

/** The entries that exist on both sides in different versions, and which one wins. */
function findConflicts(userId: string, entries: JournalEntry[]): ConflictRecord[] {
  const find = db.prepare('SELECT updated_at FROM journals WHERE user_id = ? AND id = ?').pluck();
  return entries.flatMap((entry) => {
    const ours = find.get(userId, entry.id) as string | undefined;
    const newer = ours === undefined ? null : newerSide(entry.updated_at, ours);
    if (!newer) return [];
    return [{
      entryId: entry.id,
      clientUpdatedAt: entry.updated_at,
      serverUpdatedAt: ours!,
      resolution: newer === 'client' ? 'client_wins' : 'server_wins',
    }];
  });
}

/**
 * A v1 app still puts photo bytes in the sync payload. Rather than let those
 * photos exist only in the old table, write them into the blob store too, so
 * newer devices see them like any other media.
 */
async function adoptLegacyImages(userId: string, images: SyncImage[]): Promise<MediaRecord[]> {
  const adopted: MediaRecord[] = [];
  for (const image of images) {
    const existing = db.prepare('SELECT id FROM media WHERE id = ? AND user_id = ?').get(image.id, userId);
    if (existing && !image.deleted) continue;

    const base = { id: image.id, journal_id: image.journal_id, created_at: image.created_at, updated_at: image.updated_at };
    if (image.deleted || !image.data) {
      adopted.push({ ...base, kind: 'image', mime: 'application/octet-stream', bytes: 0, sha256: '', deleted: true });
      continue;
    }
    const parsed = parseDataUrl(image.data);
    if (!parsed) continue;
    const sha256 = await writeBlob(userId, image.id, parsed.buf);
    adopted.push({ ...base, kind: kindForMime(parsed.mime), mime: parsed.mime, bytes: parsed.buf.length, sha256, deleted: false });
  }
  return adopted;
}

// ─── One sync ────────────────────────────────────────────────

export async function processSync(userId: string, request: SyncRequest): Promise<SyncResponse> {
  // A device that sends a `media` field speaks v2 or later, even an empty one.
  // A v1 app only ever sends `images`, and is answered in kind.
  const clientSpeaksV2 = request.media !== undefined;

  // Files can't be part of the database transaction. So v1 photos are written
  // to the blob store first, and stale files are deleted once it has committed.
  const legacyMedia = await adoptLegacyImages(userId, request.images ?? []);
  const clientMedia = [...legacyMedia, ...(request.media ?? [])];
  const staleBlobs = new Set<string>();

  const response = db.transaction((): SyncResponse => {
    // When the device last synced, by this server's clock. If that time isn't one
    // of ours, the device is sent everything again, and `complete` in the answer
    // tells it to send back whatever is missing here.
    const lastSync = request.lastSyncTimestamp && new Date(request.lastSyncTimestamp).toISOString();
    const since = lastSync && gaveOut(lastSync) ? lastSync : null;
    // Everything stored below gets this time, and so does the answer. So the
    // device's next sync starts right after its own changes.
    const stamp = nextStamp();

    const conflicts = findConflicts(userId, request.entries);

    // INSERT OR REPLACE: a new row, or in place of our older copy.
    const putEntry = db.prepare(
      `INSERT OR REPLACE INTO journals
         (user_id, id, title, content, journal_date, created_at, updated_at, changed_at, deleted, notebook_id, bookmarked, location)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const entries = merge<JournalEntry, JournalRow>('journals', userId, request.entries, since, (e, ours) =>
      putEntry.run(
        userId, e.id, e.title, e.content, e.journal_date, e.created_at, e.updated_at, stamp, e.deleted ? 1 : 0,
        // A v3 field the device left out (an older app) keeps the server's value:
        // editing an entry on an old device mustn't unfile it, unbookmark it or
        // take it off the map.
        e.notebook_id !== undefined ? e.notebook_id : ours?.notebook_id ?? null,
        e.bookmarked !== undefined ? (e.bookmarked ? 1 : 0) : ours?.bookmarked ?? null,
        e.location !== undefined ? encodeLocation(e.location) : ours?.location ?? null
      )
    );

    const putNotebook = db.prepare(
      `INSERT OR REPLACE INTO notebooks (user_id, id, name, color, icon, sort_order, created_at, updated_at, changed_at, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const notebooks = merge<NotebookRecord, NotebookRow>('notebooks', userId, request.notebooks ?? [], since, (n) =>
      putNotebook.run(userId, n.id, n.name, n.color, n.icon, n.sort_order, n.created_at, n.updated_at, stamp, n.deleted ? 1 : 0)
    );

    // Only a photo or video's details travel here; its bytes move over /api/media.
    const putMedia = db.prepare(
      `INSERT OR REPLACE INTO media (user_id, id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, changed_at, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const eraseV1Photo = db.prepare("UPDATE journal_images SET data = '', deleted = 1, updated_at = ?, changed_at = ? WHERE user_id = ? AND id = ?");
    const media = merge<MediaRecord, MediaRow>('media', userId, clientMedia, since, (m, ours) => {
      putMedia.run(userId, m.id, m.journal_id, m.kind, m.mime, m.bytes, m.sha256, m.created_at, m.updated_at, stamp, m.deleted ? 1 : 0);
      if (m.deleted) eraseV1Photo.run(m.updated_at, stamp, userId, m.id); // deleted here means gone everywhere
      // The file was deleted, or the record now describes different bytes:
      // either way the stored file is wrong. It goes, and the device uploads
      // again against the new checksum.
      if (ours && (m.deleted || m.sha256 !== ours.sha256)) staleBlobs.add(m.id);
    });

    // Only for a v1 app: to a newer one, the base64 bytes would duplicate media it
    // already has records for.
    const putImage = db.prepare(
      `INSERT OR REPLACE INTO journal_images (user_id, id, journal_id, data, created_at, updated_at, changed_at, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const images = clientSpeaksV2 ? [] : merge<SyncImage, ImageRow>('journal_images', userId, request.images ?? [], since, (i) =>
      putImage.run(userId, i.id, i.journal_id, i.data, i.created_at, i.updated_at, stamp, i.deleted ? 1 : 0)
    );

    return {
      entries: entries.map(entryFromRow),
      images: images.map(imageFromRow),
      media: media.map(mediaFromRow),
      // Sent even when empty: that's how a device knows the server speaks v3.
      notebooks: notebooks.map(notebookFromRow),
      serverTimestamp: stamp,
      complete: since === null,
      conflicts,
    };
  })();

  for (const id of staleBlobs) await removeBlob(userId, id);
  return response;
}
