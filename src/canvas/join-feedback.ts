/**
 * What pins do on a drop, shown on the canvas.
 *
 * While a device is dragged or placed, the points where its pins would
 * connect carry a ring (`preview`); on the drop that connected them the ring
 * closes on the joint once (`done`). `JoinLayer` draws both.
 */

import type { AnnotationId, ElementId } from '../model';
import type { InternalModel } from '../compiler';
import { useEditorStore } from '../store';
import { applyDrop, applyMoves } from '../store/store';
import { wireIdFromEnds } from '../store/id-allocator';
import { planTouchingPins, type TouchPlan } from '../store/touching-pins';
import type { Drop } from './live-routes';

export type JoinFeedback = { mode: 'preview' | 'done'; points: [number, number][]; key: number };

type Pt = [number, number];
type Listener = (f: JoinFeedback | null) => void;
let current: JoinFeedback | null = null;
let seq = 0;
const listeners = new Set<Listener>();

function publish(f: JoinFeedback | null): void {
  if (f === current) return;
  current = f;
  for (const l of listeners) l(f);
}

export function previewJoins(points: [number, number][]): void {
  if (points.length === 0) {
    if (current?.mode === 'preview') publish(null);
    return;
  }
  publish({ mode: 'preview', points, key: 0 });
}

export function flashJoins(points: [number, number][]): void {
  if (points.length === 0) previewJoins([]);
  else publish({ mode: 'done', points, key: ++seq });
}

export function clearJoins(): void {
  publish(null);
}

export function getJoins(): JoinFeedback | null {
  return current;
}

export function subscribeJoins(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

let last: { on: InternalModel; key: string; plan: TouchPlan } | null = null;

/** Moving these things by `by`: what `dropMoved` will do, for the preview, and
 *  the points where pins meet and connect. */
export function planMoved(
  objects: readonly ElementId[],
  by: Pt,
  annotations: readonly AnnotationId[] = [],
): { drop: Drop; touches: Pt[] } {
  const { diagram, internal } = useEditorStore.getState();
  const moving = (d: Pt) => new Map(objects.map((id) => [id, d]));
  // The pins need asking once per grid step, not once per pointer event.
  const key = `${by};${objects};${annotations.length}`;
  if (last?.on !== internal || last.key !== key) {
    const plan = objects.some((id) => internal.elements.has(id) || internal.buses.has(id))
      ? planTouchingPins(internal, applyMoves(diagram, internal, moving(by)), objects, {
          magnet: annotations.length === 0,
        })
      : { touches: [], shift: [0, 0] as Pt };
    last = { on: internal, key, plan };
  }
  const { touches, shift, cuts } = last.plan;
  // A lone device goes the last few units onto the pin.
  const deltas = moving([by[0] + shift[0], by[1] + shift[1]]);
  const drop: Drop = { deltas, annotations: new Map(annotations.map((id) => [id, by])) };
  if (
    cuts ||
    touches.some((t) => t.through || !t.other || internal.junctions.has(t.other)) ||
    (touches.length > 0 && diagram.elements.some((e) => !diagram.layout?.[e.id]))
  ) {
    // A loose wire end is taken up (the joint goes, the wire changes), wires
    // are cut, or a neighbour that auto-layout placed is held where it is.
    drop.edit = { key: `meets ${key}`, apply: (d) => applyDrop(d, internal, deltas, drop.annotations).diagram };
  } else if (touches.length > 0) {
    drop.adds = touches.map(({ pin, other }) => ({ id: wireIdFromEnds(pin, other!), ends: [pin, other!] }));
  }
  return { drop, touches: [...touches.map((t) => t.at), ...(cuts ?? []).flatMap((c) => [c.pinToStart.at, c.pinToEnd.at])] };
}

/** Commit a drag: move, connect the pins that now meet, show where. */
export function dropMoved(
  deltas: ReadonlyMap<ElementId, [number, number]>,
  annotationDeltas?: ReadonlyMap<AnnotationId, [number, number]>,
): void {
  flashJoins(useEditorStore.getState().moveElements(deltas, annotationDeltas, { connect: true }));
}
