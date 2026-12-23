/**
 * Where the mouse is, for what the keyboard puts at the mouse: quick insert,
 * paste.
 */

import { visibleArea } from './fit-to-content';
import { getViewportApi } from './viewport-bus';

let last: [number, number] | null = null;

/** Follow the pointer; returns how to stop. */
export function trackPointer(): () => void {
  const onMove = (e: PointerEvent) => {
    last = [e.clientX, e.clientY];
  };
  // A finger that taps does not move.
  const events = ['pointermove', 'pointerdown'] as const;
  for (const e of events) window.addEventListener(e, onMove, { passive: true, capture: true });
  return () => {
    for (const e of events) window.removeEventListener(e, onMove, true);
  };
}

const canvas = () => (typeof document === 'undefined' ? null : document.querySelector('.ole-canvas-root'));

/** The pointer in client coordinates while it is on the drawing itself, not on
 *  a panel over it. */
export function pointerOnCanvas(): [number, number] | null {
  const root = canvas();
  if (!root || !last) return null;
  const r = root.getBoundingClientRect();
  if (last[0] < r.left || last[0] > r.right || last[1] < r.top || last[1] > r.bottom) return null;
  // Without layout (tests) there is nothing to ask.
  const top = document.elementFromPoint?.(...last);
  return top && !root.contains(top) ? null : last;
}

/** The middle of what the panels leave free, in client coordinates. */
export function middleOfCanvas(): [number, number] | null {
  const root = canvas();
  if (!root) return null;
  const r = root.getBoundingClientRect();
  const { x0, x1, y0, y1 } = visibleArea(r);
  return [r.left + (x0 + x1) / 2, r.top + (y0 + y1) / 2];
}

/** The point of the drawing at `client`, else under the pointer, else in the
 *  middle of the view. */
export function drawingPoint(client?: readonly [number, number]): [number, number] | null {
  const at = client ?? pointerOnCanvas() ?? middleOfCanvas();
  const api = getViewportApi();
  return at && api ? api.screenToSvg(at[0], at[1]) : null;
}
