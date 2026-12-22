/**
 * What pins do on a drop, shown on the canvas.
 *
 * While a device is dragged or placed, the points where its pins would
 * connect carry a ring (`preview`); on the drop that connected them the ring
 * closes on the joint once (`done`). `JoinLayer` draws both.
 */

import type { AnnotationId, ElementId } from '../model';
import { useEditorStore } from '../store';

export type JoinFeedback = { mode: 'preview' | 'done'; points: [number, number][]; key: number };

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

/** Commit a drag: move, connect the pins that now meet, show where. */
export function dropMoved(
  deltas: Map<ElementId, [number, number]>,
  annotationDeltas?: Map<AnnotationId, [number, number]>,
): void {
  flashJoins(useEditorStore.getState().moveElements(deltas, annotationDeltas, { connect: true }));
}
