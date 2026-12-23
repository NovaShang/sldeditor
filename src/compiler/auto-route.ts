/**
 * Orthogonal routing per Wire. Each visible polyline maps 1-to-1 to a Wire,
 * so selecting / deleting at the wire level just works.
 *
 * The plain route of a wire `[a, b]`:
 *   - If one end is a bus: project the other end onto the bus axis, L-shape
 *     to that point.
 *   - Otherwise: simple L-shape between the two terminal world coords.
 *
 * `routeWires` keeps the plain route wherever it says the truth. Only a wire
 * it would draw through a symbol, over a foreign pin or along another net's
 * conductor gets a way round (`avoid-route.ts`), and only in documents that
 * ask for it: older ones keep every line, see `wire-routing.ts`.
 */

import type { Wire, WireEnd, WireId } from '../model';
import { avoidRoute, type RouteEnd } from './avoid-route';
import type { InternalModel } from './internal-model';
import { addRuns, addTaps, buildScene, conflictCount, pathConflicts, standsClear, type Pt, type Rect, type Scene } from './wire-clearance';

export interface WireRoute {
  wireId: WireId;
  path: Pt[];
}

export interface RoutedWires {
  routes: Map<WireId, Pt[]>;
  /** Wires whose plain route is not clear, whichever way they are drawn now. */
  unclear: Set<WireId>;
}

/** The plain route of every wire, as all documents were drawn before 0.50. */
export function plainRoutes(wires: readonly Wire[], model: InternalModel): Map<WireId, Pt[]> {
  return new Map(
    wires.flatMap((wire) => {
      const plain = routeWire(wire, model)?.path;
      return plain ? [[wire.id, plain] as const] : [];
    }),
  );
}

/**
 * Routes for `wires` (those without a path of their own), given the paths
 * that are already settled (hand-drawn ones). Hand-drawn wires, plain routes
 * that are clear and wires marked `route: 'plain'` come first and stay put;
 * the rest find their way around them, in document order.
 */
export function routeWires(
  wires: readonly Wire[],
  settled: readonly { wire: Wire; path: readonly Pt[]; late?: boolean }[],
  model: InternalModel,
  labelBoxes?: () => Iterable<Rect>,
): RoutedWires {
  const routes = plainRoutes(wires, model);
  const unclear = new Set<WireId>();
  if (routes.size === 0) return { routes, unclear };
  const scene = buildScene(model, labelBoxes);
  const node = (w: Wire) => model.terminalToNode.get(w.ends[0]);
  for (const { wire, path } of settled) addTaps(scene, path, node(wire));
  for (const wire of wires) addTaps(scene, routes.get(wire.id) ?? [], node(wire));
  for (const { wire, path, late } of settled) if (!late) addRuns(scene, path, node(wire));
  const blocked: Wire[] = [];
  for (const wire of wires) {
    const plain = routes.get(wire.id);
    if (!plain) continue;
    const c = pathConflicts(scene, plain, wire.ends);
    if (conflictCount(c) > 0 || c.near > 0) {
      unclear.add(wire.id);
      blocked.push(wire);
    } else addRuns(scene, plain, node(wire));
  }
  for (const { wire, path, late } of settled) if (late) addRuns(scene, path, node(wire));
  const kept = (w: Wire) => w.route === 'plain';
  for (const wire of blocked) if (kept(wire)) addRuns(scene, routes.get(wire.id)!, node(wire));
  for (const wire of blocked) {
    if (kept(wire)) continue;
    const plain = routes.get(wire.id)!;
    // The plain route runs from the free end when the other one is a bus.
    const ends = isBus(wire.ends[0], model) ? [wire.ends[1], wire.ends[0]] : wire.ends;
    const way = avoidRoute(
      scene,
      routeEnd(ends[0], plain[0], model),
      routeEnd(ends[1], plain[plain.length - 1], model),
    );
    // Only a real improvement moves a wire. The plain route is judged again:
    // the wires settled since count too.
    const path = way && isBetter(scene, plain, way, wire) ? way : plain;
    routes.set(wire.id, path);
    addRuns(scene, path, node(wire));
  }
  return { routes, unclear };
}

function isBetter(scene: Scene, plain: readonly Pt[], way: readonly Pt[], wire: Wire): boolean {
  const was = pathConflicts(scene, plain, wire.ends);
  const is = pathConflicts(scene, way, wire.ends);
  const [before, after] = [conflictCount(was), conflictCount(is)];
  // A dot says "joined": any way that keeps clear of it is better.
  if (is.dots < was.dots && after < before) return true;
  if (after < before) {
    return was.symbols.size > 0 || (isStepAside(plain, way, 1) && standsClear(scene, way, wire.ends));
  }
  // Only too close to a symbol: a small jog, where there is room for one.
  return after === before && is.near < was.near && isStepAside(plain, way, 2) && standsClear(scene, way, wire.ends);
}

