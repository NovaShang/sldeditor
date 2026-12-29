/**
 * Devices in series on a conductor — the model side of "drop a symbol on a
 * wire and it goes in line" and its inverse, "delete it and the wire closes
 * back up".
 *
 * A device sits in series through a *pole*: two pins that face opposite ways
 * along one line (a contact's 13 / 14, a contactor's 1 / 2, 3 / 4, 5 / 6).
 * Everything here works pole by pole, so a three-pole device inserts into
 * three phase conductors and heals three of them back.
 */

import { routeWire } from '../compiler/auto-route';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import type { InternalModel, ResolvedPlacement } from '../compiler/internal-model';
import { givenParam } from '../lib/param-labels';
import { autoParamsOf } from '../lib/auto-params';
import type {
  DiagramFile,
  ElementId,
  Junction,
  LibraryEntry,
  Orientation,
  TerminalRef,
  Wire,
  WireEnd,
} from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { normalizePath } from '../model/wire-path';
import { isWireNumber } from '../model/wire-numbers';
import { isContinuation } from '../lib/kind-families';
import { IN_LINE_ON_SLD, isPlainOnSld, isSwitchedOpen, safeToClose } from './close-safe';
import { newJunctionId, wireIdFromEnds } from './id-allocator';

type Pt = [number, number];

/** One pole of a placed (or about-to-be-placed) symbol, in placement frame. */
export interface Pole {
  /** Pin facing up (vertical pole) or left (horizontal pole). */
  a: { id: string; at: Pt };
  /** Pin facing down / right. */
  b: { id: string; at: Pt };
  /** 'v' when the pole runs vertically (n / s pins), 'h' for w / e. */
  axis: 'v' | 'h';
}

const EPS = 0.5;

/**
 * The poles of `lib` under `placement` (origin included, so `at` are world
 * coords when the placement's `at` is). With `aligned`, a pole's two pins
 * must sit on one line — what inserting into a straight run needs; without
 * it a lone opposite-facing pair still counts (healing doesn't care where
 * the pins are, only that current goes in one and out the other).
 */
export function polesOf(
  lib: LibraryEntry,
  placement: ResolvedPlacement,
  aligned = true,
): Pole[] {
  if (lib.stretchable) return [];
  const pins = lib.terminals.map((t) => ({
    id: t.id,
    at: transformPoint([t.x, t.y], placement),
    o: transformOrientation(t.orientation, placement),
  }));
  const poles: Pole[] = [];
  const used = new Set<string>();
  const pairUp = (first: Orientation, second: Orientation, axis: 'v' | 'h') => {
    const cross = axis === 'v' ? 0 : 1;
    const along = 1 - cross;
    for (const p of pins) {
      if (p.o !== first || used.has(p.id)) continue;
      // Nearest opposite-facing pin on the same line, on the far side.
      let best: (typeof pins)[number] | null = null;
      for (const q of pins) {
        if (q.o !== second || used.has(q.id)) continue;
        if (Math.abs(q.at[cross] - p.at[cross]) > EPS) continue;
        if (q.at[along] <= p.at[along]) continue;
        if (!best || q.at[along] < best.at[along]) best = q;
      }
      if (!best) continue;
      used.add(p.id);
      used.add(best.id);
      poles.push({ a: { id: p.id, at: p.at }, b: { id: best.id, at: best.at }, axis });
    }
  };
  pairUp('n', 's', 'v');
  pairUp('w', 'e', 'h');
  if (poles.length === 0 && !aligned && pins.length === 2) {
    const [p, q] = pins;
    if (OPPOSITE[p.o] === q.o) {
      const axis = p.o === 'n' || p.o === 's' ? 'v' : 'h';
      const pFirst = p.o === 'n' || p.o === 'w';
      const [a, b] = pFirst ? [p, q] : [q, p];
      poles.push({ a: { id: a.id, at: a.at }, b: { id: b.id, at: b.at }, axis });
    }
  }
  poles.sort((x, y) => {
    const c = x.axis === 'v' ? 0 : 1;
    return x.a.at[c] - y.a.at[c];
  });
  return poles;
}

const OPPOSITE: Record<Orientation, Orientation> = { n: 's', s: 'n', e: 'w', w: 'e' };

