/** What was changed for the user, framed and named on the drawing. */

import { useSyncExternalStore } from 'react';
import { listCircuits } from '../lib/circuits';
import { useEditorStore } from '../store';

export interface Mark {
  /** Elements, buses, junctions, wires. */
  ids: readonly string[];
  /** "Added", "13 A". */
  tag: string;
}

/** More frames than this say nothing any more. */
const MOST = 12;

let marks: readonly Mark[] = [];
const listeners = new Set<() => void>();
let off: (() => void) | null = null;

const set = (next: readonly Mark[]) => {
  marks = next;
  for (const l of listeners) l();
};

/** Frame these. The parts of one circuit get one frame between them. */
export function markChanges(list: readonly Mark[]): void {
  const { diagram, internal } = useEditorStore.getState();
  const circuits = listCircuits(diagram, internal);
  const out = new Map<string, { ids: string[]; tag: string }>();
  for (const { ids, tag } of list) {
    for (const id of ids) {
      const c = circuits.find((x) => x.ids.includes(id) || x.wireIds.includes(id));
      // A wire alone, moved because its device did, needs no frame of its own.
      if (!c && internal.wireRenders.has(id) && ids.length > 1) continue;
      const key = `${tag}|${c?.id ?? id}`;
      const g = out.get(key);
      if (g) g.ids.push(id);
      else out.set(key, { ids: [id], tag });
    }
  }
  clearMarks();
  if (!out.size || out.size > MOST) return;
  set([...out.values()]);
  off = useEditorStore.subscribe((s, before) => {
    const picked =
      s.selection !== before.selection ||
      s.selectedWire !== before.selectedWire ||
      s.selectedAnnotations !== before.selectedAnnotations;
    if (picked || s.activeTool !== before.activeTool) clearMarks();
  });
}

export function clearMarks(): void {
  off?.();
  off = null;
  if (marks.length) set([]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useMarks = (): readonly Mark[] => useSyncExternalStore(subscribe, () => marks, () => marks);
