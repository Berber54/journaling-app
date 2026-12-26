import fs from 'node:fs';
import { Readable } from 'node:stream';
import { getMediaNeedingDownload, getMediaNeedingUpload, markMediaUploaded } from './database.js';
import * as mediaStore from './mediaStore.js';
import type { MediaRecord, MediaStatus, MediaTransferProgress } from '../shared/types.js';

/**
 * Moving photo and video files to and from the server (sync's second phase),
 * 8 MB at a time over /api/media. An interrupted transfer resumes where it
 * stopped, so a dropped connection costs one piece, not a whole large video.
 */

const CHUNK_BYTES = 8 * 1024 * 1024;

export type ApiFetch = (endpoint: string, options?: RequestInit) => Promise<Response>;
export type ProgressCallback = (progress: MediaTransferProgress | null) => void;

/** done; rejected — the server will never take it; deferred — try again next sync. */
type Outcome = 'done' | 'rejected' | 'deferred';

export interface TransferResult {
  uploaded: number;
  downloaded: number;
  /** Files the server refuses (too large): reported, not retried forever. */
  rejected: string[];
  deferred: number;
}

/** Upload, then download, every file that's on one side but not the other. */
export async function transferMedia(apiFetch: ApiFetch, onProgress: ProgressCallback): Promise<TransferResult> {
  const result: TransferResult = { uploaded: 0, downloaded: 0, rejected: [], deferred: 0 };
  const count = (outcome: Outcome, item: MediaRecord, doneKey: 'uploaded' | 'downloaded') => {
    if (outcome === 'done') result[doneKey]++;
    else if (outcome === 'rejected') result.rejected.push(item.id);
    else result.deferred++;
  };
  try {
    for (const item of getMediaNeedingUpload()) count(await uploadOne(apiFetch, item, onProgress), item, 'uploaded');
    for (const item of getMediaNeedingDownload()) count(await downloadOne(apiFetch, item, onProgress), item, 'downloaded');
  } finally {
    onProgress(null);
  }
  return result;
}

async function uploadOne(apiFetch: ApiFetch, item: MediaRecord, onProgress: ProgressCallback): Promise<Outcome> {
  // Ask the server how much it has rather than trusting a local note: another
  // device may have finished the job, or the server been restored from a backup.
  const statusResponse = await apiFetch(`/media/${item.id}/status`);
  // A 404 means the record itself hasn't arrived yet; it will next sync.
  if (!statusResponse.ok) return 'deferred';
  let status = (await statusResponse.json()) as MediaStatus;
  if (status.complete) {
    markMediaUploaded(item.id);
    return 'done';
  }

  let offset = status.uploaded;
  while (offset < item.bytes) {
    onProgress({ id: item.id, kind: item.kind, direction: 'upload', done: offset, total: item.bytes });
    const chunk = readChunk(item.id, offset, Math.min(CHUNK_BYTES, item.bytes - offset));
    if (chunk.length === 0) return 'deferred'; // the file here got shorter

    const response = await apiFetch(`/media/${item.id}?offset=${offset}`, {
      method: 'PUT',
      headers: { 'Content-Type': item.mime },
      body: chunk,
    });
    if (response.status === 413) {
      const body = await response.json().catch(() => ({}) as any);
      console.error(`[media] Server refuses ${item.kind} ${item.id} (${item.bytes} bytes): ${body.message ?? 'too large'}`);
      return 'rejected';
    }
    if (response.status === 409 || response.status === 422) {
      // Wrong offset, or the piece didn't verify: the answer says where the server really is.
      const body = await response.json().catch(() => ({}) as any);
      const corrected = body?.status as MediaStatus | undefined;
      if (!corrected || corrected.uploaded === offset) return 'deferred';
      offset = corrected.uploaded;
      continue;
    }
    if (!response.ok) return 'deferred';

    status = (await response.json()) as MediaStatus;
    offset = status.uploaded;
    if (status.complete) {
      markMediaUploaded(item.id);
      return 'done';
    }
  }
  return offset >= item.bytes ? 'done' : 'deferred';
}

async function downloadOne(apiFetch: ApiFetch, item: MediaRecord, onProgress: ProgressCallback): Promise<Outcome> {
  let offset = mediaStore.partialBytes(item.id);
  // A leftover partial file bigger than the record can't be resumed from.
  if (offset > item.bytes) {
    await mediaStore.discardPart(item.id);
    offset = 0;
  }

  while (offset < item.bytes) {
    onProgress({ id: item.id, kind: item.kind, direction: 'download', done: offset, total: item.bytes });
    const end = Math.min(offset + CHUNK_BYTES, item.bytes) - 1;
    const response = await apiFetch(`/media/${item.id}`, { headers: { Range: `bytes=${offset}-${end}` } });
    if (response.status === 409) return 'deferred'; // the device that has it hasn't finished uploading
    if (response.status === 404 || response.status === 410) return 'rejected';
    if (!response.ok || !response.body) return 'deferred';

    const written = await mediaStore.appendPart(item.id, Readable.fromWeb(response.body as any));
    if (written <= offset) return 'deferred'; // no progress: don't spin
    offset = written;
  }

  if (!(await mediaStore.finishPart(item.id, item.sha256))) {
    console.error(`[media] Downloaded ${item.id} failed its checksum — discarded, will retry`);
    return 'deferred';
  }
  return 'done';
}

/**
 * Read part of a stored file. Copied into a fresh Uint8Array because fetch
 * won't send a Buffer that may sit on shared memory.
 */
function readChunk(id: string, offset: number, length: number): Uint8Array<ArrayBuffer> {
  const fd = fs.openSync(mediaStore.finalPath(id), 'r');
  try {
    const buf = Buffer.alloc(length);
    const read = fs.readSync(fd, buf, 0, length, offset);
    const chunk = new Uint8Array(read);
    chunk.set(buf.subarray(0, read));
    return chunk;
  } finally {
    fs.closeSync(fd);
  }
}
