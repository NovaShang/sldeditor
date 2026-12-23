/**
 * Connection dots: which points of a drawing carry one, and which wires run
 * through such a point without being joined there.
 *
 * A dot says that every wire through its point is connected. Drawing and
 * editing keep it that way (`store/crossing.ts`); where a wire comes to lie
 * under a dot by other means (a device was moved, a file came that way) it is
 * drawn apart: it hops the dot, or breaks beside it.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { WireEnd, WireId } from '../model';

type Pt = [number, number];

/** Radius of a connection dot in the exports. */
export const CONNECTION_DOT_R = 3.5;

/** How far a wire that is not joined keeps from the middle of a dot. */
export const DOT_CLEARANCE = 7;

/** A wire this near the middle of a dot runs through its ink. */
export const DOT_REACH = 3.4;

const EPS = 0.5;

/**
 * Whether a junction with this many conductors on it is drawn as a dot, on the
 * canvas and in every export: where 3+ meet. A corner, a pass-through or the
 * loose end of a wire gets none. The canvas also shows one without any wire
 * (`loneDots`).
 */
export const showsDot = (degree: number): boolean => degree >= 3;

/**
 * The junctions no wire is on that the canvas shows all the same, so that
 * whoever put one there finds it again; on paper it would say nothing. Not
 * where a pin, a busbar or the end of a wire is: there it would say that they
 * are joined, and there is nothing to find.
 */
export function loneDots(model: InternalModel): Set<string> {
  const lone = [...model.junctions].filter(([, j]) => j.degree === 0);
  if (!lone.length) return new Set();
  const near = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= DOT_REACH;
  const taken = [
    ...[...model.terminals.values()].filter((t) => !t.role || model.terminalToNode.has(t.ref)).map((t) => t.world),
    ...[...model.wireRenders.values()].flatMap((r) => (r.path.length > 1 ? [r.path[0], r.path[r.path.length - 1]] : [])),
  ];
  const free = lone.filter(
    ([, { world }]) => !taken.some((p) => near(p, world)) && ![...model.buses.values()].some((b) => onBus(b.geometry, world)),
  );
  return new Set(free.map(([id]) => id));
}

/**
 * Every connection dot an export draws, for all formats: the junctions that
 * show one, and on circuit diagrams the T at a pin and the tap off a bus.
 */
export function connectionDots(model: InternalModel): { id?: string; at: readonly [number, number] }[] {
  const junctions = [...model.junctions.values()].filter((j) => showsDot(j.degree));
  return [
    ...junctions.map((j) => ({ id: j.junction.id, at: j.world })),
    ...circuitSolderDots(model).map((at) => ({ at })),
  ];
}

/**
 * Solder dots a circuit diagram needs IN ADDITION to junction dots (which
 * every diagram already draws where 3+ wires meet at a junction).
 *
 * A dot belongs wherever 3+ conductors of one net meet. Counted at each wire
 * end:
 *   - every wire ending at the point: 1;
 *   - a device terminal at the point: 1 (its lead) — so two wires on one pin
 *     (a T at the pin) get a dot, one wire does not;
 *   - a bus passing through the point: 2, or 1 at the bus's very end — so a
 *     tap off a rail gets a dot and a wire meeting the rail's end (a corner)
 *     does not.
 * What only lies there and is not joined counts for nothing, and under a rail
 * of another net there is no dot at all: a rail cannot be drawn apart from it.
 * Junction points are left to the junction layer, so nothing is dotted twice.
 * Empty for single-line documents.
 */
export function circuitSolderDots(model: InternalModel): Pt[] {
  return solderDots(model).map((d) => d.at);
}

function solderDots(model: InternalModel): { at: Pt; node: string }[] {
  if (model.diagramType !== 'circuit') return [];
  const key = (p: readonly number[]) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

  const ends = new Map<string, { at: Pt; nets: Map<string, number> }>();
  const count = (at: { nets: Map<string, number> }, node: string, n: number) => at.nets.set(node, (at.nets.get(node) ?? 0) + n);
  for (const r of model.wireRenders.values()) {
    const node = model.wireNodes.get(r.wireId);
    if (r.path.length < 2 || node === undefined) continue;
    for (const p of [r.path[0], r.path[r.path.length - 1]]) {
      const k = key(p);
      let here = ends.get(k);
      if (!here) ends.set(k, (here = { at: [p[0], p[1]], nets: new Map() }));
      count(here, node, 1);
    }
  }
  if (ends.size === 0) return [];

  for (const rj of model.junctions.values()) ends.delete(key(rj.world));
  for (const t of model.terminals.values()) {
    const here = ends.get(key(t.world));
    const node = model.terminalToNode.get(t.ref);
    if (here && node !== undefined) count(here, node, 1);
  }

  const out: { at: Pt; node: string }[] = [];
  for (const { at, nets } of ends.values()) {
    const rails: string[] = [];
    for (const [id, { geometry }] of model.buses) {
      const n = busConductorsAt(geometry, at);
      if (!n) continue;
      const node = model.terminalToNode.get(id) ?? `bus ${id}`;
      rails.push(node);
      count({ nets }, node, n);
    }
    const node = [...nets].find(([, n]) => n >= 3)?.[0];
    if (node !== undefined && rails.every((r) => r === node)) out.push({ at, node });
  }
  return out;
}

