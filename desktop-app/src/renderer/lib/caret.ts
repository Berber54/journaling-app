import { allFigures, figureAround, readFigure } from './docImages';

/**
 * Where the caret goes in an entry. A photo can't be typed into, and right
 * beside one the browser often finds no place for the caret at all: whatever
 * is typed then goes nowhere. These find the nearest line, or make one.
 */

/** Goes through an entry's lines (its words and line breaks), skipping what's in photos. */
function walkLines(root: HTMLElement): TreeWalker {
  return document.createTreeWalker(root, NodeFilter.SHOW_ALL, (node) => {
    if (figureAround(node)) return NodeFilter.FILTER_REJECT;
    const isLine = node instanceof HTMLBRElement || (node instanceof Text && node.data !== '');
    return isLine ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
  });
}

export function selectRange(range: Range): void {
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/**
 * All the words of an entry with the photos between them, or null if it has
 * none. A photo before the first words is left out: the browser can't select
 * from there, and its own Select All then does nothing.
 */
export function rangeOfWords(root: HTMLElement): Range | null {
  const lines = walkLines(root);
  const first = lines.firstChild();
  lines.currentNode = root;
  const last = lines.lastChild();
  if (!first || !last) return null;
  return rangeOver(first, last);
}

/** From the start of one line to the end of another. */
function rangeOver(first: Node, last: Node): Range {
  const range = document.createRange();
  if (first instanceof Text) range.setStart(first, 0);
  else range.setStartBefore(first);
  if (last instanceof Text) range.setEnd(last, last.length);
  else range.setEndBefore(last); // on the empty line, not after it
  return range;
}

/** The lines a range touches. Reaching just the start of one doesn't count, as for the browser. */
function linesIn(root: HTMLElement, range: Range): Node[] {
  const found: Node[] = [];
  const lines = walkLines(root);
  for (let line = lines.nextNode(); line; line = lines.nextNode()) {
    if (range.intersectsNode(line) && !(range.endContainer === line && range.endOffset === 0)) found.push(line);
  }
  return found;
}

/** Focus an entry with the caret at the start or end of its words. */
export function focusAt(root: HTMLElement, where: 'start' | 'end'): void {
  let range = rangeOfWords(root);
  if (!range) { // it's empty
    range = document.createRange();
    range.selectNodeContents(root);
  }
  range.collapse(where === 'start');
  root.focus();
  selectRange(range);
}

/** Scroll to the line with the caret. The browser does when one types, but not when something's put in for them. */
export function revealCaret(root: HTMLElement): void {
  const { anchorNode, anchorOffset } = window.getSelection()!;
  const node = anchorNode === root ? root.childNodes[anchorOffset] : anchorNode;
  const line = node instanceof Element ? node : node?.parentElement;
  if (line !== root) line?.scrollIntoView({ block: 'nearest' });
}

/** If a photo ends the entry, add a line under it to go on writing on. */
export function keepLineBelow(root: HTMLElement): void {
  const photo = allFigures(root).at(-1);
  const line = walkLines(root).lastChild();
  const isBelow = !!photo && !!line && (photo.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  if (photo && !isBelow) root.append(document.createElement('br'));
}

/** The start of the first line under a photo. In a list, that's one in the same item. */
export function lineBelow(root: HTMLElement, photo: HTMLElement): Range {
  keepLineBelow(root);
  const lines = walkLines(root);
  lines.currentNode = photo;
  let line = lines.nextNode()!;
  const item = photo.closest('li');
  if (item && !item.contains(line)) item.append(line = document.createElement('br'));
  const range = document.createRange();
  range.setStartBefore(line);
  range.collapse(true);
  return range;
}

/**
 * Enter right under a photo in a list. The browser would put a new item inside
 * this one, unless the photo counts as a letter in the line. True if it's done.
 */
export function splitItemUnderPhoto(root: HTMLElement): boolean {
  const [photo] = photosBesideCaret(root, 'Backspace');
  const item = photo?.closest('li');
  if (!item?.contains(window.getSelection()!.anchorNode)) return false;
  const { layout } = photo.dataset;
  photo.dataset.layout = 'inline';
  document.execCommand('insertParagraph');
  photo.dataset.layout = layout;
  return true;
}

/** Where in the text something dropped at this point goes. Over a photo, that's beside it, never inside. */
export function dropRangeAt(root: HTMLElement, x: number, y: number): Range | null {
  const range = document.caretRangeFromPoint(x, y);
  if (!range || !root.contains(range.startContainer)) return null;
  const fig = figureAround(range.startContainer);
  if (fig) {
    const box = fig.getBoundingClientRect();
    if (y < box.top + box.height / 2) range.setStartBefore(fig);
    else range.setStartAfter(fig);
    range.collapse(true);
  }
  return range;
}

/**
 * Where a click next to a photo puts the caret: on the line above or below it.
 * Above a photo that comes first, or between two, there's no line yet, so it
 * makes one. Null if the click isn't next to a photo.
 */
export function caretBesidePhoto(root: HTMLElement, x: number, y: number): Range | null {
  const point = document.caretRangeFromPoint(x, y);
  if (!point || !root.contains(point.startContainer)) return null;
  const isPhoto = (node: Node | null | undefined) => !!node && figureAround(node) === node;
  const { startContainer: parent, startOffset: index } = point;
  const photo = figureAround(parent) ?? [parent.childNodes[index - 1], parent.childNodes[index]].find(isPhoto);
  // Only a photo on a line of its own leaves the browser with nowhere to go.
  if (!(photo instanceof HTMLElement) || readFigure(photo).layout !== 'break') return null;

  const box = photo.getBoundingClientRect();
  const goUp = y < box.top + box.height / 2;
  let next = goUp ? photo.previousSibling : photo.nextSibling;
  while (next instanceof Text && next.data === '') next = goUp ? next.previousSibling : next.nextSibling;
  const range = document.createRange();
  if (next && (next.textContent || next instanceof HTMLBRElement || (next instanceof Element && next.querySelector('br')))) {
    if (next instanceof HTMLBRElement) range.setStartBefore(next);
    else range.selectNodeContents(next);
    range.collapse(!goUp);
    return range;
  }
  const isAtItsSide = y > box.top && y < box.bottom;
  if (isAtItsSide || !(goUp || next)) return lineBelow(root, photo);
  const line = document.createElement('div');
  line.append(document.createElement('br'));
  if (goUp) photo.before(line);
  else photo.after(line);
  range.selectNodeContents(line);
  range.collapse(true);
  return range;
}

/** The browser overlooks photos when it looks for where a line ends, unless they can be edited. So for a moment they can. */
export function mindingPhotos(root: HTMLElement, run: () => void): void {
  const photos = allFigures(root);
  photos.forEach((photo) => { photo.contentEditable = 'true'; });
  run();
  // A photo that's gone from the entry loses its file, too. Should a command ever take one apart, or double it, undo it.
  for (let steps = 0; steps < 9 && allFigures(root).length !== photos.length; steps++) document.execCommand('undo');
  allFigures(root).forEach((photo) => { photo.contentEditable = 'false'; });
}

/**
 * Make the selected lines a list, or plain lines again if they all are one. The
 * browser's list command can't go past a photo: it would put the lines under one
 * above it, or write them twice. So it's given the lines between two photos at a time.
 */
export function toggleList(root: HTMLElement, command: string): void {
  const sel = window.getSelection();
  if (!sel?.rangeCount) return;
  if (sel.isCollapsed) {
    mindingPhotos(root, () => document.execCommand(command));
    return;
  }
  let pieces = [linesIn(root, sel.getRangeAt(0))];
  for (const photo of allFigures(root)) {
    if (readFigure(photo).layout !== 'break') continue;
    const isBelow = (line: Node) => (photo.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const lines = pieces.pop()!;
    pieces.push(lines.filter((line) => !isBelow(line)), lines.filter(isBelow));
  }
  pieces = pieces.filter((lines) => lines.length > 0);
  if (pieces.length === 0) return;

  const isInList = (line: Node) => !!line.parentElement?.closest(command === 'insertOrderedList' ? 'ol' : 'ul');
  const allAre = pieces.flat().every(isInList);
  mindingPhotos(root, () => {
    const changed = pieces.map((lines) => {
      selectRange(rangeOver(lines[0], lines[lines.length - 1]));
      if (allAre || !lines.every(isInList)) document.execCommand(command);
      // With a plain line last, the browser swaps them all round instead: once more, then.
      if (!allAre && !linesIn(root, sel.getRangeAt(0)).every(isInList)) document.execCommand(command);
      return sel.getRangeAt(0).cloneRange();
    });
    const { endContainer, endOffset } = changed[changed.length - 1];
    changed[0].setEnd(endContainer, endOffset);
    selectRange(changed[0]);
  });
}

/** The photos this key could delete, nearest first: next to the caret, with no words or lines in between. */
export function photosBesideCaret(root: HTMLElement, key: 'Backspace' | 'Delete'): HTMLElement[] {
  const sel = window.getSelection();
  if (!sel?.isCollapsed || !root.contains(sel.anchorNode)) return [];
  const { anchorNode: node, anchorOffset: offset } = sel;
  if (node instanceof Text && (key === 'Backspace' ? offset > 0 : offset < node.length)) return []; // it's a letter

  const beside = allFigures(root).filter((photo) => {
    const gap = sel.getRangeAt(0).cloneRange();
    const isBefore = gap.comparePoint(photo, 0) < 0;
    if (isBefore !== (key === 'Backspace')) return false;
    if (isBefore) gap.setStartAfter(photo);
    else gap.setEndBefore(photo);
    const between = gap.cloneContents();
    // Looking ahead, the <br> that ends the caret's own line isn't in between.
    const lineBreaks = between.querySelectorAll('br').length - (isBefore ? 0 : 1);
    return between.textContent === '' && lineBreaks <= 0;
  });
  return key === 'Backspace' ? beside.reverse() : beside;
}
