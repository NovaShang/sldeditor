/** Where wires cross. A dot on a crossing means that they are joined, so a
 *  junction put there goes on all of them. */

import type { InternalModel } from '../compiler/internal-model';
import type { WireId } from '../model';

type Pt = readonly [number, number];

/** This near a crossing, world units, a junction on a wire means the crossing. */
const REACH = 8;
const EPS = 0.5;

/** The crossing of `wire` with other wires nearest to `at`, and those wires.
 *  Null when it crosses none there. A wire that runs along this one, or ends
 *  on it, does not cross it. */
export function crossingAt(m: InternalModel, wire: WireId, at: Pt): { at: [number, number]; others: WireId[] } | null {
  const host = m.wireRenders.get(wire)?.path;
  if (!host) return null;
  let best: [number, number] | null = null;
  let bestD = REACH;
  let others: WireId[] = [];
  for (const { wireId, path } of m.wireRenders.values()) {
    if (wireId === wire) continue;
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

const atEnd = (path: readonly Pt[], p: Pt) =>
  [path[0], path[path.length - 1]].some((e) => Math.hypot(e[0] - p[0], e[1] - p[1]) < EPS);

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
