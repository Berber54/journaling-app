/**
 * Photos and videos inside an entry, placed the way Google Docs places images.
 *
 * The files live in the media store on disk (main/mediaStore.ts). The entry
 * HTML only holds a placeholder saying which file, where it sits, and how the
 * text behaves around it:
 *
 *   <figure class="doc-image" data-image-id="…" data-kind="video"
 *           data-layout="break" data-align="center" data-width="60"
 *           contenteditable="false">
 *     <video></video>
 *   </figure>
 *
 * The `src` and the positioning styles are added when an entry is loaded
 * (`hydrateMedia`) and stripped again before saving (`serializeContent`), so
 * stored entries stay small and their HTML stays canonical.
 *
 * `data-image-id` keeps its v1 name: every entry already written uses it, and
 * renaming the attribute would orphan the media in all of them. A figure with no
 * `data-kind` is an image, which is exactly what those older entries hold.
 */

/** How text behaves around an image — mirrors the Google Docs options. */
export type ImageLayout =
  | 'inline'  // sits in the text like a very large character
  | 'wrap'    // floats left/right, text flows around it
  | 'break'   // own line, text above and below
  | 'behind'  // free-floating, text paints on top
  | 'front';  // free-floating, paints on top of the text

export type ImageAlign = 'left' | 'center' | 'right';

export interface FigureState {
  layout: ImageLayout;
  align: ImageAlign;
  /** Width as a percentage of the writing column. */
  width: number;
  /** Free-position offsets — only meaningful for 'behind' / 'front'. */
  x: number; // % of the column width
  y: number; // px from the top of the column
}

const FIGURE_SELECTOR = 'figure.doc-image';
export const DEFAULT_LAYOUT: ImageLayout = 'break';
const DEFAULT_ALIGN: ImageAlign = 'center';
const DEFAULT_WIDTH = 55;
export const MIN_WIDTH = 8;
export const MAX_WIDTH = 100;

const LAYOUTS: ImageLayout[] = ['inline', 'wrap', 'break', 'behind', 'front'];

/** 'behind' / 'front' are positioned freely rather than anchored in the text. */
export function isFloating(layout: ImageLayout): boolean {
  return layout === 'behind' || layout === 'front';
}

/** Which alignments make sense for a layout ('wrap' can only sit left or right). */
export function allowedAligns(layout: ImageLayout): ImageAlign[] {
  if (layout === 'wrap') return ['left', 'right'];
  if (layout === 'break') return ['left', 'center', 'right'];
  return [];
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

const num = (raw: string | undefined, fallback: number) => {
  const n = raw ? Number(raw) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

export function readFigure(fig: HTMLElement): FigureState {
  const rawLayout = fig.dataset.layout as ImageLayout | undefined;
  const layout = rawLayout && LAYOUTS.includes(rawLayout) ? rawLayout : DEFAULT_LAYOUT;
  const rawAlign = fig.dataset.align as ImageAlign | undefined;
  return {
    layout,
    align: rawAlign === 'left' || rawAlign === 'right' || rawAlign === 'center' ? rawAlign : DEFAULT_ALIGN,
    width: clamp(num(fig.dataset.width, DEFAULT_WIDTH), MIN_WIDTH, MAX_WIDTH),
    x: clamp(num(fig.dataset.x, 0), -20, 100),
    y: Math.max(num(fig.dataset.y, 0), 0),
  };
}

/** Write state back onto the figure and refresh its inline geometry. */
export function writeFigure(fig: HTMLElement, patch: Partial<FigureState>): FigureState {
  const next: FigureState = { ...readFigure(fig), ...patch };

  // Keep alignment legal for the layout — 'wrap' has no centre position.
  const aligns = allowedAligns(next.layout);
  if (aligns.length && !aligns.includes(next.align)) {
    next.align = aligns.includes('right') && next.align === 'center' ? 'right' : aligns[0];
  }
  next.width = clamp(next.width, MIN_WIDTH, MAX_WIDTH);

  fig.dataset.layout = next.layout;
  fig.dataset.align = next.align;
  fig.dataset.width = String(Math.round(next.width * 10) / 10);
  if (isFloating(next.layout)) {
    fig.dataset.x = String(Math.round(next.x * 10) / 10);
    fig.dataset.y = String(Math.round(next.y));
  }
  applyFigureStyle(fig);
  return next;
}

/** Layout rules live in editor.css; only the geometry has to be inline. */
function applyFigureStyle(fig: HTMLElement): void {
  const { layout, width, x, y } = readFigure(fig);
  fig.style.cssText = '';
  fig.style.width = `${width}%`;
  if (isFloating(layout)) {
    fig.style.left = `${x}%`;
    fig.style.top = `${y}px`;
  }
}

/** Media kind a figure holds. Absent `data-kind` means image (v1 entries). */
export type FigureKind = 'image' | 'video';

function figureKind(fig: HTMLElement): FigureKind {
  // `data-media-kind` is what the earlier base64 video build wrote. Read it as
  // well, so an entry created by that build still renders as a video rather
  // than a broken image; `hydrateMedia` then rewrites it to `data-kind`.
  return fig.dataset.kind === 'video' || fig.dataset.mediaKind === 'video' ? 'video' : 'image';
}

export function createFigure(
  imageId: string,
  kind: FigureKind = 'image',
  state?: Partial<FigureState>
): HTMLElement {
  const fig = document.createElement('figure');
  fig.className = 'doc-image';
  fig.dataset.imageId = imageId;
  if (kind === 'video') fig.dataset.kind = 'video';
  fig.setAttribute('contenteditable', 'false');

  fig.appendChild(createMediaElement(kind));

  writeFigure(fig, {
    layout: DEFAULT_LAYOUT,
    align: DEFAULT_ALIGN,
    width: DEFAULT_WIDTH,
    x: 0,
    y: 0,
    ...state,
  });
  return fig;
}

export function findFigure(root: HTMLElement, imageId: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`${FIGURE_SELECTOR}[data-image-id="${CSS.escape(imageId)}"]`);
}

export function allFigures(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FIGURE_SELECTOR));
}

