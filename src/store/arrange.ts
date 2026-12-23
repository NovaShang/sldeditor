/**
 * Align and distribute, as offsets for the things selected.
 *
 * Devices line up by their pins, not by their outlines: what makes a
 * single-line diagram straight is the conductor, and two symbols whose edges
 * match while their pins are 3 units apart leave a kink in it. Buses line up
 * by their ends, notes by their box.
 *
 * Whatever is wired together inside the selection moves as one piece as soon
 * as there are several pieces, so a row of whole feeders can be spaced
 * without pulling each of them apart. A single piece is lined up by its parts.
 */

import type { InternalModel } from '../compiler/internal-model';
import { UnionFind } from '../compiler/union-find';
import { annotationBBox } from '../lib/annotation-geom';
import type { AnnotationId, DiagramFile, ElementId } from '../model';
import { endOwner } from './group-move';

type Pt = [number, number];
/** Which way things move: 0 along x, 1 along y. */
type Axis = 0 | 1;

export type ArrangeOp =
  | 'left' | 'centerX' | 'right'
  | 'top' | 'centerY' | 'bottom'
  | 'distributeX' | 'distributeY';

export interface Arranged {
  deltas: Map<ElementId, Pt>;
  annotations: Map<AnnotationId, Pt>;
}

interface Item {
  id: string;
  note: boolean;
  /** Runs along x or y: a bus, whose length says nothing about a row. */
  bus: Axis | null;
  joint: boolean;
  lo: Pt;
  hi: Pt;
}

interface Piece {
  items: Item[];
  lo: Pt;
  hi: Pt;
  /** What is spaced evenly: the point it hangs from. */
  at: Pt;
}

function itemsOf(d: DiagramFile, m: InternalModel, ids: readonly string[], notes: readonly AnnotationId[]): Item[] {
  const out: Item[] = [];
  const add = (id: string, pts: readonly (readonly [number, number])[], more: Partial<Item> = {}) => {
    if (!pts.length) return;
    const [xs, ys] = [pts.map((p) => p[0]), pts.map((p) => p[1])];
    out.push({
      id, note: false, bus: null, joint: false,
      lo: [Math.min(...xs), Math.min(...ys)],
      hi: [Math.max(...xs), Math.max(...ys)],
      ...more,
    });
  };
  for (const id of ids) {
    const bus = m.buses.get(id)?.geometry;
    if (bus) {
      const k = bus.axis === 'x' ? 0 : 1;
      const end = (s: number): Pt => (k === 0 ? [bus.at[0] + s, bus.at[1]] : [bus.at[0], bus.at[1] + s]);
      add(id, [end(-bus.span / 2), end(bus.span / 2)], { bus: k });
      continue;
    }
    const joint = m.junctions.get(id);
    if (joint) {
      add(id, [joint.world], { joint: true });
      continue;
    }
    const pins = (m.elementToTerminals.get(id) ?? []).map((r) => m.terminals.get(r)!).filter((t) => t && !t.role);
    const at = m.layout.get(id)?.at;
    if (pins.length) add(id, pins.map((t) => t.world));
    else if (at) add(id, [at]);
  }
  for (const a of d.annotations ?? []) {
    if (!notes.includes(a.id)) continue;
    const b = annotationBBox(a);
    add(a.id, [[b.minX, b.minY], [b.maxX, b.maxY]], { note: true });
  }
  return out;
}

function piecesOf(d: DiagramFile, items: Item[]): Piece[] {
  const key = (i: Item) => (i.note ? `note ${i.id}` : i.id);
  const uf = new UnionFind<string>();
  // A bus holds many feeders: it is a piece of its own, not what joins them.
  const joins = new Set(items.filter((i) => !i.note && i.bus === null).map((i) => i.id));
  for (const i of items) uf.add(key(i));
  for (const w of d.wires ?? []) {
    const [a, b] = w.ends.map(endOwner);
    if (joins.has(a) && joins.has(b)) uf.union(a, b);
  }
  const groups = new Map<string, Item[]>();
  for (const i of items) {
    const root = uf.find(key(i));
    const list = groups.get(root);
    if (list) list.push(i);
    else groups.set(root, [i]);
  }
  const lists = groups.size > 1 ? [...groups.values()] : items.map((i) => [i]);
  return lists.map((list) => {
    const lo: Pt = [Math.min(...list.map((i) => i.lo[0])), Math.min(...list.map((i) => i.lo[1]))];
    const hi: Pt = [Math.max(...list.map((i) => i.hi[0])), Math.max(...list.map((i) => i.hi[1]))];
    const mid = (i: Item, k: Axis) => (i.lo[k] + i.hi[k]) / 2;
    // Several devices: the one at the top gives the column, the one at the
    // left the row.
    const first = (k: Axis) => {
      const devices = list.filter((i) => !i.joint);
      const from = devices.length ? devices : list;
      return from.reduce((p, q) => (q.lo[1 - k] < p.lo[1 - k] ? q : p));
    };
    return { items: list, lo, hi, at: [mid(first(0), 0), mid(first(1), 1)] };
  });
}