/** World point of a non-bus wire end (pin / junction), or null. */
function pointOf(end: WireEnd, m: InternalModel): Pt | null {
  if (!end.includes('.')) {
    const j = m.junctions.get(end);
    return j ? [j.world[0], j.world[1]] : null;
  }
  const t = m.terminals.get(end as TerminalRef);
  return t ? [t.world[0], t.world[1]] : null;
}

/**
 * A wire's rendered route ordered from `ends[0]` to `ends[1]`. Bus ends are
 * routed from the other end, so the stored polyline can run either way.
 */
export function orientedRoute(wire: Wire, m: InternalModel): Pt[] {
  const path = (m.wireRenders.get(wire.id)?.path ?? []).map((p) => [p[0], p[1]] as Pt);
  if (path.length < 2) return path;
  const d = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const first = pointOf(wire.ends[0], m);
  if (first) return d(path[0], first) <= d(path[path.length - 1], first) ? path : path.reverse();
  const last = pointOf(wire.ends[1], m);
  if (last) return d(path[path.length - 1], last) <= d(path[0], last) ? path : path.reverse();
  return path;
}

/** The cable a wire stands for, for a wire made from it. */
export function cableOf(w: Wire | undefined): Pick<Wire, 'params' | 'labelParams' | 'autoParams'> {
  return {
    ...(w?.params ? { params: w.params } : {}),
    ...(autoParamsOf(w).length ? { autoParams: [...autoParamsOf(w)] } : {}),
    ...(w?.labelParams ? { labelParams: w.labelParams } : {}),
  };
}

/** What a conductor carries besides its ends and route: phase label, cable,
 *  colour. */
export function decoration(w: Wire | undefined): Pick<Wire, 'label' | 'params' | 'labelParams' | 'autoParams' | 'color'> {
  return {
    ...cableOf(w),
    ...(w?.label ? { label: w.label } : {}),
    ...(w?.color ? { color: w.color } : {}),
  };
}

/**
 * What one wire made of two carries, or null when they are two cables: both
 * say what they are, and not the same. A side that says nothing takes the
 * other's word. On a single-line diagram the text on a wire is its cable too.
 */
export function joinedDecoration(a: Wire, b: Wire, sld: boolean): ReturnType<typeof decoration> | null {
  if (sld && a.label?.trim() && b.label?.trim() && a.label.trim() !== b.label.trim()) return null;
  for (const name of Object.keys(a.params ?? {})) {
    const [x, y] = [givenParam(a.params, name), givenParam(b.params, name)];
    if (x !== undefined && y !== undefined && String(x).trim() !== String(y).trim()) return null;
  }
  const listed = a.labelParams || b.labelParams ? [...new Set([...(a.labelParams ?? []), ...(b.labelParams ?? [])])] : undefined;
  const given = (w: Wire) => Object.entries(w.params ?? {}).filter(([name]) => givenParam(w.params, name) !== undefined);
  const params = Object.fromEntries([...given(b), ...given(a)]);
  // Worked out still, unless either side had it entered by hand.
  const auto = [...new Set([...autoParamsOf(a), ...autoParamsOf(b)])].filter((name) =>
    [a, b].every((w) => givenParam(w.params, name) === undefined || autoParamsOf(w).includes(name)),
  );
  const label = a.label || b.label;
  const color = a.color ?? b.color;
  return {
    ...(Object.keys(params).length ? { params, ...(listed ? { labelParams: listed } : {}) } : {}),
    ...(auto.length ? { autoParams: auto } : {}),
    ...(label ? { label } : {}),
    ...(color ? { color } : {}),
  };
}

/** One host conductor cut open to take one pole. */
export interface SeriesCut {
  wireId: string;
  /** Index of the route segment (in `orientedRoute` order) the pole sits on. */
  segment: number;
  /** Pin that faces `ends[0]` of the host, and its world point. */
  pinToStart: { id: string; at: Pt };
  /** Pin that faces `ends[1]`. */
  pinToEnd: { id: string; at: Pt };
}

/**
 * Split every cut wire around `elementId`'s pole: `[a, b]` becomes
 * `[a, X.p]` + `[X.q, b]`, both keeping the host's label and colour. A host
 * with a hand-drawn route keeps its shape (the route is cut at the pins);
 * an auto-routed one stays auto-routed — the router draws the same line.
 */
