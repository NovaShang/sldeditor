/**
 * Where a drag wants to stop: in line with the pins around it, and at the
 * spacing its neighbours have.
 *
 * It is pins that line up, not outlines: a device 10 units beside the one it
 * is wired to leaves two corners in the wire. So, for each direction on its own,
 *
 *  1. a pin comes in line with the pin at the other end of its wire;
 *  2. a feeder goes where the gap is the one its neighbours have;
 *  3. a pin comes in line with any other pin facing the same way or this one;
 *
 * and where nothing is near, the grid decides as it always did. The guides
 * show what holds at the place the drop will really take, so they are looked
 * up again for that place and never promise more.
 *
 * What stands still is read once per drag and sorted; a pointer event then
 * costs a few binary searches, however large the drawing is.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile, ElementId, Orientation } from '../model';
import { endOwner } from '../store/group-move';
import { GRID_SIZE } from './grid';

type Pt = [number, number];
type Axis = 0 | 1;

/** A line between two pins, or a chain of equal gaps. */
export interface Guide {
  kind: 'line' | 'gaps';
  points: Pt[];
}

interface Mark {
  at: Pt;
  /** Missing on a joint: it can be entered from any side. */
  o?: Orientation;
}

export interface GuideScene {
  moved: Mark[];
  /** What stands still, sorted by x and by y. */
  still: [Mark[], Mark[]];
  /** Ends of the wires between what moves and what does not. */
  wired: [Mark, Mark][];
  /** One pin per device, for the spacing. */
  movedFirst: Mark[];
  stillFirst: Mark[];
}

const EPS = 0.01;
/** Reach of a pin that is off the grid: only one that faces the dragged one
 *  from near is worth leaving the grid for. */
const NEAR = 300;

export function guideScene(d: DiagramFile, m: InternalModel, objects: readonly ElementId[]): GuideScene {
  const mine = new Set(objects);
  const scene: GuideScene = { moved: [], still: [[], []], wired: [], movedFirst: [], stillFirst: [] };
  const still: Mark[] = [];
  for (const [id, refs] of m.elementToTerminals) {
    let first = true;
    for (const ref of refs) {
      const t = m.terminals.get(ref);
      if (!t || t.role) continue;
      const mark: Mark = { at: t.world, o: t.orientation };
      (mine.has(id) ? scene.moved : still).push(mark);
      if (first) (mine.has(id) ? scene.movedFirst : scene.stillFirst).push(mark);
      first = false;
    }
  }
  for (const [id, j] of m.junctions) (mine.has(id) ? scene.moved : still).push({ at: j.world });
  scene.still = [
    [...still].sort((a, b) => a.at[0] - b.at[0]),
    [...still].sort((a, b) => a.at[1] - b.at[1]),
  ];
  const markOf = (end: string): Mark | null => {
    const t = m.terminals.get(end as never);
    if (t) return { at: t.world, o: t.orientation };
    const j = m.junctions.get(end);
    return j ? { at: j.world } : null;
  };
  for (const w of d.wires ?? []) {
    const [a, b] = w.ends.map((e) => mine.has(endOwner(e)));
    if (a === b) continue;
    const [from, to] = [markOf(w.ends[a ? 0 : 1]), markOf(w.ends[a ? 1 : 0])];
    if (from && to) scene.wired.push([from, to]);
  }
  return scene;
}

/** A pin whose lead runs along the other axis: in line with it on this one,
 *  the wire is straight. */
const across = (p: Mark, k: Axis) => !p.o || (k === 0 ? p.o === 'n' || p.o === 's' : p.o === 'e' || p.o === 'w');
const matches = (p: Mark, q: Mark, k: Axis) => (across(p, k) && across(q, k)) || p.o === q.o;
/** They look at each other: a wire between them would be straight. */
const face = (p: Mark, q: Mark, k: Axis, by: Pt) => {
  if (!p.o || !q.o || p.o === q.o || !across(p, k) || !across(q, k)) return false;
  const gap = q.at[1 - k] - p.at[1 - k] - by[1 - k];
  return (gap > 0) === (p.o === 's' || p.o === 'e');
};

/** The marks of `list`, sorted along `k`, between `lo` and `hi`. */
function* between(list: Mark[], k: Axis, lo: number, hi: number): Generator<Mark> {
  let [a, b] = [0, list.length];
  while (a < b) {
    const mid = (a + b) >> 1;
    if (list[mid].at[k] < lo) a = mid + 1;
    else b = mid;
  }
  for (; a < list.length && list[a].at[k] <= hi; a++) yield list[a];
}

/** Coordinates along `k` of the row a device would stand in: pins facing its
 *  way at the same height. */
function rowOf(scene: GuideScene, p: Mark, k: Axis, by: Pt, tol: number): Mark[] {
  const height = p.at[1 - k] + by[1 - k];
  const row = scene.stillFirst.filter((q) => q.o === p.o && Math.abs(q.at[1 - k] - height) <= tol);
  row.sort((a, b) => a.at[k] - b.at[k]);
  return row.filter((q, i) => i === 0 || q.at[k] - row[i - 1].at[k] > EPS);
}

/** Places in a row where the gap to a neighbour repeats the next one, or
 *  the two gaps to both sides are the same. */
function evenPlaces(row: readonly number[]): number[] {
  const out: number[] = [];
  const n = row.length;
  if (n < 2) return out;
  out.push(row[0] - (row[1] - row[0]), row[n - 1] + (row[n - 1] - row[n - 2]));
  for (let i = 0; i + 1 < n; i++) {
    out.push((row[i] + row[i + 1]) / 2);
    if (i > 0) out.push(row[i] + (row[i] - row[i - 1]));
    if (i + 2 < n) out.push(row[i + 1] - (row[i + 2] - row[i + 1]));
  }
  return out.filter((v) => row.every((r) => Math.abs(r - v) > EPS));
}

