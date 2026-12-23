/**
 * Touch helpers shared by the drawing tools.
 *
 * On a phone held either way the editor shows one unified bottom bar whose
 * resting tool is Pan. Drawing tools stay until the user leaves them, as with
 * the mouse: the strip above the bar says what a finger does now and carries
 * the Done button (`TouchToolStrip`).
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

/** Leave a drawing tool for Pan on a phone. A row of wires or symbols leaves
 *  its last one selected; that is cleared, the user is done with it. A frame, a
 *  busbar or a note keeps the line that names it: naming it comes next. */
export function finishDrawingOnPhone(): void {
  const store = useEditorStore.getState();
  const repeated = store.activeTool === 'wire' || store.activeTool === 'place';
  store.setActiveTool('pan');
  if (repeated) store.clearSelection();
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
