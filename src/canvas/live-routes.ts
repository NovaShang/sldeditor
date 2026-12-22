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
import { compile, wiresWhenMoved, type InternalModel } from '../compiler';
import { findMisreadWires } from '../compiler/wire-clearance';
import type { DiagramFile, ElementId } from '../model';
import { useCanvasStore, useEditorStore } from '../store';
import type { WireEndSpec } from '../store';
import { withNewWire } from '../store/connect-wire';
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
  const { diagram, wireId } = withNewWire(d, from.spec, to, path ? { path } : undefined);
  if (!wireId) return null;
  const m = compile(diagram);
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

/** Show the wires as they run with these things moved; null ends it. */
export function previewMoved(deltas: Map<ElementId, Pt> | null): void {
  const { diagram, internal } = useEditorStore.getState();
  const still = !deltas || [...deltas.values()].every(([dx, dy]) => dx === 0 && dy === 0);
  if (still || !diagram.wires?.length) {
    if (!moved) return;
    moved = null;
  } else {
    const key = [...deltas].join(';');
    if (moved?.base === internal && moved.key === key) return;
    // `applyMoves` also carries hand-drawn routes along, as the drop will.
    const after = applyMoves(diagram, internal, deltas);
    moved = {
      base: internal,
      renders: wiresWhenMoved(after, internal, deltas) ?? compile(after).wireRenders,
      key,
    };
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