export function splitWiresForSeries(
  d: DiagramFile,
  m: InternalModel,
  elementId: ElementId,
  cuts: SeriesCut[],
): DiagramFile {
  const byId = new Map((d.wires ?? []).map((w) => [w.id, w]));
  const removed = new Set<string>();
  const added: Wire[] = [];
  for (const cut of cuts) {
    const host = byId.get(cut.wireId);
    if (!host) continue;
    removed.add(host.id);
    const route = host.path ? orientedRoute(host, m) : [];
    const pStart = `${elementId}.${cut.pinToStart.id}` as TerminalRef;
    const pEnd = `${elementId}.${cut.pinToEnd.id}` as TerminalRef;
    const half = (a: WireEnd, b: WireEnd, path?: Pt[]): Wire => {
      const cleaned = path ? normalizePath(path) : null;
      return {
        id: wireIdFromEnds(a, b),
        ends: [a, b],
        ...(cleaned && cleaned.length > 2 ? { path: cleaned } : {}),
        ...decoration(host),
      };
    };
    const i = cut.segment;
    added.push(
      half(
        host.ends[0],
        pStart,
        route.length ? [...route.slice(0, i + 1), cut.pinToStart.at] : undefined,
      ),
      half(pEnd, host.ends[1], route.length ? [cut.pinToEnd.at, ...route.slice(i + 1)] : undefined),
    );
  }
  const kept = (d.wires ?? []).filter((w) => !removed.has(w.id));
  const ids = new Set(kept.map((w) => w.id));
  for (const w of added) {
    if (ids.has(w.id)) continue;
    ids.add(w.id);
    kept.push(w);
  }
  return { ...d, wires: kept.length ? kept : undefined };
}

/**
 * The names a potential goes by: the rails it touches (by name, or by id
 * when unnamed), the named continuation connectors on it, and any
 * hand-written wire label (L1, PE, 24V; wire numbers are not names). Keyed
 * by the compiler's connectivity node, lower-cased so "L1" on a rail and
 * "l1" on a wire agree.
 */
function potentialNames(d: DiagramFile, m: InternalModel): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (node: string | undefined, name: string | undefined) => {
    const n = name?.trim().toLowerCase();
    if (!node || !n) return;
    const set = out.get(node);
    if (set) set.add(n);
    else out.set(node, new Set([n]));
  };
  for (const [node, cn] of m.nodes) {
    for (const end of cn.terminals) {
      const rb = m.buses.get(end);
      if (rb) {
        add(node, rb.bus.name?.trim() || `#${rb.bus.id}`);
        continue;
      }
      const dot = end.indexOf('.');
      const el = dot > 0 ? m.elements.get(end.slice(0, dot)) : undefined;
      if (el && isContinuation(el.element.kind)) add(node, el.element.name);
    }
  }
  // On a single-line diagram the text on a wire is its cable, not a potential.
  for (const w of isCircuitDiagram(d) ? (d.wires ?? []) : []) {
    if (w.label && !isWireNumber(w.label)) add(m.terminalToNode.get(w.ends[0]), w.label);
  }
  return out;
}

/**
 * What Delete does with the wire a device sits in: true closes it, false takes
 * both halves away. Shift + Delete does the other one. Closing is the default
 * because placing opens the wire by itself: deleting is then the exact way
 * back, a feeder never silently loses its supply, and a wire that should go as
 * well is one more key press, while two lost ones have to be drawn again.
 */
export const DELETE_CLOSES_WIRE = true;

/**
 * Close the conductors back up through every pole of the devices being
 * deleted. Only in-line devices heal (`series` in the library: contacts,
 * switches, fuses, breakers, terminals) — a coil, lamp or motor sits across
 * a supply, and closing its gap would draw a short. A pole heals when each
 * of its pins carries exactly one wire, both far ends survive the delete
 * (and are not the same point), and the two sides are not two different
 * named potentials (rail L and rail N, conductor L1 and L2, two busbars): the
 * two wires become one, keeping the label, cable and colour and, when one was
 * drawn by hand, the route the two halves made. Two different cables do not
 * become one: they meet at a joint where the device was, each keeping what it
 * says. Several devices in a row close as they would one after the other.
 * Nothing closes that is not safe to (`close-safe`). Returns the wires and
 * joints to add, and whether a gap between two things that stay was left open;
 * the caller removes the deleted devices' wires as usual.
 */
