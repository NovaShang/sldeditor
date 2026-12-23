/**
 * Off-page connectors, in pairs: one conductor that leaves a sheet and goes on
 * on another. Two connectors of one name are a pair (`continuationKey`); these
 * make the pair, so that nobody has to type the same name twice.
 */

import type { InternalModel } from '../compiler';
import { targetBox } from '../health/present';
import { continuationKey, isContinuation } from '../lib/kind-families';
import type { DiagramFile, Element, ElementId } from '../model';
import { sheetContentArea, sheetIndexAt } from '../model/sheet';
import { newPlacedElement } from './id-allocator';

const GRID = 10;
const snap = (v: number) => Math.round(v / GRID) * GRID;
/** Clear space around a connector that is put down. */
const AIR = 12;

const other = (kind: string) => (kind === 'continuation-out' ? 'continuation-in' : 'continuation-out');
/** What a connector is called on the drawing: without a name, its id. */
export const connectorName = (e: Pick<Element, 'id' | 'name'>): string => e.name?.trim() || e.id;

/** Connectors that could be the other end of `id`: the other direction, and
 *  without a partner so far. */
export function openConnectors(d: DiagramFile, id: ElementId): Element[] {
  const self = d.elements.find((e) => e.id === id);
  if (!self) return [];
  const all = d.elements.filter((e) => isContinuation(e.kind));
  const paired = (e: Element) => {
    const key = continuationKey(e.name);
    return key !== null && all.some((o) => o !== e && continuationKey(o.name) === key);
  };
  return all.filter((e) => e.kind === other(self.kind) && !paired(e));
}

const rename = (d: DiagramFile, names: Record<ElementId, string>): DiagramFile => ({
  ...d,
  elements: d.elements.map((e) => (names[e.id] !== undefined && e.name !== names[e.id] ? { ...e, name: names[e.id] } : e)),
});

/** The two become one conductor, under the name of `id`. */
export function withPair(d: DiagramFile, id: ElementId, partner: ElementId): DiagramFile {
  const self = d.elements.find((e) => e.id === id);
  return self ? rename(d, { [id]: connectorName(self), [partner]: connectorName(self) }) : d;
}

/**
 * The other end of `id` on another sheet: at the side where the conductor comes
 * in, at the height it left. Null when there is no such sheet or connector.
 */
export function withPartnerOn(
  d: DiagramFile,
  internal: InternalModel,
  id: ElementId,
  sheetId: string,
): { diagram: DiagramFile; partner: ElementId } | null {
  const self = d.elements.find((e) => e.id === id);
  const place = internal.layout.get(id);
  const sheet = d.sheets?.find((s) => s.id === sheetId);
  if (!self || !place || !sheet || !isContinuation(self.kind)) return null;
  const from = d.sheets![sheetIndexAt(d.sheets, place.at)];
  const area = sheetContentArea(sheet);
  const share = from ? (place.at[1] - sheetContentArea(from).y) / sheetContentArea(from).h : 0.2;
  const kind = other(self.kind);
  // A conductor that leaves to the right comes in on the left.
  const [cos, sin] = [Math.round(Math.cos((place.rot * Math.PI) / 180)), Math.round(Math.sin((place.rot * Math.PI) / 180))];
  const ahead = (kind === 'continuation-in' ? 1 : -1) * (place.mirror ? -1 : 1);
  const [dx, dy] = [cos * ahead, sin * ahead];
  const edge = (lo: number, size: number, dir: number) => (dir > 0 ? lo + 30 : lo + size - 30);
  const clampIn = (v: number, lo: number, size: number) => Math.min(lo + size - 30, Math.max(lo + 30, v));
  const x = dx ? edge(area.x, area.w, dx) : clampIn(area.x + area.w / 2, area.x, area.w);
  const y = dy ? edge(area.y, area.h, dy) : clampIn(area.y + share * area.h, area.y, area.h);

  const boxes = [...internal.elements.keys(), ...internal.buses.keys()].flatMap((o) => targetBox(internal, o) ?? []);
  const free = ([px, py]: [number, number]) =>
    !boxes.some((b) => b.minX < px + AIR && b.maxX > px - AIR && b.minY < py + AIR && b.maxY > py - AIR);
  // Along the side of the sheet, the nearest free place.
  let at: [number, number] = [snap(x), snap(y)];
  for (let i = 0; i < 60; i++) {
    const step = Math.ceil(i / 2) * (i % 2 ? 1 : -1) * 2 * GRID;
    const p: [number, number] = dx ? [snap(x), snap(y + step)] : [snap(x + step), snap(y)];
    const within = p[0] >= area.x && p[0] <= area.x + area.w && p[1] >= area.y && p[1] <= area.y + area.h;
    if (within && free(p)) {
      at = p;
      break;
    }
  }

  const name = connectorName(self);
  const { id: partner } = newPlacedElement(d, kind);
  const named = rename(d, { [id]: name });
  return {
    partner,
    diagram: {
      ...named,
      elements: [...named.elements, { id: partner, kind, name, ...(self.color ? { color: self.color } : {}) }],
      layout: {
        ...named.layout,
        [partner]: {
          at,
          ...(place.rot ? { rot: place.rot } : {}),
          ...(place.mirror ? { mirror: true } : {}),
          ...(place.scale && place.scale !== 1 ? { scale: place.scale } : {}),
        },
      },
    },
  };
}
