/**
 * Wires the active tool's pointer/key handlers onto the canvas host. Re-runs
 * on tool change to call `onDeactivate` for the old and `onActivate` for the
 * new — that's where tools install/remove their per-mode state (e.g. WireTool
 * adding `.tool-wire` to reveal terminals).
 */

import { useEffect, type RefObject } from 'react';
import { useEditorStore } from '../store';
import { TOOLS } from './tools';
import type { ToolContext } from './tools';
import type { ViewportApi } from './useViewport';
import { isInTextEntry } from '../lib/text-entry';
import { cancelGesture, isGesturePointer, isPressed, trackGesture } from './gesture';
import { releasedOffCanvas } from './touch';
import { isCoarsePointer } from '../hooks/use-media-query';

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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // In read-only mode only the pan tool is ever attached, regardless of the
    // (possibly persisted) activeTool — this is the single choke point that
    // keeps Select/Wire/Place/Bus/Junction/Text off the canvas.
    const toolId = readOnly ? 'pan' : activeTool;
    const tool = readOnly ? TOOLS.pan : TOOLS[activeTool];
    const ctx: ToolContext = { viewport, hostEl: host };

    // Reflect the active tool as a data attribute so CSS can style by mode
    // (e.g. reveal every junction dot while a drawing/placing tool is active).
    host.dataset.tool = toolId;

    tool.onActivate?.(ctx);
    if (tool.cursor) host.style.cursor = tool.cursor;

    // A press or double-click inside an open text editor (annotation note,
    // element name, table cell) belongs to the editor: it places the caret,
    // selects a word, drags out a selection. Every tool preventDefaults its
    // pointerdown, which would cancel exactly that.
    const onDown = (e: PointerEvent) => {
      if (isInTextEntry(e.target)) return;
      tool.onPointerDown?.(e, ctx);
      if (e.button !== 0) return;
      // From here to the release the pointer is followed wherever it goes;
      // `gesture.ts` also owns everything that can cancel it.
      trackGesture(e, host, {
        move: (ev) => tool.onPointerMove?.(ev, ctx),
        up: (ev) => {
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
  }, [activeTool, readOnly, hostRef, viewport]);
}
