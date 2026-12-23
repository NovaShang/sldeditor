/**
 * Pan tool: doubles as the touch-default tool. Three gestures off a single
 * finger:
 *   - Tap on canvas      → single-select (annotation > element > wire-node)
 *                          or clearSelection on empty space.
 *   - Drag from selected → move the selected element(s) (DOM-direct preview,
 *     element              committed on pointerup via moveElements).
 *   - Touch only: drag from a pin → draw a wire (`touchPinAt`), as the wire
 *                          tool would. The device stays where it is.
 *   - Drag from elsewhere → pan the viewport.
 *   - Touch only: hold still on empty canvas for MARQUEE_HOLD_MS, then drag
 *     → box select. Holding still on to 700 ms instead opens the context
 *     menu (CanvasSvg's long-press), which cancels this gesture.
 *
 * Why the hold-then-drag box select: a phone has no select tool on its bar
 * and one finger on empty canvas has to keep panning, so the box needs a
 * second, deliberate signal. Holding still is that signal, and it shares the
 * still-finger language of the context menu: 0–400 ms still then move = pan,
 * 400–700 ms still then move = box, 700 ms still = menu. 400 ms sits near the
 * platform long-press (iOS ~500 ms, Android 400 ms) and leaves a 300 ms
 * window before the menu, and a ring under the finger shows when it is armed.
 *
 * The drag-to-move path lets a phone user reposition elements without
 * switching tools — Pan is the everything-tool on touch, similar to how a
 * map app handles pins.
 */

import type { ElementId, TerminalRef } from '../../model';
import { useEditorStore } from '../../store';
import { snap } from '../grid';
import { dropMoved, planMoved } from '../join-feedback';
import { previewDrop } from '../live-routes';
import { hitAnnotation, hitElement, hitNode, hitWire } from '../hit-test';
import { publishMarquee, publishMarqueeAnchor, type MarqueeRect } from '../marquee-bus';
import { hitsInRect } from '../marquee-hit';
import { touchPinAt } from '../wire-drag';
import type { Tool, ToolContext } from './types';
import { WireTool } from './WireTool';

const TAP_THRESHOLD_PX = 4;
/** Touch: how long a finger must rest on empty canvas before a drag draws a
 *  selection box instead of panning. Below the 700 ms long-press menu. */
export const MARQUEE_HOLD_MS = 400;
/** A box smaller than this (world units, either side) is a tap, not a box. */
const MARQUEE_MIN = 3;

interface PanState {
  pointerId: number;
  startX: number;
  startY: number;
  startTarget: EventTarget | null;
  moved: boolean;
  /** If set, the gesture started on these selected elements — drag = move
   *  instead of pan. */
  elementDrag: {
    startSvg: [number, number];
    objects: ElementId[];
  } | null;
  /** Touch: the pin under the finger. Dragging draws a wire from it. */
  pin: TerminalRef | null;
  /** That wire is being drawn. */
  wiring: boolean;
  /** Touch box select: pending hold timer, then armed (held, not yet
   *  dragged) and drawing (the box follows the finger). */
  marqueeTimer: ReturnType<typeof setTimeout> | null;
  marquee: 'armed' | 'drawing' | null;
  startSvg: [number, number];
}

let pan: PanState | null = null;

