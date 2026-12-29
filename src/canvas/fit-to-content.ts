/**
 * Fit-to-content viewport reset, shared by the explicit "fit" button in
 * the settings card and the automatic reset that fires on first mount / after
 * loading a file.
 *
 * Bounds come from the live DOM — every node matching `FIT_CONTENT_SELECTOR`
 * — so the canvas must already have rendered the diagram. `fitToContentSoon`
 * defers via rAF until that's true (typical use: store update → next frame
 * fit).
 */

import { getViewportApi } from './viewport-bus';
import { FULL_SIZE } from './full-size';
import type { ViewportApi } from './useViewport';
import { BREAKPOINTS } from '../hooks/editor-tier';
import { isCoarsePointer } from '../hooks/use-media-query';

/** Air around the fitted drawing. */
const FIT_PADDING_PX = 24;
const PHONE_SIDE_PADDING_PX = 12;
/** Clearance kept between the fitted drawing and the toolbar under it, and the
 *  bars over it (the cards beside the drawing begin at 72 px). */
const CHROME_GAP_PX = 12;
const TOP_CHROME_GAP_PX = 36;
/** On a phone, with the numbers that stand over several sheets (`SheetCaptions`). */
const CAPTION_GAP_PX = 24;
/** Panels that leave less width than this between them are not counted. */
const MIN_FREE_PX = 360;
const MIN_SCALE = 0.1;
/** A fit never zooms in past 100%: a lone symbol filling the screen reads as a
 *  bug, not as "the whole drawing". */
const MAX_FIT_SCALE = FULL_SIZE;
const READY_RETRY_FRAMES = 8;

/**
 * Everything that is *drawn*, as opposed to editor chrome (selection halos,
 * handles, previews, ghosts): devices, buses, junctions and terminals (all
 * tagged `data-element-id`), wires, element label blocks, wire labels and
 * free annotations (title blocks, frames, legends, tables).
 *
 * The fit used to match `[data-element-id]` alone, so a drawing whose
 * annotations reach far past its devices was framed at a fraction of its
 * extent — and the canvas disagreed with the export frame, which has always
 * counted labels and annotations (`computeContentBbox` in export-image.ts).
 * A layer that adds a new kind of drawn object must tag it with one of these
 * attributes (or extend this list) for Fit view to see it.
 *
 * Drawing sheets count too: a fit that crops the frame shows a page with its
 * title block cut off. Their `[data-sheet-id]` group holds the paper-sized
 * border plus hit shapes of the same geometry (the border grab band is a
 * few screen px of stroke at most, even in a browser whose client rects
 * count strokes), so it measures the paper, not a padded hit box.
 */
export const FIT_CONTENT_SELECTOR = [
  '[data-element-id]',
  '[data-wire-id]',
  '[data-element-label]',
  '[data-wire-label]',
  '[data-annotation-id]',
  '[data-sheet-id]',
  '[data-contact-index]',
].join(', ');

export interface ScreenBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Union of client rects, skipping degenerate (0×0) ones — unmeasured or
 * empty nodes. A horizontal wire is 0 tall but still counts. Null when
 * nothing measurable remains.
 */
export function unionRects(
  rects: Iterable<Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>>,
): ScreenBounds | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const r of rects) {
    if (r.width === 0 && r.height === 0) continue;
    if (r.left < left) left = r.left;
    if (r.top < top) top = r.top;
    if (r.right > right) right = r.right;
    if (r.bottom > bottom) bottom = r.bottom;
  }
  return left === Infinity ? null : { left, top, right, bottom };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sidePadding(width: number): number {
  return width < BREAKPOINTS.dense && isCoarsePointer() ? PHONE_SIDE_PADDING_PX : FIT_PADDING_PX;
}

/** The zoom each viewport's last fit chose. */
const fitScales = new WeakMap<ViewportApi, number>();

/** Whether the view still has the zoom a fit gave it, i.e. the user has not
 *  zoomed by hand since. Panning does not count. */
export function isAtFitScale(api: ViewportApi): boolean {
  const fitted = fitScales.get(api);
  return fitted !== undefined && Math.abs(api.getViewport().scale / fitted - 1) < 1e-6;
}

function getCanvasRoot(): HTMLElement | null {
  return document.querySelector('.ole-canvas-root');
}