export function healSeries(
  d: DiagramFile,
  m: InternalModel,
  deleted: ReadonlySet<string>,
): { wires: Wire[]; junctions: Junction[]; leftOpen: boolean } {
  const sld = !isCircuitDiagram(d);
  let names: Map<string, Set<string>> | null = null;
  const namesAt = (ends: WireEnd[]) => {
    names ??= potentialNames(d, m);
    return new Set(ends.flatMap((e) => [...(names!.get(m.terminalToNode.get(e) ?? '') ?? [])]));
  };
  const differentPotentials = (sideA: WireEnd[], sideB: WireEnd[]) => {
    const [a, b] = [namesAt(sideA), namesAt(sideB)];
    return a.size > 0 && b.size > 0 && ![...a].some((n) => b.has(n));
  };
  const owner = (end: WireEnd) => {
    const dot = end.indexOf('.');
    return dot < 0 ? end : end.slice(0, dot);
  };
  interface Run {
    wire: Wire;
    /** Drawn from `ends[0]` to `ends[1]`. */
    route: () => Pt[];
    made: boolean;
    /** Every pole in it has its two pins on one line. */
    straight: boolean;
    /** The deleted devices it runs through. */
    via: ReadonlySet<string>;
  }
  let leftOpen = false;
  const refused = new Set<string>();
  let joints: Junction[] = [];
  const at = new Map<WireEnd, Set<Run>>();
  const ids = new Set<string>();
  const put = (run: Run) => {
    ids.add(run.wire.id);
    for (const e of run.wire.ends) {
      const list = at.get(e);
      if (list) list.add(run);
      else at.set(e, new Set([run]));
    }
  };
  const drop = (run: Run) => {
    ids.delete(run.wire.id);
    for (const e of run.wire.ends) at.get(e)?.delete(run);
  };
  for (const wire of d.wires ?? []) put({ wire, route: () => orientedRoute(wire, m), made: false, straight: true, via: new Set() });

  for (const el of d.elements) {
    if (!deleted.has(el.id)) continue;
    const lib = m.library.get(el.kind);
    const placement = m.layout.get(el.id);
    if (!lib || !placement || !(lib.series || (sld && IN_LINE_ON_SLD.has(el.kind)))) continue;
    for (const pole of polesOf(lib, placement, false)) {
      const refA = `${el.id}.${pole.a.id}` as TerminalRef;
      const refB = `${el.id}.${pole.b.id}` as TerminalRef;
      const [as, bs] = [[...(at.get(refA) ?? [])], [...(at.get(refB) ?? [])]];
      const stays = (runs: Run[], ref: string) =>
        runs.some((r) => r.wire.ends.some((e) => e !== ref && !deleted.has(owner(e))));
      if (as.length !== 1 || bs.length !== 1 || as[0] === bs[0]) {
        if (stays(as, refA) && stays(bs, refB)) leftOpen = true;
        continue;
      }
      const [wa, wb] = [as[0], bs[0]];
      const farA = wa.wire.ends[0] === refA ? wa.wire.ends[1] : wa.wire.ends[0];
      const farB = wb.wire.ends[0] === refB ? wb.wire.ends[1] : wb.wire.ends[0];
      if (farA === farB) continue;
      if (differentPotentials([farA, refA], [farB, refB]) || isSwitchedOpen(el, lib)) {
        if (stays(as, refA) && stays(bs, refB)) leftOpen = true;
        for (const id of [el.id, ...wa.via, ...wb.via]) refused.add(id);
        continue;
      }
      const id = wireIdFromEnds(farA, farB);
      if (ids.has(id)) continue;
      // farA → refA, then refB → farB: the line the two halves drew.
      const toA = () => (wa.wire.ends[0] === farA ? wa.route() : [...wa.route()].reverse());
      const fromB = () => (wb.wire.ends[0] === refB ? wb.route() : [...wb.route()].reverse());
      const c = pole.axis === 'v' ? 0 : 1;
      const inLine = pole.a.at[c] === pole.b.at[c];
      const add = (ends: [WireEnd, WireEnd], what: Partial<Wire>, by: Pt[] | undefined, route: () => Pt[], straight: boolean) =>
        put({
          wire: { id: wireIdFromEnds(...ends), ends, ...what, ...(by ? { path: by } : {}) },
          route: () => normalizePath(route()),
          made: true,
          straight,
          via,
        });
      const via = new Set([el.id, ...wa.via, ...wb.via]);
      const what = joinedDecoration(wa.wire, wb.wire, sld);
      drop(wa);
      drop(wb);
      if (what) {
        add([farA, farB], what, wa.wire.path ?? wb.wire.path, () => [...toA(), ...fromB()], wa.straight && wb.straight && inLine);
        continue;
      }
      const joint = newJunctionId({ ...d, junctions: [...(d.junctions ?? []), ...joints] });
      const middle: Pt = inLine
        ? [Math.round((pole.a.at[0] + pole.b.at[0]) / 2), Math.round((pole.a.at[1] + pole.b.at[1]) / 2)]
        : pole.a.at;
      if (inLine) middle[c] = pole.a.at[c];
      joints.push({ id: joint, layout: { at: middle } });
      add([farA, joint], decoration(wa.wire), wa.wire.path, () => [...toA(), middle], wa.straight);
      add([joint, farB], decoration(wb.wire), wb.wire.path, () => [middle, ...fromB()], wb.straight && inLine);
    }
  }

  let runs = [...new Set([...at.values()].flatMap((s) => [...s]))].filter(
    (run) => run.made && !run.wire.ends.some((e) => deleted.has(owner(e))),
  );
  // A joint whose other side went with what it was wired to joins nothing.
  for (let n = -1; n !== runs.length; ) {
    n = runs.length;
    joints = joints.filter((j) => runs.filter((r) => r.wire.ends.includes(j.id)).length > 1);
    const made = new Set(joints.map((j) => j.id));
    runs = runs.filter((r) => r.wire.ends.every((e) => e.includes('.') || made.has(e) || m.junctions.has(e) || m.buses.has(e)));
  }
  // Runs that share a device stand or fall together, and so do the two halves
  // that meet at a joint.
  const groups: { runs: Run[]; via: Set<string> }[] = [];
  for (const run of runs) {
    const same = groups.filter((g) => [...run.via].some((id) => g.via.has(id)));
    for (const g of same) groups.splice(groups.indexOf(g), 1);
    groups.push({ runs: [run, ...same.flatMap((g) => g.runs)], via: new Set([...run.via, ...same.flatMap((g) => [...g.via])]) });
  }
  const isNew = (e: WireEnd) => joints.some((j) => j.id === e);
  const closings = groups.map((g) => {
    const points: Set<WireEnd>[] = [];
    for (const run of g.runs) {
      const on = points.filter((p) => run.wire.ends.some((e) => isNew(e) && p.has(e)));
      for (const p of on) points.splice(points.indexOf(p), 1);
      points.push(new Set([...run.wire.ends, ...on.flatMap((p) => [...p])]));
    }
    return points.map((p) => [...p].filter((e) => !isNew(e)));
  });
  const safe = safeToClose(
    d,
    deleted,
    closings,
    groups.map((g) => [...g.via].every((id) => isPlainOnSld(m.elements.get(id)?.element.kind ?? ''))),
  );
  const kept = new Set(groups.filter((g, i) => safe[i] && ![...g.via].some((id) => refused.has(id))).flatMap((g) => g.runs));
  if (kept.size < runs.length) leftOpen = true;
  runs = runs.filter((r) => kept.has(r));
  joints = joints.filter((j) => runs.some((r) => r.wire.ends.includes(j.id)));

  const out: Wire[] = [];
  for (const run of runs) {
    const { path: byHand, ...wire } = run.wire;
    const joined = byHand && run.straight ? run.route() : [];
    if (joined.length >= 2 && !samePath(routeWire(wire, m)?.path ?? [], joined)) out.push({ ...wire, path: joined });
    else out.push(wire);
  }
  return { wires: out, junctions: joints, leftOpen };
}

export function samePath(a: Pt[], b: Pt[]): boolean {
  const na = normalizePath(a);
  const nb = normalizePath(b);
  const rb = [...nb].reverse();
  const eq = (x: Pt[], y: Pt[]) =>
    x.length === y.length && x.every((p, i) => Math.abs(p[0] - y[i][0]) < EPS && Math.abs(p[1] - y[i][1]) < EPS);
  return eq(na, nb) || eq(na, rb);
}
