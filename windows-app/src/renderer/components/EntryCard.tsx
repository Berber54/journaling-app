import React, { memo } from 'react';
import type { JournalEntry, JournalMedia } from '../../shared/types';
import type { EntryDigest } from '../lib/entryDigest';
import { cardDate } from '../lib/dates';
import { BookmarkFill, Butterfly, Ellipsis, Photo, Play, Video } from './Icons';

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

/** Journal's collage: 1 wide, 2 side by side, 3 = one large + two stacked, 4+ = mosaic. */
export function MediaCollage({ media }: { media: JournalMedia[] }) {
  const shown = media.slice(0, 4);
  const extra = media.length - shown.length;
  return (
    <div className={`collage collage-${shown.length}`}>
      {shown.map((m, i) => (
        <Tile key={m.id} media={m} className={`tile-${i}`} more={i === shown.length - 1 ? extra : 0} />
      ))}
    </div>
  );
}

interface EntryCardProps {
  entry: JournalEntry;
  digest: EntryDigest;
  media: JournalMedia[];
  bookmarked: boolean;
  showPreview: boolean;
  onOpen: (id: string) => void;
  onMenu: (id: string, anchor: { x: number; y: number } | Element) => void;
}

function EntryCardBase({ entry, digest, media, bookmarked, showPreview, onOpen, onMenu }: EntryCardProps) {
  const title = entry.title.trim();
  const text = showPreview ? digest.text : '';
  const hasMedia = showPreview && media.length > 0;
  // One photo beside the words, as Journal lays out a single-photo entry;
  // without words it gets the whole width.
  const split = hasMedia && media.length === 1 && (text !== '' || title !== '');
  const blank = !title && !text && !hasMedia;

  return (
    <article
      className={`entry-card ${split ? 'is-split' : ''}`}
      tabIndex={0}
      role="button"
      aria-label={`${title || 'Untitled entry'}, ${cardDate(entry.journal_date)}`}
      onClick={() => onOpen(entry.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen(entry.id);
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu(entry.id, { x: e.clientX, y: e.clientY });
      }}
    >
      {hasMedia && !split && <MediaCollage media={media} />}

      {/* Photos with no words go straight to the footer, as in Journal. */}
      {(split || title || text || blank) && (
        <div className="entry-card-main">
          {split && (
            <div className="entry-card-thumb">
              <MediaCollage media={media} />
            </div>
          )}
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
        <span className="entry-card-journal" aria-hidden="true">
          <Butterfly size={12} />
        </span>
        <span className="entry-card-date">{cardDate(entry.journal_date)}</span>
        {bookmarked && (
          <span className="entry-card-bookmark" title="Bookmarked">
            <BookmarkFill size={14} />
          </span>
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
