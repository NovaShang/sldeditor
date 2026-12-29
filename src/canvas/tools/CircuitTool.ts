/**
 * Adds a whole circuit to a busbar. What it is to feed is asked beside the
 * drawing (`FeederPicker`); a press on the drawing only says which busbar, and
 * one beside them all ends it.
 */

import { useEditorStore } from '../../store';
import { resetDraft, useCircuitDraft } from '../../store/circuit-draft';
import { isFeedingBus } from '../../lib/circuit-branches';
import { releasedOffCanvas } from '../touch';
import type { Tool, ToolContext } from './types';

/** So near a press means the busbar, on screen. */
const REACH_PX = 60;

function busAt(e: PointerEvent, ctx: ToolContext): string | null {
  const [x, y] = ctx.viewport.screenToSvg(e.clientX, e.clientY);
  const { internal } = useEditorStore.getState();
  let best: string | null = null;
  let least = REACH_PX / ctx.viewport.getViewport().scale;
  for (const [id, { geometry: g }] of internal.buses) {
    if (!isFeedingBus(internal, id)) continue;
    const [along, across] = g.axis === 'x' ? [x - g.at[0], y - g.at[1]] : [y - g.at[1], x - g.at[0]];
    const d = Math.hypot(Math.max(0, Math.abs(along) - g.span / 2), across);
    if (d < least) [best, least] = [id, d];
  }
  return best;
}

let pressed: number | null = null;

export const CircuitTool: Tool = {
  id: 'circuit',
  cursor: 'default',
  onDeactivate: () => {
    pressed = null;
    resetDraft();
  },
  onPointerDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    pressed = e.pointerId;
  },
  onPointerUp(e, ctx) {
    if (pressed !== e.pointerId) return;
    pressed = null;
    if (releasedOffCanvas(e, ctx)) return;
    const spot = busAt(e, ctx);
    if (spot) useCircuitDraft.setState({ spot, at: 0 });
    else useEditorStore.getState().setActiveTool('select');
  },
  onPointerCancel: () => {
    pressed = null;
  },
};
