/**
 * Drawing a wire, as a pure step on the document: the store commits it, and
 * the preview compiles it, so what a drag shows is what the release draws.
 */

import type { DiagramFile, JunctionId, Wire, WireEnd, WireId } from '../model';
import { normalizePath } from '../model/wire-path';
import type { InternalModel } from '../compiler/internal-model';
import { settle, type Landing } from './crossing';
import { endOwner } from './group-move';
import { wireIdFromEnds } from './id-allocator';
import { pruneOrphanedJunctions } from './prune-junctions';
import { decoration, orientedRoute } from './series';

/**
 * How one end of a freshly-drawn wire should resolve at commit time. The wire
 * tool can land on an existing connectable, on empty space (→ mint a junction),
 * or on an existing wire body (→ split it and mint a junction at the tap).
 */
export type WireEndSpec =
  | { end: WireEnd }
  | { junctionAt: [number, number] }
  | { onWire: WireId; at: [number, number] };

/**
 * `d` with a wire from `from` to `to`, and that wire's id (null when there is
 * nothing to add: both ends on one point, or already joined by a wire). With
 * the `model` of `d` an end that lands on a crossing joins all wires there.
 */
export function withNewWire(
  d: DiagramFile,
  from: WireEndSpec,
  to: WireEndSpec,
  opts?: { path?: [number, number][]; model?: InternalModel },
): { diagram: DiagramFile; wireId: WireId | null } {
  // Pulled from a pin along its own wire: they are joined already, and a tap
  // would only leave a joint nobody sees.
  const onOwnWire = (a: WireEndSpec, b: WireEndSpec) =>
    'end' in a && 'onWire' in b && !!d.wires?.find((w) => w.id === b.onWire)?.ends.includes(a.end);
  const m = opts?.model;
  const [start, goal] = [from, to].map((s) => (m ? settle(d, m, s) : plain(s)));
  const joinsNone = ({ through, joints }: Landing) => through.length + joints.length === 0;
  if ((onOwnWire(from, to) && joinsNone(goal)) || (onOwnWire(to, from) && joinsNone(start))) return { diagram: d, wireId: null };
  const land = landing(d, m);
  const a = land.on(start);
  const b = land.on(goal);
  const working = land.diagram();
  if (a === b) return { diagram: working, wireId: null };
  const id = wireIdFromEnds(a, b);
  const existing = working.wires ?? [];
  // By its ends too: a wire from a host or an old file has an id of its own.
  const same = (w: Wire) =>
    (w.ends[0] === a && w.ends[1] === b) || (w.ends[0] === b && w.ends[1] === a);
  if (existing.some((w) => w.id === id || same(w))) return { diagram: working, wireId: null };
  const path = opts?.path && opts.path.length >= 2 ? normalizePath(opts.path) : null;
  const wire: Wire = { id, ends: [a, b], ...(path && path.length > 2 ? { path } : {}) };
  return { diagram: { ...working, wires: [...existing, wire] }, wireId: id };
}

const plain = (spec: WireEndSpec): Landing => ({ spec, through: [], joints: [] });

/** `d` with a joint at `spec`, and what it is: a new junction, or the
 *  connection point that is there. It joins every wire through that spot. */
export function withJunction(
  d: DiagramFile,
  m: InternalModel,
  spec: WireEndSpec,
): { diagram: DiagramFile; id: WireEnd } {
  const land = landing(d, m);
  const id = land.on(settle(d, m, spec));
  return { diagram: land.diagram(), id };
}

/** `d` with junction `id` put down on a wire: it joins all that runs there. */
export function withJunctionOnWire(
  d: DiagramFile,
  m: InternalModel,
  id: JunctionId,
  spec: Extract<WireEndSpec, { onWire: WireId }>,
): DiagramFile {
  const to = settle(d, m, spec, { joint: id });
  const land = landing(d, m);
  if ('end' in to.spec) return withMergedJunction((land.on(to), land.diagram()), id, to.spec.end);
  const at = to.at ?? spec.at;
  for (const wire of 'onWire' in to.spec ? [to.spec.onWire, ...to.through] : to.through) land.split(wire, id, at);
  const next = land.diagram();
  return {
    ...next,
    junctions: next.junctions!.map((j) => (j.id === id ? { ...j, layout: { ...j.layout, at } } : j)),
    // Its own wires go to the router, as after any move.
    wires: next.wires?.map((w) => {
      if (!w.route || !w.ends.includes(id) || !d.wires?.includes(w)) return w;
      const { route: _route, ...rest } = w;
      return rest;
    }),
  };
}

