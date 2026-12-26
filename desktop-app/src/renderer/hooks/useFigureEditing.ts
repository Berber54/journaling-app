import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import type { Corner, OverlayRect } from '../components/ImageOverlay';
import { type FigureState, MAX_WIDTH, MIN_WIDTH, findFigure, isFloating, readFigure, writeFigure } from '../lib/docImages';

/** Pixels the pointer has to travel before a click on a photo becomes a drag. */
const DRAG_THRESHOLD = 4;

interface DragState {
  fig: HTMLElement;
  /** 'free': placed anywhere (behind or in front of the text). 'flow': placed in the text. */
  mode: 'flow' | 'free';
  startX: number;
  startY: number;
  /** Where in the photo it was grabbed (free mode). */
  grabX: number;
  grabY: number;
  moved: boolean;
  /** Where in the text it lands if dropped now (flow mode). */
  dropRange: Range | null;
}

interface ResizeState {
  fig: HTMLElement;
  corner: Corner;
  startX: number;
  startWidthPx: number;
  columnWidth: number;
}

/** The line (or caret) showing where a dragged photo will land. */
export interface DropIndicator {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The photo or video an event happened in, if any. */
function figureFromEvent(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Node)) return null;
  const el = target instanceof HTMLElement ? target : target.parentElement;
  return el?.closest<HTMLElement>('figure.doc-image') ?? null;
}

/**
 * Selecting, dragging, resizing and re-laying-out the photos and videos in an
 * entry. `contentRef` is the editable text; `surfaceRef` is the box around it
 * that the selection overlay is positioned in; `onEdited` runs after anything
 * that changes the document.
 */