/** Prefer 1 to 3 (see the top), then the nearest place, then the nearest pin. */
const [WIRED, EVEN, PIN] = [0, 100, 101];

/**
 * The offset a drag by `raw` takes. `tol`: how far, in drawing units, a guide
 * reaches. `grid`: the grid applies. `only`: the one direction the drag is
 * locked to.
 */
export function guidedOffset(
  scene: GuideScene,
  raw: Pt,
  { tol, grid, only }: { tol: number; grid: boolean; only?: Axis },
): Pt {
  const snap = (v: number) => (grid ? Math.round(v / GRID_SIZE) * GRID_SIZE : v);
  const onGrid = (v: number) => Math.abs(v - Math.round(v / GRID_SIZE) * GRID_SIZE) < EPS;
  const out: Pt = [0, 0];
  for (const k of [0, 1] as const) {
    if (only !== undefined && only !== k) continue;
    let best = { cost: Infinity, by: snap(raw[k]) };
    const take = (by: number, rank: number, far = 0) => {
      const off = Math.abs(by - raw[k]);
      if (off > tol) return;
      const cost = rank + off + far / 10_000;
      if (cost < best.cost) best = { cost, by };
    };
    for (const [p, q] of scene.wired) {
      if (across(p, k) && across(q, k)) take(q.at[k] - p.at[k], WIRED);
    }
    for (const p of scene.movedFirst) {
      if (!p.o || !across(p, k)) continue;
      for (const at of evenPlaces(rowOf(scene, p, k, raw, tol).map((q) => q.at[k]))) {
        const by = at - p.at[k];
        if (!grid || onGrid(by) || onGrid(at)) take(by, EVEN);
      }
    }
    for (const p of scene.moved) {
      const at = p.at[k] + raw[k];
      for (const q of between(scene.still[k], k, at - tol, at + tol)) {
        if (!matches(p, q, k)) continue;
        const by = q.at[k] - p.at[k];
        const far = Math.abs(q.at[1 - k] - p.at[1 - k] - raw[1 - k]);
        if (grid && !onGrid(by) && !(far <= NEAR && face(p, q, k, raw))) continue;
        take(by, PIN, far);
      }
    }
    out[k] = best.by;
  }
  return out;
}

/** What is in line, or evenly spaced, once things have moved by `by`. */
export function guidesAt(scene: GuideScene, by: Pt, only?: Axis): Guide[] {
  const out: Guide[] = [];
  for (const k of [0, 1] as const) {
    if (only !== undefined && only !== k) continue;
    let best: { cost: number; points: Pt[] } | null = null;
    const line = (p: Mark, q: Mark, rank: number) => {
      const from: Pt = [p.at[0] + by[0], p.at[1] + by[1]];
      if (Math.abs(q.at[k] - from[k]) > EPS) return;
      const far = Math.abs(q.at[1 - k] - from[1 - k]);
      if (far < EPS) return;
      if (!best || rank + far < best.cost) best = { cost: rank + far, points: [from, [q.at[0], q.at[1]]] };
    };
    for (const [p, q] of scene.wired) if (across(p, k) && across(q, k)) line(p, q, -1e6);
    for (const p of scene.moved) {
      const at = p.at[k] + by[k];
      for (const q of between(scene.still[k], k, at - EPS, at + EPS)) if (matches(p, q, k)) line(p, q, 0);
    }
    if (best) out.push({ kind: 'line', points: (best as { points: Pt[] }).points });
    const gaps = evenGaps(scene, k, by);
    if (gaps) out.push({ kind: 'gaps', points: gaps });
  }
  return out;
}

/** The longest run of equal gaps that a moved device is part of. */
function evenGaps(scene: GuideScene, k: Axis, by: Pt): Pt[] | null {
  let best: Pt[] | null = null;
  for (const p of scene.movedFirst) {
    if (!p.o || !across(p, k)) continue;
    const me = p.at[k] + by[k];
    const row = rowOf(scene, p, k, by, EPS).map((q) => q.at[k]);
    if (row.length < 2 || row.some((v) => Math.abs(v - me) < EPS)) continue;
    const all = [...row, me].sort((a, b) => a - b);
    const i = all.indexOf(me);
    for (const gap of new Set([all[i] - all[i - 1], all[i + 1] - all[i]])) {
      if (!(gap > EPS)) continue;
      let [a, b] = [i, i];
      while (a > 0 && Math.abs(all[a] - all[a - 1] - gap) < EPS) a--;
      while (b + 1 < all.length && Math.abs(all[b + 1] - all[b] - gap) < EPS) b++;
      if (b - a < 2 || (best && b - a + 1 <= best.length)) continue;
      const h = p.at[1 - k] + by[1 - k];
      best = all.slice(a, b + 1).map((v): Pt => (k === 0 ? [v, h] : [h, v]));
    }
  }
  return best;
}

// ---- Shown while dragging --------------------------------------------------

type Listener = (g: readonly Guide[]) => void;
const NONE: readonly Guide[] = [];
let shown: readonly Guide[] = NONE;
let shownKey = '';
const listeners = new Set<Listener>();

export function publishGuides(guides: readonly Guide[]): void {
  const key = guides.length ? JSON.stringify(guides) : '';
  if (key === shownKey) return;
  shownKey = key;
  shown = guides.length ? guides : NONE;
  for (const l of listeners) l(shown);
}

export const getGuides = (): readonly Guide[] => shown;

export function subscribeGuides(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