/** `d` with the wires `wires` cut at `at`, where they then end on `end`. */
export function withWiresCut(d: DiagramFile, m: InternalModel, wires: readonly WireId[], end: WireEnd, at: [number, number]): DiagramFile {
  const land = landing(d, m);
  for (const wire of wires) land.split(wire, end, at);
  return land.diagram();
}

/** Turns specs into wire ends on a copy of `d`, making the joints they need. */
function landing(d: DiagramFile, m?: InternalModel): {
  on(to: Landing): WireEnd;
  split(wire: WireId, joint: WireEnd, at: [number, number]): void;
  diagram(): DiagramFile;
} {
  let working = d;
  const usedIds = new Set<string>([
    ...working.elements.map((e) => e.id),
    ...(working.buses ?? []).map((b) => b.id),
    ...(working.junctions ?? []).map((j) => j.id),
  ]);
  const mintJunctionId = (): JunctionId => {
    let n = 1;
    while (usedIds.has(`J${n}`)) n++;
    const id = `J${n}`;
    usedIds.add(id);
    return id;
  };
  const addJunctionAt = (at: [number, number]): JunctionId => {
    const id = mintJunctionId();
    working = {
      ...working,
      junctions: [...(working.junctions ?? []), { id, layout: { at } }],
    };
    return id;
  };
  // Resolve a landing to a concrete WireEnd, performing any junction mint /
  // wire split as a side effect on `working`.
  const resolve = ({ spec, at, through, joints }: Landing): WireEnd => {
    let end: WireEnd;
    if ('end' in spec) end = spec.end;
    else if ('junctionAt' in spec) end = addJunctionAt(spec.junctionAt);
    else {
      end = addJunctionAt(spec.at);
      split(spec.onWire, end, spec.at);
    }
    if (at) for (const wire of through) split(wire, end, at);
    for (const joint of joints) working = withMergedJunction(working, joint, end);
    return end;
  };
  /** The parts a wire was cut into, and where each runs. */
  const cut = new Map<WireId, { id: WireId; route: [number, number][] }[]>();
  const routes = new Map<WireId, [number, number][]>();
  const split = (wire: WireId, jid: WireEnd, at: [number, number]): void => {
    // The other end of the new wire may have cut it already.
    const part = cut.get(wire)?.find((p) => splitPath(p.route, at));
    if (part) return split(part.id, jid, at);
    const host = (working.wires ?? []).find((w) => w.id === wire);
    if (!host || host.ends.includes(jid)) return;
    const route = routes.get(wire) ?? (m ? orientedRoute(host, m) : []);
    const rest = (working.wires ?? []).filter((w) => w.id !== wire);
    const parts = host.path && splitPath(host.path, at);
    // Both halves stay the same conductor, so each keeps the host's label and
    // colour, and its part of a route drawn by hand.
    const half = (a: WireEnd, b: WireEnd, path?: [number, number][]): Wire => ({
      id: wireIdFromEnds(a, b),
      ends: [a, b],
      ...decoration(host),
      ...(host.route ? { route: host.route } : {}),
      ...(path && path.length > 2 ? { path } : {}),
    });
    const halves = [half(host.ends[0], jid, parts?.[0]), half(jid, host.ends[1], parts?.[1])];
    const runs = splitPath(route, at);
    if (runs) {
      cut.set(wire, halves.map((h, i) => ({ id: h.id, route: runs[i] })));
      halves.forEach((h, i) => routes.set(h.id, runs[i]));
    }
    working = { ...working, wires: mergeWires(rest, halves) };
  };
  return { on: resolve, split, diagram: () => working };
}

/** `path` in two at `at`; undefined when `at` is not on it. */
function splitPath(path: readonly [number, number][], at: [number, number]): [[number, number][], [number, number][]] | undefined {
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const off = Math.hypot(at[0] - a[0], at[1] - a[1]) + Math.hypot(b[0] - at[0], b[1] - at[1]) - Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (off < 0.5) return [normalizePath([...path.slice(0, i), at]), normalizePath([at, ...path.slice(i)])];
  }
  return undefined;
}

