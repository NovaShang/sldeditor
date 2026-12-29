/**
 * Show something that is selected from elsewhere (the outline, a duplicate that
 * landed outside the view): the view slides so that it stands in the middle of
 * what is free of panels, and it lights up once. A view that shows it already
 * stays where it is.
 */

import type { AnnBBox } from '../lib/annotation-geom';
import { boxOf, noteBox } from './lit';
import { scanCanvasCover } from '../components/canvas-cover';
import { resolveLabelFontSize } from '../lib/element-labels';
import { usePanels } from '../hooks/use-panels';
import { useEditorStore } from '../store';
import { annotationBBox } from '../lib/annotation-geom';
import { visibleArea } from './fit-to-content';
import { getViewportApi } from './viewport-bus';

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const SLIDE_MS = 260;
/** Closer to an edge or a panel than this is not shown well. */
const AIR_PX = 24;

let sliding = 0;
let inSlide = false;

/** A slide is under way: it already goes to where the selection shows. */
export const isSliding = (): boolean => inSlide;

/** Slide the view, unless the user prefers less motion; anything else that
 *  moves the view ends it. */
export function slideTo(tx: number, ty: number): void {
  const api = getViewportApi();
  if (!api) return;
  cancelAnimationFrame(sliding);
  inSlide = false;
  const from = api.getViewport();
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    api.setViewport({ tx, ty });
    return;
  }
  const start = performance.now();
  let set = from;
  const step = (now: number) => {
    const v = api.getViewport();
    if (v.tx !== set.tx || v.ty !== set.ty || v.scale !== set.scale) {
      inSlide = false;
      return;
    }
    const t = Math.min(1, Math.max(0, now - start) / SLIDE_MS);
    const k = 1 - (1 - t) ** 3;
    set = { ...from, tx: from.tx + (tx - from.tx) * k, ty: from.ty + (ty - from.ty) * k };
    api.setViewport(set);
    if (t < 1) sliding = requestAnimationFrame(step);
    else inSlide = false;
  };
  inSlide = true;
  sliding = requestAnimationFrame(step);
}

/** The largest part of `area` left when each of `covers` takes a side of it. */
export function freeOf(area: Box, covers: readonly Box[]): Box {
  const size = (b: Box) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
  return [...covers]
    .sort((a, b) => size(b) - size(a))
    .reduce((free, c) => {
      if (c.left >= free.right || c.right <= free.left || c.top >= free.bottom || c.bottom <= free.top) return free;
      return [
        { ...free, left: c.right },
        { ...free, right: c.left },
        { ...free, top: c.bottom },
        { ...free, bottom: c.top },
      ].reduce((p, q) => (size(q) > size(p) ? q : p));
    }, area);
}

