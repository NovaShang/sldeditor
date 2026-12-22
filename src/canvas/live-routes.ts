/**
 * Wires as they will be, while a gesture is still going on.
 *
 * Both previews work on the document the release would leave behind, with the
 * compiler's own routing, so they cannot promise a route it then does not draw:
 *
 *  - `previewNewWire`: the wire being pulled (`WirePreview`);
 *  - `previewMoved` / `useWireRenders`: every wire while devices are dragged.
 *
 * Landings and offsets are on the 10-unit grid, so this runs once per grid
 * step and not once per pointer event.
 */

import { useSyncExternalStore } from 'react';
import { compile, keepWireRoutes, settleWires, wiresWhenMoved, type InternalModel } from '../compiler';
import { findMisreadWires } from '../compiler/wire-clearance';
import type { DiagramFile, ElementId, WireEnd } from '../model';
import { useCanvasStore, useEditorStore } from '../store';
import type { WireEndSpec } from '../store';
import { withNewWire } from '../store/connect-wire';
import { endOwner } from '../store/group-move';
import { applyMoves } from '../store/store';

type Pt = [number, number];

export interface NewWirePreview {
  /** From the drag's origin to its landing. */
  path: Pt[];
  /** It would be drawn through a symbol or over a pin it is not joined to. */
  misread: boolean;
}

/** The wire a release would draw, or null when it would draw none. */
export function previewNewWire(
  d: DiagramFile,
  from: { spec: WireEndSpec; world: Pt; ref: string | null },
  to: WireEndSpec,
  path?: Pt[],
): NewWirePreview | null {
  const open = useEditorStore.getState();
  const before = open.diagram === d ? open.internal : compile(d);
  const added = withNewWire(keepWireRoutes(d, before), from.spec, to, path ? { path } : undefined);
  const { wireId } = added;
  if (!wireId) return null;
  const { diagram, internal: m } = settleWires(d, before, added.diagram);
  const wire = diagram.wires!.find((w) => w.id === wireId)!;
  const route = m.wireRenders.get(wireId)?.path.map((p) => [p[0], p[1]] as Pt);
  if (!route || route.length < 2) return null;
  // A wire onto a bus is routed from its other end; show it from the origin.
  const gap = (p: Pt) => Math.hypot(p[0] - from.world[0], p[1] - from.world[1]);
  if (from.ref && m.buses.has(from.ref)) {
    const end = route[0];
    const bus = m.buses.get(from.ref)!.geometry;
    const v = bus.axis === 'x' ? 1 : 0;
    if (Math.abs(end[v] - bus.at[v]) > 0.5) route.reverse();
  } else {
    if (gap(route[route.length - 1]) < gap(route[0])) route.reverse();
    // The new connection makes auto-layout move the device: the route starts
    // where the pin will be, not where the pointer pressed.
    if (gap(route[0]) > 0.5) return null;
  }
  return { path: route, misread: findMisreadWires([wire], m).length > 0 };
}

// ---- Dragging devices ----------------------------------------------------

interface Moved {
  /** The model the drag started from; the preview dies with it. */
  base: InternalModel;
  renders: InternalModel['wireRenders'];
  key: string;
}

let moved: Moved | null = null;
const listeners = new Set<() => void>();

/**
 * The device under the pointer comes first. Routing is only part of what a
 * step costs (the browser repaints the wires as well), so the frames
 * themselves are the measure: once `LIMIT` of them came late, the wires wait
 * until the pointer rests, and the device keeps moving smoothly.
 */
const LATE_FRAME = 25; // ms between two frames; 60 Hz has 17
const LIMIT = 2;
const REST = 80; // ms
let late = 0;
let shown = false; // wires were redrawn since the last frame
let frame: number | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function watchFrames(): void {
  if (frame !== undefined || typeof requestAnimationFrame === 'undefined') return;
  let last: number | undefined;
  const tick = (now: number) => {
    if (last !== undefined && late < LIMIT) {
      // A rare late frame is forgiven after a while.
      if (shown && now - last > LATE_FRAME) late++;
      else late = Math.max(0, late - 0.02);
    }
    shown = false;
    last = now;
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

/** Show the wires as they run with these things moved; null ends it. */
export function previewMoved(deltas: Map<ElementId, Pt> | null): void {
  clearTimeout(timer);
  if (!deltas) {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    // The next drag on a slow drawing gets one late frame, not `LIMIT`.
    late = late >= LIMIT ? LIMIT - 1 : 0;
    show(null);
    return;
  }
  watchFrames();
  if (late < LIMIT) show(deltas);
  else timer = setTimeout(() => show(deltas), REST);
}

function show(deltas: Map<ElementId, Pt> | null): void {
  const { diagram, internal } = useEditorStore.getState();
  const still = !deltas || [...deltas.values()].every(([dx, dy]) => dx === 0 && dy === 0);
  if (still || !diagram.wires?.length) {
    if (!moved) return;
    moved = null;
  } else {
    const key = [...deltas].join(';');
    if (moved?.base === internal && moved.key === key) return;
    // `applyMoves` also carries hand-drawn routes along, as the drop will.
    const after = applyMoves(keepWireRoutes(diagram, internal), internal, deltas);
    // A wire pulled at one end goes to the router, as the drop will do.
    const by = (end: WireEnd) => deltas.get(endOwner(end)) ?? [0, 0];
    after.wires = after.wires?.map((w) => {
      if (!w.route || String(by(w.ends[0])) === String(by(w.ends[1]))) return w;
      const { route: _route, ...rest } = w;
      return rest;
    });
    moved = {
      base: internal,
      renders: wiresWhenMoved(after, internal, deltas) ?? compile(after).wireRenders,
      key,
    };
    shown = true;
  }
  for (const l of listeners) l();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const current = () => moved;

/** The wires to draw: the document's, or the previewed ones during a drag. */
export function useWireRenders(): InternalModel['wireRenders'] {
  const internal = useCanvasStore((s) => s.internal);
  const live = useSyncExternalStore(subscribe, current, current);
  return live?.base === internal ? live.renders : internal.wireRenders;
}
