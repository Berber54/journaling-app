import db from '../database.js';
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
import { kindForMime, removeBlob, writeBlob } from './mediaService.js';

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

/** A stored entry as it goes out, always with its v3 fields (older apps ignore them). */
export function entryFromRow(row: JournalRow): JournalEntry {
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

// ─── Helpers ─────────────────────────────────────────────────

/** Which copy is newer under last-write-wins (null when they're the same age). */
function newerSide(clientUpdatedAt: string, serverUpdatedAt: string): 'client' | 'server' | null {
  const client = new Date(clientUpdatedAt).getTime();
  const server = new Date(serverUpdatedAt).getTime();
  return client > server ? 'client' : server > client ? 'server' : null;
}

/** A table's rows changed since the device last synced (every row on its first sync). */
function changedSince<Row>(table: 'journals' | 'journal_images' | 'media' | 'notebooks', userId: string, since: string | null): Row[] {
  return (
    since
      ? db.prepare(`SELECT * FROM ${table} WHERE user_id = ? AND updated_at > ?`).all(userId, since)
      : db.prepare(`SELECT * FROM ${table} WHERE user_id = ?`).all(userId)
  ) as Row[];
}

/** `data:image/png;base64,AAAA…` → mime + bytes. */
function parseDataUrl(data: string): { mime: string; buf: Buffer } | null {
  const match = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(data);
  if (!match) return null;
  const [, rawMime, isBase64, payload] = match;
  try {
    const buf = isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8');
    return buf.length > 0 ? { mime: rawMime || 'application/octet-stream', buf } : null;
  } catch {
    return null;
  }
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
    if (existing) continue;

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

// ─── Merging, one kind of record at a time ───────────────────
// Each takes the device's records, stores the ones newer than ours, and
// returns ours that the device doesn't have yet: newer copies of what it sent,
// and anything else changed since its last sync.

function mergeEntries(userId: string, request: SyncRequest): { entries: JournalEntry[]; conflicts: ConflictRecord[] } {
  const entries: JournalEntry[] = [];
  const conflicts: ConflictRecord[] = [];
  const seen = new Set<string>();

  for (const entry of request.entries) {
    seen.add(entry.id);
    const row = db.prepare('SELECT * FROM journals WHERE id = ? AND user_id = ?').get(entry.id, userId) as JournalRow | undefined;

    if (!row) {
      db.prepare(
        `INSERT INTO journals (id, user_id, title, content, journal_date, created_at, updated_at, deleted,
           notebook_id, bookmarked, location)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        entry.id,
        userId,
        entry.title,
        entry.content,
        entry.journal_date,
        entry.created_at,
        entry.updated_at,
        entry.deleted ? 1 : 0,
        entry.notebook_id ?? null,
        entry.bookmarked ? 1 : 0,
        encodeLocation(entry.location)
      );
      continue;
    }

    const newer = newerSide(entry.updated_at, row.updated_at);
    if (newer === 'client') {
      // A v3 field the device left out (an older app) keeps the server's value:
      // editing an entry on an old device mustn't unfile it, unbookmark it or
      // take it off the map.
      const notebookId = entry.notebook_id !== undefined ? entry.notebook_id : row.notebook_id;
      const bookmarked = entry.bookmarked !== undefined ? (entry.bookmarked ? 1 : 0) : row.bookmarked;
      const location = entry.location !== undefined ? encodeLocation(entry.location) : row.location;
      db.prepare(
        `UPDATE journals
         SET title = ?, content = ?, journal_date = ?,
             created_at = ?, updated_at = ?, deleted = ?,
             notebook_id = ?, bookmarked = ?, location = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        entry.title,
        entry.content,
        entry.journal_date,
        entry.created_at,
        entry.updated_at,
        entry.deleted ? 1 : 0,
        notebookId,
        bookmarked,
        location,
        entry.id,
        userId
      );
    } else if (newer === 'server') {
      entries.push(entryFromRow(row));
    }
    if (newer) {
      conflicts.push({
        entryId: entry.id,
        clientUpdatedAt: entry.updated_at,
        serverUpdatedAt: row.updated_at,
        resolution: newer === 'client' ? 'client_wins' : 'server_wins',
      });
    }
  }

  for (const row of changedSince<JournalRow>('journals', userId, request.lastSyncTimestamp)) {
    if (!seen.has(row.id)) entries.push(entryFromRow(row));
  }
  return { entries, conflicts };
}

/**
 * v1 photos. Only a v1 app gets the rest of the table back: sending base64
 * bytes to a newer app would duplicate media it already has records for.
 */
function mergeImages(userId: string, request: SyncRequest, sendChanges: boolean): SyncImage[] {
  const images: SyncImage[] = [];
  const seen = new Set<string>();

  for (const image of request.images ?? []) {
    seen.add(image.id);
    const row = db.prepare('SELECT * FROM journal_images WHERE id = ? AND user_id = ?').get(image.id, userId) as ImageRow | undefined;

    if (!row) {
      db.prepare(
        `INSERT INTO journal_images (id, user_id, journal_id, data, created_at, updated_at, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(image.id, userId, image.journal_id, image.data, image.created_at, image.updated_at, image.deleted ? 1 : 0);
      continue;
    }
    const newer = newerSide(image.updated_at, row.updated_at);
    if (newer === 'client') {
      db.prepare(
        `UPDATE journal_images
         SET journal_id = ?, data = ?, created_at = ?, updated_at = ?, deleted = ?
         WHERE id = ? AND user_id = ?`
      ).run(image.journal_id, image.data, image.created_at, image.updated_at, image.deleted ? 1 : 0, image.id, userId);
    } else if (newer === 'server') {
      images.push(imageFromRow(row));
    }
  }

  if (sendChanges) {
    for (const row of changedSince<ImageRow>('journal_images', userId, request.lastSyncTimestamp)) {
      if (!seen.has(row.id)) images.push(imageFromRow(row));
    }
  }
  return images;
}

/**
 * Photo and video records (v2). Only the details travel here; the bytes move
 * over /api/media. Also returns the ids whose stored file no longer matches.
 */
function mergeMedia(userId: string, clientMedia: MediaRecord[], since: string | null): { media: MediaRecord[]; staleBlobs: Set<string> } {
  const media: MediaRecord[] = [];
  const staleBlobs = new Set<string>();
  const seen = new Set<string>();

  for (const item of clientMedia) {
    seen.add(item.id);
    const row = db.prepare('SELECT * FROM media WHERE id = ? AND user_id = ?').get(item.id, userId) as MediaRow | undefined;

    if (!row) {
      db.prepare(
        `INSERT INTO media (id, user_id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(item.id, userId, item.journal_id, item.kind, item.mime, item.bytes, item.sha256, item.created_at, item.updated_at, item.deleted ? 1 : 0);
      continue;
    }
    const newer = newerSide(item.updated_at, row.updated_at);
    if (newer === 'client') {
      db.prepare(
        `UPDATE media
         SET journal_id = ?, kind = ?, mime = ?, bytes = ?, sha256 = ?,
             created_at = ?, updated_at = ?, deleted = ?
         WHERE id = ? AND user_id = ?`
      ).run(item.journal_id, item.kind, item.mime, item.bytes, item.sha256, item.created_at, item.updated_at, item.deleted ? 1 : 0, item.id, userId);
      // The file was deleted, or the record now describes different bytes:
      // either way the stored file is wrong. It goes, and the device uploads
      // again against the new checksum.
      if (item.deleted || item.sha256 !== row.sha256) staleBlobs.add(item.id);
    } else if (newer === 'server') {
      media.push(mediaFromRow(row));
    }
  }

  for (const row of changedSince<MediaRow>('media', userId, since)) {
    if (!seen.has(row.id)) media.push(mediaFromRow(row));
  }
  return { media, staleBlobs };
}

/**
 * Journals (v3). Sent to every device, even one that sent none: the field
 * being there is how a device knows the server speaks v3.
 */
function mergeNotebooks(userId: string, request: SyncRequest): NotebookRecord[] {
  const notebooks: NotebookRecord[] = [];
  const seen = new Set<string>();

  for (const nb of request.notebooks ?? []) {
    seen.add(nb.id);
    const row = db.prepare('SELECT * FROM notebooks WHERE id = ? AND user_id = ?').get(nb.id, userId) as NotebookRow | undefined;

    if (!row) {
      db.prepare(
        `INSERT INTO notebooks (id, user_id, name, color, icon, sort_order, created_at, updated_at, deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(nb.id, userId, nb.name, nb.color, nb.icon, nb.sort_order, nb.created_at, nb.updated_at, nb.deleted ? 1 : 0);
      continue;
    }
    const newer = newerSide(nb.updated_at, row.updated_at);
    if (newer === 'client') {
      db.prepare(
        `UPDATE notebooks SET name = ?, color = ?, icon = ?, sort_order = ?, created_at = ?, updated_at = ?, deleted = ?
         WHERE id = ? AND user_id = ?`
      ).run(nb.name, nb.color, nb.icon, nb.sort_order, nb.created_at, nb.updated_at, nb.deleted ? 1 : 0, nb.id, userId);
    } else if (newer === 'server') {
      notebooks.push(notebookFromRow(row));
    }
  }

  for (const row of changedSince<NotebookRow>('notebooks', userId, request.lastSyncTimestamp)) {
    if (!seen.has(row.id)) notebooks.push(notebookFromRow(row));
  }
  return notebooks;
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

  const merged = db.transaction(() => {
    const { entries, conflicts } = mergeEntries(userId, request);
    const images = mergeImages(userId, request, !clientSpeaksV2);
    const { media, staleBlobs } = mergeMedia(userId, clientMedia, request.lastSyncTimestamp);
    const notebooks = mergeNotebooks(userId, request);
    return { entries, conflicts, images, media, staleBlobs, notebooks };
  })();

  for (const id of merged.staleBlobs) {
    await removeBlob(userId, id);
  }

  return {
    entries: merged.entries,
    // A v1 app keeps its own copies of its photos. Its uploads are still taken
    // (and adopted into media above); it just won't see media added elsewhere.
    images: merged.images,
    media: merged.media,
    notebooks: merged.notebooks,
    serverTimestamp: new Date().toISOString(),
    conflicts: merged.conflicts,
  };
}
