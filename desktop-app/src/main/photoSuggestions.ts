import fs from 'node:fs';
import path from 'node:path';
import { app, nativeImage } from 'electron';
import { readPhotoMeta } from './exif.js';
import type { PhotoMoment, SuggestedPhoto } from '../shared/types.js';

/**
 * Journaling suggestions from the photos on this computer. Apple's Journal
 * suggests moments from the phone's photo library; here it's the Pictures
 * folder: recent photos grouped by the day they were taken, so a day can start
 * an entry with its photos (and their place) already in it.
 *
 * Runs only once the user switches it on in Settings. Nothing leaves the
 * computer, and only a photo the user picks is copied into the journal.
 */

export const PHOTO_SUGGESTIONS_SETTING_KEY = 'suggest_photos';

const LOOKBACK_DAYS = 21;
const MAX_FILES = 600;
const MAX_DEPTH = 3;
const MAX_DAYS = 8;
const PHOTOS_PER_DAY = 8;
const PHOTO_EXT = /\.(jpe?g|png)$/i;
// Screenshots and app caches aren't moments.
const SKIP_DIR = /^(screenshots?|screen ?captures?|\..*|node_modules|thumbnails?|cache)$/i;
const SKIP_FILE = /^(screenshot|screen ?shot|capture)/i;

interface Candidate {
  file: string;
  mtime: number;
  /** In a cloud folder (OneDrive) but not on this computer: reading it would download it. */
  onlineOnly: boolean;
}

/** Every photo in the folder, and in the folders in it, that has changed since then. */
async function collect(dir: string, depth: number, since: number, out: Candidate[]): Promise<void> {
  let items: fs.Dirent[];
  try {
    items = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const item of items) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (depth < MAX_DEPTH && !SKIP_DIR.test(item.name)) await collect(full, depth + 1, since, out);
    } else if (item.isFile() && PHOTO_EXT.test(item.name) && !SKIP_FILE.test(item.name)) {
      try {
        const st = await fs.promises.stat(full);
        if (st.mtimeMs >= since && st.size > 20 * 1024) out.push({ file: full, mtime: st.mtimeMs, onlineOnly: st.blocks === 0 });
      } catch {
        // Gone or unreadable: skip it.
      }
    }
  }
}

function localDay(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const THUMB_SIZE = 320;

/** A small copy of a photo as a data URL, or '' if it can't be read. */
async function thumbnail(file: string): Promise<string> {
  try {
    // Windows and macOS make thumbnails themselves, the right way up. On Linux
    // the whole photo has to be decoded here.
    const img = process.platform === 'linux'
      ? nativeImage.createFromPath(file)
      : await nativeImage.createThumbnailFromPath(file, { width: THUMB_SIZE, height: THUMB_SIZE });
    if (img.isEmpty()) return '';
    const { width, height } = img.getSize();
    const small = img.resize({ width: Math.round(width * Math.min(1, THUMB_SIZE / Math.max(width, height))) });
    return `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`;
  } catch {
    return '';
  }
}

export async function recentPhotoMoments(): Promise<PhotoMoment[]> {
  const since = Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  const found: Candidate[] = [];
  await collect(app.getPath('pictures'), 0, since, found);
  const newest = found.sort((a, b) => b.mtime - a.mtime).slice(0, MAX_FILES);

  const photos: Omit<SuggestedPhoto, 'thumb'>[] = [];
  for (const { file, mtime, onlineOnly } of newest) {
    const readable = /\.jpe?g$/i.test(file) && !onlineOnly;
    const meta = readable ? await readPhotoMeta(file) : { lat: null, lon: null, takenAt: null };
    const takenAt = meta.takenAt ?? new Date(mtime).toISOString();
    if (new Date(takenAt).getTime() < since) continue; // an old photo copied in recently
    photos.push({ path: file, takenAt, lat: meta.lat, lon: meta.lon });
  }

  const byDay = new Map<string, Omit<SuggestedPhoto, 'thumb'>[]>();
  for (const p of photos) {
    const key = localDay(p.takenAt);
    const list = byDay.get(key) ?? [];
    list.push(p);
    byDay.set(key, list);
  }

  const moments: PhotoMoment[] = [];
  for (const day of [...byDay.keys()].sort().reverse().slice(0, MAX_DAYS)) {
    const ofDay = byDay.get(day)!.sort((a, b) => a.takenAt.localeCompare(b.takenAt)).slice(0, PHOTOS_PER_DAY);
    const shown: SuggestedPhoto[] = [];
    for (const photo of ofDay) {
      await new Promise(setImmediate); // let other work through between photos
      const thumb = await thumbnail(photo.path);
      if (thumb) shown.push({ ...photo, thumb });
    }
    if (shown.length > 0) moments.push({ day, photos: shown });
  }
  return moments;
}
