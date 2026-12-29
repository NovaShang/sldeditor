/**
 * An undo or a redo that leaves nothing of the drawing on screen: the copy the
 * view had gone to is no more, and one looks at an empty canvas. What the step
 * brought back comes into view, or else the drawing. As long as anything is to
 * be seen the view stays where it is.
 */

import { useEffect } from 'react';
import { scanCanvasCover } from '../components/canvas-cover';
import { targetBox } from '../health/present';
import { annotationBBox, type AnnBBox } from '../lib/annotation-geom';
import { hasContent, type DiagramFile } from '../model';
import { sheetRect } from '../model/sheet';
import { useEditorStore } from '../store';
import { FIT_CONTENT_SELECTOR, fitToContent, fitToWorldRect, visibleArea } from './fit-to-content';
import { revealBox } from './reveal';
import { getViewportApi } from './viewport-bus';

interface Item {
  id: string;
}

/** What `now` has that `was` had not, or had differently. */
function changedBoxes(was: DiagramFile, now: DiagramFile): AnnBBox[] {
  const { internal } = useEditorStore.getState();
  const changed = <T extends Item>(a: readonly T[] = [], b: readonly T[] = []): T[] => {
    if (a === b) return [];
    const old = new Map(a.map((x) => [x.id, x]));
    return b.filter((x) => old.get(x.id) !== x && JSON.stringify(old.get(x.id)) !== JSON.stringify(x));
  };
  const placed = Object.keys(now.layout ?? {}).filter(
    (id) => JSON.stringify(now.layout![id]) !== JSON.stringify(was.layout?.[id]),
  );
  const ids = new Set([
    ...changed(was.elements, now.elements).map((e) => e.id),
    ...changed(was.buses, now.buses).map((e) => e.id),
    ...changed(was.junctions, now.junctions).map((e) => e.id),
    ...placed,
  ]);
  const boxes: AnnBBox[] = [...ids].flatMap((id) => targetBox(internal, id) ?? []);
  boxes.push(...changed(was.annotations, now.annotations).map(annotationBBox));
  for (const s of changed(was.sheets, now.sheets)) {
    const { x, y, w, h } = sheetRect(s);
    boxes.push({ minX: x, minY: y, maxX: x + w, maxY: y + h });
  }
  // Wires last: moved with their ends they say nothing new.
  if (boxes.length === 0) {
    const old = new Set((was.wires ?? []).map((w) => JSON.stringify(w)));
    for (const w of now.wires ?? []) {
      if (old.has(JSON.stringify(w)) || !w.id) continue;
      for (const [x, y] of internal.wireRenders.get(w.id)?.path ?? []) boxes.push({ minX: x, minY: y, maxX: x, maxY: y });
    }
  }
  return boxes;
}

/** Something drawn is on screen, however little of it. */
export function anythingInView(root: Element): boolean {
  const view = root.getBoundingClientRect();
  const { covers } = scanCanvasCover(root, document.querySelector('.ole-selection-toolbar'));
  for (const node of root.querySelectorAll(FIT_CONTENT_SELECTOR)) {
    const r = node.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const [left, top, right, bottom] = [
      Math.max(r.left, view.left),
      Math.max(r.top, view.top),
      Math.min(r.right, view.right),
      Math.min(r.bottom, view.bottom),
    ];
    if (left > right || top > bottom) continue;
    // The inside of a frame or a sheet is empty canvas.
    const frame = node.matches('[data-annotation-id], [data-sheet-id]');
    if (frame && r.left < view.left && r.right > view.right && r.top < view.top && r.bottom > view.bottom) continue;
    if (covers.some((c) => c.left <= left && c.right >= right && c.top <= top && c.bottom >= bottom)) continue;
    return true;
  }
  return false;
}

function bringBack(was: DiagramFile): void {
  const root = document.querySelector('.ole-canvas-root');
  const api = getViewportApi();
  const now = useEditorStore.getState().diagram;
  if (!root || !api || !hasContent(now) || anythingInView(root)) return;
  const boxes = changedBoxes(was, now);
  if (boxes.length === 0) {
    fitToContent();
    return;
  }
  const box = {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
  const [w, h] = [box.maxX - box.minX, box.maxY - box.minY];
  const { x0, x1, y0, y1 } = visibleArea(root.getBoundingClientRect());
  const { scale } = api.getViewport();
  // At the zoom one has, unless it does not fit.
  if (w * scale <= x1 - x0 && h * scale <= y1 - y0) revealBox(box);
  else fitToWorldRect({ x: box.minX, y: box.minY, w: Math.max(w, 1), h: Math.max(h, 1) });
}

export function useUndoInView(): void {
  useEffect(() => {
    let raf = 0;
    const off = useEditorStore.subscribe((s, p) => {
      if (s.diagram === p.diagram) return;
      const undone = s.future.length === p.future.length + 1 && s.diagram === p.past.at(-1);
      const redone = s.past.length === p.past.length + 1 && s.future.length === p.future.length - 1 && s.diagram === p.future.at(-1);
      cancelAnimationFrame(raf);
      if (!undone && !redone) return;
      // Once it is drawn, and the panels of what was selected are gone.
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => bringBack(p.diagram));
      });
    });
    return () => {
      off();
      cancelAnimationFrame(raf);
    };
  }, []);
}