/** The photo or video a node is part of, if any. */
export function figureAround(node: EventTarget | null): HTMLElement | null {
  if (!(node instanceof Node)) return null;
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest<HTMLElement>(FIGURE_SELECTOR) ?? null;
}

/** Can the app show this photo? A few kinds (HEIC, TIFF) it can't. */
export function canShowPhoto(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const finish = (shown: boolean) => {
      URL.revokeObjectURL(img.src);
      resolve(shown);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = URL.createObjectURL(file);
  });
}

function createMediaElement(kind: FigureKind): HTMLElement {
  if (kind === 'video') {
    const video = document.createElement('video');
    video.controls = true;
    // Enough to render a first frame and know the duration without pulling the
    // whole file; the rest streams over journal-media:// when the user hits play.
    video.preload = 'metadata';
    video.draggable = false;
    return video;
  }
  const img = document.createElement('img');
  img.alt = '';
  img.draggable = false;
  return img;
}

/** One entry's media, keyed by id — what `hydrateMedia` draws from. */
export interface MediaSource {
  /** `journal-media://<id>`, or absent while the bytes are still arriving. */
  url: string;
  kind: FigureKind;
  available: boolean;
}

/**
 * Point every placeholder at its file and apply its geometry.
 *
 * A figure whose bytes haven't reached this device yet (still downloading, or
 * added on another device that hasn't finished uploading) is flagged rather than
 * left as a broken image — the file is coming, and the next sync will fill it in.
 */
export function hydrateMedia(root: HTMLElement, byId: Map<string, MediaSource>): void {
  for (const fig of allFigures(root)) {
    const id = fig.dataset.imageId;
    if (!id) continue;

    const source = byId.get(id);
    const kind = source?.kind ?? figureKind(fig);

    // An entry written on another device may say "video" in its HTML while this
    // element was built as an image (or vice versa) — rebuild it to match.
    let element = fig.querySelector('img, video') as HTMLElement | null;
    const wanted = kind === 'video' ? 'VIDEO' : 'IMG';
    if (!element || element.tagName !== wanted) {
      element?.remove();
      element = createMediaElement(kind);
      fig.insertBefore(element, fig.firstChild);
    }
    if (kind === 'video') fig.dataset.kind = 'video';
    else delete fig.dataset.kind;
    // Converge on the canonical attribute, so entries written by the earlier
    // video build stop carrying both.
    delete fig.dataset.mediaKind;

    if (source?.available) {
      // Setting it again would restart a video that's playing.
      if (element.getAttribute('src') !== source.url) element.setAttribute('src', source.url);
      fig.classList.remove('doc-image-missing', 'doc-image-pending');
    } else {
      element.removeAttribute('src');
      // Known to exist but not here yet vs referenced and simply gone.
      fig.classList.toggle('doc-image-pending', source !== undefined);
      fig.classList.toggle('doc-image-missing', source === undefined);
    }

    fig.dataset.kindLabel = kind;
    (element as HTMLImageElement).draggable = false;
    fig.setAttribute('contenteditable', 'false');
    applyFigureStyle(fig);
  }
}

/** Marks text put back in the page's own colour: the browser can give text a colour, but not take one away. */
export const DEFAULT_COLOR = 'rgb(1, 2, 3)';

/** Read the editor surface back out as storable HTML (no srcs, no styles). */
export function serializeContent(root: HTMLElement): string {
  const clone = root.cloneNode(true) as HTMLElement;
  for (const fig of allFigures(clone)) {
    fig.className = 'doc-image';
    fig.removeAttribute('style');
    delete fig.dataset.kindLabel;
    const element = fig.querySelector('img, video');
    if (element) {
      element.removeAttribute('src');
      element.removeAttribute('style');
    }
  }
  // The page's own colour and font needn't be kept. (Chrome also writes them onto the words when two lines are joined.)
  for (const span of clone.querySelectorAll<HTMLElement>('span[style]')) {
    if (span.parentElement?.closest('[style*="color"]')) continue; // here they undo a colour around them
    for (const name of [...span.style]) {
      const value = span.style.getPropertyValue(name);
      if (value === DEFAULT_COLOR || value.startsWith('var(')) span.style.removeProperty(name);
    }
    if (!span.style.length) span.replaceWith(...span.childNodes);
  }
  return clone.innerHTML;
}

/**
 * The ids of the photos and videos in a document: the live editor, or stored
 * HTML (read through DOMParser, which builds an inert document where nothing loads).
 */
export function referencedImageIds(source: HTMLElement | string): Set<string> {
  const root = typeof source === 'string' ? new DOMParser().parseFromString(source, 'text/html').body : source;
  const ids = new Set<string>();
  for (const fig of allFigures(root)) {
    if (fig.dataset.imageId) ids.add(fig.dataset.imageId);
  }
  return ids;
}
