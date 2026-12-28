import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { app } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import type { MediaKind } from '../shared/types.js';

/**
 * Where photo and video files are kept: <data folder>/media/<id>, plus
 * <id>.part for one still downloading. A file gets its final name only once
 * it's complete and its SHA-256 checks out, so a file at a final path is whole.
 * (`flush` puts the bytes on the disk itself, so that's true after a power cut, too.)
 */

const MEDIA_DIR = path.join(app.getPath('userData'), 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

export function finalPath(id: string): string {
  return path.join(MEDIA_DIR, id);
}

function partPath(id: string): string {
  return path.join(MEDIA_DIR, `${id}.part`);
}

/** Downloads leave this much of the disk free: a full one would stop words from being saved, too. */
const KEEP_FREE_BYTES = 500 * 1024 * 1024;

/** Is there room for this much more? (If that can't be found out, it's worth a try.) */
export async function hasRoomFor(bytes: number): Promise<boolean> {
  const disk = await fsp.statfs(MEDIA_DIR).catch(() => null);
  return !disk || disk.bavail * disk.bsize - bytes >= KEEP_FREE_BYTES;
}

function sizeOf(file: string): number {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

/** Size of the finished file, or 0 if it isn't here (yet). */
export function localBytes(id: string): number {
  return sizeOf(finalPath(id));
}

/** How much of a download has arrived — where it resumes. */
export function partialBytes(id: string): number {
  return sizeOf(partPath(id));
}

export function hasComplete(id: string): boolean {
  return localBytes(id) > 0;
}

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.heic': 'image/heic', '.heif': 'image/heif',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.ogv': 'video/ogg',
  '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
};

export function kindForMime(mime: string): MediaKind {
  return mime.toLowerCase().startsWith('video/') ? 'video' : 'image';
}

export interface ImportedMedia {
  id: string;
  mime: string;
  kind: MediaKind;
  bytes: number;
  sha256: string;
}

/** Copy a file the user picked into the store, hashing it on the way (a large video is never all in memory). */
export async function importFile(sourcePath: string): Promise<ImportedMedia> {
  const id = uuidv4();
  const mime = MIME_BY_EXT[path.extname(sourcePath).toLowerCase()] ?? 'application/octet-stream';
  const hash = crypto.createHash('sha256');
  const hasher = new Transform({
    transform(chunk, _encoding, callback) {
      hash.update(chunk);
      callback(null, chunk);
    },
  });
  const part = partPath(id);
  try {
    await pipeline(fs.createReadStream(sourcePath), hasher, fs.createWriteStream(part, { flush: true }));
  } catch (err) {
    await fsp.rm(part, { force: true });
    throw err;
  }
  const bytes = sizeOf(part);
  if (bytes === 0) {
    await fsp.rm(part, { force: true });
    throw new Error('The file is empty');
  }
  await fsp.rename(part, finalPath(id));
  return { id, mime, kind: kindForMime(mime), bytes, sha256: hash.digest('hex') };
}

/** Store bytes already in memory (version 1's photos, see database.ts). Returns the SHA-256. */
export function writeBlobSync(id: string, data: Buffer): string {
  const part = partPath(id);
  fs.writeFileSync(part, data, { flush: true });
  fs.renameSync(part, finalPath(id));
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Add a downloaded piece to the partial file; returns its new size. */
export async function appendPart(id: string, body: Readable): Promise<number> {
  const part = partPath(id);
  await pipeline(body, fs.createWriteStream(part, { flags: 'a', flush: true }));
  return sizeOf(part);
}

/** Check a finished download and move it into place. If the checksum is wrong, it's thrown away. */
export async function finishPart(id: string, expectedSha256: string): Promise<boolean> {
  const part = partPath(id);
  if (expectedSha256) {
    const hash = crypto.createHash('sha256');
    await pipeline(fs.createReadStream(part), hash);
    if (hash.digest('hex') !== expectedSha256) {
      await fsp.rm(part, { force: true });
      return false;
    }
  }
  await fsp.rename(part, finalPath(id));
  return true;
}

export async function discardPart(id: string): Promise<void> {
  await fsp.rm(partPath(id), { force: true });
}

export function removeLocal(id: string): void {
  remove(finalPath(id));
  remove(partPath(id));
}

/** Delete a file, if it's there. If another program has it open, tidyUp() tries again at the next start. */
function remove(file: string): void {
  try {
    fs.rmSync(file, { force: true });
  } catch (err) {
    console.warn(`[media] Could not delete ${file} yet: ${(err as Error).message}`);
  }
}

/**
 * Remove the files of deleted photos and videos, and unfinished copies that
 * belong to no record. `deleted` says of every recorded id whether it's deleted.
 */
export function tidyUp(deleted: Map<string, boolean>): void {
  for (const name of fs.readdirSync(MEDIA_DIR)) {
    const id = name.replace(/\.part$/, '');
    const unfinished = name !== id;
    if (deleted.get(id) || (unfinished && !deleted.has(id))) remove(path.join(MEDIA_DIR, name));
  }
}

/** Read part of a finished file — how a video is streamed. */
export function openRead(id: string, start?: number, end?: number): fs.ReadStream {
  return fs.createReadStream(finalPath(id), { start, end });
}
