/**
 * The branches that hang on a busbar, found from the wiring: take the buses
 * away and whatever still holds together is one piece. Which of its buses a
 * piece is fed from follows from the distance to the supply, so a transformer
 * between two boards is a circuit of the upper one, the incoming supply is
 * nobody's, and neither is a coupler.
 *
 * Shared by the list of circuits (`circuit-list.ts`) and the edits made to
 * whole circuits (`circuit-edit.ts`).
 */

import type { InternalModel } from '../compiler/internal-model';
import { UnionFind } from '../compiler/union-find';
import { isEarthName } from '../health/graph';
import { LOAD_KINDS, OFF_SUPPLY_CATEGORIES, OFF_SUPPLY_KINDS, ORIGIN_KINDS, SERIES_PINS } from '../health/roles';
import type { DiagramFile, TerminalRef, Wire, WireEnd } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { endOwner } from '../store/group-move';
import { isContinuation } from './kind-families';

export type Pt = [number, number];

export interface Branch {
  busId: string;
  /** Elements and junctions, those nearest the bus first. */
  ids: string[];
  /** Those of `ids` that are wired to the bus on this spot, not by way of an
   *  off-page connector: what moves when the branch does. */
  here: ReadonlySet<string>;
  wireIds: string[];
  /** Where it leaves the bus, along it. */
  pos: number;
  /** 1: below a level bus or right of an upright one. -1: the other side. */
  side: 1 | -1;
  /** Buses it feeds. */
  feeds: string[];
  /** Fed from more than one bus, and listed under each. */
  shared: boolean;
}

/** Neutral bars. They belong to every circuit, like the earth bar. */
const NEUTRAL = /^(n|neutral|neutro|nulo|neutre|neutralleiter|нейтр\p{L}*|ноль)(?![\p{L}\p{N}])|零线|中性/iu;

/** A busbar that circuits leave from: not the earth or the neutral bar. */
export function isFeedingBus(m: InternalModel, id: string): boolean {
  const name = m.buses.get(id)?.bus.name?.trim();
  return m.buses.has(id) && !isEarthName(name) && !NEUTRAL.test(name ?? '');
}

const kindOf = (m: InternalModel, id: string) => m.elements.get(id)?.element.kind ?? '';
const categoryOf = (m: InternalModel, id: string) => m.elements.get(id)?.libraryDef?.category ?? '';

/** Earthing gear and arresters: no circuit goes on behind them. */
const endsHere = (m: InternalModel, id: string) =>
  !SERIES_PINS[kindOf(m, id)] &&
  (categoryOf(m, id) === 'grounding' || ['earth', 'earthing-switch', 'arrester'].includes(kindOf(m, id)));

/** What uses the power. */
export function isConsumer(m: InternalModel, id: string): boolean {
  const re = m.elements.get(id);
  if (!re) return false;
  return LOAD_KINDS.has(re.element.kind) || ['load', 'compensation'].includes(re.libraryDef?.category ?? '');
}

/** Something a branch is drawn for; an instrument or an earth alone is not. */
const isGear = (m: InternalModel, id: string) =>
  m.elements.has(id) &&
  (!!SERIES_PINS[kindOf(m, id)] || !(categoryOf(m, id) === 'instrument-transformer' || OFF_SUPPLY_KINDS.has(kindOf(m, id)) || OFF_SUPPLY_CATEGORIES.has(categoryOf(m, id))));

/** Coordinate along a bus of the point where `wire` meets it. */
function tapOf(m: InternalModel, wire: Wire, busId: string): number {
  const { path, userEdited } = m.wireRenders.get(wire.id)!;
  const k = m.buses.get(busId)!.geometry.axis === 'x' ? 0 : 1;
  // An automatic route is drawn towards the bus, whichever end that is.
  return (userEdited && wire.ends[0] === busId ? path[0] : path[path.length - 1])[k];
}

/** A connected piece of the drawing between buses. */
interface Piece {
  ids: Set<string>;
  wires: Wire[];
  taps: Map<string, { pos: number; id: string }[]>;
}

/** Two sections drawn as one busbar. */
export const sameName = (m: InternalModel, a: string, b: string): boolean =>
  (m.buses.get(a)?.bus.name ?? '').trim() === (m.buses.get(b)?.bus.name ?? '').trim();

