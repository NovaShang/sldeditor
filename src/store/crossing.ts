/**
 * What a connection put on a wire has to join. A dot says that every wire
 * through its point is connected, so one on a crossing goes on all of them,
 * whichever way it gets there: by the junction tool, as the end of a wire, or
 * dropped there. The previews ask here as well.
 */

import type { InternalModel } from '../compiler/internal-model';
import { offLeg, onBus } from '../lib/connection-dots';
import type { DiagramFile, JunctionId, WireEnd, WireId } from '../model';
import type { WireEndSpec } from './connect-wire';

type Pt = readonly [number, number];

/** This near a crossing, world units, a junction on a wire means the crossing. */
const REACH = 8;
const EPS = 0.5;

/** The crossing of `wire` with other wires nearest to `at`, and those wires.
 *  Null when it crosses none there. A wire that runs along this one, or ends
 *  on it, does not cross it. */
function crossingAt(m: InternalModel, wire: WireId, at: Pt, skip: (id: WireId) => boolean): { at: [number, number]; others: WireId[] } | null {
  const host = m.wireRenders.get(wire)?.path;
  if (!host) return null;
  let best: [number, number] | null = null;
  let bestD = REACH;
  let others: WireId[] = [];
  for (const { wireId, path } of m.wireRenders.values()) {
    if (wireId === wire || skip(wireId)) continue;
    for (let i = 1; i < host.length; i++) {
      for (let j = 1; j < path.length; j++) {
        const p = cross(host[i - 1], host[i], path[j - 1], path[j]);
        if (!p || atEnd(host, p) || atEnd(path, p)) continue;
        const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
        if (best && Math.hypot(p[0] - best[0], p[1] - best[1]) < EPS) {
          if (!others.includes(wireId)) others.push(wireId);
        } else if (d < bestD) {
          [best, bestD, others] = [p, d, [wireId]];
        }
      }
    }
  }
  return best && { at: best, others };
}

/** A landing with all it joins. */
export interface Landing {
  spec: WireEndSpec;
  /** Where the connection will be; absent when the spec alone says so. */
  at?: [number, number];
  /** Wires through that point: they are cut there and end on it. */
  through: WireId[];
  /** Other junctions on that point: they become one with it. */
  joints: JunctionId[];
}

/** What is not there any more once the edit is made: a wire that is being put
 *  elsewhere, and its loose end. */
export interface Leaving {
  wire?: WireId;
  joint?: WireEnd;
}

/**
 * `spec` with all it joins: on or near a crossing it goes right on it; where
 * there is a junction, a pin or a bus on the wire already, that is what it ends on.
 * Settling twice changes nothing.
 */
export function settle(d: DiagramFile, m: InternalModel, spec: WireEndSpec, leaving: Leaving = {}): Landing {
  if ('junctionAt' in spec) return { spec, through: [], joints: [] };
  if ('end' in spec) {
    // The next wire gives a hidden joint its dot. One that has its dot is
    // drawn apart from what else runs there, and stays so.
    const j = m.junctions.get(spec.end);
    return j?.degree === 2 ? onPoint(d, m, spec.end, j.world, leaving) : { spec, through: [], joints: [] };
  }
  const there = connectionOn(m, spec.onWire, spec.at, leaving);
  if (there) {
    const all = onPoint(d, m, there.end, there.at, leaving);
    return { ...all, through: all.through.includes(spec.onWire) || endsOn(d, spec.onWire, there.end) ? all.through : [spec.onWire, ...all.through] };
  }
  const cross = crossingAt(m, spec.onWire, spec.at, (id) => id === leaving.wire || (!!leaving.joint && endsOn(d, id, leaving.joint)));
  if (!cross) return { spec, at: spec.at, through: [], joints: [] };
  return { spec: { onWire: spec.onWire, at: cross.at }, at: cross.at, through: cross.others, joints: [] };
}

