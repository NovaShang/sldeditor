/**
 * Junction tool: a click puts a connection point where the ring shows it: on
 * the grid, or on a wire, which it then joins (the same landing the wire tool
 * uses). Where there is a connection point already (a pin, a busbar, another
 * junction) nothing is added; that one is selected instead. Two junctions on
 * one spot looked like one and could not be told apart again.
 */

import { useEditorStore } from '../../store';
import { endOwner } from '../../store/group-move';
import { releasedOffCanvas } from '../touch';
import { elementUnder, resolveDragTarget, toWireTarget, worldTolAt } from '../wire-drag';
import { publishWireTarget } from '../wire-target-bus';
import type { Tool, ToolContext } from './types';

const landingAt = (e: PointerEvent, ctx: ToolContext) =>
  resolveDragTarget(
    elementUnder(e.clientX, e.clientY),
    ctx.viewport.screenToSvg(e.clientX, e.clientY),
    worldTolAt(ctx, e.clientX, e.clientY),
  );

// A finger puts its point down on release (as in `PlaceTool`): the first one of
// a pinch leaves nothing behind, and one that slides sees where it will land.
let touchId: number | null = null;

const drop = () => {
  touchId = null;
  publishWireTarget(null);
};

function put(e: PointerEvent, ctx: ToolContext): void {
  const { spec, hosts, world } = landingAt(e, ctx);
  const store = useEditorStore.getState();
  // A point that is there already, with wires through it that are not on it.
  if ('end' in spec && hosts?.length) store.addJunction(world, hosts[0]);
  else if ('end' in spec) store.setSelection([endOwner(spec.end)]);
  else if ('onWire' in spec) store.addJunction(spec.at, spec.onWire);
  else store.addJunction(spec.junctionAt);
}

export const JunctionTool: Tool = {
  id: 'junction',
  cursor: 'crosshair',

  // The wire tool's pins and hit areas, so both land alike.
  onActivate(ctx) {
    ctx.hostEl.classList.add('tool-wire');
  },
  onDeactivate(ctx) {
    ctx.hostEl.classList.remove('tool-wire');
    drop();
  },

  onPointerMove(e, ctx) {
    if (e.pointerType !== 'touch' || e.pointerId === touchId) publishWireTarget(toWireTarget(landingAt(e, ctx)));
  },
  onPointerUp(e, ctx) {
    if (touchId === null || e.pointerId !== touchId) return;
    drop();
    if (!releasedOffCanvas(e, ctx)) put(e, ctx);
  },
  onPointerLeave: drop,
  onPointerCancel: drop,

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.pointerType === 'touch') {
      touchId = e.pointerId;
      return;
    }
    put(e, ctx);
    publishWireTarget(toWireTarget(landingAt(e, ctx)));
  },
};
