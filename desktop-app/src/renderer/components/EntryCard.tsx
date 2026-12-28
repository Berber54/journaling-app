import { memo, useEffect, useRef, useState } from 'react';
import type { EntryLocation, JournalEntry, JournalMedia, Notebook } from '../../shared/types';
import type { EntryDigest } from '../lib/entryDigest';
import { cardDate } from '../lib/dates';
import { notebookColor } from '../lib/notebooks';
import { project } from '../lib/geo';
import { renderMapImage, worldSize } from '../lib/mapRender';
import { usePageTheme } from './MapThumb';
import { JournalGlyph } from './JournalIcons';
import { BookmarkFill, Ellipsis, MapPinFill, Photo, Play, Video } from './Icons';

/**
 * Photos and videos in the order the entry shows them, then any the text
 * doesn't place (an older entry's gallery) — what the card collage draws.
 */
export function orderedMedia(figureIds: string[], media: JournalMedia[] | undefined): JournalMedia[] {
  if (!media || media.length === 0) return [];
  const byId = new Map(media.map((m) => [m.id, m]));
  const out: JournalMedia[] = [];
  for (const id of figureIds) {
    const m = byId.get(id);
    if (m) {
      out.push(m);
      byId.delete(id);
    }
  }
  return out.concat([...byId.values()]);
}

/** One photo/video tile. Bytes still downloading show a quiet placeholder. */
function Tile({ media, more = 0, className = '' }: { media: JournalMedia; more?: number; className?: string }) {
  return (
    <div className={`tile ${className}`}>
      {media.available ? (
        media.kind === 'video' ? (
          <video src={`${media.url}#t=0.1`} muted preload="metadata" playsInline tabIndex={-1} />
        ) : (
          <img src={media.url} alt="" loading="lazy" decoding="async" draggable={false} />
        )
      ) : (
        <span className="tile-pending" title="Still downloading">
          {media.kind === 'video' ? <Video size={22} /> : <Photo size={22} />}
        </span>
      )}
      {media.kind === 'video' && media.available && (
        <span className="tile-play" aria-hidden="true">
          <Play size={14} />
        </span>
      )}
      {more > 0 && <span className="tile-more">+{more}</span>}
    </div>
  );
}

/** How far down a place tile its pin is, as in timeline.css. */
const PIN_AT = 0.44;

/** A map of where the entry was written, as Journal puts in the collage. */
function PlaceTile({ place, className = '' }: { place: EntryLocation; className?: string }) {
  const theme = usePageTheme();
  const tileRef = useRef<HTMLDivElement | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const { offsetWidth: width, offsetHeight: height } = tileRef.current!;
    // A bigger tile shows the same stretch of country larger, not more of it.
    const zoom = 7.2 + Math.log2(Math.max(width / 340, height / 240));
    const { x, y } = project(place.lon, place.lat);
    const view = { cx: x, cy: y + ((0.5 - PIN_AT) * height) / worldSize(zoom), zoom, width, height };
    // No town names where the pin and the place's own name go.
    const taken = { x: width / 2 - 75, y: PIN_AT * height - 18, w: 150, h: 56 };
    renderMapImage(view, theme, 3, [taken]).then((url) => {
      if (active) setSrc(url);
    });
    return () => { active = false; };
  }, [place.lat, place.lon, theme]);
  return (
    <div ref={tileRef} className={`tile place-tile ${className}`}>
      {src && <img src={src} alt="" draggable={false} />}
      <span className="place-tile-pin" aria-hidden="true">
        <MapPinFill size={13} />
      </span>
      <span className="place-tile-name">{place.name}</span>
    </div>
  );
}

/** Journal's collage: 1 wide, 2 side by side, 3 = one large + two stacked, 4+ = mosaic. */
function MediaCollage({ media, place }: { media: JournalMedia[]; place?: EntryLocation | null }) {
  const room = place ? 3 : 4;
  const shown = media.slice(0, room);
  const extra = media.length - shown.length;
  const count = shown.length + (place ? 1 : 0);
  return (
    <div className={`collage collage-${count}`}>
      {shown.map((m, i) => (
        <Tile key={m.id} media={m} className={`tile-${i}`} more={i === shown.length - 1 ? extra : 0} />
      ))}
      {place && <PlaceTile place={place} className={`tile-${shown.length}`} />}
    </div>
  );
}

