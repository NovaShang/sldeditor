/**
 * Adds a whole circuit (breaker, cable, load) at the end of a busbar. The
 * pointer only says which busbar; its place there, and everything else, is
 * worked out (`planCircuit`) and shown before the press.
 */

import { useEditorStore } from '../../store';
import { useCircuitDraft } from '../../store/circuit-draft';
import { releasedOffCanvas } from '../touch';
import type { Tool, ToolContext } from './types';

let place: (() => void) | null = null;
/** The interface knows the names, in the user's language: it does the adding. */
export function onPlaceCircuit(fn: (() => void) | null): void {
  place = fn;
}

function aim(e: PointerEvent, ctx: ToolContext): void {
  const [x, y] = ctx.viewport.screenToSvg(e.clientX, e.clientY);
  let best: string | null = null;
  let least = Infinity;
  for (const [id, { geometry: g }] of useEditorStore.getState().internal.buses) {
    const [along, across] = g.axis === 'x' ? [x - g.at[0], y - g.at[1]] : [y - g.at[1], x - g.at[0]];
    const d = Math.hypot(Math.max(0, Math.abs(along) - g.span / 2), across);
    if (d < least) [best, least] = [id, d];
  }
  if (useCircuitDraft.getState().busId !== best) useCircuitDraft.setState({ busId: best });
}

let pressed: number | null = null;

export const CircuitTool: Tool = {
  id: 'circuit',
  cursor: 'copy',
  onActivate: () => useCircuitDraft.setState({ busId: null }),
  onDeactivate: () => {
    pressed = null;
  },
  onPointerMove: aim,
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    e.preventDefault();
    aim(e, ctx);
    pressed = e.pointerId;
  },
  onPointerUp(e, ctx) {
    if (pressed !== e.pointerId) return;
    pressed = null;
    if (!releasedOffCanvas(e, ctx)) place?.();
  },
  onPointerCancel: () => {
    pressed = null;
  },
};
