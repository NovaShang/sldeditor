/**
 * An edit that changes what is wired to what makes auto-layout place anew
 * whatever has no position of its own. Written down first, everything stays
 * where the user sees it.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile, Placement } from '../model';

export function keepPlaces(d: DiagramFile, m: InternalModel): DiagramFile {
  const loose = d.elements.filter((e) => !d.layout?.[e.id] && m.layout.has(e.id));
  const buses = d.buses?.some((b) => !b.layout && m.buses.has(b.id));
  const joints = d.junctions?.some((j) => !j.layout?.at && m.junctions.has(j.id));
  if (loose.length === 0 && !buses && !joints) return d;
  const layout: Record<string, Placement> = { ...(d.layout ?? {}) };
  for (const { id } of loose) {
    const { at, rot, mirror, scale } = m.layout.get(id)!;
    layout[id] = {
      at: [at[0], at[1]],
      ...(rot ? { rot } : {}),
      ...(mirror ? { mirror } : {}),
      ...(scale && scale !== 1 ? { scale } : {}),
    };
  }
  return {
    ...d,
    layout,
    ...(buses
      ? {
          buses: d.buses!.map((b) => {
            const g = b.layout ? undefined : m.buses.get(b.id)?.geometry;
            return g ? { ...b, layout: { at: [g.at[0], g.at[1]], span: g.span, ...(g.rot ? { rot: g.rot } : {}) } } : b;
          }),
        }
      : {}),
    ...(joints
      ? {
          junctions: d.junctions!.map((j) => {
            const at = j.layout?.at ? undefined : m.junctions.get(j.id)?.world;
            return at ? { ...j, layout: { at: [at[0], at[1]] } } : j;
          }),
        }
      : {}),
  };
}