const axisOf = (op: ArrangeOp): Axis => (op === 'left' || op === 'centerX' || op === 'right' || op === 'distributeX' ? 0 : 1);

/** The pieces `op` acts on. In a selection drawn around a whole board the bus
 *  stays: a row of feeders is not lined up with it. */
function acting(pieces: Piece[], op: ArrangeOp): Piece[] {
  const k = axisOf(op);
  const spread = op === 'distributeX' || op === 'distributeY';
  const aside = (p: Piece) =>
    p.items.length === 1 &&
    ((p.items[0].bus !== null && (spread || p.items[0].bus !== k)) || (spread && p.items[0].joint));
  const rest = pieces.filter((p) => !aside(p));
  return rest.length >= 2 ? rest : pieces;
}

/** How many things a command would arrange: aligning takes two, spacing three. */
export function arrangeable(
  d: DiagramFile,
  m: InternalModel,
  ids: readonly string[],
  notes: readonly AnnotationId[] = [],
): { align: boolean; distribute: boolean } {
  if (ids.length + notes.length < 2) return { align: false, distribute: false };
  const pieces = piecesOf(d, itemsOf(d, m, ids, notes));
  return { align: pieces.length >= 2, distribute: acting(pieces, 'distributeX').length >= 3 };
}

/** `grid`: the step pins should stay on; 0 when snapping is off. */
export function arrange(
  d: DiagramFile,
  m: InternalModel,
  ids: readonly string[],
  notes: readonly AnnotationId[],
  op: ArrangeOp,
  grid: number,
): Arranged {
  const out: Arranged = { deltas: new Map(), annotations: new Map() };
  const all = piecesOf(d, itemsOf(d, m, ids, notes));
  const pieces = acting(all, op);
  if (pieces.length < 2) return out;
  const k = axisOf(op);
  const snap = (v: number) => (grid ? Math.round(v / grid) * grid : v);
  const move = (p: Piece, by: number) => {
    if (Math.abs(by) < 1e-6) return;
    const delta: Pt = k === 0 ? [by, 0] : [0, by];
    for (const i of p.items) (i.note ? out.annotations : out.deltas).set(i.id, delta);
  };
  if (op === 'distributeX' || op === 'distributeY') {
    if (pieces.length < 3) return out;
    const row = [...pieces].sort((p, q) => p.at[k] - q.at[k]);
    const total = row[row.length - 1].at[k] - row[0].at[k];
    if (total <= 0) return out;
    // Equal and on the grid: the last one gives way by a few units rather than
    // every gap being a little different.
    const step = grid ? Math.max(grid, snap(total / (row.length - 1))) : total / (row.length - 1);
    row.forEach((p, i) => move(p, row[0].at[k] + i * step - p.at[k]));
    return out;
  }
  const lo = Math.min(...pieces.map((p) => p.lo[k]));
  const hi = Math.max(...pieces.map((p) => p.hi[k]));
  if (op === 'left' || op === 'top') for (const p of pieces) move(p, lo - p.lo[k]);
  else if (op === 'right' || op === 'bottom') for (const p of pieces) move(p, hi - p.hi[k]);
  else {
    // Of whole feeders the point they hang from is lined up; of a mixed lot
    // the middle of all.
    const points = pieces.map((p) => (p.items.length > 1 ? p.at[k] : (p.lo[k] + p.hi[k]) / 2));
    const target = snap((Math.min(...points) + Math.max(...points)) / 2);
    pieces.forEach((p, i) => move(p, target - points[i]));
  }
  return out;
}
