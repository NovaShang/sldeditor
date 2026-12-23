/**
 * What a finger on the canvas means, for the two tools that move things
 * (Select and Pan). One rule for both:
 *
 *   - a drag that starts on something that is not selected moves the view;
 *   - a tap selects;
 *   - a drag on what is selected moves it, and one from its pins pulls a wire.
 *
 * So looking around a dense drawing never changes it. Pins are only shown, and
 * only pulled from, on what is selected; the wire tool pulls from every pin.
 *
 * A fingertip is some 40 px wide and a symbol on an overview a few, so both
 * questions are answered by distance, not by what exactly lies under the
 * finger's middle.
 */

import type { InternalModel } from '../compiler';
import { targetBox } from '../health/present';
import type { AnnotationId, ElementId, TerminalRef, WireId } from '../model';
import { useEditorStore } from '../store';
import { hitAnnotation, hitElement, hitElementLabel, hitWire } from './hit-test';
import { hitSheet } from './sheet-hit';
import type { ToolContext } from './tools/types';

type Pt = readonly [number, number];
type View = Pick<ToolContext['viewport'], 'screenToSvg' | 'getViewport'>;

/** What is selected can be grabbed this wide, however small it is drawn. */
const GRAB_PX = 44;
const GRAB_MIN_PAD_PX = 4;
/** …and a busbar, which is long and has the feeders beside it, this far off. */
const GRAB_BUS_PAD_PX = 12;
/** Reach onto a pin of the selected device. */
const PIN_PX = 22;
/** Drawn with its pins nearer to its middle than this, a device is moved from
 *  anywhere on it and its wires are pulled from beyond its ends. */
const PIN_ROOM_PX = 16;
/** A tap this far beside a thing still means it. */
const TAP_REACH_PX = 18;
/** A symbol beats the wire that runs into it by this much. */
const TAP_WIRE_LAG_PX = 6;

interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const outside = ([x, y]: Pt, b: Box): number =>
  Math.hypot(Math.max(b.minX - x, 0, x - b.maxX), Math.max(b.minY - y, 0, y - b.maxY));

export type TouchGrab =
  /** Pull a wire from this pin. */
  | { pin: TerminalRef }
  /** Move the selection by this member. */
  | { id: ElementId }
  /** The thing right under the finger (a label, a note, a page, a joint's
   *  wire grip) knows itself what to do. */
  | 'target';

/** What of the selection a finger pressed here has hold of. Null: nothing, and
 *  a drag moves the view. */
export function touchGrab(target: EventTarget | null, client: Pt, view: View): TouchGrab | null {
  if (!(target instanceof Element)) return null;
  const { internal, selection, selectedAnnotations, selectedSheet } = useEditorStore.getState();
  if (target.closest('.ole-junction-wire-handle')) return 'target';
  const note = hitAnnotation(target);
  if (note) return selectedAnnotations.includes(note) ? 'target' : null;
  const page = hitSheet(target);
  if (page && page === selectedSheet) return 'target';
  if (selection.length === 0) return null;

  // Right on another device: not this one, however near it is.
  const direct = hitElement(target);
  if (direct && internal.elements.has(direct) && !selection.includes(direct)) return null;

  const at = view.screenToSvg(client[0], client[1]);
  const { scale } = view.getViewport();
  const boxes = selection.flatMap((id) => {
    const box = targetBox(internal, id);
    return box ? [{ id, box }] : [];
  });

  const pin = pinAt(internal, boxes, at, scale);
  if (pin) return { pin };

  const label = hitElementLabel(target);
  if (label && selection.includes(label) && !boxes.some((b) => outside(at, b.box) === 0)) return 'target';

  let best: ElementId | null = null;
  let bestD = Infinity;
  for (const { id, box } of boxes) {
    const pad = (size: number) =>
      (internal.buses.has(id) ? GRAB_BUS_PAD_PX : Math.max(GRAB_MIN_PAD_PX, (GRAB_PX - size * scale) / 2)) / scale;
    const [px, py] = [pad(box.maxX - box.minX), pad(box.maxY - box.minY)];
    const near = { minX: box.minX - px, maxX: box.maxX + px, minY: box.minY - py, maxY: box.maxY + py };
    const d = outside(at, box);
    if (outside(at, near) === 0 && d < bestD) [best, bestD] = [id, d];
  }
  if (best) return { id: best };
  return direct && selection.includes(direct) ? { id: direct } : null;
}

