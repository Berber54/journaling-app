import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import { getMediaNeedingDownload, getMediaNeedingUpload, getMediaRow, markMediaUploaded } from './database.js';
import * as mediaStore from './mediaStore.js';
import type { MediaRecord, MediaStatus, MediaTransferProgress } from '../shared/types.js';

/**
 * Moving photo and video files to and from the server (sync's second phase),
 * 8 MB at a time over /api/media. An interrupted transfer resumes where it
 * stopped, so a dropped connection costs one piece, not a whole large video.
 */

const PIECE_BYTES = 8 * 1024 * 1024;

export interface Transfer {
  /** Make a request to the server's API. */
  request: (endpoint: string, options?: RequestInit) => Promise<Response>;
  onProgress: (progress: MediaTransferProgress) => void;
  onDownloaded: () => void;
}

/** What became of one file. Whatever the reason it hasn't moved, it's tried again next sync. */
type Outcome = 'done' | 'tooLarge' | 'serverFull' | 'diskFull' | 'waiting';

/** How many files came to each outcome. */
export interface TransferResult {
  uploaded: number;
  downloaded: number;
  tooLarge: number;
  serverFull: number;
  diskFull: number;
  waiting: number;
}

/** Upload, then download, every file that's on one side but not the other. */
export async function transferMedia(transfer: Transfer): Promise<TransferResult> {
  const result: TransferResult = { uploaded: 0, downloaded: 0, tooLarge: 0, serverFull: 0, diskFull: 0, waiting: 0 };
  for (const item of getMediaNeedingUpload()) {
    if (isDeleted(item)) continue;
    const outcome = await upload(item, transfer);
    result[outcome === 'done' ? 'uploaded' : outcome]++;
  }
  for (const item of getMediaNeedingDownload()) {
    if (isDeleted(item)) continue;
    const outcome = await download(item, transfer);
    result[outcome === 'done' ? 'downloaded' : outcome]++;
    if (outcome === 'done') transfer.onDownloaded();
  }
  return result;
}

/** Deleted since the transfers began? */
function isDeleted(item: MediaRecord): boolean {
  return getMediaRow(item.id)?.deleted !== 0;
}

/** Has the server refused the file altogether? */
function refusal(response: Response): Outcome | null {
  if (response.status === 413) return 'tooLarge';
  if (response.status === 507) return 'serverFull';
  return null;
}

async function upload(item: MediaRecord, { request, onProgress }: Transfer): Promise<Outcome> {
  // Ask the server how much it has rather than trusting a local note: another
  // device may have finished the job, or the server been restored from a backup.
  const answer = await request(`/media/${item.id}/status`);
  if (!answer.ok) return refusal(answer) ?? 'waiting'; // (or it hasn't been sent the record yet)
  let status = (await answer.json()) as MediaStatus;

  // Even with every byte there, it isn't complete until the server has checked it.
  // If the server was stopped just before that, sending an empty piece makes it check.
  while (!status.complete) {
    const offset = status.uploaded;
    onProgress({ id: item.id, kind: item.kind, direction: 'upload', done: offset, total: item.bytes });
    const piece = await readPiece(item.id, offset, Math.min(PIECE_BYTES, item.bytes - offset));
    if (!piece || (piece.length === 0 && offset < item.bytes)) return 'waiting'; // our file can't be read (just now)

    const response = await request(`/media/${item.id}?offset=${offset}`, {
      method: 'PUT',
      headers: { 'Content-Type': item.mime },
      body: piece,
    });
    const refused = refusal(response);
    if (refused) return refused;
    const body = await response.json().catch(() => null);
    // How much it has now — or, if we were out of step (409), where it really is.
    const next: MediaStatus | undefined = response.ok ? body : response.status === 409 ? body?.status : undefined;
    if (!next || (!next.complete && next.uploaded === offset)) return 'waiting'; // no progress: don't spin
    status = next;
  }
  markMediaUploaded(item.id);
  return 'done';
}

async function download(item: MediaRecord, { request, onProgress }: Transfer): Promise<Outcome> {
  let offset = mediaStore.partialBytes(item.id);
  // A leftover partial file bigger than the record can't be resumed from.
  if (offset > item.bytes) {
    await mediaStore.discardPart(item.id);
    offset = 0;
  }
  if (!(await mediaStore.hasRoomFor(item.bytes - offset))) return 'diskFull';

  while (offset < item.bytes) {
    onProgress({ id: item.id, kind: item.kind, direction: 'download', done: offset, total: item.bytes });
    const end = Math.min(offset + PIECE_BYTES, item.bytes) - 1;
    const response = await request(`/media/${item.id}`, { headers: { Range: `bytes=${offset}-${end}` } });
    // Most often, the device that has it hasn't finished uploading it.
    if (!response.ok || !response.body) return 'waiting';

    try {
      const written = await mediaStore.appendPart(item.id, Readable.fromWeb(response.body as any));
      if (written <= offset) return 'waiting'; // no progress: don't spin
      offset = written;
    } catch (err) { // the connection dropped: the next sync goes on from what did arrive
      console.warn(`[media] ${item.id} stopped arriving: ${(err as Error).message}`);
      return 'waiting';
    }
  }

  if (!(await mediaStore.finishPart(item.id, item.sha256))) {
    console.error(`[media] Downloaded ${item.id} failed its checksum — discarded, will retry`);
    return 'waiting';
  }
  return 'done';
}

/** Read part of a stored file; null if it can't be read. */
async function readPiece(id: string, offset: number, length: number): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const file = await fs.open(mediaStore.finalPath(id));
    try {
      const piece = new Uint8Array(length);
      const { bytesRead } = await file.read(piece, 0, length, offset);
      return piece.subarray(0, bytesRead);
    } finally {
      await file.close();
    }
  } catch (err) {
    console.warn(`[media] Can't read ${id}: ${(err as Error).message}`);
    return null;
  }
}
