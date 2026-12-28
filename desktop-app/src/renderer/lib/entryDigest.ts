import { looksLikeHtml } from '../../shared/entryHtml';
import type { JournalEntry } from '../../shared/types';
import { fold } from './fold';

/**
 * What the list, search and Insights need to know about an entry, read out of
 * its stored HTML once and cached until the entry changes.
 *
 * Parsing goes through DOMParser, which builds an inert document: nothing in
 * it loads or runs, so an entry's HTML can't fetch an image or execute
 * anything while it is being summarised.
 */
export interface EntryDigest {
  /** Body as plain text, paragraphs separated by single newlines. */
  text: string;
  /** Photo/video ids in the order they appear in the entry. */
  figureIds: string[];
  /** Title + body word count, once wordCount has been asked for it. */
  words?: number;
  /** Title + body, folded for search (see fold.ts). */
  haystack: string;
}

const BLOCKS = 'div, p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr';

const cache = new Map<string, { title: string; content: string; digest: EntryDigest }>();

export function digestEntry(entry: JournalEntry): EntryDigest {
  const hit = cache.get(entry.id);
  if (hit && hit.title === entry.title && hit.content === entry.content) return hit.digest;

  let text = '';
  const figureIds: string[] = [];
  const raw = entry.content || '';

  if (looksLikeHtml(raw)) {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    for (const fig of Array.from(doc.querySelectorAll('figure.doc-image'))) {
      const id = fig.getAttribute('data-image-id');
      if (id) figureIds.push(id);
      fig.replaceWith('\n');
    }
    doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    // Before a block as well as after it: an entry's first line isn't in one.
    for (const el of doc.querySelectorAll(BLOCKS)) {
      el.before('\n');
      el.append('\n');
    }
    text = doc.body.textContent ?? '';
  } else {
    text = raw;
  }

  text = text
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();

  const digest: EntryDigest = {
    text,
    figureIds,
    haystack: fold(`${entry.title}\n${text}`),
  };
  cache.set(entry.id, { title: entry.title, content: entry.content, digest });
  return digest;
}

const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

/**
 * How many words an entry has, with its title. The segmenter also finds them in
 * Chinese and Japanese, which don't put spaces between them.
 */
export function wordCount(entry: JournalEntry): number {
  const digest = digestEntry(entry);
  if (digest.words === undefined) {
    const parts = [...segmenter.segment(`${entry.title} ${digest.text}`)];
    digest.words = parts.filter((part) => part.isWordLike).length;
  }
  return digest.words;
}

/** What to call an entry: its title, else its first line (unless previews are off: that would show its words). */
export function entryHeading(entry: JournalEntry, showPreviews: boolean): string {
  return entry.title.trim() || (showPreviews && digestEntry(entry).text.split('\n')[0]) || 'Untitled';
}

export function isEntryEmpty(entry: JournalEntry): boolean {
  const d = digestEntry(entry);
  return entry.title.trim() === '' && d.text === '' && d.figureIds.length === 0;
}
