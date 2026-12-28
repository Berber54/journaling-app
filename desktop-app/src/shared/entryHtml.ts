/**
 * An entry's words are stored as HTML. Entries from before the rich-text
 * editor are plain text, and are turned into HTML as they're read.
 */

export const looksLikeHtml = (s: string) => /<[a-z][\s\S]*>/i.test(s);

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** An entry's content as HTML: an old plain-text entry keeps its line breaks. */
export function contentAsHtml(content: string): string {
  return looksLikeHtml(content) ? content : escapeHtml(content).replace(/\n/g, '<br>');
}