/** The pieces, and the buses joined by a bare wire. */
function piecesOf(d: DiagramFile, m: InternalModel): { pieces: Piece[]; joined: [string, string][]; near: UnionFind<string> } {
  const wires = (d.wires ?? []).filter((w) => m.wireRenders.has(w.id));
  // A device passes the circuit on and is one point; where it does not, each
  // of its pins is one.
  const point = (end: WireEnd) => (endsHere(m, endOwner(end)) ? end : endOwner(end));
  const isAux = (end: WireEnd) => !!m.terminals.get(end as TerminalRef)?.role;
  const uf = new UnionFind<string>();
  /** The same without off-page connectors. */
  const near = new UnionFind<string>();
  const joined: [string, string][] = [];
  const taps: { wire: Wire; bus: string; to: WireEnd }[] = [];
  const own: { wire: Wire; to: WireEnd }[] = [];
  /** Connected, but not by the circuit: by an earth wire or an arrester. */
  const loose: [string, string][] = [];
  const pins = new Map<string, Set<string>>();
  for (const w of wires) {
    const [a, b] = w.ends;
    for (const end of w.ends) {
      if (m.buses.has(end)) continue;
      uf.add(point(end));
      near.add(point(end));
      if (point(end) === end && end.includes('.')) pins.set(endOwner(end), (pins.get(endOwner(end)) ?? new Set()).add(end));
    }
    const [busA, busB] = [m.buses.has(a), m.buses.has(b)];
    if (busA && busB) {
      if (isFeedingBus(m, a) && isFeedingBus(m, b)) joined.push([a, b]);
      continue;
    }
    own.push({ wire: w, to: busA || (!busB && isAux(a)) ? b : a });
    if (busA || busB) {
      const [bus, to] = busA ? [a, b] : [b, a];
      if (isFeedingBus(m, bus) && !isAux(to)) taps.push({ wire: w, bus, to });
    } else if (isAux(a) || isAux(b)) loose.push([point(a), point(b)]);
    else {
      uf.union(point(a), point(b));
      near.union(point(a), point(b));
    }
  }
  const connectors = new Map<string, string>();
  for (const [id, re] of m.elements) {
    if (!isContinuation(re.element.kind)) continue;
    for (const ref of m.elementToTerminals.get(id) ?? []) {
      const node = m.terminalToNode.get(ref);
      if (!node) continue;
      const other = connectors.get(node);
      if (other) uf.union(other, id);
      else connectors.set(node, id);
    }
  }
  for (const set of pins.values()) {
    const [first, ...rest] = set;
    for (const p of rest) loose.push([first, p]);
  }

  // The earth symbol under a motor goes with it, one shared by several
  // circuits with none.
  const tapped = new Set(taps.map((t) => uf.find(point(t.to))));
  const joins = new Map<string, string>();
  const at = (p: string): string => joins.get(uf.find(p)) ?? uf.find(p);
  for (let changed = true; changed; ) {
    changed = false;
    const reached = new Map<string, Set<string>>();
    for (const [a, b] of loose) {
      for (const [p, q] of [[at(a), at(b)], [at(b), at(a)]]) {
        if (p !== q && !tapped.has(p)) reached.set(p, (reached.get(p) ?? new Set()).add(q));
      }
    }
    for (const [p, set] of reached) {
      const [only] = set;
      if (set.size !== 1 || !tapped.has(only)) continue;
      joins.set(p, only);
      changed = true;
    }
  }

  const pieces = new Map<string, Piece>();
  const pieceAt = (root: string): Piece => {
    let p = pieces.get(root);
    if (!p) pieces.set(root, (p = { ids: new Set(), wires: [], taps: new Map() }));
    return p;
  };
  for (const { wire, to } of own) {
    const piece = pieceAt(at(point(to)));
    piece.wires.push(wire);
    for (const end of wire.ends) {
      if (m.buses.has(end)) continue;
      const id = endOwner(end);
      const roots = [...(pins.get(id) ?? [point(end)])].map(at);
      pieceAt(roots.find((r) => tapped.has(r)) ?? roots[0]).ids.add(id);
    }
  }
  for (const { wire, bus, to } of taps) {
    const piece = pieceAt(at(point(to)));
    piece.taps.set(bus, [...(piece.taps.get(bus) ?? []), { pos: tapOf(m, wire, bus), id: endOwner(to) }]);
  }
  // A busbar that goes on on another sheet: arrows and nothing else between two
  // of one name. Not a circuit of the first.
  for (const [root, p] of pieces) {
    const [a, b, ...more] = p.taps.keys();
    if (!b || more.length || ![...p.ids].every((id) => isContinuation(kindOf(m, id))) || !sameName(m, a, b)) continue;
    joined.push([a, b]);
    pieces.delete(root);
  }
  // What is reached over an earth wire is here as well.
  for (const [a, b] of loose) if (at(a) === at(b)) near.union(a, b);
  return { pieces: [...pieces.values()], joined, near };
}

