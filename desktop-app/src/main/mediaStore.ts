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
 */

const MEDIA_DIR = path.join(app.getPath('userData'), 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

export function finalPath(id: string): string {
  return path.join(MEDIA_DIR, id);
}

function partPath(id: string): string {
  return path.join(MEDIA_DIR, `${id}.part`);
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
    await pipeline(fs.createReadStream(sourcePath), hasher, fs.createWriteStream(part));
  } catch (err) {
    await fsp.rm(part, { force: true });
    throw err;
  }
  const bytes = sizeOf(part);
  await fsp.rename(part, finalPath(id));
  return { id, mime, kind: kindForMime(mime), bytes, sha256: hash.digest('hex') };
}

/** Store bytes already in memory (version 1's photos, see database.ts). Returns the SHA-256. */
export function writeBlobSync(id: string, data: Buffer): string {
  const part = partPath(id);
  fs.writeFileSync(part, data);
  fs.renameSync(part, finalPath(id));
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Add a downloaded piece to the partial file; returns its new size. */
export async function appendPart(id: string, body: Readable): Promise<number> {
  const part = partPath(id);
  await pipeline(body, fs.createWriteStream(part, { flags: 'a' }));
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
  fs.rmSync(finalPath(id), { force: true });
  fs.rmSync(partPath(id), { force: true });
}

/** Read part of a finished file — how a video is streamed. */
export function openRead(id: string, start?: number, end?: number): fs.ReadStream {
  return fs.createReadStream(finalPath(id), { start, end });
}