interface EntryCardProps {
  entry: JournalEntry;
  digest: EntryDigest;
  media: JournalMedia[];
  notebook: Notebook;
  showPreview: boolean;
  /** Narrower card (the Places panel): no map tile, the place is already on screen. */
  compact?: boolean;
  /** Recently Deleted: "29 days" in place of the bookmark. */
  deletedNote?: string;
  onOpen: (id: string) => void;
  onMenu: (id: string, anchor: { x: number; y: number } | Element) => void;
}

function EntryCardBase({ entry, digest, media, notebook, showPreview, compact = false, deletedNote, onOpen, onMenu }: EntryCardProps) {
  const title = entry.title.trim();
  // At most what its six lines could hold: laying out all of a very long entry takes a while.
  const text = showPreview ? digest.text.slice(0, 1200) : '';
  const place = showPreview && !compact ? entry.location ?? null : null;
  const hasMedia = showPreview && media.length > 0;
  const tiles = (hasMedia ? media.length : 0) + (place ? 1 : 0);
  // One photo (or just a map) beside the words, as Journal lays out a
  // single-photo entry; without words it gets the whole width.
  const split = tiles === 1 && (text !== '' || title !== '');
  const blank = !title && !text && tiles === 0;
  const collage = tiles > 0 ? <MediaCollage media={hasMedia ? media : []} place={place} /> : null;

  return (
    <article
      className={`entry-card ${split ? 'is-split' : ''} ${compact ? 'is-compact' : ''} ${deletedNote ? 'is-deleted' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={`${title || 'Untitled entry'}, ${cardDate(entry.journal_date)}${deletedNote ? `, deleted, ${deletedNote}` : ''}`}
      onClick={(e) => {
        if (deletedNote) onMenu(entry.id, { x: e.clientX, y: e.clientY });
        else onOpen(entry.id);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (deletedNote) onMenu(entry.id, e.currentTarget);
          else onOpen(entry.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(entry.id, { x: e.clientX, y: e.clientY });
      }}
    >
      {collage && !split && collage}

      {/* Photos with no words go straight to the footer, as in Journal. */}
      {(split || title || text || blank) && (
        <div className="entry-card-main">
          {split && <div className="entry-card-thumb">{collage}</div>}
          {(title || text || blank) && (
            <div className="entry-card-text">
              {title && <h3 className="entry-card-title">{title}</h3>}
              {text && <p className="entry-card-body">{text}</p>}
              {blank && <p className="entry-card-body is-blank">No additional text</p>}
            </div>
          )}
        </div>
      )}

      <footer className="entry-card-footer">
        <span
          className="entry-card-journal"
          style={{ color: notebookColor(notebook.color) }}
          title={notebook.name}
          aria-hidden="true"
        >
          <JournalGlyph icon={notebook.icon} size={12} />
        </span>
        <span className="entry-card-date">{cardDate(entry.journal_date)}</span>
        {entry.location && (compact || !showPreview) && (
          <span className="entry-card-place" title={entry.location.name}>
            <MapPinFill size={11} /> {entry.location.name}
          </span>
        )}
        {deletedNote ? (
          <span className="entry-card-deleted">{deletedNote}</span>
        ) : (
          entry.bookmarked && (
            <span className="entry-card-bookmark" title="Bookmarked">
              <BookmarkFill size={14} />
            </span>
          )
        )}
        <button
          type="button"
          className="entry-card-more"
          aria-label="Entry actions"
          title="More"
          onClick={(e) => {
            e.stopPropagation();
            onMenu(entry.id, e.currentTarget);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Ellipsis size={18} />
        </button>
      </footer>
    </article>
  );
}

export const EntryCard = memo(EntryCardBase);
