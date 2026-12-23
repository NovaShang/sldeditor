/**
 * The layout commands: auto-layout, then room for the names.
 *
 * Auto-layout (`compiler/auto-layout`) spaces symbols and knows nothing of
 * text. It also runs whenever a drawing without positions is opened, so it has
 * to stay as it is: a change there would move things nobody asked to move. What
 * a command adds therefore happens here, on its result, and the result is
 * written into the drawing.
 *
 * Room is made by drawing the plan apart, not by moving single devices:
 * everything from a column on goes right by the same amount, and buses grow
 * with what hangs from them. Columns stay columns, the order stays, and a
 * straight wire stays straight. The same again downwards for names that are
 * taller than the gap to the next device.
 *
 * Feeders keep the order they had on the drawing. Texts on wires and free
 * notes are not looked at.
 */

import { compile } from '../compiler';
import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import { elementLabelBoxes } from '../lib/element-labels';
import type { DiagramFile, ElementId, WireEnd } from '../model';
import { busReaching } from './copies';
import { endOwner } from './group-move';
import { keepPlaces } from './keep-places';

type Pt = [number, number];
type Axis = 0 | 1;

interface Rect {
  lo: Pt;
  hi: Pt;
  text: boolean;
}

/** Air beside and between texts. */
const GAP: Pt = [8, 3];
/** Two boxes that share less than this lie beside, not over, each other. */
const TOUCH = 1.5;
const STEP = 10;

interface Thing {
  id: ElementId;
  /** The column and the row it stands in: where the pin at its top is. */
  key: Pt;
  rects: Rect[];
}

function thingsOf(d: DiagramFile, m: InternalModel): Thing[] {
  const text = elementLabelBoxes(m, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize, sheets: d.sheets });
  return [...m.elements.keys()].flatMap((id) => {
    const at = m.layout.get(id)?.at;
    if (!at) return [];
    const pins = (m.elementToTerminals.get(id) ?? []).map((r) => m.terminals.get(r)!).filter((t) => t && !t.role);
    const pin = pins.find((t) => t.orientation === 'n') ?? pins.find((t) => t.orientation === 's') ?? pins[0];
    const rects: Rect[] = [];
    const body = targetBox(m, id);
    if (body) rects.push({ lo: [body.minX, body.minY], hi: [body.maxX, body.maxY], text: false });
    const t = text.get(id);
    if (t) rects.push({ lo: [t.x1, t.y1], hi: [t.x2, t.y2], text: true });
    return [{ id, key: pin ? [pin.world[0], pin.world[1]] : [at[0], at[1]], rects }];
  });
}

/** Offsets along `k` that leave no text on a text or a symbol. `fixed` things
 *  do not move; the others go round them. */
function shifts(things: Thing[], k: Axis, fixed: (id: ElementId) => boolean): Map<number, number> {
  const out = new Map<number, number>();
  const still = things.filter((t) => fixed(t.id));
  const columns = new Map<number, Thing[]>();
  for (const t of things) {
    if (fixed(t.id)) continue;
    const key = Math.round(t.key[k]);
    const list = columns.get(key);
    if (list) list.push(t);
    else columns.set(key, [t]);
  }
  const over = (a: Rect, b: Rect) => Math.min(a.hi[1 - k], b.hi[1 - k]) - Math.max(a.lo[1 - k], b.lo[1 - k]) > TOUCH;
  const gap = (a: Rect, b: Rect) => (a.text || b.text ? GAP[k] : 0);
  const placed: { t: Thing; by: number }[] = [];
  let by = 0;
  for (const key of [...columns.keys()].sort((a, b) => a - b)) {
    const column = columns.get(key)!;
    for (const b of column) {
      for (const { t: a, by: aBy } of placed) {
        for (const p of a.rects) for (const q of b.rects) {
          if ((p.text || q.text) && over(p, q)) by = Math.max(by, p.hi[k] + aBy + gap(p, q) - q.lo[k]);
        }
      }
    }
    by = Math.ceil(by / STEP - 1e-6) * STEP;
    const hits = () => column.some((b) => still.some((a) => a.rects.some((p) => b.rects.some((q) =>
      over(p, q) && q.lo[k] + by < p.hi[k] + gap(p, q) && q.hi[k] + by > p.lo[k] - gap(p, q)))));
    for (let n = 0; still.length && n < 200 && hits(); n++) by += STEP;
    out.set(key, by);
    for (const t of column) placed.push({ t, by });
  }
  return out;
}

