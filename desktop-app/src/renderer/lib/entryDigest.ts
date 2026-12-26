import type { JournalEntry } from '../../shared/types';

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
  /** Title + body word count. */
  words: number;
  /** Lower-cased, accent-folded title + body, for search. */
  haystack: string;
}

/** Entries from before the rich-text editor are plain text, not HTML. */
const looksLikeHtml = (s: string) => /<[a-z][\s\S]*>/i.test(s);

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** An entry's content as HTML: an old plain-text entry keeps its line breaks. */
export function contentAsHtml(content: string): string {
  return looksLikeHtml(content) ? content : escapeHtml(content).replace(/\n/g, '<br>');
}

const BLOCKS = 'div, p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr';

export function foldForSearch(s: string): string {
  return s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

function countWords(s: string): number {
  const m = s.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return m ? m.length : 0;
}

const cache = new Map<string, { sig: string; digest: EntryDigest }>();

export function digestEntry(entry: JournalEntry): EntryDigest {
  const sig = `${entry.updated_at}|${entry.title.length}|${entry.content.length}`;
  const hit = cache.get(entry.id);
  if (hit && hit.sig === sig) return hit.digest;

  let text = '';
  const figureIds: string[] = [];
  const raw = entry.content || '';

  if (looksLikeHtml(raw)) {
    const doc = new DOMParser().parseFromString(raw, 'text/html');
    for (const fig of Array.from(doc.querySelectorAll('figure.doc-image'))) {
      const id = fig.getAttribute('data-image-id');
      if (id) figureIds.push(id);
      fig.remove();
    }
    doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    doc.querySelectorAll(BLOCKS).forEach((el) => el.append('\n'));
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
    words: countWords(`${entry.title} ${text}`),
    haystack: foldForSearch(`${entry.title}\n${text}`),
  };
  cache.set(entry.id, { sig, digest });
  return digest;
}

/** What to call an entry: its title, else its first line. */
export function entryHeading(entry: JournalEntry): string {
  return entry.title || digestEntry(entry).text.split('\n')[0] || 'Untitled';
}

export function isEntryEmpty(entry: JournalEntry): boolean {
  const d = digestEntry(entry);
  return entry.title.trim() === '' && d.text === '' && d.figureIds.length === 0;
}
