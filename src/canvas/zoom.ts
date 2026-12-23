/** The zoom commands of the view toolbar and the keyboard. */

import { targetBox } from '../health/present';
import { useEditorStore } from '../store';
import { annotationBBox, type AnnBBox } from '../lib/annotation-geom';
import { fitToContent, fitToWorldRect } from './fit-to-content';
import { FULL_SIZE } from './full-size';
import { getViewportApi } from './viewport-bus';

/** Stops of the zoom buttons, as shown (1 = 100%). */
const ZOOM_STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => z * FULL_SIZE);
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;

/** Apply a target scale, anchored at the canvas viewport center. */
export function zoomTo(target: number): void {
  const api = getViewportApi();
  const root = document.querySelector('.ole-canvas-root');
  if (!api || !root) return;
  const { width, height } = root.getBoundingClientRect();
  const [cx, cy] = [width / 2, height / 2];
  const vp = api.getViewport();
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, target));
  const ratio = scale / vp.scale;
  api.setViewport({ tx: cx - (cx - vp.tx) * ratio, ty: cy - (cy - vp.ty) * ratio, scale });
}

export function zoomIn(): void {
  const cur = getViewportApi()?.getViewport().scale;
  if (cur !== undefined) zoomTo(ZOOM_STEPS.find((z) => z > cur + 1e-6) ?? MAX_SCALE);
}

export function zoomOut(): void {
  const cur = getViewportApi()?.getViewport().scale;
  if (cur !== undefined) zoomTo(ZOOM_STEPS.filter((z) => z < cur - 1e-6).at(-1) ?? MIN_SCALE);
}

/** Room around the selection, drawing units. */
const AROUND = 20;
/** A single small symbol does not fill the screen. */
const MAX_SELECTION_SCALE = 2.5 * FULL_SIZE;

/** The box around what is selected, drawing units. */
export function selectionBounds(): AnnBBox | null {
  const { internal, diagram, selection, selectedAnnotations, selectedWire } = useEditorStore.getState();
  const path = selectedWire ? (internal.wireRenders.get(selectedWire)?.path ?? []) : [];
  const boxes = [
    ...selection.flatMap((id) => targetBox(internal, id) ?? []),
    ...(diagram.annotations ?? []).filter((a) => selectedAnnotations.includes(a.id)).map(annotationBBox),
    ...path.map(([x, y]) => ({ minX: x, minY: y, maxX: x, maxY: y })),
  ];
  if (!boxes.length) return null;
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

/** Fit what is selected, or the whole drawing when nothing is. */
export function fitSelection(): void {
  const b = selectionBounds();
  if (!b) {
    fitToContent();
    return;
  }
  const [w, h] = [b.maxX - b.minX + 2 * AROUND, b.maxY - b.minY + 2 * AROUND];
  fitToWorldRect({ x: b.minX - AROUND, y: b.minY - AROUND, w, h }, MAX_SELECTION_SCALE);
}

/** What a key press means for the zoom, by the character it types where the
 *  layout has one of its own (+ and - lie elsewhere on every keyboard) and by
 *  the place of the digit (a French keyboard needs Shift to type one). */
export function zoomCommand(e: KeyboardEvent): (() => void) | null {
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    if (e.key === '+' || e.key === '=') return zoomIn;
    if (e.key === '-' || e.key === '_' || e.key === '−') return zoomOut;
    if (!e.shiftKey && (e.key === '0' || digit === '0')) return () => zoomTo(FULL_SIZE);
    return null;
  }
  if (!e.shiftKey || e.altKey || e.metaKey || e.ctrlKey || !e.code.startsWith('Digit')) return null;
  if (digit === '1') return fitToContent;
  if (digit === '2') return fitSelection;
  return null;
}
