/**
 * Touch helpers shared by the drawing tools.
 *
 * On a phone held either way the editor shows one unified bottom bar whose
 * resting tool is Pan. Tools that make one thing (busbar, junction, shapes)
 * drop back to it after each use. Wire and Place are what people repeat, so
 * they stay until the user leaves them: the strip above the bar says what a
 * finger does now and carries the Done button (`TouchToolStrip`).
 */

import { useEditorStore } from '../store';
import { BREAKPOINTS } from '../hooks/editor-tier';
import { isCoarsePointer } from '../hooks/use-media-query';
import type { ToolContext } from './tools/types';

/** A phone, upright or sideways. A tablet's short side is wider than this. */
export function isPhoneUx(): boolean {
  if (!isCoarsePointer()) return false;
  return Math.min(window.innerWidth, window.innerHeight) < BREAKPOINTS.dense;
}

export function exitToPanOnPhone(): void {
  if (!isPhoneUx()) return;
  useEditorStore.getState().setActiveTool('pan');
}

/** Leave a drawing tool for Pan on a phone. What was just drawn is still
 *  selected; clear it, or its property sheet would slide over the drawing the
 *  moment the user is done. A tap on the object brings the sheet up. */
export function finishDrawingOnPhone(): void {
  const store = useEditorStore.getState();
  store.setActiveTool('pan');
  store.clearSelection();
}

/** The pointer was released over something that is not the canvas (a toolbar, a
 *  sheet): nothing should be drawn underneath it. */
export function releasedOffCanvas(e: PointerEvent, ctx: ToolContext): boolean {
  if (typeof document.elementFromPoint !== 'function') return false;
  const under = document.elementFromPoint(e.clientX, e.clientY);
  if (under) return !ctx.hostEl.contains(under);
  // Nothing there at all: outside the window.
  const { clientX: x, clientY: y } = e;
  return x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;
}