/** All of these together; wires as well. */
function boxOfAll(ids: readonly string[]): AnnBBox | null {
  const { internal } = useEditorStore.getState();
  const boxes = ids.flatMap((id) => boxOf(internal, id) ?? []);
  if (!boxes.length) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/** Bring these into view, together. */
export function reveal(ids: readonly string[]): void {
  const box = boxOfAll(ids);
  if (box) revealBox(box);
}

/** From this height on, px, the names beside a symbol are read easily. */
const READABLE_PX = 11;

/** Bring these into view and close enough to read what is printed there. With
 *  the table open their row is marked as well (`TableView`). */
export function showOnDrawing(ids: readonly string[]): void {
  const { mainView, tableGoal } = usePanels.getState();
  if (mainView === 'table' && ids[0]) usePanels.setState({ tableGoal: { id: ids[0], key: (tableGoal?.key ?? 0) + 1 } });
  const { internal, diagram } = useEditorStore.getState();
  const box = ids.map((id) => boxOf(internal, id)).find((b) => b !== null);
  if (box) {
    comeCloser(box);
    return reveal(ids);
  }
  const note = noteBox(diagram, ids[0]);
  if (!note) return;
  comeCloser(note);
  revealBox(note);
}

/** So close that what is printed there can be read, but no closer than the
 *  height in `room`, px, takes all of it. */
export function comeCloser(box: AnnBBox, room = Infinity): void {
  const api = getViewportApi();
  if (!api) return;
  const { tx, ty, scale } = api.getViewport();
  const want = READABLE_PX / resolveLabelFontSize(useEditorStore.getState().diagram.meta?.labelFontSize);
  const closer = Math.min(want, room / Math.max(1, box.maxY - box.minY)) / scale;
  if (closer <= 1.05) return;
  // Around itself, so that the slide starts from where it was seen.
  const [x, y] = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
  api.setViewport({ scale: scale * closer, tx: tx + x * scale * (1 - closer), ty: ty + y * scale * (1 - closer) });
}

/** The height that is free of panels, px, less the air at both ends. */
export function freeHeight(except: Element | null = null): number {
  const root = document.querySelector('.ole-canvas-root');
  if (!root) return Infinity;
  const { left, top, right, bottom } = root.getBoundingClientRect();
  const free = freeOf({ left, top, right, bottom }, scanCanvasCover(root, except).covers);
  return Math.max(60, free.bottom - free.top - 2 * AIR_PX);
}

/** Bring all of these into view together, notes and frames as well. A view that
 *  has them all stays, and none is made larger than it was. */
export function showAll(ids: readonly string[]): void {
  const { internal, diagram } = useEditorStore.getState();
  const notes = new Map((diagram.annotations ?? []).map((a) => [a.id, a]));
  const boxes = ids.flatMap((id) => {
    const note = notes.get(id);
    return (note ? annotationBBox(note) : boxOf(internal, id)) ?? [];
  });
  const api = getViewportApi();
  const root = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  if (!boxes.length || !api || !root) return;
  if (boxes.length === 1 && !notes.has(ids[0])) return showOnDrawing(ids);
  const [x, y] = [Math.min(...boxes.map((b) => b.minX)), Math.min(...boxes.map((b) => b.minY))];
  const [x1, y1] = [Math.max(...boxes.map((b) => b.maxX)), Math.max(...boxes.map((b) => b.maxY))];
  const { left, top, right, bottom } = root;
  const canvas = document.querySelector('.ole-canvas-root')!;
  const free = freeOf({ left, top, right, bottom }, scanCanvasCover(canvas, null).covers);
  const { tx, ty, scale } = api.getViewport();
  const px = (v: number, o: number, t: number) => o + t + v * scale;
  if (px(x, left, tx) >= free.left && px(x1, left, tx) <= free.right && px(y, top, ty) >= free.top && px(y1, top, ty) <= free.bottom) return;
  const [w, h] = [free.right - free.left - 2 * AIR_PX, free.bottom - free.top - 2 * AIR_PX];
  if (w <= 0 || h <= 0) return;
  const k = Math.min(scale, w / Math.max(1, x1 - x), h / Math.max(1, y1 - y));
  api.setViewport({
    scale: k,
    tx: (free.left + free.right) / 2 - left - (k * (x + x1)) / 2,
    ty: (free.top + free.bottom) / 2 - top - (k * (y + y1)) / 2,
  });
}

/** Bring a part of the drawing into view, clear of panels: to the middle of what
 *  is free of them, or with `nearest` no further than it takes. `except` lies
 *  over it on purpose. */
export function revealBox(
  world: { minX: number; minY: number; maxX: number; maxY: number },
  { except = document.querySelector('.ole-selection-toolbar'), nearest = false }: { except?: Element | null; nearest?: boolean } = {},
): void {
  const api = getViewportApi();
  const root = document.querySelector('.ole-canvas-root');
  if (!api || !root) return;
  // A plain object: a DOMRect cannot be spread.
  const { left, top, right, bottom } = root.getBoundingClientRect();
  const r: Box = { left, top, right, bottom };
  const { tx, ty, scale } = api.getViewport();
  const box: Box = {
    left: r.left + tx + scale * world.minX,
    right: r.left + tx + scale * world.maxX,
    top: r.top + ty + scale * world.minY,
    bottom: r.top + ty + scale * world.maxY,
  };
  // The bar beside the selection finds its place once the view has come to rest.
  const { covers } = scanCanvasCover(root, except);
  const near = (c: Box) =>
    box.left < c.right + AIR_PX && box.right > c.left - AIR_PX && box.top < c.bottom + AIR_PX && box.bottom > c.top - AIR_PX;
  const inside =
    box.left >= r.left + AIR_PX && box.right <= r.right - AIR_PX && box.top >= r.top + AIR_PX && box.bottom <= r.bottom - AIR_PX;
  if (inside && !covers.some(near)) return;
  const free = freeOf(r, covers);
  if (nearest) {
    const into = (lo: number, hi: number, min: number, max: number) =>
      lo < min + AIR_PX ? min + AIR_PX - lo : hi > max - AIR_PX ? max - AIR_PX - hi : 0;
    slideTo(tx + into(box.left, box.right, free.left, free.right), ty + into(box.top, box.bottom, free.top, free.bottom));
    return;
  }
  slideTo(
    tx + (free.left + free.right - box.left - box.right) / 2,
    ty + (free.top + free.bottom - box.top - box.bottom) / 2,
  );
}

/** All of it where it can be read whole; else its first, near enough. */
function revealToRead(ids: readonly string[]): void {
  const box = boxOfAll(ids);
  if (!box) return;
  const least = (0.8 * READABLE_PX) / resolveLabelFontSize(useEditorStore.getState().diagram.meta?.labelFontSize);
  const whole = freeHeight() / Math.max(1, box.maxY - box.minY) >= least;
  const shown = whole ? ids : ids.slice(0, 1);
  comeCloser(whole ? box : boxOfAll(shown)!, whole ? freeHeight() : Infinity);
  reveal(shown);
}

/** Once what the selection opens (the property panel) is on the page. */
export function revealSoon(ids: readonly string[], opts: { flash?: boolean; readable?: boolean } = {}): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (opts.readable) revealToRead(ids);
      else reveal(ids);
      if (opts.flash) flash(ids);
    }),
  );
}

/** Slide a point of the drawing into the middle of what is free of panels,
 *  counting those its selection opens. */
export function centerSoon(world: readonly [number, number]): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const api = getViewportApi();
      const rect = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
      if (!api || !rect || rect.width === 0) return;
      const { x0, x1, y0, y1 } = visibleArea(rect);
      const { scale } = api.getViewport();
      slideTo((x0 + x1) / 2 - scale * world[0], (y0 + y1) / 2 - scale * world[1]);
    }),
  );
}

// ---- Lighting up -----------------------------------------------------------

export interface Flash {
  ids: readonly string[];
  /** Another one each time, also for the same thing. */
  key: number;
}

let lit: Flash | null = null;
let seq = 0;
const listeners = new Set<() => void>();

export function flash(ids: readonly string[] | null): void {
  lit = ids && { ids, key: ++seq };
  for (const l of listeners) l();
}
export const getFlash = (): Flash | null => lit;
export function subscribeFlash(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
