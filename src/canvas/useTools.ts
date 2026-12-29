/**
 * Wires the active tool's pointer/key handlers onto the canvas host. Re-runs
 * on tool change to call `onDeactivate` for the old and `onActivate` for the
 * new — that's where tools install/remove their per-mode state (e.g. WireTool
 * adding `.tool-wire` to reveal terminals).
 */

import { useEffect, type RefObject } from 'react';
import { useEditorStore } from '../store';
import { usePickUpstream } from '../store/pick-upstream';
import { TOOLS } from './tools';
import { PickCircuitTool } from './tools/PickCircuitTool';
import type { ToolContext } from './tools';
import type { ViewportApi } from './useViewport';
import { isInTextEntry } from '../lib/text-entry';
import { cancelGesture, isGesturePointer, isPressed, TOUCH_SLOP_PX, trackGesture } from './gesture';
import { releasedOffCanvas } from './touch';
import { isCoarsePointer } from '../hooks/use-media-query';
import { touchRunner } from './touch-runner';

export function useTools(
  hostRef: RefObject<HTMLDivElement | null>,
  viewport: ViewportApi,
): void {
  // The library is open and nothing is picked from it: the mouse works on the
  // drawing as usual. On touch the picker covers the canvas.
  const activeTool = useEditorStore((s) =>
    s.activeTool === 'place' && !s.placeKind && !isCoarsePointer() ? 'select' : s.activeTool,
  );
  const readOnly = useEditorStore((s) => s.readOnly);
  const picking = usePickUpstream((s) => s.picking);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // In read-only mode only the pan tool is ever attached, regardless of the
    // (possibly persisted) activeTool — this is the single choke point that
    // keeps Select/Wire/Place/Bus/Junction/Text off the canvas.
    const toolId = readOnly ? 'pan' : activeTool;
    const tool = readOnly ? TOOLS.pan : picking ? PickCircuitTool : TOOLS[activeTool];
    const ctx: ToolContext = { viewport, hostEl: host };

    // Reflect the active tool as a data attribute so CSS can style by mode
    // (e.g. reveal every junction dot while a drawing/placing tool is active).
    host.dataset.tool = toolId;
    host.toggleAttribute('data-view-only', readOnly);

    tool.onActivate?.(ctx);
    if (tool.cursor) host.style.cursor = tool.cursor;

    // A press or double-click inside an open text editor (annotation note,
    // element name, table cell) belongs to the editor: it places the caret,
    // selects a word, drags out a selection. Every tool preventDefaults its
    // pointerdown, which would cancel exactly that.
    const onDown = (e: PointerEvent) => {
      if (isInTextEntry(e.target)) return;
      if (e.pointerType === 'touch' && !readOnly && !picking && (toolId === 'select' || toolId === 'pan')) {
        return onFinger(e, toolId);
      }
      tool.onPointerDown?.(e, ctx);
      if (e.button !== 0) return;
      // A finger that trembles in a tap has not dragged anything: with the Wire
      // tool that left a stub of a wire where it was put down.
      let dragged = e.pointerType !== 'touch';
      const drags = (ev: PointerEvent) =>
        (dragged ||= Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= TOUCH_SLOP_PX);
      // From here to the release the pointer is followed wherever it goes;
      // `gesture.ts` also owns everything that can cancel it.
      trackGesture(e, host, {
        move: (ev) => {
          if (drags(ev)) tool.onPointerMove?.(ev, ctx);
        },
        up: (up) => {
          const ev = drags(up) ? up : asReleasedAt(e);
          const off = releasedOffCanvas(ev, ctx);
          // A connection needs something to land on; under a toolbar or a
          // panel nobody can see what that would be.
          const { wireDragFrom, placeFromTerminal } = useEditorStore.getState();
          if (off && (wireDragFrom || placeFromTerminal)) tool.onPointerCancel?.(ev, ctx);
          else tool.onPointerUp?.(ev, ctx);
          if (off) tool.onPointerLeave?.(ev, ctx);
        },
        cancel: () => tool.onPointerCancel?.(new PointerEvent('pointercancel', { pointerId: e.pointerId }), ctx),
      });
    };
    // A finger on the drawing: what it does depends on what it has hold of, not
    // on which of the two tools is in hand (see `touch-grab`). Nothing hears of
    // it until it has really moved, so a shaky tap stays a tap.
    const onFinger = (e: PointerEvent, id: 'select' | 'pan') => {
      const runner = touchRunner(id, e.target, [e.clientX, e.clientY], viewport);
      if (!runner) return;
      runner.onPointerDown?.(e, ctx);
      let going = false;
      const starts = (ev: PointerEvent) =>
        (going ||= Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= TOUCH_SLOP_PX);
      const settle = () => {
        host.style.cursor = tool.cursor ?? '';
      };
      trackGesture(e, host, {
        move: (ev) => {
          if (starts(ev)) runner.onPointerMove?.(ev, ctx);
        },
        up: (ev) => {
          // Lifted in one flick, before any move was heard.
          if (!going && starts(ev)) runner.onPointerMove?.(ev, ctx);
          const off = going && releasedOffCanvas(ev, ctx);
          if (off && useEditorStore.getState().wireDragFrom) runner.onPointerCancel?.(ev, ctx);
          else runner.onPointerUp?.(going ? ev : asReleasedAt(e), ctx);
          settle();
        },
        cancel: () => {
          runner.onPointerCancel?.(new PointerEvent('pointercancel', { pointerId: e.pointerId }), ctx);
          settle();
        },
      });
    };
    // Between gestures: the ghost of the place tool, the bus tool's cursor.
    let hover: PointerEvent | null = null;
    const onMove = (e: PointerEvent) => {
      hover = e;
      if (!isGesturePointer(e)) tool.onPointerMove?.(e, ctx);
    };
    // The ghost stays under a pointer that is still while the view moves.
    const offView = viewport.subscribe(() => {
      if (hover && !isPressed()) tool.onPointerMove?.(hover, ctx);
    });
    const onLeave = (e: PointerEvent) => {
      hover = null;
      if (!isGesturePointer(e)) tool.onPointerLeave?.(e, ctx);
    };
    const onDbl = (e: MouseEvent) => {
      if (isInTextEntry(e.target)) return;
      tool.onDoubleClick?.(e, ctx);
    };

    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerleave', onLeave);
    host.addEventListener('dblclick', onDbl);

    return () => {
      offView();
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('dblclick', onDbl);
      // Leaving the tool mid-gesture leaves nothing half done behind.
      cancelGesture();
      tool.onDeactivate?.(ctx);
      host.style.cursor = '';
      delete host.dataset.tool;
    };
  }, [activeTool, readOnly, picking, hostRef, viewport]);
}

/** The release of a finger that has not left the spot it pressed. */
const asReleasedAt = (down: PointerEvent): PointerEvent =>
  new PointerEvent('pointerup', {
    pointerId: down.pointerId,
    pointerType: down.pointerType,
    clientX: down.clientX,
    clientY: down.clientY,
  });