/**
 * The horizontal span of the canvas that is not covered by a docked panel, in
 * canvas-local px: anything in the document tagged `data-ole-occludes`, the
 * editor's own open checks panel as well as a side panel of the host app (a
 * chat, a parts list) that floats over the editor. A panel counts against the
 * side it sits on, so fitting or jumping to an element never parks it
 * underneath the list the user is reading.
 *
 * The attribute is public API for hosts (docs/api.md). It is measured at the
 * moment of the fit, so there is no width to keep in sync: a panel that is
 * closed, off the canvas or as wide as a phone screen simply does not count.
 * (A panel along the BOTTOM is `data-ole-bottom-chrome`, see `visibleBand`.)
 */
export function visibleSpan(rect: DOMRect): { x0: number; x1: number } {
  let left = rect.left;
  let right = rect.right;
  const twiceMid = rect.left + rect.right;
  for (const el of document.querySelectorAll('[data-ole-occludes]')) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.bottom < rect.top || r.top > rect.bottom) continue;
    // From edge to edge: on neither side.
    if (r.left <= rect.left && r.right >= rect.right) continue;
    if (r.left + r.right > twiceMid) right = Math.min(right, r.left);
    else left = Math.max(left, r.right);
  }
  // Hardly anything left between them (small windows): ignore them rather
  // than squeeze the drawing into a sliver.
  if (right - left < Math.min(rect.width / 2, MIN_FREE_PX)) return { x0: 0, x1: rect.width };
  return { x0: left - rect.left, x1: right - rect.left };
}

/**
 * The vertical band a fit may use, in canvas-local px, padding included: the
 * bottom edge comes up to clear the bottom toolbar row (every piece tagged
 * `data-ole-bottom-chrome` in the canvas's lower half). The main toolbar's
 * hint pill stacks above it in the same column, so a piece whose parent is a
 * short column counts with the whole column. Fit used to centre on the full
 * height and park the bottom rail and coil pins under the toolbar.
 */
function visibleBand(rect: DOMRect): { y0: number; y1: number } {
  let bottom = rect.bottom;
  for (const el of document.querySelectorAll('[data-ole-bottom-chrome]')) {
    let r = el.getBoundingClientRect();
    const col = el.parentElement?.getBoundingClientRect();
    if (col && col.height > r.height && col.height < rect.height / 2) r = col;
    if (r.height === 0 || r.right < rect.left || r.left > rect.right) continue;
    if (r.top < rect.top + rect.height / 2 || r.top > rect.bottom) continue;
    bottom = Math.min(bottom, r.top - CHROME_GAP_PX);
  }
  let y0 = FIT_PADDING_PX;
  for (const el of document.querySelectorAll('[data-ole-top-chrome]')) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.right < rect.left || r.left > rect.right) continue;
    if (r.bottom < rect.top || r.top > rect.top + rect.height / 2) continue;
    const captions = document.querySelectorAll('.ole-canvas-root [data-sheet-id]').length > 1;
    const gap = rect.width >= BREAKPOINTS.dense ? TOP_CHROME_GAP_PX : captions ? CAPTION_GAP_PX : CHROME_GAP_PX;
    y0 = Math.max(y0, r.bottom + gap - rect.top);
  }
  const y1 = Math.min(rect.height - FIT_PADDING_PX, bottom - rect.top);
  // The window beside the drawing reaches past the middle. What is left over
  // it is used where a drawing can still be read there.
  const side = document.querySelector('.ole-side-room > .ole-side')?.getBoundingClientRect();
  const over = side?.height ? side.top - CHROME_GAP_PX - rect.top : y1;
  if (over < y1 && over - y0 >= rect.height / 4) return { y0, y1: over };
  // Too little left (tiny editors): ignore the chrome rather than squeeze.
  if (y1 - y0 < rect.height / 3) return { y0: FIT_PADDING_PX, y1: rect.height - FIT_PADDING_PX };
  return { y0, y1 };
}

/** The part of the canvas nothing lies over, in canvas-local px. */
export function visibleArea(rect: DOMRect): { x0: number; x1: number; y0: number; y1: number } {
  return { ...visibleSpan(rect), ...visibleBand(rect) };
}

/**
 * Fit the whole rendered drawing to the viewport with padding. Falls back to a
 * centered 100% reset when the canvas is empty. Returns false if the
 * viewport / canvas isn't ready yet.
 */
export function fitToContent(): boolean {
  const api = getViewportApi();
  const root = getCanvasRoot();
  if (!api || !root) return false;
  return fitToContentWith(api, root);
}

