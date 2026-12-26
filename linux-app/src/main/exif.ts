import fs from 'node:fs';

/**
 * Just enough EXIF to put a photo on the map: the GPS position and the moment
 * it was taken. Only JPEG carries EXIF in a form this reads (APP1 → TIFF →
 * IFD0 → GPS / Exif sub-IFDs); anything else simply has no geotag.
 *
 * Nothing here leaves the device — the file is read locally and only the two
 * numbers come back.
 */

export interface PhotoMeta {
  lat: number | null;
  lon: number | null;
  /** DateTimeOriginal as a local-time ISO string (EXIF has no zone), or null. */
  takenAt: string | null;
}

const EMPTY: PhotoMeta = { lat: null, lon: null, takenAt: null };

/** EXIF lives in the first segments of the file; 256 KB is plenty. */
const HEAD_BYTES = 256 * 1024;

export async function readPhotoMeta(file: string): Promise<PhotoMeta> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(file, 'r');
    const buf = Buffer.alloc(HEAD_BYTES);
    const { bytesRead } = await handle.read(buf, 0, HEAD_BYTES, 0);
    return parseJpegMeta(buf.subarray(0, bytesRead));
  } catch {
    return EMPTY;
  } finally {
    await handle?.close().catch(() => {});
  }
}

export function parseJpegMeta(buf: Buffer): PhotoMeta {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return EMPTY;
  let off = 2;
  while (off + 4 <= buf.length) {
    if (buf[off] !== 0xff) return EMPTY;
    const marker = buf[off + 1];
    // Start of scan: image data follows, no more metadata segments.
    if (marker === 0xda || marker === 0xd9) return EMPTY;
    const len = buf.readUInt16BE(off + 2);
    if (len < 2) return EMPTY;
    if (marker === 0xe1 && off + 4 + 6 <= buf.length && buf.toString('latin1', off + 4, off + 10) === 'Exif\0\0') {
      const start = off + 10;
      const end = Math.min(buf.length, off + 2 + len);
      return parseTiff(buf.subarray(start, end));
    }
    off += 2 + len;
  }
  return EMPTY;
}

function parseTiff(t: Buffer): PhotoMeta {
  if (t.length < 8) return EMPTY;
  const order = t.toString('latin1', 0, 2);
  const le = order === 'II';
  if (!le && order !== 'MM') return EMPTY;
  const u16 = (o: number) => (o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : 0);
  const u32 = (o: number) => (o + 4 <= t.length ? (le ? t.readUInt32LE(o) : t.readUInt32BE(o)) : 0);

  interface Tag { type: number; count: number; valueOffset: number; inline: number }
  const readIfd = (at: number): Map<number, Tag> => {
    const tags = new Map<number, Tag>();
    if (at <= 0 || at + 2 > t.length) return tags;
    const n = u16(at);
    for (let i = 0; i < n && i < 512; i++) {
      const e = at + 2 + i * 12;
      if (e + 12 > t.length) break;
      tags.set(u16(e), { type: u16(e + 2), count: u32(e + 4), valueOffset: u32(e + 8), inline: e + 8 });
    }
    return tags;
  };

  const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const dataAt = (tag: Tag) => {
    const size = (TYPE_SIZE[tag.type] ?? 1) * tag.count;
    return size <= 4 ? tag.inline : tag.valueOffset;
  };
  const ascii = (tag: Tag | undefined) => {
    if (!tag || tag.type !== 2) return '';
    const at = dataAt(tag);
    if (at + tag.count > t.length) return '';
    return t.toString('latin1', at, at + tag.count).replace(/\0+$/, '');
  };
  const rationals = (tag: Tag | undefined, count: number): number[] | null => {
    if (!tag || tag.type !== 5 || tag.count < count) return null;
    const at = tag.valueOffset;
    if (at + count * 8 > t.length) return null;
    const out: number[] = [];
    for (let i = 0; i < count; i++) {
      const num = u32(at + i * 8);
      const den = u32(at + i * 8 + 4);
      if (den === 0) return null;
      out.push(num / den);
    }
    return out;
  };

  const ifd0 = readIfd(u32(4));
  let lat: number | null = null;
  let lon: number | null = null;
  const gpsPtr = ifd0.get(0x8825);
  if (gpsPtr) {
    const gps = readIfd(gpsPtr.valueOffset);
    const la = rationals(gps.get(2), 3);
    const lo = rationals(gps.get(4), 3);
    if (la && lo) {
      const toDeg = ([d, m, s]: number[]) => d + m / 60 + s / 3600;
      let a = toDeg(la);
      let b = toDeg(lo);
      if (ascii(gps.get(1)).startsWith('S')) a = -a;
      if (ascii(gps.get(3)).startsWith('W')) b = -b;
      // 0,0 is what some cameras write when they had no fix.
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0)) {
        lat = Math.round(a * 1e6) / 1e6;
        lon = Math.round(b * 1e6) / 1e6;
      }
    }
  }

  let takenAt: string | null = null;
  const exifPtr = ifd0.get(0x8769);
  const raw = exifPtr ? ascii(readIfd(exifPtr.valueOffset).get(0x9003)) : '';
  const fallback = raw || ascii(ifd0.get(0x0132));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(fallback);
  if (m) {
    const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (!Number.isNaN(d.getTime()) && d.getFullYear() > 1990) takenAt = d.toISOString();
  }

  return { lat, lon, takenAt };
}