export function useFigureEditing(
  contentRef: RefObject<HTMLDivElement | null>,
  surfaceRef: RefObject<HTMLDivElement | null>,
  onEdited: () => void
) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [overlay, setOverlay] = useState<{ rect: OverlayRect; state: FigureState } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const resizeRef = useRef<ResizeState | null>(null);
  const onEditedRef = useRef(onEdited);
  onEditedRef.current = onEdited;

  // The overlay sits inside the scrolling surface, so it moves with the photo
  // without listening for scrolling; it only has to follow reflow.
  const refreshOverlay = useCallback(() => {
    const root = contentRef.current;
    const surface = surfaceRef.current;
    const fig = root && surface && selectedId ? findFigure(root, selectedId) : null;
    if (!fig || !surface) {
      setOverlay(null);
      return;
    }
    const f = fig.getBoundingClientRect();
    const s = surface.getBoundingClientRect();
    setOverlay({
      rect: { left: f.left - s.left, top: f.top - s.top, width: f.width, height: f.height },
      state: readFigure(fig),
    });
  }, [contentRef, surfaceRef, selectedId]);

  useLayoutEffect(() => { refreshOverlay(); }, [refreshOverlay]);

  useEffect(() => {
    if (!selectedId) return;
    const onResize = () => refreshOverlay();
    window.addEventListener('resize', onResize);
    const observer = new ResizeObserver(onResize);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      observer.disconnect();
    };
  }, [contentRef, selectedId, refreshOverlay]);

  const beginDrag = useCallback((imageId: string, clientX: number, clientY: number) => {
    const root = contentRef.current;
    const fig = root ? findFigure(root, imageId) : null;
    if (!fig) return;
    const rect = fig.getBoundingClientRect();
    dragRef.current = {
      fig,
      mode: isFloating(readFigure(fig).layout) ? 'free' : 'flow',
      startX: clientX,
      startY: clientY,
      grabX: clientX - rect.left,
      grabY: clientY - rect.top,
      moved: false,
      dropRange: null,
    };
  }, [contentRef]);

  const beginResize = useCallback((imageId: string, corner: Corner, clientX: number) => {
    const root = contentRef.current;
    const fig = root ? findFigure(root, imageId) : null;
    if (!fig || !root) return;
    resizeRef.current = {
      fig,
      corner,
      startX: clientX,
      startWidthPx: fig.getBoundingClientRect().width,
      columnWidth: root.clientWidth || 1,
    };
  }, [contentRef]);

  // One window-wide pointer session drives both dragging and resizing.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const resize = resizeRef.current;
      if (resize) {
        const dx = e.clientX - resize.startX;
        const grow = resize.corner === 'ne' || resize.corner === 'se' ? dx : -dx;
        const width = ((resize.startWidthPx + grow) / resize.columnWidth) * 100;
        writeFigure(resize.fig, { width: Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)) });
        refreshOverlay();
        return;
      }

      const drag = dragRef.current;
      const root = contentRef.current;
      if (!drag || !root) return;
      if (!drag.moved) {
        const far = Math.abs(e.clientX - drag.startX) > DRAG_THRESHOLD || Math.abs(e.clientY - drag.startY) > DRAG_THRESHOLD;
        if (!far) return;
        drag.moved = true;
        drag.fig.classList.add('doc-image-dragging');
      }

      const box = root.getBoundingClientRect();
      if (drag.mode === 'free') {
        const x = ((e.clientX - drag.grabX - box.left) / (box.width || 1)) * 100;
        const y = e.clientY - drag.grabY - box.top;
        writeFigure(drag.fig, { x, y: Math.max(0, y) });
        refreshOverlay();
        return;
      }

      // Placed in the text: show where in it the photo would land.
      const range = document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null;
      if (!range || !root.contains(range.startContainer) || drag.fig.contains(range.startContainer)) return;
      drag.dropRange = range;
      const { layout } = readFigure(drag.fig);
      if (layout === 'wrap') {
        writeFigure(drag.fig, { align: e.clientX < box.left + box.width / 2 ? 'left' : 'right' });
      }
      const surface = surfaceRef.current;
      if (!surface) return;
      const s = surface.getBoundingClientRect();
      const caret = range.getBoundingClientRect();
      const line = caret.height > 0 ? caret : (range.startContainer.parentElement?.getBoundingClientRect() ?? caret);
      setDropIndicator(
        layout === 'break'
          ? { left: box.left - s.left, top: line.top - s.top, width: box.width, height: 2 }
          : { left: caret.left - s.left, top: line.top - s.top, width: 2, height: line.height || 20 }
      );
    };

    const onUp = () => {
      if (resizeRef.current) {
        resizeRef.current = null;
        refreshOverlay();
        onEditedRef.current();
        return;
      }
      const drag = dragRef.current;
      dragRef.current = null;
      setDropIndicator(null);
      if (!drag) return;
      drag.fig.classList.remove('doc-image-dragging');
      if (!drag.moved) return;
      if (drag.mode === 'flow' && drag.dropRange) {
        drag.fig.remove();
        drag.dropRange.insertNode(drag.fig);
        if (!drag.fig.nextSibling) drag.fig.after(document.createElement('br'));
      }
      refreshOverlay();
      onEditedRef.current();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [contentRef, surfaceRef, refreshOverlay]);

  /** A press in the text: select a photo (and maybe start dragging it), or clear the selection. */
  const onPointerDown = useCallback((e: ReactPointerEvent) => {
    const id = figureFromEvent(e.target)?.dataset.imageId;
    if (!id) {
      setSelectedId(null);
      return;
    }
    e.preventDefault(); // no caret inside the photo
    setSelectedId(id);
    beginDrag(id, e.clientX, e.clientY);
  }, [beginDrag]);

  /** Take a photo out of the entry. Its file is deleted when the entry is closed. */
  const removeFigure = useCallback((imageId: string) => {
    const root = contentRef.current;
    if (!root) return;
    findFigure(root, imageId)?.remove();
    setSelectedId(null);
    onEditedRef.current();
  }, [contentRef]);

  // While a photo is selected: a click elsewhere or Escape deselects it, and
  // Delete or Backspace removes it.
  useEffect(() => {
    if (!selectedId) return;
    const onDocPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      // The overlay's own buttons keep it; a press on another photo is onPointerDown's.
      if (target?.closest('.doc-image-overlay') || figureFromEvent(target)) return;
      setSelectedId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
        e.preventDefault();
        removeFigure(selectedId);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [selectedId, removeFigure]);

  /** Change the selected photo's layout or alignment. */
  const updateSelected = useCallback((patch: Partial<FigureState>) => {
    const root = contentRef.current;
    const fig = root && selectedId ? findFigure(root, selectedId) : null;
    if (!fig || !root) return;
    // Switching to a free layout: start from where the photo is now, so it
    // doesn't jump to the corner.
    if (patch.layout && isFloating(patch.layout) && !isFloating(readFigure(fig).layout)) {
      const box = root.getBoundingClientRect();
      const f = fig.getBoundingClientRect();
      patch = { ...patch, x: ((f.left - box.left) / (box.width || 1)) * 100, y: Math.max(0, f.top - box.top) };
    }
    writeFigure(fig, patch);
    refreshOverlay();
    onEditedRef.current();
  }, [contentRef, selectedId, refreshOverlay]);

  return { selectedId, setSelectedId, overlay, dropIndicator, refreshOverlay, onPointerDown, beginDrag, beginResize, updateSelected, removeFigure };
}