/** 2 where the point is on a bus's run, 1 at either end of it, else 0. */
function busConductorsAt(
  g: { at: [number, number]; span: number; axis: 'x' | 'y' },
  p: readonly [number, number],
): number {
  const EPS = 0.01;
  const half = g.span / 2;
  const along = g.axis === 'x' ? p[0] - g.at[0] : p[1] - g.at[1];
  const across = g.axis === 'x' ? p[1] - g.at[1] : p[0] - g.at[0];
  if (Math.abs(across) > EPS || Math.abs(along) > half + EPS) return 0;
  return Math.abs(Math.abs(along) - half) <= EPS ? 1 : 2;
}

/** A dot with a wire through it that is not joined to it. */
export interface PassedDot {
  wireId: WireId;
  /** The leg of its path the dot is on. */
  seg: number;
  at: Pt;
  /** What the dot stands for: a junction, a pin or a bus. */
  end?: WireEnd;
  /** A junction without wires: only the canvas shows it. */
  lone?: boolean;
  /** The wire breaks beside the dot: it does not hop on this drawing, or
   *  cannot because it turns there. */
  breaks?: boolean;
}

/** Every wire that runs through a dot of another net. */
export function passedDots(model: InternalModel): PassedDot[] {
  interface Dot { at: Pt; node?: string; end?: WireEnd; lone?: boolean }
  const dots: Dot[] = [];
  const alone = loneDots(model);
  for (const [id, j] of model.junctions) {
    const lone = alone.has(id);
    if (!lone && !showsDot(j.degree)) continue;
    dots.push({ at: [j.world[0], j.world[1]], node: model.terminalToNode.get(id), end: id, ...(lone ? { lone } : {}) });
  }
  const solder = solderDots(model);
  if (solder.length) {
    const key = (p: readonly number[]) => `${Math.round(p[0])},${Math.round(p[1])}`;
    const pins = new Map<string, WireEnd>();
    for (const t of model.terminals.values()) {
      const node = model.terminalToNode.get(t.ref);
      if (node !== undefined) pins.set(`${key(t.world)} ${node}`, t.ref);
    }
    for (const { at, node } of solder) {
      const bus = () => [...model.buses].find(([id, b]) => model.terminalToNode.get(id) === node && onBus(b.geometry, at))?.[0];
      dots.push({ at, node, end: pins.get(`${key(at)} ${node}`) ?? bus() });
    }
  }
  if (!dots.length) return [];

  // Wires run along x or y: a leg only looks at the dots beside its own line.
  const CELL = 4;
  const lines = [new Map<number, Dot[]>(), new Map<number, Dot[]>()];
  for (const dot of dots) {
    for (const k of [0, 1]) {
      const v = Math.floor(dot.at[k] / CELL);
      const list = lines[k].get(v);
      if (list) list.push(dot);
      else lines[k].set(v, [dot]);
    }
  }
  const near = (p: readonly number[], q: readonly number[], d = EPS) => Math.hypot(p[0] - q[0], p[1] - q[1]) < d;
  const out: PassedDot[] = [];
  for (const { wireId, path, drawn } of model.wireRenders.values()) {
    if (path.length < 2) continue;
    const node = model.wireNodes.get(wireId);
    const last = path.length - 1;
    const met = new Map<Dot, { off: number; pass: PassedDot }>();
    for (let seg = 0; seg < last; seg++) {
      const [a, b] = [path[seg], path[seg + 1]];
      const k = Math.abs(a[0] - b[0]) < EPS ? 0 : Math.abs(a[1] - b[1]) < EPS ? 1 : null;
      const v = k === null ? 0 : Math.floor(a[k] / CELL);
      const on = k === null ? [dots] : [-1, 0, 1].map((o) => lines[k].get(v + o) ?? []);
      for (const list of on) {
        for (const dot of list) {
          const off = offLeg(a, b, dot.at);
          if (off > DOT_REACH || (node !== undefined && node === dot.node) || off >= (met.get(dot)?.off ?? Infinity)) continue;
          // It ends on the very spot: that is no wire passing by.
          if (near(path[0], dot.at) || near(path[last], dot.at)) continue;
          // A hop needs a straight stretch to stand on, and what ends right
          // beside the dot has none.
          const turns = (seg > 0 && near(a, dot.at, DOT_CLEARANCE)) || (seg + 1 < last && near(b, dot.at, DOT_CLEARANCE));
          met.set(dot, {
            off,
            pass: {
              wireId,
              seg,
              at: dot.at,
              ...(dot.end ? { end: dot.end } : {}),
              ...(dot.lone ? { lone: true } : {}),
              ...(!model.hops || dot.lone || turns ? { breaks: true } : {}),
            },
          });
        }
      }
    }
    for (const { pass } of met.values()) out.push(pass);
    // A hop over the wire next to a dot can swing into it.
    for (let i = 1; drawn && i < drawn.length; i++) {
      const [a, b] = [drawn[i - 1], drawn[i]];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 2 * CELL) {
        for (const o of [-2, -1, 0, 1, 2]) {
          for (const dot of lines[0].get(Math.floor(a[0] / CELL) + o) ?? []) {
            if (met.has(dot) || dot.node === node || offLeg(a, b, dot.at) > DOT_REACH) continue;
            if (near(path[0], dot.at) || near(path[last], dot.at)) continue;
            const pass: PassedDot = { wireId, seg: 0, at: dot.at, ...(dot.end ? { end: dot.end } : {}), ...(dot.lone ? { lone: true } : {}), breaks: true };
            met.set(dot, { off: 0, pass });
            out.push(pass);
          }
        }
      }
    }
  }
  return out;
}