export const PanTool: Tool = {
  id: 'pan',
  cursor: 'grab',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return;
    // If the gesture starts on a currently-selected element, set up an
    // element drag so the same finger can move it instead of panning.
    // In read-only mode never arm the drag — every gesture just pans.
    const readOnly = useEditorStore.getState().readOnly;
    const pin =
      !readOnly && e.pointerType === 'touch'
        ? touchPinAt(e.target, [e.clientX, e.clientY], ctx)
        : null;
    const startId = readOnly || pin ? null : hitElement(e.target);
    let elementDrag: PanState['elementDrag'] = null;
    if (startId) {
      const store = useEditorStore.getState();
      // If the user pressed on an unselected element, treat as a fresh
      // single-selection so the upcoming drag operates on that element.
      // The tap-without-move path also commits this selection on release.
      if (!store.selection.includes(startId)) {
        store.setSelection([startId]);
      }
      const sel = useEditorStore.getState().selection;
      const { buses, layout } = useEditorStore.getState().internal;
      const objects = sel.filter((id) => buses.has(id) || layout.has(id));
      if (objects.length > 0) {
        elementDrag = { startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY), objects };
      }
    }

    endMarquee();
    const state: PanState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTarget: e.target,
      moved: false,
      elementDrag,
      pin,
      wiring: false,
      marqueeTimer: null,
      marquee: null,
      startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
    };
    pan = state;
    if (
      e.pointerType === 'touch' &&
      !elementDrag &&
      !pin &&
      !useEditorStore.getState().readOnly &&
      isEmptyCanvas(e.target)
    ) {
      state.marqueeTimer = setTimeout(() => {
        state.marqueeTimer = null;
        if (pan !== state || state.moved) return;
        state.marquee = 'armed';
        publishMarqueeAnchor(state.startSvg);
        try {
          navigator.vibrate?.(10);
        } catch {
          /* haptics unavailable */
        }
      }, MARQUEE_HOLD_MS);
    }
    // Defer pointer capture until the gesture actually moves so a quick tap
    // keeps its original target for the tap-select hit-test.
    ctx.hostEl.style.cursor = 'grabbing';
    e.preventDefault();
  },

  onPointerMove(e, ctx) {
    if (!pan || e.pointerId !== pan.pointerId) return;
    if (pan.wiring) {
      WireTool.onPointerMove?.(e, ctx);
      return;
    }
    const dx = e.clientX - pan.startX;
    const dy = e.clientY - pan.startY;
    if (pan.marquee) {
      if (pan.marquee === 'armed') {
        if (Math.hypot(dx, dy) <= TAP_THRESHOLD_PX) return;
        pan.marquee = 'drawing';
        pan.moved = true;
        publishMarqueeAnchor(null);
        try {
          ctx.hostEl.setPointerCapture(e.pointerId);
        } catch {
          /* pointer may already be released */
        }
      }
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      publishMarquee(rectFromPoints(pan.startSvg, cur));
      return;
    }
    if (!pan.moved && Math.hypot(dx, dy) > TAP_THRESHOLD_PX) {
      pan.moved = true;
      clearMarqueeTimer(pan);
      if (pan.pin && startPinWire(e, ctx, pan.pin)) {
        pan.wiring = true;
        WireTool.onPointerMove?.(e, ctx);
        return;
      }
      try {
        ctx.hostEl.setPointerCapture(e.pointerId);
      } catch {
        /* pointer may already be released */
      }
    }
    if (!pan.moved) return;
    if (pan.elementDrag) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const ddx = snap(cur[0] - pan.elementDrag.startSvg[0]);
      const ddy = snap(cur[1] - pan.elementDrag.startSvg[1]);
      previewDrop(ctx.hostEl, planMoved(pan.elementDrag.objects, [ddx, ddy]).drop);
      return;
    }
    // The pressed point of the drawing stays in the hand, zoomed meanwhile or not.
    const { tx, ty, scale } = ctx.viewport.getViewport();
    const [x, y] = ctx.viewport.screenToSvg(e.clientX, e.clientY);
    ctx.viewport.setViewport({ tx: tx + (x - pan.startSvg[0]) * scale, ty: ty + (y - pan.startSvg[1]) * scale });
  },

  onPointerUp(e, ctx) {
    if (!pan || e.pointerId !== pan.pointerId) return;
    if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
      ctx.hostEl.releasePointerCapture(e.pointerId);
    }
    ctx.hostEl.style.cursor = 'grab';

    if (pan.wiring) {
      WireTool.onPointerUp?.(e, ctx);
      ctx.hostEl.classList.remove('tool-wire');
    } else if (pan.marquee === 'drawing') {
      const end = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const rect = rectFromPoints(pan.startSvg, end);
      if (rect.w >= MARQUEE_MIN || rect.h >= MARQUEE_MIN) {
        const store = useEditorStore.getState();
        const hit = hitsInRect(store.internal, store.diagram.annotations, rect);
        store.setSelection(hit.elements, hit.annotations);
      }
    } else if (pan.elementDrag && pan.moved) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const ddx = snap(cur[0] - pan.elementDrag.startSvg[0]);
      const ddy = snap(cur[1] - pan.elementDrag.startSvg[1]);
      previewDrop(ctx.hostEl, null);
      if (ddx !== 0 || ddy !== 0) dropMoved(new Map(pan.elementDrag.objects.map((id) => [id, [ddx, ddy]])));
    } else if (!pan.moved && !useEditorStore.getState().readOnly) {
      handlePanTap(pan.startTarget);
    }
    endMarquee();
    pan = null;
  },

  onPointerCancel(_e, ctx) {
    if (pan?.wiring) dropPinWire(ctx);
    if (pan?.elementDrag) previewDrop(ctx.hostEl, null);
    endMarquee();
    pan = null;
    ctx.hostEl.style.cursor = 'grab';
  },

  onDeactivate(ctx) {
    if (pan?.wiring) dropPinWire(ctx);
    if (pan?.elementDrag) previewDrop(ctx.hostEl, null);
    endMarquee();
    pan = null;
  },
};

