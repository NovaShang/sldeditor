/**
 * What lies on each other on the drawing and is not connected.
 *
 * Drawing and moving connect what meets (`store/touching-pins.ts`), so these
 * are places from an older file, from a host, from turning or arranging
 * things, or two potentials that were not joined on purpose. The picture says
 * "connected" there; the check says that it is not.
 */

import type { InternalModel } from '../compiler/internal-model';
import { offLeg, onBus, showsDot } from '../lib/connection-dots';
import type { DiagramFile, WireEnd, WireId } from '../model';
import { Nets } from '../store/known-nets';

export interface LooksJoined {
  at: [number, number];
  /** What lies there: a pin or a junction. */
  from: WireEnd;
  /** What it lies on. */
  joins?: WireEnd;
  /** Or the wire that runs through there. */
  wire?: WireId;
  /** The two are different potentials: not joined on purpose. */
  apart?: boolean;
}

const SAME = 0.5;

export function looksJoined(d: DiagramFile, m: InternalModel): LooksJoined[] {
  const out: LooksJoined[] = [];
  const node = (e: WireEnd) => m.terminalToNode.get(e);
  const foreign = (a: WireEnd, b: WireEnd) => node(a) === undefined || node(a) !== node(b);
  // Some things that lie on each other say nothing (a corner on a wire). They
  // are told where the two are different potentials: put there by hand, they
  // were left apart for that.
  let nets: Nets | undefined;
  const clash = (a: WireEnd, b: WireEnd) => !(nets ??= new Nets(m, d)).agree(a, b);
  const cells = new Map<string, { ref: WireEnd; at: readonly [number, number] }[]>();
  const around = (p: readonly [number, number]) =>
    [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(`${Math.round(p[0]) + i},${Math.round(p[1]) + j}`) ?? []));
  const near = (p: readonly [number, number], q: readonly [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= SAME;
  const put = (ref: WireEnd, at: readonly [number, number]) => {
    const k = `${Math.round(at[0])},${Math.round(at[1])}`;
    const list = cells.get(k);
    if (list) list.push({ ref, at });
    else cells.set(k, [{ ref, at }]);
  };
  const add = (from: WireEnd, at: readonly [number, number], on: { joins: WireEnd } | { wire: WireId }) =>
    out.push({ from, at: [at[0], at[1]], ...on, ...('joins' in on && clash(from, on.joins) ? { apart: true } : {}) });

  // Pins on busbars and on each other. PE and N pins sit on the outline of a
  // symbol and draw nothing until something is wired to them.
  const pins = [...m.terminals.values()].filter((t) => !t.role || node(t.ref) !== undefined);
  for (const t of pins) {
    for (const o of around(t.world)) {
      const other = m.terminals.get(o.ref as never)!;
      if (other.elementId === t.elementId || !near(o.at, t.world)) continue;
      // Leads that leave the same way: one symbol on top of another. That says
      // something about wires only where both have some.
      if (other.orientation === t.orientation && (node(t.ref) === undefined || node(o.ref) === undefined)) continue;
      if (foreign(t.ref, o.ref) && ((node(t.ref) ?? node(o.ref)) !== undefined || clash(t.ref, o.ref))) add(t.ref, t.world, { joins: o.ref });
    }
    put(t.ref, t.world);
    for (const [id, { geometry }] of m.buses) if (onBus(geometry, t.world) && foreign(t.ref, id)) add(t.ref, t.world, { joins: id });
  }
  // Dots. What a loose end lies on is told by the caller, wires apart.
  for (const [id, j] of m.junctions) {
    if (j.degree >= 2) {
      for (const o of around(j.world)) {
        if (near(o.at, j.world) && foreign(id, o.ref) && (showsDot(j.degree) || !m.junctions.has(o.ref) || showsDot(m.junctions.get(o.ref)!.degree) || clash(id, o.ref))) {
          add(id, j.world, { joins: o.ref });
        }
      }
      put(id, j.world);
      // A corner on a rail is no dot.
      for (const [bus, { geometry }] of m.buses) {
        if (onBus(geometry, j.world) && foreign(id, bus) && (showsDot(j.degree) || clash(id, bus))) add(id, j.world, { joins: bus });
      }
    }
  }
  // Loose ends and wired pins on a wire: a T without its dot. And joints that
  // were not joined to it because the two are different.
  const tips = [
    ...[...m.junctions].flatMap(([ref, j]) => (showsDot(j.degree) ? [] : [{ ref, at: j.world }])),
    ...pins.flatMap((t) => (node(t.ref) === undefined ? [] : [{ ref: t.ref as WireEnd, at: t.world }])),
  ];
  const lines = [new Map<number, typeof tips>(), new Map<number, typeof tips>()];
  for (const tip of tips) {
    for (const k of [0, 1]) {
      const v = Math.round(tip.at[k]);
      const list = lines[k].get(v);
      if (list) list.push(tip);
      else lines[k].set(v, [tip]);
    }
  }
  const ends = new Map((d.wires ?? []).map((w) => [w.id, w.ends[0]]));
  const lone = new Map<WireEnd, WireEnd[]>();
  for (const { wireId, path } of m.wireRenders.values()) {
    const end = ends.get(wireId)!;
    const told = new Set<WireEnd>();
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]];
      const k = Math.abs(a[0] - b[0]) <= SAME ? 0 : 1;
      for (const o of [-1, 0, 1]) {
        for (const { ref, at } of lines[k].get(Math.round(a[k]) + o) ?? []) {
          if (told.has(ref) || m.wireNodes.get(wireId) === node(ref) || offLeg(a, b, at) > SAME) continue;
          if (near(path[0], at) || near(path[path.length - 1], at)) continue;
          told.add(ref);
          const degree = m.junctions.get(ref)?.degree;
          if (degree === 2 && !clash(ref, end)) continue;
          if (degree === 0) {
            // A dot without wires joins all that meets there, or none.
            const met = lone.get(ref);
            if (!met) lone.set(ref, [end]);
            else if (met.some((e) => clash(e, end))) add(ref, at, { wire: wireId });
            met?.push(end);
            continue;
          }
          add(ref, at, { wire: wireId });
        }
      }
    }
  }
  return out;
}