/**
 * Lying on another net's line, with no symbol or pin involved, is worth a
 * small step aside and no more: people build busbars out of wires end to end,
 * and a wire sent on a tour round one reads worse than two on one line.
 */
function isStepAside(plain: readonly Pt[], way: readonly Pt[], corners: number): boolean {
  const length = (path: readonly Pt[]) =>
    path.reduce((sum, p, i) => (i ? sum + Math.abs(p[0] - path[i - 1][0]) + Math.abs(p[1] - path[i - 1][1]) : 0), 0);
  return way.length <= plain.length + corners && length(way) <= length(plain) * 1.2 + 40;
}

function routeEnd(end: WireEnd, at: Pt, model: InternalModel): RouteEnd {
  const bus = isBus(end, model) ? model.buses.get(end)?.geometry : undefined;
  if (!bus) return { end, at };
  const c = bus.axis === 'x' ? bus.at[0] : bus.at[1];
  return { end, at, bus: { axis: bus.axis, from: c - bus.span / 2, to: c + bus.span / 2 } };
}

/** The plain route of one wire, whatever lies under it. */
export function routeWire(wire: Wire, model: InternalModel): WireRoute | null {
  const a = wire.ends[0];
  const b = wire.ends[1];
  const aBus = isBus(a, model);
  const bBus = isBus(b, model);
  // Bus end → project the other end onto the bus axis.
  if (aBus || bBus) {
    const bus = aBus ? a : b;
    const other = aBus ? b : a;
    const otherWorld = endWorld(other, model);
    if (!otherWorld) return null;
    const rb = model.buses.get(bus);
    if (!rb) return null;
    const { axis, at, span } = rb.geometry;
    const half = span / 2;
    let target: Pt;
    if (axis === 'x') {
      const x = clamp(otherWorld[0], at[0] - half, at[0] + half);
      target = [x, at[1]];
    } else {
      const y = clamp(otherWorld[1], at[1] - half, at[1] + half);
      target = [at[0], y];
    }
    return { wireId: wire.id, path: orthogonalPath(otherWorld, target) };
  }
  const aw = endWorld(a, model);
  const bw = endWorld(b, model);
  if (!aw || !bw) return null;
  return { wireId: wire.id, path: orthogonalPath(aw, bw) };
}

function isBus(end: WireEnd, model: InternalModel): boolean {
  return !end.includes('.') && model.buses.has(end);
}

function endWorld(end: WireEnd, model: InternalModel): Pt | null {
  if (!end.includes('.')) {
    const rb = model.buses.get(end);
    if (rb) return rb.geometry.at as Pt;
    const rj = model.junctions.get(end);
    return rj ? (rj.world as Pt) : null;
  }
  const term = model.terminals.get(end as `${string}.${string}`);
  return term ? (term.world as Pt) : null;
}

/**
 * Resolve the current world coordinate of a wire endpoint.
 *
 * For terminal ends this is just the terminal's world position. For bus
 * ends it's the projection of `approach` onto the bus axis (clamped to
 * the bus span) — `approach` is the nearby interior point that indicates
 * where the user wants the wire to meet the bus. With no approach, the
 * bus center is returned.
 *
 * Used by `compile.ts` to rebase the first/last point of a user-edited
 * `Wire.path` whenever the connected element has moved.
 */
export function wireEndWorld(
  end: WireEnd,
  approach: Pt | null,
  model: InternalModel,
): Pt | null {
  if (!end.includes('.')) {
    const rb = model.buses.get(end);
    if (!rb) {
      const rj = model.junctions.get(end);
      return rj ? ([rj.world[0], rj.world[1]] as Pt) : null;
    }
    const { axis, at, span } = rb.geometry;
    if (!approach) return [at[0], at[1]] as Pt;
    const half = span / 2;
    if (axis === 'x') {
      const x = clamp(approach[0], at[0] - half, at[0] + half);
      return [x, at[1]];
    }
    const y = clamp(approach[1], at[1] - half, at[1] + half);
    return [at[0], y];
  }
  const term = model.terminals.get(end as `${string}.${string}`);
  return term ? ([term.world[0], term.world[1]] as Pt) : null;
}

function orthogonalPath(a: Pt, b: Pt): Pt[] {
  if (a[0] === b[0] || a[1] === b[1]) return [a, b];
  return [a, [a[0], b[1]], b];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