/** The wire that lies at `at`, as a landing there; null when there is none. */
export function wireAt(d: DiagramFile, m: InternalModel, at: Pt, leaving: Leaving = {}): Extract<WireEndSpec, { onWire: WireId }> | null {
  for (const { wireId, path } of m.wireRenders.values()) {
    if (wireId === leaving.wire || (leaving.joint && endsOn(d, wireId, leaving.joint))) continue;
    if (runsThrough(path, at)) return { onWire: wireId, at: [at[0], at[1]] };
  }
  return null;
}

/** The wires a landing goes on, for the preview to show. */
export function hostsOf(d: DiagramFile, { spec, through }: Landing): WireId[] {
  if ('onWire' in spec) return [spec.onWire, ...through];
  if (!through.length || !('end' in spec)) return through;
  return [...through, ...(d.wires ?? []).filter((w) => w.ends.includes(spec.end)).map((w) => w.id)];
}

/** All that runs through or lies on the point of `end`, apart from its own. */
function onPoint(d: DiagramFile, m: InternalModel, end: WireEnd, at: Pt, leaving: Leaving): Landing {
  const node = m.terminalToNode.get(end);
  const foreign = (e: WireEnd) => node === undefined || m.terminalToNode.get(e) !== node;
  const through = (d.wires ?? [])
    .filter(({ id, ends }) => {
      const path = m.wireRenders.get(id)?.path;
      return id !== leaving.wire && path && runsThrough(path, at) && foreign(ends[0]) && !(leaving.joint && ends.includes(leaving.joint));
    })
    .map((w) => w.id);
  const joints = [...m.junctions]
    .filter(([id, j]) => id !== end && id !== leaving.joint && near(j.world, at) && foreign(id))
    .map(([id]) => id);
  return { spec: { end }, at: [at[0], at[1]], through, joints };
}

const endsOn = (d: DiagramFile, wire: WireId, end: WireEnd) => !!d.wires?.find((w) => w.id === wire)?.ends.includes(end);

/** The junction, pin or bus that lies on wire `host` within reach of `at`. */
function connectionOn(m: InternalModel, host: WireId, at: Pt, leaving: Leaving): { end: WireEnd; at: Pt } | null {
  const path = m.wireRenders.get(host)?.path;
  if (!path) return null;
  let best: { end: WireEnd; at: Pt } | null = null;
  let bestD = REACH;
  const consider = (end: WireEnd, p: Pt, reach: number) => {
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (d >= bestD || d > reach || end === leaving.joint || !runsThrough(path, p)) return;
    [best, bestD] = [{ end, at: p }, d];
  };
  for (const [id, j] of m.junctions) consider(id, j.world, REACH);
  if (!best) for (const t of m.terminals.values()) if (!t.role) consider(t.ref, t.world, EPS);
  if (!best) {
    for (const [id, { geometry }] of m.buses) if (onBus(geometry, at)) consider(id, at, EPS);
  }
  return best;
}

const near = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < EPS;

const atEnd = (path: readonly Pt[], p: Pt) => near(path[0], p) || near(path[path.length - 1], p);

export const runsThrough = (path: readonly Pt[], p: Pt) =>
  path.length > 1 && !atEnd(path, p) && path.some((a, i) => i > 0 && offLeg(path[i - 1], a, p) < EPS);

/** Where two stretches meet, their ends included; null when they do not, or
 *  run the same way. */
function cross(a: Pt, b: Pt, c: Pt, d: Pt): [number, number] | null {
  const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const det = rx * sy - ry * sx;
  if (Math.abs(det) < 1e-6) return null;
  const [qx, qy] = [c[0] - a[0], c[1] - a[1]];
  const t = (qx * sy - qy * sx) / det;
  const u = (qx * ry - qy * rx) / det;
  const [et, eu] = [EPS / Math.hypot(rx, ry), EPS / Math.hypot(sx, sy)];
  if (t < -et || t > 1 + et || u < -eu || u > 1 + eu) return null;
  return [a[0] + t * rx, a[1] + t * ry];
}
