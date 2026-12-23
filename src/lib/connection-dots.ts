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
import type { Wire, WireEnd, WireId } from '../model';

type Pt = [number, number];

/** Radius of a connection dot in the exports. */
export const CONNECTION_DOT_R = 3.5;

/** How far a wire that is not joined keeps from the middle of a dot. */
export const DOT_CLEARANCE = 7;

const EPS = 0.5;

/**
 * Whether a junction with this many conductors on it is drawn as a dot, on the
 * canvas and in every export: where 3+ meet. A corner, a pass-through or the
 * loose end of a wire gets none. The canvas also shows one without any wire
 * (`isLoneDot`).
 */
export const showsDot = (degree: number): boolean => degree >= 3;

/** A junction no wire is on. Only the canvas shows it, so that whoever put it
 *  there finds it again; on paper it would say nothing. */
export const isLoneDot = (degree: number): boolean => degree === 0;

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
 * A dot belongs wherever 3+ conductors meet. Counted at each wire end:
 *   - every wire ending at the point: 1;
 *   - a device terminal at the point: 1 (its lead) — so two wires on one pin
 *     (a T at the pin) get a dot, one wire does not;
 *   - a bus passing through the point: 2, or 1 at the bus's very end — so a
 *     tap off a rail gets a dot and a wire meeting the rail's end (a corner)
 *     does not.
 * Junction points are left to the junction layer, so nothing is dotted twice.
 * Empty for single-line documents.
 */
export function circuitSolderDots(model: InternalModel): Pt[] {
  if (model.diagramType !== 'circuit') return [];
  const key = (p: readonly number[]) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

  const wireEnds = new Map<string, { at: Pt; n: number }>();
  for (const r of model.wireRenders.values()) {
    if (r.path.length < 2) continue;
    for (const p of [r.path[0], r.path[r.path.length - 1]]) {
      const k = key(p);
      const cur = wireEnds.get(k);
      if (cur) cur.n++;
      else wireEnds.set(k, { at: [p[0], p[1]], n: 1 });
    }
  }
  if (wireEnds.size === 0) return [];

  const junctionAt = new Set<string>();
  for (const rj of model.junctions.values()) junctionAt.add(key(rj.world));
  const terminalsAt = new Map<string, number>();
  for (const t of model.terminals.values()) {
    const k = key(t.world);
    terminalsAt.set(k, (terminalsAt.get(k) ?? 0) + 1);
  }

  const out: Pt[] = [];
  for (const [k, { at, n }] of wireEnds) {
    if (junctionAt.has(k)) continue;
    let count = n + (terminalsAt.get(k) ?? 0);
    for (const { geometry } of model.buses.values()) {
      count += busConductorsAt(geometry, at);
      if (count >= 3) break;
    }
    if (count >= 3) out.push(at);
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
  /** A junction without wires. */
  lone?: boolean;
  /** The wire turns there. */
  corner?: boolean;
}

/** Every one of `wires` that runs through a dot of another net. */
export function passedDots(model: InternalModel, wires: readonly Wire[] | undefined): PassedDot[] {
  interface Dot { at: Pt; node?: string; end?: WireEnd; lone?: boolean }
  const dots: Dot[] = [];
  for (const [id, j] of model.junctions) {
    const lone = isLoneDot(j.degree);
    if (!lone && !showsDot(j.degree)) continue;
    dots.push({ at: [j.world[0], j.world[1]], node: model.terminalToNode.get(id), end: id, ...(lone ? { lone } : {}) });
  }
  const solder = circuitSolderDots(model);
  if (solder.length) {
    const key = (p: readonly number[]) => `${Math.round(p[0])},${Math.round(p[1])}`;
    const nodes = new Map<string, string | undefined>();
    for (const w of wires ?? []) {
      const path = model.wireRenders.get(w.id)?.path;
      for (const p of path && path.length > 1 ? [path[0], path[path.length - 1]] : []) nodes.set(key(p), model.terminalToNode.get(w.ends[0]));
    }
    const pins = new Map([...model.terminals.values()].filter((t) => !t.role).map((t) => [key(t.world), t.ref]));
    for (const at of solder) dots.push({ at, node: nodes.get(key(at)), end: pins.get(key(at)) ?? [...model.buses].find(([, b]) => onBus(b.geometry, at))?.[0] });
  }
  if (!dots.length) return [];

  // Wires run along x or y: a leg only looks at the dots on its own line.
  const lines = [new Map<number, Dot[]>(), new Map<number, Dot[]>()];
  for (const dot of dots) {
    for (const k of [0, 1]) {
      const v = Math.round(dot.at[k]);
      const list = lines[k].get(v);
      if (list) list.push(dot);
      else lines[k].set(v, [dot]);
    }
  }
  const out: PassedDot[] = [];
  for (const { id: wireId, ends } of wires ?? []) {
    const path = model.wireRenders.get(wireId)?.path;
    if (!path || path.length < 2) continue;
    const node = model.terminalToNode.get(ends[0]);
    const near = (p: readonly number[], q: readonly number[]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < EPS;
    const met = new Set<Dot>();
    for (let seg = 0; seg + 1 < path.length; seg++) {
      const [a, b] = [path[seg], path[seg + 1]];
      const k = Math.abs(a[0] - b[0]) < EPS ? 0 : Math.abs(a[1] - b[1]) < EPS ? 1 : null;
      const v = k === null ? 0 : Math.round(a[k]);
      const on = k === null ? [dots] : [-1, 0, 1].map((o) => lines[k].get(v + o) ?? []);
      for (const list of on) {
        for (const dot of list) {
          if (met.has(dot) || offLeg(a, b, dot.at) > EPS) continue;
          if (near(path[0], dot.at) || near(path[path.length - 1], dot.at)) continue;
          if (node !== undefined && node === dot.node) continue;
          met.add(dot);
          out.push({
            wireId,
            seg,
            at: dot.at,
            ...(dot.end ? { end: dot.end } : {}),
            ...(dot.lone ? { lone: true } : {}),
            ...(near(a, dot.at) || near(b, dot.at) ? { corner: true } : {}),
          });
        }
      }
    }
  }
  return out;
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
