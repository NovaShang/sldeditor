/**
 * Taking a junction out of the wires that meet there.
 *
 * What runs straight through stays, as one wire: a crossing is two wires that
 * cross again, a T keeps its through wire and loses the branch, a point in the
 * middle of a wire just goes, corner or not. With nothing straight through
 * (wires on top of each other), the two that make a corner stay. The line runs
 * where it ran, and label, cable and colour stay as when a device is deleted
 * from a wire: two different cables do not become one, they keep the joint
 * between them.
 *
 * Whatever is left becomes one conductor that was one before, so nothing here
 * can join what was apart.
 */

import { routeWire } from '../compiler/auto-route';
import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile, JunctionId, Wire, WireEnd, WireId } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { normalizePath } from '../model/wire-path';
import { wireIdFromEnds } from './id-allocator';
import { keepPlaces } from './keep-places';
import { pruneOrphanedJunctions } from './prune-junctions';
import { joinedDecoration, orientedRoute, samePath } from './series';

type Pt = [number, number];
type Way = 'n' | 'e' | 's' | 'w';
const OPPOSITE: Record<Way, Way> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** A wire on the junction: `out` runs from there to its far end. */
interface Arm {
  wire: Wire;
  far: WireEnd;
  out: Pt[];
  way: Way | null;
}

/**
 * `d` without the junctions `ids`. `kept`: those that stay because two
 * different cables meet there.
 */
export function withoutJunctions(
  d: DiagramFile,
  m: InternalModel,
  ids: Iterable<string>,
): { diagram: DiagramFile; kept: JunctionId[] } {
  const kept: JunctionId[] = [];
  const mine = [...ids].filter((id) => d.junctions?.some((j) => j.id === id));
  if (!mine.length) return { diagram: d, kept };
  const sld = !isCircuitDiagram(d);
  let wires = d.wires ?? [];
  const gone = new Set<string>();
  /** Where the wires run that this makes. */
  const routes = new Map<WireId, Pt[]>();
  const routeOf = (w: Wire) => routes.get(w.id) ?? orientedRoute(w, m);

  for (const id of mine) {
    const arms = wires.filter((w) => w.ends.includes(id)).map((wire): Arm => {
      const route = routeOf(wire);
      const out = wire.ends[0] === id ? route : [...route].reverse();
      return { wire, far: wire.ends[0] === id ? wire.ends[1] : wire.ends[0], out, way: wayOf(out) };
    });
    const pairs = pairsOf(arms);
    const on = new Set(arms.map((a) => a.wire));
    const rest = wires.filter((w) => !on.has(w));
    const made: Wire[] = [];
    let joint = false;
    for (const [a, b] of pairs) {
      const ends: [WireEnd, WireEnd] = [a.far, b.far];
      const joined = (w: Wire) => ends.every((e) => w.ends.includes(e));
      if (a.far === b.far || [...rest, ...made].some(joined)) continue;
      const what = joinedDecoration(a.wire, b.wire, sld);
      if (!what) {
        joint = true;
        made.push(a.wire, b.wire);
        continue;
      }
      const route = normalizePath([...[...a.out].reverse(), ...b.out.slice(1)]);
      const wire: Wire = {
        id: wireIdFromEnds(...ends),
        ends,
        ...what,
        ...(a.wire.route && a.wire.route === b.wire.route ? { route: a.wire.route } : {}),
      };
      routes.set(wire.id, route);
      // It stays where it is seen, also where the router would now take
      // another corner.
      made.push(route.length > 1 && !samePath(routeWire(wire, m)?.path ?? [], route) ? { ...wire, path: route } : wire);
    }
    if (joint) kept.push(id);
    else gone.add(id);
    if (joint && made.length === arms.length) continue;
    wires = [...rest, ...made];
  }
  if (gone.size === 0 && wires === d.wires) return { diagram: d, kept };
  // Fewer wires make auto-layout place anew what has no position.
  const base = keepPlaces(d, m);
  const junctions = pruneOrphanedJunctions(base.wires ?? [], wires, (base.junctions ?? []).filter((j) => !gone.has(j.id)));
  return {
    diagram: { ...base, wires: wires.length ? wires : undefined, junctions: junctions.length ? junctions : undefined },
    kept,
  };
}

/** The wires that go on as one. */
function pairsOf(arms: readonly Arm[]): [Arm, Arm][] {
  if (arms.length === 2) return [[arms[0], arms[1]]];
  const left = [...arms];
  const out: [Arm, Arm][] = [];
  const take = (fits: (a: Arm, b: Arm) => boolean): boolean => {
    for (const a of left) {
      const b = left.find((o) => o !== a && fits(a, o));
      if (!b) continue;
      left.splice(left.indexOf(a), 1);
      left.splice(left.indexOf(b), 1);
      out.push([a, b]);
      return true;
    }
    return false;
  };
  while (take((a, b) => a.way !== null && b.way === OPPOSITE[a.way]));
  if (!out.length) take((a, b) => a.way !== null && b.way !== null && a.way !== b.way);
  return out;
}

/** Which way a route sets out. */
function wayOf(route: readonly Pt[]): Way | null {
  for (let i = 1; i < route.length; i++) {
    const [dx, dy] = [route[i][0] - route[0][0], route[i][1] - route[0][1]];
    if (Math.hypot(dx, dy) < 0.5) continue;
    return Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'e' : 'w') : dy > 0 ? 's' : 'n';
  }
  return null;
}
