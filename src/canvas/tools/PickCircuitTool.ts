/** In hand while the drawing is asked which circuit feeds a board: a press
 *  answers, a drag moves the view as ever. `usePickUpstream` turns it on. */

import { t } from '../../i18n';
import { useNotice } from '../../hooks/use-notice';
import { linkUpstream, circuitsToPick } from '../../components/shell/upstream';
import { useEditorStore } from '../../store';
import { usePickUpstream } from '../../store/pick-upstream';
import { hitElement, hitElementLabel, hitWire } from '../hit-test';
import { boxOf } from '../lit';
import type { Tool, ToolContext } from './types';

const TAP_PX = 6;
/** A press this near to a circuit means it, px. */
const NEAR_PX = { mouse: 12, touch: 26 };

let from: { x: number; y: number; tx: number; ty: number; target: EventTarget | null; moved: boolean } | null = null;

function circuitAt(e: PointerEvent, target: EventTarget | null, ctx: ToolContext): string | null {
  const { incomer } = usePickUpstream.getState();
  if (!incomer) return null;
  const circuits = circuitsToPick(incomer);
  const hit = hitElement(target) ?? hitElementLabel(target) ?? hitWire(target);
  const direct = hit && circuits.find((c) => c.ids.includes(hit));
  if (direct) return direct.upstreamId;
  const { internal } = useEditorStore.getState();
  const [x, y] = ctx.viewport.screenToSvg(e.clientX, e.clientY);
  let best: string | null = null;
  let least = NEAR_PX[e.pointerType === 'touch' ? 'touch' : 'mouse'] / ctx.viewport.getViewport().scale;
  for (const c of circuits) {
    for (const id of c.ids) {
      const b = boxOf(internal, id);
      if (!b) continue;
      const d = Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minY - y, 0, y - b.maxY));
      if (d < least) [best, least] = [c.upstreamId, d];
    }
  }
  return best;
}

export const PickCircuitTool: Tool = {
  id: 'pan',
  cursor: 'crosshair',
  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    const { tx, ty } = ctx.viewport.getViewport();
    from = { x: e.clientX, y: e.clientY, tx, ty, target: e.target, moved: false };
    e.preventDefault();
  },
  onPointerMove(e, ctx) {
    if (!from) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (!from.moved && Math.hypot(dx, dy) < TAP_PX) return;
    from.moved = true;
    ctx.viewport.setViewport({ tx: from.tx + dx, ty: from.ty + dy });
  },
  onPointerUp(e, ctx) {
    const press = from;
    from = null;
    if (!press || press.moved) return;
    const { incomer } = usePickUpstream.getState();
    const circuit = circuitAt(e, press.target, ctx);
    if (incomer && circuit) linkUpstream(incomer, circuit);
    else useNotice.getState().show(t('trace.notThis'), 4000);
  },
  onPointerCancel() {
    from = null;
  },
  onDeactivate() {
    from = null;
  },
};