/**
 * The line or lines every wire is drawn with, the same on the canvas and in
 * all exports: hops where the drawing has them, and a break beside each dot
 * the wire runs through without being joined there. `lone`: also beside the
 * dots only the canvas shows.
 */
export function wireLines(model: InternalModel, lone = false): Map<WireId, Pt[][]> {
  const cuts = new Map<WireId, Pt[]>();
  for (const p of passedDots(model)) {
    if (!p.breaks || (p.lone && !lone)) continue;
    const list = cuts.get(p.wireId);
    if (list) list.push(p.at);
    else cuts.set(p.wireId, [p.at]);
  }
  return new Map(
    [...model.wireRenders].map(([id, r]) => {
      const line = r.drawn ?? r.path;
      const at = cuts.get(id);
      return [id, at ? clearOf([line], at) : [line]];
    }),
  );
}

/** `lines` without what lies within `DOT_CLEARANCE` of one of `dots`. */
export function clearOf(lines: Pt[][], dots: readonly Pt[]): Pt[][] {
  for (const [cx, cy] of dots) {
    lines = lines.flatMap((line) => {
      const out: Pt[][] = [];
      let cur: Pt[] = [];
      const end = () => {
        if (cur.length > 1) out.push(cur);
        cur = [];
      };
      for (let i = 0; i + 1 < line.length; i++) {
        const [a, b] = [line[i], line[i + 1]];
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const len = Math.hypot(dx, dy);
        if (len === 0) continue;
        const along = ((cx - a[0]) * dx + (cy - a[1]) * dy) / len;
        const off2 = (a[0] + (dx / len) * along - cx) ** 2 + (a[1] + (dy / len) * along - cy) ** 2;
        const half = off2 < DOT_CLEARANCE ** 2 ? Math.sqrt(DOT_CLEARANCE ** 2 - off2) : 0;
        const at = (d: number): Pt => [a[0] + (dx / len) * d, a[1] + (dy / len) * d];
        const [from, to] = [Math.max(0, along - half), Math.min(len, along + half)];
        if (half === 0 || from >= len || to <= 0) {
          if (!cur.length) cur.push(a);
          cur.push(b);
          continue;
        }
        if (from > 0) {
          if (!cur.length) cur.push(a);
          cur.push(at(from));
        }
        end();
        if (to < len) cur.push(at(to), b);
      }
      end();
      return out;
    });
  }
  return lines;
}
/** Whether `p` lies on a bus. */
export const onBus = (g: Parameters<typeof busConductorsAt>[0], p: readonly [number, number]): boolean => busConductorsAt(g, p) > 0;

/** How far `p` is from the leg `a` to `b`. */
export function offLeg(a: readonly [number, number], b: readonly [number, number], p: readonly [number, number]): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
}
