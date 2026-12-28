import { contentAsHtml } from '../shared/entryHtml.js';

/**
 * Turns an entry's HTML (what the editor stores) into plain text or Markdown,
 * for export. There's no DOM in the main process, so this walks the tags with
 * a regular expression — enough for the editor's own output.
 *
 * Each <div>, <p> or <li> is a line the user typed, and a <br> ends one too. In
 * plain text they come out one per line. In Markdown each is a paragraph, list
 * items stay together, and a <br> is a line break within its paragraph.
 */

/** Tags whose start and end also end the line before them. */
const BLOCK_TAGS = new Set([
  'address', 'article', 'blockquote', 'div', 'dd', 'dl', 'dt', 'figure', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'header', 'hr', 'li', 'ol', 'p', 'pre', 'section', 'table', 'tr', 'ul',
]);
/** Tags with nothing inside them, and so no closing tag. */
const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'wbr']);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', bull: '•', middot: '·', copy: '©', deg: '°',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (whole, name: string) => {
    if (name[0] !== '#') return NAMED_ENTITIES[name.toLowerCase()] ?? whole;
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** Matches one tag, tolerating `>` inside a quoted attribute value. */
const TAG_RE = /<\/?([A-Za-z][A-Za-z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;

function attr(attrs: string, name: string): string {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? '') : '';
}

interface Style {
  bold: boolean;
  italic: boolean;
  struck: boolean;
}
const PLAIN: Style = { bold: false, italic: false, struck: false };

/** The style inside a tag. The editor writes <span style="font-weight: bold">; older entries have <b>. */
function styleInside(tag: string, attrs: string, outside: Style): Style {
  const css = attr(attrs, 'style');
  const weight = /font-weight:\s*(\w+)/i.exec(css)?.[1];
  const slant = /font-style:\s*(\w+)/i.exec(css)?.[1];
  return {
    bold: weight ? /^(bold|bolder|[6-9]00)$/i.test(weight) : outside.bold || tag === 'b' || tag === 'strong',
    italic: slant ? /^(italic|oblique)$/i.test(slant) : outside.italic || tag === 'i' || tag === 'em',
    struck: outside.struck || tag === 's' || tag === 'strike' || tag === 'del' || /text-decoration[^;]*line-through/i.test(css),
  };
}

/** A stretch of text in one style, with that style's Markdown marks ('**' for bold). */
interface Run {
  text: string;
  marks: string[];
}

function marksFor(style: Style): string[] {
  return [style.struck ? '~~' : '', style.bold ? '**' : '', style.italic ? '*' : ''].filter(Boolean);
}

/**
 * A line's words, with the marks around them. Spaces stay outside: to Markdown,
 * `** word**` isn't bold. Nor is `**你好。**` with another word right after it, so
 * then the full stop stays outside too.
 */
function markdownLine(runs: Run[]): string {
  let line = '';
  let open: string[] = []; // the marks not closed yet
  let between = ''; // what stays outside: added after the marks that close here, before those that open
  const switchTo = (marks: string[]) => {
    let kept = 0;
    while (kept < open.length && open[kept] === marks[kept]) kept++;
    line += open.slice(kept).reverse().join('') + between + marks.slice(kept).join('');
    open = marks;
    between = '';
  };
  runs.forEach(({ text, marks }, i) => {
    const isAfterWord = /[\p{L}\p{N}]$/u.test(runs[i - 1]?.text ?? '');
    const isBeforeWord = /^[\p{L}\p{N}]/u.test(runs[i + 1]?.text ?? '');
    const words = text
      .replace(isAfterWord ? /^[^\p{L}\p{N}]+/u : /^\s+/, '')
      .replace(isBeforeWord ? /[^\p{L}\p{N}]+$/u : /\s+$/, '');
    const start = text.indexOf(words);
    between += text.slice(0, start);
    if (words) {
      switchTo(marks);
      line += words;
    }
    between += text.slice(start + words.length);
  });
  switchTo([]);
  return line.trim();
}

interface Line {
  text: string;
  isListItem: boolean;
  /** It comes after a <br>, so in Markdown it's still in the paragraph of the line before. */
  continues: boolean;
}

export type FigureKind = 'image' | 'video';

export interface RenderOptions {
  markdown: boolean;
  /** What to write in place of a `<figure>` holding a photo or video. */
  figure: (id: string, kind: FigureKind) => string;
}

export function renderEntryHtml(content: string, { markdown, figure }: RenderOptions): string {
  // The editor never writes these; dropping them keeps pasted-in script text out of an export.
  const html = contentAsHtml(content)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '');

  const lines: Line[] = [];
  let runs: Run[] = []; // the line being read
  let bullet = ''; // what it starts with, if it's a list item
  let continues = false;
  let style = PLAIN;
  const outerStyles: Style[] = []; // the styles to go back to as tags close
  const lists: { ordered: boolean; items: number }[] = [];

  const endLine = (atBreak: boolean) => {
    const text = markdown ? markdownLine(runs) : runs.map((run) => run.text).join('').trimEnd();
    // A <br> on its own is an empty line. An empty block is nothing.
    if (text || atBreak) {
      lines.push({ text: bullet + text, isListItem: bullet !== '', continues });
      bullet = '';
    }
    runs = [];
    continues = atBreak;
  };

  // The editor shows line breaks in the text itself as they are, so they count here too.
  const addText = (raw: string) => {
    decodeEntities(raw).split(/\r?\n/).forEach((text, i) => {
      if (i > 0) endLine(true);
      if (text) runs.push({ text, marks: marksFor(style) });
    });
  };

  const openTag = (tag: string, attrs: string) => {
    if (!VOID_TAGS.has(tag)) {
      outerStyles.push(style);
      style = styleInside(tag, attrs, style);
    }
    if (tag === 'ul' || tag === 'ol') {
      lists.push({ ordered: tag === 'ol', items: 0 });
    } else if (tag === 'li') {
      const list = lists.at(-1);
      if (list) list.items++;
      bullet = '    '.repeat(Math.max(0, lists.length - 1)) + (list?.ordered ? `${list.items}. ` : '- ');
    } else if (tag === 'figure') {
      // `data-media-kind` is what an earlier build wrote; read both.
      const kind = attr(attrs, 'data-kind') || attr(attrs, 'data-media-kind');
      runs.push({ text: figure(attr(attrs, 'data-image-id'), kind === 'video' ? 'video' : 'image'), marks: [] });
    }
  };

  const closeTag = (tag: string) => {
    style = outerStyles.pop() ?? PLAIN;
    if (tag === 'ul' || tag === 'ol') lists.pop();
    else if (tag === 'li') bullet = '';
  };

  let cursor = 0;
  for (const match of html.matchAll(TAG_RE)) {
    addText(html.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    const tag = match[1].toLowerCase();
    if (tag === 'br') endLine(true);
    else if (BLOCK_TAGS.has(tag)) endLine(false);
    if (match[0][1] === '/') closeTag(tag);
    else openTag(tag, match[2]);
  }
  addText(html.slice(cursor));
  endLine(false);

  return joinLines(lines, markdown).replace(/\u00a0/g, ' ').replace(/^\n+|\s+$/g, '');
}

function joinLines(lines: Line[], markdown: boolean): string {
  if (!markdown) return lines.map((line) => line.text).join('\n');
  let out = '';
  let before: Line | null = null; // the line before, unless it was empty
  for (const line of lines) {
    if (line.text) {
      if (before && line.continues) out += '  \n';
      else if (before?.isListItem && line.isListItem) out += '\n';
      else out += '\n\n';
      out += line.text;
    }
    before = line.text ? line : null;
  }
  return out;
}
