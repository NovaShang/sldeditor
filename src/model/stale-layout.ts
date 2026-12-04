import type { DiagramFile, ElementId, Placement } from './types';

/**
 * Drop `layout` entries keyed by an id that is not a device element.
 *
 * `layout` only positions elements (buses keep theirs on `bus.layout`,
 * junctions on `junction.layout`), so an entry for anything else is dead
 * weight that the compiler reports as E004 on every compile. Such entries
 * appear when a host edits the document directly — an element removed
 * without its placement, or a bus position written into `layout` — and
 * nothing in the editor addresses them, so the error could never be
 * cleared. Pruning on load and after every dispatch keeps them from
 * sticking.
 *
 * Returns the input untouched when there is nothing to drop.
 */
export function pruneStaleLayout(d: DiagramFile): DiagramFile {
  const layout = d.layout;
  if (!layout) return d;
  const ids = new Set<string>(d.elements.map((e) => e.id));
  let stale = false;
  for (const id of Object.keys(layout)) {
    if (!ids.has(id)) {
      stale = true;
      break;
    }
  }
  if (!stale) return d;
  const next: Record<ElementId, Placement> = {};
  for (const [id, p] of Object.entries(layout)) if (ids.has(id)) next[id] = p;
  return { ...d, layout: Object.keys(next).length ? next : undefined };
}