/** The offset of a coordinate: that of the last column up to it. */
function shiftAt(by: Map<number, number>, v: number): number {
  let out = 0;
  let last = -Infinity;
  for (const [key, s] of by) if (key <= v + 0.5 && key > last) [last, out] = [key, s];
  return out;
}

function drawnApart(d: DiagramFile, k: Axis, fixed: (id: string) => boolean): DiagramFile {
  const m = compile(d);
  const things = thingsOf(d, m);
  const by = shifts(things, k, fixed);
  if (![...by.values()].some(Boolean)) return d;
  const move = (p: readonly [number, number], s: number): Pt => (k === 0 ? [p[0] + s, p[1]] : [p[0], p[1] + s]);
  const layout = { ...(d.layout ?? {}) };
  for (const t of things) {
    if (fixed(t.id) || !layout[t.id]) continue;
    layout[t.id] = { ...layout[t.id], at: move(layout[t.id].at, by.get(Math.round(t.key[k])) ?? 0) };
  }
  return {
    ...d,
    layout,
    buses: d.buses?.map((b) => {
      const g = m.buses.get(b.id)?.geometry;
      if (fixed(b.id) || !b.layout || !g) return b;
      if ((g.axis === 'x' ? 0 : 1) !== k) return { ...b, layout: { ...b.layout, at: move(b.layout.at, shiftAt(by, g.at[k])) } };
      const [lo, hi] = [g.at[k] - g.span / 2, g.at[k] + g.span / 2];
      const [a, z] = [lo + shiftAt(by, lo), hi + shiftAt(by, hi)];
      return { ...b, layout: { ...b.layout, at: move(b.layout.at, (a + z) / 2 - g.at[k]), span: z - a } };
    }),
    junctions: d.junctions?.map((j) =>
      fixed(j.id) || !j.layout ? j : { ...j, layout: { at: move(j.layout.at, shiftAt(by, j.layout.at[k])) } },
    ),
  };
}

/** Everything placed by auto-layout, with room for the names. */
function planned(d: DiagramFile, m: InternalModel): DiagramFile {
  const xOf = (end: WireEnd) => m.terminals.get(end as never)?.world[0] ?? m.junctions.get(end)?.world[0];
  const ofElement = (id: string) => m.layout.get(id)?.at[0] ?? 0;
  const ofWire = (ends: readonly WireEnd[]) => Math.min(...ends.map((e) => xOf(e) ?? Infinity));
  const bare: DiagramFile = {
    ...d,
    // Auto-layout hangs feeders on a bus in the order of the document.
    elements: [...d.elements].sort((a, b) => ofElement(a.id) - ofElement(b.id)),
    wires: d.wires && [...d.wires].sort((a, b) => ofWire(a.ends) - ofWire(b.ends)),
    layout: undefined,
    buses: d.buses?.map(({ layout: _layout, ...rest }) => rest),
    junctions: d.junctions?.map(({ layout: _layout, ...rest }) => rest),
  };
  const none = () => false;
  return drawnApart(drawnApart(keepPlaces(bare, compile(bare)), 0, none), 1, none);
}

const placeOf = (m: InternalModel, id: string): readonly [number, number] | undefined =>
  m.layout.get(id)?.at ?? m.buses.get(id)?.geometry.at ?? m.junctions.get(id)?.world;

const median = (v: number[]) => [...v].sort((a, b) => a - b)[(v.length - 1) >> 1];

/**
 * Only the things in `only` laid out: each wired piece of them takes the shape
 * it has in a layout of the whole drawing and is set down where it fits what
 * stays: in the column of the device it is wired to, at the usual distance
 * from the bus. A piece wired to nothing stays about where it was.
 */
