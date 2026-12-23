/**
 * Junction tool: a click puts a connection point where the ring shows it: on
 * the grid, or on a wire, which it then joins (the same landing the wire tool
 * uses). Where there is a connection point already (a pin, a busbar, another
 * junction) nothing is added; that one is selected instead. Two junctions on
 * one spot looked like one and could not be told apart again.
 */

import { useEditorStore } from '../../store';
import { endOwner } from '../../store/group-move';
import { exitToPanOnPhone } from '../touch';
import { elementUnder, resolveDragTarget, toWireTarget, worldTolAt } from '../wire-drag';
import { publishWireTarget } from '../wire-target-bus';
import type { Tool, ToolContext } from './types';

const landingAt = (e: PointerEvent, ctx: ToolContext) =>
  resolveDragTarget(
    elementUnder(e.clientX, e.clientY),
    ctx.viewport.screenToSvg(e.clientX, e.clientY),
    worldTolAt(ctx, e.clientX, e.clientY),
  );

const clear = () => publishWireTarget(null);

export const JunctionTool: Tool = {
  id: 'junction',
  cursor: 'crosshair',

  // The wire tool's pins and hit areas, so both land alike.
  onActivate(ctx) {
    ctx.hostEl.classList.add('tool-wire');
  },
  onDeactivate(ctx) {
    ctx.hostEl.classList.remove('tool-wire');
    clear();
  },

  onPointerMove(e, ctx) {
    if (e.pointerType !== 'touch') publishWireTarget(toWireTarget(landingAt(e, ctx)));
  },
  onPointerLeave: clear,
  onPointerCancel: clear,

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const { spec } = landingAt(e, ctx);
    const store = useEditorStore.getState();
    if ('end' in spec) store.setSelection([endOwner(spec.end)]);
    else if ('onWire' in spec) store.addJunction(spec.at, spec.onWire);
    else store.addJunction(spec.junctionAt);
    if (e.pointerType !== 'touch') publishWireTarget(toWireTarget(landingAt(e, ctx)));
    exitToPanOnPhone();
  },
};
