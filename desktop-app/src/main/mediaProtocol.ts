import { Readable } from 'node:stream';
import { protocol } from 'electron';
import { getMediaRow } from './database.js';
import * as mediaStore from './mediaStore.js';

/**
 * journal-media://<id> — how the page shows a photo or video: <img> and
 * <video> point straight at it. Range requests are answered, so a video
 * streams and can seek instead of loading whole.
 */

const MEDIA_SCHEME = 'journal-media';

// Registered before the app is ready (see index.ts). `stream: true` is what lets <video> seek.
export const MEDIA_SCHEME_PRIVILEGES = {
  scheme: MEDIA_SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
};

export function registerMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const id = new URL(request.url).hostname;
    const row = getMediaRow(id);
    // The size comes from the file, so one still downloading is "not found"
    // and the page shows its placeholder instead of half a file.
    const size = mediaStore.localBytes(id);
    if (!row || row.deleted === 1 || size === 0) return new Response(null, { status: 404 });

    const headers = { 'Content-Type': row.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    const range = parseRange(request.headers.get('range'), size);
    if (!range) {
      return new Response(streamOf(id, 0, size - 1), { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
    }
    if (range.start >= size || range.start > range.end) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    }
    return new Response(streamOf(id, range.start, range.end), {
      status: 206,
      headers: {
        ...headers,
        'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
        'Content-Length': String(range.end - range.start + 1),
      },
    });
  });
}

/** "bytes=0-1023", "bytes=1024-" or "bytes=-500" → an inclusive start and end, or null. */
function parseRange(header: string | null, size: number): { start: number; end: number } | null {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return null;
  if (rawStart === '') {
    // The last N bytes.
    const length = Math.min(Number(rawEnd), size);
    return { start: size - length, end: size - 1 };
  }
  return { start: Number(rawStart), end: rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1) };
}

function streamOf(id: string, start: number, end: number): ReadableStream {
  return Readable.toWeb(mediaStore.openRead(id, start, end)) as unknown as ReadableStream;
}
