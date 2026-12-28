import { useEffect, useMemo, useState } from 'react';
import type { JournalEntry, PhotoMoment, SuggestedPhoto } from '../../shared/types';
import { promptOfTheDay } from '../lib/prompts';
import { locationFromPoint } from '../lib/geo';
import { longDate } from '../lib/dates';
import { entryHeading } from '../lib/entryDigest';
import { Sheet } from './Sheet';
import { Calendar, Lightbulb, Photo, Sparkles } from './Icons';
import { THIS_DEVICE } from '../lib/platform';

export interface MomentPick {
  day: string;
  photos: SuggestedPhoto[];
  /** The place the first geotagged photo was taken, named offline. */
  location: { name: string; detail: string; lat: number; lon: number } | null;
}

interface SuggestionsSheetProps {
  entries: JournalEntry[];
  showPreviews: boolean;
  photosEnabled: boolean;
  onEnablePhotos: () => void;
  onPrompt: (prompt: string) => void;
  onMoment: (moment: MomentPick) => void;
  onOpenEntry: (id: string) => void;
  onBlank: () => void;
  onClose: () => void;
}

function yearsAgoLabel(n: number): string {
  return n === 1 ? '1 Year Ago' : `${n} Years Ago`;
}

function dayLabel(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12);
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1, 12);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return longDate(date.toISOString());
}

/**
 * Journaling suggestions, the desktop way: a reflection to answer, entries
 * from this day in other years, and — only if switched on — days of photos
 * from the Pictures folder, each ready to become an entry.
 */
export default function SuggestionsSheet({
  entries,
  showPreviews,
  photosEnabled,
  onEnablePhotos,
  onPrompt,
  onMoment,
  onOpenEntry,
  onBlank,
  onClose,
}: SuggestionsSheetProps) {
  const [moments, setMoments] = useState<PhotoMoment[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const prompt = useMemo(() => promptOfTheDay(), []);

  useEffect(() => {
    if (!photosEnabled) return;
    let live = true;
    setMoments(null);
    window.electronAPI.suggestionsRecentPhotos().then(
      (list) => live && setMoments(list),
      () => live && setMoments([])
    );
    return () => { live = false; };
  }, [photosEnabled]);

  const onThisDay = useMemo(() => {
    const now = new Date();
    return entries
      .filter((e) => {
        const d = new Date(e.journal_date);
        return d.getMonth() === now.getMonth() && d.getDate() === now.getDate() && d.getFullYear() < now.getFullYear();
      })
      .sort((a, b) => b.journal_date.localeCompare(a.journal_date))
      .slice(0, 6);
  }, [entries]);

  // Where each day's photos were taken, named from the town list on this computer.
  const [places, setPlaces] = useState<Map<string, MomentPick['location']>>(new Map());
  useEffect(() => {
    if (!moments || moments.length === 0) return;
    let live = true;
    Promise.all(
      moments.map(async (m) => {
        const geo = m.photos.find((p) => p.lat !== null && p.lon !== null);
        return [m.day, geo ? await locationFromPoint(geo.lat!, geo.lon!) : null] as const;
      })
    ).then((pairs) => live && setPlaces(new Map(pairs)));
    return () => { live = false; };
  }, [moments]);

  const pickMoment = async (m: PhotoMoment) => {
    setBusy(m.day);
    let location = places.get(m.day) ?? null;
    // Not known (yet)? The photos are about to be copied, so even ones that are only online can be read now.
    for (const photo of m.photos) {
      if (location) break;
      const point = await window.electronAPI.fileGeotag(photo.path);
      if (point) location = await locationFromPoint(point.lat, point.lon);
    }
    onMoment({ day: m.day, photos: m.photos, location });
  };

  return (
    <Sheet title="Suggestions" onClose={onClose} width={620} className="suggestions-sheet">
      <section className="suggest-section">
        <h3 className="suggest-heading"><Lightbulb size={16} /> Reflect</h3>
        <button type="button" className="suggest-prompt" onClick={() => onPrompt(prompt)}>
          <span className="suggest-prompt-text">{prompt}</span>
          <span className="suggest-prompt-cta">Write About This</span>
        </button>
      </section>

      {onThisDay.length > 0 && (
        <section className="suggest-section">
          <h3 className="suggest-heading"><Calendar size={16} /> On This Day</h3>
          <div className="suggest-list">
            {onThisDay.map((e) => {
              const years = new Date().getFullYear() - new Date(e.journal_date).getFullYear();
              return (
                <button key={e.id} type="button" className="suggest-row" onClick={() => onOpenEntry(e.id)}>
                  <span className="suggest-row-kicker">{yearsAgoLabel(years)}</span>
                  <span className="suggest-row-title">{entryHeading(e, showPreviews)}</span>
                  <span className="suggest-row-sub">{longDate(e.journal_date)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="suggest-section">
        <h3 className="suggest-heading"><Photo size={16} /> Recent Photos</h3>
        {!photosEnabled ? (
          <div className="suggest-optin">
            <p>
              Journal can suggest days to write about from the photos in your Pictures folder — with the photos and the
              place they were taken already added. Photos are read on {THIS_DEVICE} only, and nothing is copied until you
              choose a day.
            </p>
            <button type="button" className="btn btn-secondary" onClick={onEnablePhotos}>
              Suggest From My Photos
            </button>
          </div>
        ) : moments === null ? (
          <div className="suggest-loading">Looking through your Pictures folder…</div>
        ) : moments.length === 0 ? (
          <div className="suggest-loading">No photos from the last three weeks in your Pictures folder.</div>
        ) : (
          <div className="suggest-moments">
            {moments.map((m) => (
              <button
                key={m.day}
                type="button"
                className="suggest-moment"
                disabled={busy !== null}
                onClick={() => { void pickMoment(m); }}
              >
                <span className={`suggest-moment-strip n-${Math.min(m.photos.length, 4)}`}>
                  {m.photos.slice(0, 4).map((p) => (
                    <img key={p.path} src={p.thumb} alt="" draggable={false} />
                  ))}
                </span>
                <span className="suggest-moment-text">
                  <span className="suggest-row-title">{dayLabel(m.day)}</span>
                  <span className="suggest-row-sub">
                    {m.photos.length === 1 ? '1 photo' : `${m.photos.length} photos`}
                    {places.get(m.day) ? ` · ${places.get(m.day)!.name}` : ''}
                    {busy === m.day ? ' · Adding…' : ''}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="suggest-footer">
        <button type="button" className="btn btn-primary" onClick={onBlank}>
          <Sparkles size={16} /> New Blank Entry
        </button>
      </div>
    </Sheet>
  );
}