function plannedIn(d: DiagramFile, m: InternalModel, only: ReadonlySet<string>): DiagramFile {
  const kept = keepPlaces(d, m);
  const plan = planned(d, m);
  const pm = compile(plan);
  const links = (d.wires ?? []).map((w) => w.ends.map(endOwner));
  const by = new Map<string, Pt>();
  for (const first of only) {
    if (by.has(first)) continue;
    const piece = new Set([first]);
    for (const id of piece) {
      for (const ends of links) if (ends.includes(id)) for (const e of ends) if (only.has(e)) piece.add(e);
    }
    const moved = (id: string): Pt[] => {
      const [p, q] = [placeOf(pm, id), placeOf(m, id)];
      return p && q ? [[q[0] - p[0], q[1] - p[1]]] : [];
    };
    const near = [...new Set(links.filter((l) => l.some((e) => piece.has(e))).flat())].filter((id) => !piece.has(id));
    const own = [...piece].flatMap(moved);
    // Along a bus any place is as good as another: it says nothing about it.
    const across = (k: Axis) => {
      const said = near.filter((id) => (m.buses.get(id)?.geometry.axis === 'x' ? 0 : m.buses.has(id) ? 1 : -1) !== k).flatMap(moved);
      const all = said.length ? said : own;
      return all.length ? Math.round(median(all.map((o) => o[k])) / STEP) * STEP : 0;
    };
    const off: Pt = [across(0), across(1)];
    for (const id of piece) by.set(id, off);
  }
  const put = <T extends { at: readonly [number, number] }>(id: string, l: T): T => {
    const o = by.get(id)!;
    return { ...l, at: [l.at[0] + o[0], l.at[1] + o[1]] };
  };
  const layout = { ...(kept.layout ?? {}) };
  for (const id of only) if (plan.layout?.[id]) layout[id] = put(id, plan.layout[id]);
  const next: DiagramFile = {
    ...kept,
    layout,
    buses: kept.buses?.map((b) => {
      const l = only.has(b.id) && plan.buses?.find((n) => n.id === b.id)?.layout;
      return l ? { ...b, layout: put(b.id, l) } : b;
    }),
    junctions: kept.junctions?.map((j) => {
      const l = only.has(j.id) && plan.junctions?.find((n) => n.id === j.id)?.layout;
      return l ? { ...j, layout: put(j.id, l) } : j;
    }),
  };
  const fixed = (id: string) => !only.has(id);
  return drawnApart(drawnApart(next, 0, fixed), 1, fixed);
}

/**
 * `d` laid out afresh: all of it, or only the devices and buses in `only`.
 */
export function autoArranged(d: DiagramFile, m: InternalModel, only?: ReadonlySet<string>): DiagramFile {
  const goes = (id: string) => !only || only.has(id);
  const fixed = (id: string) => !goes(id);
  let next = only ? plannedIn(d, m, only) : planned(d, m);

  const after = compile(next);
  if (only) {
    // A bus that stays reaches out to the feeders that have moved along it.
    for (const id of new Set((d.wires ?? []).flatMap((w) => w.ends.filter((e) => after.buses.has(e) && fixed(e))))) {
      const taps = (moved: boolean) =>
        (d.wires ?? []).filter((w) => w.ends.includes(id)).flatMap((w) => {
          const end = w.ends[w.ends[0] === id ? 1 : 0];
          const at = (after.terminals.get(end as never) ?? after.junctions.get(end))?.world;
          return at && goes(endOwner(end)) === moved ? [at] : [];
        });
      // Compiled again each time: two buses may grow towards each other.
      if (taps(true).length) next = busReaching(next, compile(next), id, taps(true), taps(false));
    }
  }

  // A route drawn by hand fits where things stood. It goes along with devices
  // that kept their distance; any other wire is the router's again.
  const movedBy = (end: WireEnd): string => {
    const id = endOwner(end);
    const [p, q] = [placeOf(m, id), placeOf(after, id)];
    return p && q ? `${q[0] - p[0]},${q[1] - p[1]}` : '';
  };
  return {
    ...d,
    layout: next.layout,
    buses: d.buses?.map((b) => next.buses!.find((n) => n.id === b.id)!),
    junctions: d.junctions?.map((j) => next.junctions!.find((n) => n.id === j.id)!),
    wires: d.wires?.map((w) => {
      if (!w.path) return w;
      const [a, b] = w.ends.map(movedBy);
      if (a && a === b) {
        const [dx, dy] = a.split(',').map(Number);
        return { ...w, path: w.path.map(([x, y]): Pt => [x + dx, y + dy]) };
      }
      const { path: _path, ...rest } = w;
      return rest;
    }),
  };
}