/**
 * Wire `id` with its end `k` taken off and put on `to`. Null when there is
 * nothing to do or it cannot end there: on its own other end, or where a wire
 * joins the two already. Label and colour stay; the route is the router's
 * again, since the old one ran elsewhere. Devices stay where `m` draws them,
 * also those auto-layout placed by this very wire.
 */
export function withWireEnd(
  d: DiagramFile,
  m: InternalModel,
  id: WireId,
  k: 0 | 1,
  to: WireEndSpec,
): { diagram: DiagramFile; wireId: WireId } | null {
  const wire = d.wires?.find((w) => w.id === id);
  if (!wire) return null;
  const [old, fixed] = [wire.ends[k], wire.ends[1 - k]];
  if ('end' in to && (to.end === old || to.end === fixed)) return null;
  if ('onWire' in to && (to.onWire === id || d.wires!.find((w) => w.id === to.onWire)?.ends.includes(fixed))) return null;
  // A loose end put down elsewhere is the same loose end.
  if ('junctionAt' in to && isLooseEnd(d, old)) {
    const junctions = d.junctions!.map((j) => (j.id === old ? { ...j, layout: { at: to.junctionAt } } : j));
    const { path: _path, route: _route, ...rest } = wire;
    return { diagram: { ...d, junctions, wires: d.wires!.map((w) => (w.id === id ? rest : w)) }, wireId: id };
  }
  const land = landing(d, m);
  const end = land.on(settle(d, m, to, { wire: id, ...(isLooseEnd(d, old) ? { joint: old } : {}) }));
  if (end === fixed) return null;
  const working = land.diagram();
  const ends: [WireEnd, WireEnd] = k === 0 ? [end, fixed] : [fixed, end];
  const same = (w: Wire) => w.id !== id && ends.every((e) => w.ends.includes(e));
  if (working.wires!.some(same)) return null;
  const { path: _path, route: _route, ...rest } = wire;
  const next: Wire = { ...rest, id: wireIdFromEnds(...ends), ends };
  // Another wire may still carry this id from ends it has since left.
  if (working.wires!.some((w) => w.id === next.id && w.id !== id)) return null;
  const wires = working.wires!.map((w) => (w.id === id ? next : w));
  const junctions = pruneOrphanedJunctions(working.wires!, wires, working.junctions ?? []);
  const layout = { ...(working.layout ?? {}) };
  for (const e of [old, ...ends]) {
    const owner = endOwner(e);
    const at = m.layout.get(owner);
    if (layout[owner] || !at) continue;
    const { rot, mirror, scale } = at;
    layout[owner] = {
      at: [at.at[0], at.at[1]],
      ...(rot ? { rot } : {}),
      ...(mirror ? { mirror } : {}),
      ...(scale && scale !== 1 ? { scale } : {}),
    };
  }
  return { diagram: { ...working, layout, wires, junctions: junctions.length ? junctions : undefined }, wireId: next.id };
}

/** A joint only one wire ends on. */
export function isLooseEnd(d: DiagramFile, end: WireEnd): boolean {
  if (!d.junctions?.some((j) => j.id === end)) return false;
  return (d.wires ?? []).filter((w) => w.ends.includes(end)).length === 1;
}

/** Concatenate two wire lists, dropping duplicates (by content-hash id). */
export function mergeWires(a: Wire[], b: Wire[]): Wire[] {
  const seen = new Set<WireId>(a.map((w) => w.id));
  const out = a.slice();
  for (const w of b) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    out.push(w);
  }
  return out;
}

/** `d` with junction `id` gone and its wires ending on `target` instead. */
export function withMergedJunction(d: DiagramFile, id: JunctionId, target: WireEnd): DiagramFile {
  const all = d.wires ?? [];
  const ids = new Set(all.filter((w) => !w.ends.includes(id)).map((w) => w.id));
  const wires: Wire[] = [];
  for (const w of all) {
    if (!w.ends.includes(id)) {
      wires.push(w);
      continue;
    }
    const ends = w.ends.map((e) => (e === id ? target : e)) as [WireEnd, WireEnd];
    if (ends[0] === ends[1]) continue;
    const nid = wireIdFromEnds(ends[0], ends[1]);
    if (ids.has(nid)) continue;
    ids.add(nid);
    // The old route ran to where the junction was; let the router redo it.
    const { path: _path, route: _route, ...rest } = w;
    wires.push({ ...rest, id: nid, ends });
  }
  return { ...d, wires, junctions: (d.junctions ?? []).filter((j) => j.id !== id) };
}
