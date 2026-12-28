import db, { nextStamp } from '../database.js';
import type { ImageRow } from '../types.js';
import { kindForMime, parseDataUrl, writeBlob } from './mediaService.js';

/**
 * One-time lift of v1 image rows (base64 text in SQLite) into v2 media rows
 * (metadata here, bytes on disk).
 *
 * The original `journal_images` rows are deliberately left untouched, until
 * their photo is deleted. Clearing them would halve the database, but a v1
 * client that pulled a row with empty bytes would overwrite the copy it still
 * holds locally — destroying photos on an old device to save space here. Once no
 * device runs version 1 any more, the space can be won back by hand:
 * UPDATE journal_images SET data = ''; VACUUM;
 */

export async function migrateLegacyImages(): Promise<void> {
  const pending = db.prepare(`
    SELECT i.* FROM journal_images i
    LEFT JOIN media m ON m.user_id = i.user_id AND m.id = i.id
    WHERE m.id IS NULL
  `).all() as ImageRow[];

  if (pending.length === 0) return;

  const insert = db.prepare(
    `INSERT INTO media (id, user_id, journal_id, kind, mime, bytes, sha256, created_at, updated_at, changed_at, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  let migrated = 0;
  let tombstoned = 0;
  let skipped = 0;

  for (const row of pending) {
    if (row.deleted === 1 || !row.data) {
      insert.run(row.id, row.user_id, row.journal_id, 'image', 'application/octet-stream',
        0, '', row.created_at, row.updated_at, nextStamp(), 1);
      tombstoned++;
      continue;
    }

    const parsed = parseDataUrl(row.data);
    if (!parsed) {
      console.warn(`[media] Skipping image ${row.id}: not a readable data URL`);
      skipped++;
      continue;
    }

    const sha256 = await writeBlob(row.user_id, row.id, parsed.buf);
    insert.run(row.id, row.user_id, row.journal_id, kindForMime(parsed.mime), parsed.mime,
      parsed.buf.length, sha256, row.created_at, row.updated_at, nextStamp(), 0);
    migrated++;
  }

  console.log(
    `[media] Migrated ${migrated} image(s) to on-disk blobs` +
      (tombstoned > 0 ? `, ${tombstoned} tombstone(s)` : '') +
      (skipped > 0 ? `, ${skipped} unreadable and left alone` : '')
  );
}
