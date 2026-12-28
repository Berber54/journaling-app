import { useEffect, useState } from 'react';
import { focusAt, selectRange } from '../lib/caret';

/** What has the focus, if it's something one types in or got to with the Tab key. */
function currentFocus() {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || !field.matches('input, [contenteditable="true"], :focus-visible')) return null;
  const sel = window.getSelection();
  const caret = field.isContentEditable && sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  return { field, caret, caretNode: caret?.startContainer };
}

/**
 * For whatever opens on top and takes the keyboard: a menu, a sheet, an entry,
 * the lock screen. When it closes, the focus goes back to where it was, so one
 * can go on writing without clicking first.
 */
export function useReturnFocus(): void {
  // Looked up before it's on the page; after that it has the focus itself.
  const [before] = useState(currentFocus);
  useEffect(() => () => {
    if (!before || document.activeElement !== document.body) return; // or it has moved on already
    before.field.focus({ preventScroll: true });
    if (!before.caret) return;
    // If a sync has replaced the words the caret was in, it goes to the end.
    if (before.caret.startContainer === before.caretNode) selectRange(before.caret);
    else focusAt(before.field, 'end');
  }, [before]);
}