/** Start a wire at `pin`; from here on the wire tool's own handlers run it. */
function startPinWire(e: PointerEvent, ctx: ToolContext, pin: TerminalRef): boolean {
  const store = useEditorStore.getState();
  const world = store.internal.terminals.get(pin)?.world;
  if (!world) return false;
  if (e.target instanceof Element && e.target.hasPointerCapture?.(e.pointerId)) {
    e.target.releasePointerCapture(e.pointerId);
  }
  ctx.hostEl.classList.add('tool-wire');
  store.setWireDragFrom({ spec: { end: pin }, world, ref: pin });
  store.setWireFromTerminal(pin);
  return true;
}

function dropPinWire(ctx: ToolContext): void {
  WireTool.onPointerCancel?.(new PointerEvent('pointercancel'), ctx);
  ctx.hostEl.classList.remove('tool-wire');
}

function clearMarqueeTimer(state: PanState) {
  if (state.marqueeTimer !== null) {
    clearTimeout(state.marqueeTimer);
    state.marqueeTimer = null;
  }
}

/** Drop any touch box-select state of the current gesture (timer, ring, box). */
function endMarquee() {
  if (!pan) return;
  clearMarqueeTimer(pan);
  if (pan.marquee) {
    pan.marquee = null;
    publishMarqueeAnchor(null);
    publishMarquee(null);
  }
}

/** Nothing pressable under the finger: no device, bus, annotation or wire. */
function isEmptyCanvas(target: EventTarget | null): boolean {
  return !hitAnnotation(target) && !hitElement(target) && !hitNode(target) && !hitWire(target);
}

function rectFromPoints(a: [number, number], b: [number, number]): MarqueeRect {
  return {
    x: Math.min(a[0], b[0]),
    y: Math.min(a[1], b[1]),
    w: Math.abs(b[0] - a[0]),
    h: Math.abs(b[1] - a[1]),
  };
}

function handlePanTap(target: EventTarget | null) {
  if (!target) return;
  const store = useEditorStore.getState();
  const annId = hitAnnotation(target);
  if (annId) {
    store.setSelectedAnnotation(annId);
    return;
  }
  const id = hitElement(target);
  if (id) {
    store.setSelection([id]);
    return;
  }
  const nodeId = hitNode(target);
  if (nodeId) {
    store.setSelectedNode(nodeId);
    return;
  }
  store.clearSelection();
}