function pinAt(
  m: InternalModel,
  boxes: readonly { id: ElementId; box: Box }[],
  at: Pt,
  scale: number,
): TerminalRef | null {
  let best: TerminalRef | null = null;
  let bestD = PIN_PX / scale;
  for (const { id, box } of boxes) {
    const mid: Pt = [(box.minX + box.maxX) / 2, (box.minY + box.maxY) / 2];
    for (const ref of m.elementToTerminals.get(id) ?? []) {
      const p = m.terminals.get(ref)!.world;
      const way: Pt = [p[0] - mid[0], p[1] - mid[1]];
      const long = Math.hypot(way[0], way[1]);
      const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
      // On top of the device: the outer half of the way to a pin is the pin's,
      // the middle always moves the device.
      const near = long * scale >= PIN_ROOM_PX && d <= long / 2;
      const beyond =
        long * scale >= 4 &&
        outside(at, box) > 0 &&
        (at[0] - p[0]) * way[0] + (at[1] - p[1]) * way[1] > 0;
      if ((near || beyond) && d < bestD) [best, bestD] = [ref, d];
    }
  }
  return best;
}

export type Tapped =
  | { annotation: AnnotationId }
  | { id: ElementId }
  | { wire: WireId }
  | { sheet: string };

/** What a tap here selects: what is under it, or the nearest thing beside. */
export function tapTarget(target: EventTarget | null, client: Pt, view: View): Tapped | null {
  const annotation = hitAnnotation(target);
  if (annotation) return { annotation };
  // The text beside a device is that device.
  const label = hitElementLabel(target);
  if (label) return { id: label };
  const { internal } = useEditorStore.getState();
  const direct = hitElement(target);
  // A busbar gives way to a symbol that stands on it.
  if (direct && !internal.buses.has(direct)) return { id: direct };

  const at = view.screenToSvg(client[0], client[1]);
  const { scale } = view.getViewport();
  let best: Tapped | null = null;
  let bestD = TAP_REACH_PX / scale;
  const consider = (hit: Tapped, d: number) => {
    if (d < bestD) [best, bestD] = [hit, d];
  };
  const lag = TAP_WIRE_LAG_PX / scale;
  for (const ids of [internal.elements, internal.junctions]) {
    for (const id of ids.keys()) {
      const box = targetBox(internal, id);
      if (box) consider({ id }, outside(at, box));
    }
  }
  for (const id of internal.buses.keys()) {
    const box = targetBox(internal, id);
    if (box) consider({ id }, outside(at, box) + lag);
  }
  for (const r of internal.wireRenders.values()) {
    for (let i = 1; i < r.path.length; i++) {
      const [a, b] = [r.path[i - 1], r.path[i]];
      const seg = {
        minX: Math.min(a[0], b[0]),
        maxX: Math.max(a[0], b[0]),
        minY: Math.min(a[1], b[1]),
        maxY: Math.max(a[1], b[1]),
      };
      consider({ wire: r.wireId }, outside(at, seg) + lag);
    }
  }
  if (best) return best;
  if (direct) return { id: direct };
  const wire = hitWire(target);
  if (wire) return { wire };
  const sheet = hitSheet(target);
  return sheet ? { sheet } : null;
}

/** Nothing pressable right under the finger. */
export function isEmptyCanvas(target: EventTarget | null): boolean {
  return (
    !hitAnnotation(target) &&
    !hitElementLabel(target) &&
    !hitElement(target) &&
    !hitWire(target) &&
    !hitSheet(target)
  );
}