/**
 * The fit itself, against an explicit viewport + canvas root. `fitToContent`
 * above resolves both from the editor's module-level singletons; the viewer
 * owns its own pair (several viewers may share a page) and calls this.
 */
export function fitToContentWith(api: ViewportApi, root: HTMLElement): boolean {
  const rect = root.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const nodes = root.querySelectorAll(FIT_CONTENT_SELECTOR);
  if (nodes.length === 0) {
    const { x0, x1 } = visibleSpan(rect);
    api.setViewport({ tx: (x0 + x1) / 2, ty: rect.height / 2, scale: FULL_SIZE });
    fitScales.set(api, api.getViewport().scale);
    return true;
  }
  const bounds = unionRects(
    Array.from(nodes, (n) => n.getBoundingClientRect()),
  );
  if (!bounds) return false;
  const { left: minX, top: minY, right: maxX, bottom: maxY } = bounds;
  const [ax, ay] = api.screenToSvg(minX, minY);
  const [bx, by] = api.screenToSvg(maxX, maxY);
  const contentW = Math.max(bx - ax, 1);
  const contentH = Math.max(by - ay, 1);
  const { x0, x1 } = visibleSpan(rect);
  const { y0, y1 } = visibleBand(rect);
  const targetScale = clamp(
    Math.min((x1 - x0 - sidePadding(rect.width) * 2) / contentW, (y1 - y0) / contentH),
    MIN_SCALE,
    MAX_FIT_SCALE,
  );
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2;
  api.setViewport({
    tx: (x0 + x1) / 2 - targetScale * cx,
    ty: (y0 + y1) / 2 - targetScale * cy,
    scale: targetScale,
  });
  fitScales.set(api, api.getViewport().scale);
  return true;
}

/**
 * Pan so a world point sits in the middle of the viewport, keeping the zoom.
 * Used to jump to an off-page connector's partner. Returns false when the
 * viewport isn't mounted.
 */
export function centerOnWorld(world: readonly [number, number]): boolean {
  const api = getViewportApi();
  const root = getCanvasRoot();
  if (!api || !root) return false;
  const rect = root.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const { scale } = api.getViewport();
  const { x0, x1 } = visibleSpan(rect);
  const { y0, y1 } = visibleBand(rect);
  api.setViewport({
    tx: (x0 + x1) / 2 - scale * world[0],
    ty: (y0 + y1) / 2 - scale * world[1],
  });
  return true;
}

/**
 * Run `fitToContent` after the next paint, retrying for a few frames in case
 * the canvas hasn't mounted yet (initial mount race) or the diagram has
 * just been swapped and the new DOM nodes aren't yet attached.
 */
export function fitToContentSoon(): void {
  soon(fitToContent);
}

/** Try `fit` on the next frames until the canvas is there for it. */
export function soon(fit: () => boolean): void {
  let frames = READY_RETRY_FRAMES;
  const tick = () => {
    if (fit()) return;
    if (--frames > 0) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Fit a world rectangle (e.g. one drawing sheet) into the visible part of the
 * canvas with padding, leaving room for docked panels like `fitToContent`.
 * Returns false when the viewport isn't mounted.
 */
export function fitToWorldRect(
  rect: { x: number; y: number; w: number; h: number },
  maxScale: number = MAX_FIT_SCALE,
): boolean {
  const api = getViewportApi();
  const root = api && getCanvasRoot();
  if (!api || !root) return false;
  const box = root.getBoundingClientRect();
  if (box.width === 0 || box.height === 0 || rect.w <= 0 || rect.h <= 0) return false;
  const { x0, x1 } = visibleSpan(box);
  const { y0, y1 } = visibleBand(box);
  const scale = clamp(
    Math.min((x1 - x0 - sidePadding(box.width) * 2) / rect.w, (y1 - y0) / rect.h),
    MIN_SCALE,
    maxScale,
  );
  // Where the smallest zoom does not get all of it in, the numbers over the
  // sheets come first.
  const down = clamp((scale * rect.h - (y1 - y0)) / 2, 0, CAPTION_GAP_PX - CHROME_GAP_PX);
  api.setViewport({
    tx: (x0 + x1) / 2 - scale * (rect.x + rect.w / 2),
    ty: (y0 + y1) / 2 - scale * (rect.y + rect.h / 2) + down,
    scale,
  });
  fitScales.set(api, api.getViewport().scale);
  return true;
}