/** Members of a piece in the order one meets them coming from `from`. */
function inOrder(piece: Piece, from: readonly string[]): string[] {
  const next = new Map<string, string[]>();
  for (const w of piece.wires) {
    const [a, b] = w.ends.map(endOwner);
    if (!piece.ids.has(a) || !piece.ids.has(b)) continue;
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const seen = new Set(from);
  for (const id of seen) for (const n of next.get(id) ?? []) seen.add(n);
  for (const id of piece.ids) seen.add(id);
  return [...seen];
}

/** Two bars on one line with nothing but switchgear between them: sections of
 *  one board. A sub-board is drawn lower, behind a transformer, or on another
 *  sheet, where its height says nothing. */
export function isCoupler(m: InternalModel, ids: Iterable<string>, a: string, b: string): boolean {
  const [p, q] = [m.buses.get(a)!.geometry, m.buses.get(b)!.geometry];
  const c = p.axis === 'x' ? 1 : 0;
  return (
    p.axis === q.axis &&
    Math.abs(p.at[c] - q.at[c]) <= 20 &&
    ![...ids].some((id) => isConsumer(m, id) || categoryOf(m, id) === 'transformer' || isContinuation(kindOf(m, id)))
  );
}

/** Supplies in the order they count: a generator or a PV system on a sub-board
 *  does not make that the main one. */
const SUPPLIES: ((kind: string) => boolean)[] = [
  (k) => k === 'grid-source' || k === 'supply-3ph',
  (k) => ORIGIN_KINDS.has(k) && k !== 'battery',
  (k) => k === 'battery',
];

const known = new WeakMap<DiagramFile, { m: InternalModel; all: ReadonlyMap<string, Branch[]> }>();

/** Every circuit of every busbar, by bus, in the order they leave it. Worked
 *  out once for a drawing: cards, marks and checks all ask. */
export function branchesOf(d: DiagramFile, m: InternalModel): ReadonlyMap<string, Branch[]> {
  const was = known.get(d);
  if (was?.m === m) return was.all;
  const all = findBranches(d, m);
  known.set(d, { m, all });
  return all;
}

function findBranches(d: DiagramFile, m: InternalModel): Map<string, Branch[]> {
  const out = new Map<string, Branch[]>();
  // The rails of a circuit diagram are single conductors, not busbars.
  if (isCircuitDiagram(d)) return out;
  const buses = [...m.buses.keys()].filter((id) => isFeedingBus(m, id)).sort((a, b) => {
    const [p, q] = [startOf(m, a), startOf(m, b)];
    return Math.round(p[1] / 20) - Math.round(q[1] / 20) || p[0] - q[0];
  });
  if (!buses.length) return out;
  const { pieces, joined, near } = piecesOf(d, m);

  // How many circuits away from the supply each bus is.
  const depth = new Map<string, number>();
  /** Buses without a supply symbol of their own. */
  const open = new Set<string>();
  const spread = (from: string[], isOpen: boolean) => {
    const queue = from.filter((b) => !depth.has(b));
    for (const b of queue) {
      depth.set(b, 0);
      if (isOpen) open.add(b);
    }
    for (let b = queue.shift(); b; b = queue.shift()) {
      const level = depth.get(b)!;
      const reach = (to: string, same: boolean) => {
        if (depth.has(to)) return;
        depth.set(to, same ? level : level + 1);
        if (same) {
          open.add(to);
          queue.unshift(to);
        } else queue.push(to);
      };
      for (const [x, y] of joined) if (x === b || y === b) reach(x === b ? y : x, true);
      const on = pieces.filter((p) => p.taps.has(b));
      for (const same of [true, false]) {
        for (const p of on) for (const to of p.taps.keys()) if (isCoupler(m, p.ids, b, to) === same) reach(to, same);
      }
    }
  };
  for (const isSupply of SUPPLIES) {
    spread(pieces.filter((p) => [...p.ids].some((id) => isSupply(kindOf(m, id)))).flatMap((p) => [...p.taps.keys()]), false);
  }
  for (const b of buses) spread([b], true);
  const mains = new Set([...m.elements.keys()].filter((id) => SUPPLIES[0](kindOf(m, id)) || SUPPLIES[1](kindOf(m, id))));
  const isSource = (id: string) => mains.has(id) || (mains.size === 0 && kindOf(m, id) === 'battery');

  for (const b of buses) {
    const { axis, at } = m.buses.get(b)!.geometry;
    const c = axis === 'x' ? 1 : 0;
    const list: Branch[] = [];
    const incoming: Branch[] = [];
    for (const p of pieces) {
      const taps = p.taps.get(b);
      if (!taps) continue;
      const levels = [...p.taps.keys()].map((id) => [id, depth.get(id)!] as const);
      const level = Math.min(...levels.map((l) => l[1]));
      if (depth.get(b) !== level) continue;
      const feeds = levels.filter((l) => l[1] > level).map((l) => l[0]);
      const shared = levels.length - feeds.length > 1;
      const members = [...p.ids];
      const used = members.some((id) => isConsumer(m, id));
      if (shared && !used && !feeds.length) continue;
      if (!feeds.length && members.some(isSource)) continue;
      if (!feeds.length && !members.some((id) => isGear(m, id))) continue;
      const ids = inOrder(p, taps.map((t) => t.id));
      const roots = new Set(taps.flatMap((t) => pointsOf(p, t.id).map((x) => near.find(x))));
      const here = new Set(ids.filter((id) => pointsOf(p, id).some((x) => roots.has(near.find(x)))));
      const off = placesOf(m, ids.filter((id) => here.has(id))).map((q) => q[c] - at[c]);
      const branch: Branch = {
        busId: b,
        ids,
        here,
        wireIds: p.wires.map((w) => w.id),
        pos: Math.min(...taps.map((t) => t.pos)),
        side: off.reduce((s, v) => s + v, 0) < 0 ? -1 : 1,
        feeds,
        shared,
      };
      // Without a supply symbol the incoming end is a switch, or a connector,
      // that nothing uses power behind.
      const ends = !used && !feeds.length && open.has(b);
      if (ends && members.some((id) => kindOf(m, id) === 'continuation-in')) continue;
      (ends && branch.side < 0 ? incoming : list).push(branch);
    }
    // Drawn above the feeders. Where all are up there, they are feeders.
    if (!list.some((x) => x.side > 0)) list.push(...incoming);
    out.set(b, list.sort((x, y) => x.pos - y.pos || x.side - y.side));
  }
  return out;
}

/** The names a member goes by among the points of `piecesOf`. */
function pointsOf(p: Piece, id: string): string[] {
  return [id, ...p.wires.flatMap((w) => w.ends.filter((e) => e !== id && endOwner(e) === id))];
}

/** Top or left end of a bus. */
function startOf(m: InternalModel, id: string): Pt {
  const { at, span, axis } = m.buses.get(id)!.geometry;
  return axis === 'x' ? [at[0] - span / 2, at[1]] : [at[0], at[1] - span / 2];
}

/** Where members stand: the pins of a device, a junction itself. */
function placesOf(m: InternalModel, ids: readonly string[]): Pt[] {
  return ids.flatMap((id) => {
    const joint = m.junctions.get(id);
    if (joint) return [joint.world];
    return (m.elementToTerminals.get(id) ?? []).flatMap((r) => (m.terminals.get(r)?.role ? [] : [m.terminals.get(r)!.world]));
  });
}
