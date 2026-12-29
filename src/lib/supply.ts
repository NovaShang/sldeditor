/**
 * Where a device gets its supply from, and what depends on it: across sheets,
 * through transformers, past open switches. Reads only; the graph is in
 * `supply-graph.ts`.
 *
 * Currents are the loads behind a device added up at full power, as the
 * drawing check adds them (cos φ 0.9 where none is given, 1 for
 * heaters and vehicle chargers), times the
 * demand factors of loads and busbars that have one. Where every single-phase circuit behind a
 * device says its phase it is the heaviest line, else all of it taken as
 * evenly spread over the phases (`spread`). An estimate: `known` of `total` loads have
 * a rating, and with fewer than all it is the least the current can be.
 */

import { ampsRounded } from './amps-text';
import type { InternalModel } from '../compiler/internal-model';
import { LOAD_KINDS, MAIN_ORIGIN_KINDS, ORIGIN_KINDS, RATED_KINDS, SERIES_PINS } from '../health/roles';
import { cosphiOf, num, ratingOfLoad } from '../health/graph';
import type { LocaleKey } from '../i18n';
import type { DiagramFile, Element, Wire } from '../model';
import { cablesAlong, joinsOf } from './cable-runs';
import { isConsumer, isCoupler, isFeedingBus } from './circuit-branches';
import { shownName, type Circuit } from './circuit-list';
import type { Fix } from './fix';
import { handOvers, isAnySupply, isGridSymbol, partOfSource, type HandOver } from './hand-over';
import { normalizeSearch } from './library-search';
import { ampsOf } from './load-calc';
import { hardestLine, linesBehind } from './phases';
import { withManual } from './auto-params';
import { FUSES } from './auto-size';
import { cableAmpacity, cableNeed, LARGEST_MCB, leastFor, needOf, nextRating, ratingFor, voltageDrop, type LoadNeed } from './sizing';
import {
  BACK,
  behind,
  currentOf,
  deviceAt,
  devicesAt,
  entryOf,
  explore,
  flood,
  isOpen,
  couplersOf,
  endsOpen,
  SHUNT_KINDS,
  incomingLines,
  isOrigin,
  isTransfer,
  positionUnset,
  phasesOf,
  regionRoot,
  sheetOf,
  standsOpen,
  startsBehind,
  sumLoads,
  supplyIndex,
  treeFrom,
  weightsFrom,
  type Cut,
  type Root,
  type Step,
  type Sum,
  type SupplyIndex,
  type Weights,
} from './supply-graph';

export interface SupplyLevel {
  /** The device; the load itself where nothing protects it. */
  id: string;
  kind: 'load' | 'device' | 'transformer' | 'ups' | 'bus' | 'source';
  name: string;
  /** What the circuit of this device feeds, as the drawing names it. */
  feeds?: string;
  /** The load this level was asked about, where the device is its own. */
  loadId?: string;
  /** Page, from 0. Absent on a drawing without sheets. */
  sheetIndex?: number;
  /** Absent where voltage, phases or loads leave it open, on a way that is not
   *  in service, and where supplies share the load in a way nobody can tell. */
  amps?: number;
  /** Rated current; of a transformer that of its lower side. */
  rating?: number;
  /** Of a transformer or UPS. */
  kva?: number;
  ratingKVA?: number;
  /** Above the rating; loads without a figure only add to it. Of a device by
   *  what it would be chosen for, `amps` with the margins of `need`. */
  over: boolean;
  /** `amps` alone would fit: it is over by the margins of the estimate. The
   *  current with them. */
  withMargin?: number;
  /** Loads behind it with a rating, and all of them. */
  known: number;
  total: number;
  phases?: 1 | 3;
  /** The drawing gives no poles; taken as three-phase. */
  phasesAssumed?: true;
  volts?: number;
  /** How `amps` was come to where single-phase circuits hang behind it: `lines`,
   *  each on its phase, and `line` is the heaviest; `even`, not all of them
   *  say their phase. */
  spread?: 'lines' | 'even';
  line?: string;
  lines?: { name: string; amps: number }[];
  /** Other supplies carry part of the load. With transformers side by side
   *  `amps` is the share by their ratings, as in the drawing check. */
  shared?: true;
  /** The switch is drawn open. */
  open?: true;
  /** The smallest cable of its circuit with a size, and what it carries by the
   *  reference tables (`sizing.ts`). */
  cable?: { wireId: string; text: string; ampacity?: number };
  /** For each ampere of `amps`: what cable and device are chosen for, by the
   *  rules for motors, chargers and continuous loads (`needOf`). */
  need?: Pick<LoadNeed, 'design' | 'motor' | 'marginFor' | 'largest'> & {
    /** Below this it is too small (`leastFor`). */
    least: number;
  };
  /** What is counted of the loads, where that is not all: `loads`, some have a
   *  demand factor of their own; `bars`, those of the busbars as entered, from
   *  the upper one down, for each way that has others. */
  factors?: { loads: boolean; bars: number[][] };
  /** It is enough only with these factors. */
  byFactors?: true;
}

export interface SupplyRoute {
  /** In service: no open switch on the way. */
  active: boolean;
  /** Open switches on the way. */
  openAt: string[];
  end:
    | { kind: 'source'; id: string }
    /** The drawing does not say what feeds it. `id`: the incoming device, to
     *  point at the circuit it hangs on (`withFedFrom`). `from`: a source
     *  symbol whose name says what on the drawing it comes from. */
    | { kind: 'unknownUpstream'; id?: string; from?: string };
  /** From the element asked about up to the end. */
  levels: SupplyLevel[];
  /** Everything on the way, to be lit: elements, busbars, joints, wires. */
  ids: string[];
  /** Jumps to another sheet that no wire shows, in the direction of supply. */
  links: { from: string; to: string }[];
  /** Section switches between two bars of one board. */
  couplers: { id: string; name: string; open: boolean }[];
  /** Percent lost over the cables with a length and a size; absent without
   *  any. `missing`: devices of circuits whose cable does not give both.
   *  `open`: a cable on the way has no length, so that `percent` is less than
   *  the drop, and only good to say that it is too much already. */
  drop?: { percent: number; missing: string[]; open?: true };
}

export interface SupplyPath {
  /** One for each supply, and more where one supply has several ways here;
   *  those in service first and the shortest of them. */
  routes: SupplyRoute[];
  /** Solar, wind and batteries that feed in as well. */
  embedded: string[];
  /** See `SuppliedBy.ownSupply`; wherever they are. */
  ownSupply: number;
}

/** What a unit is measured by. Three-winding ones by all they feed together. */
const UNITS: typeof RATED_KINDS = { ...RATED_KINDS, 'transformer-3w': { param: 'S', toKVA: 1000 }, autotransformer: { param: 'S', toKVA: 1000 } };

/** Further supplies are not followed: nobody reads them, and a solar plant
 *  has hundreds. */
const MAX_ROUTES = 6;

export function supplyPath(d: DiagramFile, m: InternalModel, id: string): SupplyPath {
  const ix = supplyIndex(d, m);
  const none: SupplyPath = { routes: [], embedded: [], ownSupply: ownSupplies(ix).length };
  interface Way {
    root: Root;
    tree: Map<string, Step>;
    entry: string;
    at: Step;
  }
  const wayFrom = (root: Root, tree: Map<string, Step>): Way[] => {
    const entry = entryOf(ix, tree, id);
    return entry === undefined ? [] : [{ root, tree, entry, at: tree.get(entry)! }];
  };
  const roots = rootsOf(ix, id).slice(0, MAX_ROUTES);
  let ways = roots.flatMap((root) => wayFrom(root, treeFrom(ix, [root.id])));
  // Back through a transformer only where there is nothing else.
  const usual = ways.filter((w) => w.at.cost < BACK);
  if (usual.length) ways = [...usual, ...usual.flatMap((w) => otherWays(ix, id, w.root, w.tree, w.entry).flatMap((tree) => wayFrom(w.root, tree)))];
  if (!ways.length) return none;
  ways.sort((a, b) => a.at.cost - b.at.cost || a.at.steps - b.at.steps);
  const live = explore(ix, [ways[0].entry], {}, { closed: true, up: true }).keys();
  return {
    ...none,
    routes: ways.slice(0, MAX_ROUTES).map((w) => routeOf(ix, id, w.root, w.tree, w.entry)),
    embedded: [...devicesAt(live)].filter((x) => isOrigin(m, x) && !ix.mains.includes(x)),
  };
}

/** The devices passed from `entry` up to the root, nearest first. */
function passedOn(tree: ReadonlyMap<string, Step>, entry: string): string[] {
  const out: string[] = [];
  for (let p: string | undefined = entry; p !== undefined; p = tree.get(p)!.prev) {
    const dev = tree.get(p)!.edge?.dev;
    if (dev) out.push(dev);
  }
  return out;
}

/** The ways the same supply has besides the best one: a second feeder, the
 *  other side of a ring. Found by taking out what the best one goes through,
 *  one device at a time. */
function otherWays(ix: SupplyIndex, id: string, root: Root, tree: Map<string, Step>, entry: string): Map<string, Step>[] {
  const out: Map<string, Step>[] = [];
  const seen = new Set([passedOn(tree, entry).join()]);
  for (const dev of passedOn(tree, entry)) {
    if (dev === id || dev === root.id) continue;
    const other = explore(ix, [root.id], { dev });
    const at = entryOf(ix, other, id);
    if (at === undefined || other.get(at)!.cost >= BACK) continue;
    const key = passedOn(other, at).join();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(other);
    if (out.length === MAX_ROUTES) break;
  }
  return out;
}

const kindOf = (ix: SupplyIndex, id: string) => ix.m.elements.get(id)?.element.kind ?? '';
const elementOf = (ix: SupplyIndex, id: string) => ix.m.elements.get(id)?.element;
const nameOf = (ix: SupplyIndex, id: string) => {
  const o = elementOf(ix, id) ?? ix.m.buses.get(id)?.bus;
  return o ? shownName(o) : id;
};

/** The supplies `id` is connected to by whatever way, the nearest first; where
 *  the drawing has none, the place it begins at. */
function rootsOf(ix: SupplyIndex, id: string): Root[] {
  const wire = ix.points.has(id) || ix.edges.has(id) ? undefined : ix.d.wires?.find((w) => w.id === id);
  const from = explore(ix, wire ? wire.ends : [id], {}, { up: true });
  const found = ix.mains.flatMap((r) => {
    const p = r === id ? undefined : entryOf(ix, from, r);
    return r === id ? [{ r, cost: 0, steps: 0 }] : p === undefined ? [] : [{ r, ...from.get(p)! }];
  })
    // One that would have to come back through something as well as be switched
    // on does not feed it.
    .filter((x) => x.cost < BACK || x.cost % BACK === 0);
  if (found.length) return found.sort((a, b) => a.cost - b.cost || a.steps - b.steps).map(({ r }) => (handOvers(ix).has(r) ? { id: r, source: false, handOver: true } : { id: r, source: true }));
  const root = regionRoot(ix, id);
  return root ? [root] : [];
}

function routeOf(ix: SupplyIndex, id: string, root: Root, tree: Map<string, Step>, entry: string): SupplyRoute {
  // Back from the element to the root.
  const steps: { point: string; step: Step }[] = [];
  for (let p: string | undefined = entry; p !== undefined; p = tree.get(p)!.prev) steps.push({ point: p, step: tree.get(p)! });
  const ids = new Set<string>([id]);
  const links: SupplyRoute['links'] = [];
  const openAt = new Set<string>();
  /** Devices in the order of the way, with the point the supply comes in at. */
  const passed: { id: string; entry: string; bars: number }[] = [];
  /** Wires, with the lower end. */
  const wires: { id: string; lower: string; bars: number }[] = [];
  const bars: { id: string; at: number }[] = [];
  /** Stretches between two bars that go to another sheet. */
  const jumps = new Set<number>();
  const isBar = (p: string) => ix.m.buses.has(p) && isFeedingBus(ix.m, p);
  if (ix.points.has(id) && deviceAt(entry) === id && id !== root.id) {
    passed.push({ id, entry, bars: 0 });
    if (isOpen(ix.m, id)) openAt.add(id);
  }
  for (const { point, step } of steps) {
    const own = deviceAt(point);
    ids.add(own ?? point);
    if (!own && isBar(point)) bars.push({ id: point, at: passed.length });
    const e = step.edge;
    if (!e) continue;
    if (e.wire) {
      ids.add(e.wire);
      wires.push({ id: e.wire, lower: point, bars: bars.length });
    }
    if (e.dev && e.dev !== id && e.dev !== root.id) passed.push({ id: e.dev, entry: step.prev!, bars: bars.length });
    if (e.open && e.dev) openAt.add(e.dev);
    if (e.link) {
      jumps.add(bars.length);
      // From where the line ends on its sheet: the panel drawn there, if any.
      const above = e.link.fed ? ix.circuitOf.get(e.link.from) : undefined;
      const from = above?.loadIds.find((x) => ix.standIns.has(x)) ?? e.link.from;
      links.push({ from, to: e.link.to });
      if (above) {
        for (const x of [...above.ids, ...above.wireIds]) ids.add(x);
        // The cable is drawn there, up to the panel.
        for (const x of above.wireIds) wires.push({ id: x, lower: step.prev!, bars: bars.length });
      }
    }
  }
  const active = openAt.size === 0;

  const couplers: SupplyRoute['couplers'] = [];
  for (let i = 1; i < bars.length; i++) {
    const between = passed.slice(bars[i - 1].at, bars[i].at).map((p) => p.id);
    if (!between.length || jumps.has(i) || !isCoupler(ix.m, between, bars[i - 1].id, bars[i].id)) continue;
    const sw = between.find((x) => openAt.has(x)) ?? between.find((x) => SERIES_PINS[kindOf(ix, x)]);
    if (sw) couplers.push({ id: sw, name: nameOf(ix, sw), open: openAt.has(sw) });
  }

  const levels: SupplyLevel[] = [];
  const segmentWires = (n: number) => wires.filter((w) => w.bars === n).map((w) => w.id);
  const unitOn = (n: number) => passed.find((p) => p.bars === n && RATED_KINDS[kindOf(ix, p.id)])?.id;
  const flows = new Map<string, Flow>();
  for (const p of passed) {
    const flow = flowThrough(ix, p.id, p.entry, active, unitOn(p.bars));
    flows.set(p.id, flow);
    const level = levelOf(ix, p, flow, segmentWires(p.bars));
    if (level) levels.push(isOpen(ix.m, p.id) ? { ...level, open: true } : level);
  }
  joinLoad(ix, id, levels);
  if (!root.source && !root.handOver && root.id !== id && ix.m.elements.has(root.id)) {
    const level = incomerLevel(ix, root.id, active, segmentWires(bars.length));
    if (level) levels.push(level);
  }
  for (const b of bars) {
    const bus = ix.m.buses.get(b.id)!.bus;
    const rating = num(bus.params?.In);
    if (!rating) continue;
    const behindBar = (l: SupplyLevel) => {
      const i = passed.findIndex((p) => p.id === l.id);
      return i < 0 || i >= b.at;
    };
    // It carries what comes in through the next device above.
    const up = levels.find((l) => l.kind !== 'bus' && behindBar(l));
    const at = up ? levels.indexOf(up) : levels.length;
    levels.splice(at, 0, {
      id: b.id,
      kind: 'bus',
      name: shownName(bus),
      ...sheet(ix, b.id),
      known: up?.known ?? 0,
      total: up?.total ?? 0,
      ...(up?.amps !== undefined ? { amps: up.amps } : {}),
      ...(up?.volts ? { volts: up.volts } : {}),
      ...(up?.phases ? { phases: up.phases } : {}),
      ...(up?.shared ? { shared: true as const } : {}),
      ...(up?.spread ? { spread: up.spread } : {}),
      ...(up?.line ? { line: up.line, lines: up.lines } : {}),
      rating,
      over: up?.amps !== undefined && up.amps > rating,
    });
  }
  if (root.source || root.handOver) levels.push(sourceLevel(ix, root.id, active));

  const drop = dropAlong(ix, wires, passed, active, flows);
  return {
    active,
    openAt: [...openAt],
    end: root.source
      ? { kind: 'source', id: root.id }
      : { kind: 'unknownUpstream', ...(ix.m.elements.has(root.id) ? { id: root.id } : {}), ...(root.handOver ? { from: handOvers(ix).get(root.id)!.name } : {}) },
    levels,
    ids: [...ids],
    links,
    couplers,
    ...(drop ? { drop } : {}),
  };
}

/** The incoming device is where the way begins, and a level like any other. */
function incomerLevel(ix: SupplyIndex, id: string, active: boolean, wires: string[]): SupplyLevel | null {
  const points = ix.points.get(id) ?? [];
  const next = points.flatMap((p) => (ix.edges.get(p) ?? []).filter((x) => x.dev !== id).map((x) => x.to));
  const flow: Flow = active ? loadsFlow(ix, devicesAt(flood(ix, next, { dev: id })), next, { dev: id }) : {};
  return levelOf(ix, { id, entry: points[0] }, flow, wires);
}

const sheet = (ix: SupplyIndex, id: string) => {
  const i = sheetOf(ix, id);
  return i === undefined ? {} : { sheetIndex: i };
};

interface Flow {
  sum?: Sum;
  /** Part of `sum` that goes this way. */
  share?: number;
  /** Other supplies carry the rest; without `sum`, nobody can tell how much. */
  shared?: true;
  /** The loads it is of, and the part of each that counts. */
  loads?: ReadonlySet<string>;
  weight?: Weights;
  factors?: SupplyLevel['factors'];
  /** The same without the factors, where there are any. */
  unreduced?: Sum;
  /** Units side by side, this one among them. */
  mates?: string[];
}

/** All the load of `loads`, met on the way from `starts`. */
function loadsFlow(ix: SupplyIndex, loads: ReadonlySet<string>, starts: Iterable<string>, cut: Cut): Flow {
  const own = cut.dev === undefined ? undefined : ix.circuitOf.get(cut.dev);
  const weight = weightsFrom(ix, starts, loads, cut, own);
  return { sum: sumLoads(ix, loads, weight), share: 1, loads, weight, ...factorsOf(ix, loads, weight) };
}

/** Which factors went into a sum, to be said beside it. */
function factorsOf(ix: SupplyIndex, loads: ReadonlySet<string>, weight: Weights): Pick<Flow, 'factors' | 'unreduced'> {
  const ways = new Map<string, number[]>();
  let ofLoads = false;
  for (const id of loads) {
    const e = elementOf(ix, id);
    if (!e || !LOAD_KINDS.has(e.kind) || ix.standIns.has(id) || !ratingOfLoad(e)) continue;
    if (weight.own(id) < 1) ofLoads = true;
    const bars = [...weight.bars(id)];
    if (bars.length) ways.set(bars.join(), bars);
  }
  if (!ofLoads && !ways.size) return {};
  // A load nearer by has the first of them only: that is said already.
  const bars = [...ways.values()].filter((w) => ![...ways.keys()].some((k) => k.startsWith(`${w.join()},`)));
  return { factors: { loads: ofLoads, bars: bars.sort((a, b) => b.length - a.length || b[0] - a[0]) }, unreduced: sumLoads(ix, loads) };
}

/** What goes through a device in service. */
function flowThrough(ix: SupplyIndex, id: string, entry: string, active: boolean, unit: string | undefined): Flow {
  const e = elementOf(ix, id)!;
  if (LOAD_KINDS.has(e.kind) && !ix.standIns.has(id)) return { sum: sumLoads(ix, [id]), share: 1 };
  if (!active) return {};
  const below = devicesAt(behind(ix, id, entry));
  if (!ix.mains.some((x) => below.has(x))) return loadsFlow(ix, below, startsBehind(ix, id, entry), { dev: id });
  // Another supply reaches the same loads. Transformers side by side share by
  // their ratings; in a ring or through a tie the drawing does not tell.
  return unit ? shareOf(ix, unit) : { shared: true };
}

/** Through a transformer or UPS as the supply trace has it. Undefined: not in
 *  service. */
export function unitFlow(ix: SupplyIndex, id: string): Flow | undefined {
  const tree = treeFrom(ix, ix.mains);
  const entry = entryOf(ix, tree, id);
  return entry === undefined || tree.get(entry)!.cost > 0 || isOpen(ix.m, id) ? undefined : flowThrough(ix, id, entry, true, id);
}

function shareOf(ix: SupplyIndex, unit: string): Flow {
  const tree = treeFrom(ix, ix.mains);
  const isUnit = (x: string) => !!RATED_KINDS[kindOf(ix, x)];
  /** The side away from the supply. */
  const outOf = (x: string) => {
    const entry = entryOf(ix, tree, x);
    return (ix.points.get(x) ?? []).find((p) => p !== entry);
  };
  const start = outOf(unit);
  if (start === undefined) return { shared: true };
  /** Closed ways from the outputs, not back through these. */
  const net = (starts: string[], stop: (dev: string) => boolean) => {
    const seen = new Set(starts);
    for (const p of seen) for (const e of ix.edges.get(p) ?? []) if (!e.open && !e.never && !(e.dev && stop(e.dev))) seen.add(e.to);
    return seen;
  };
  const zone = net([start], isUnit);
  const mates = [...ix.m.elements.keys()].filter((x) => {
    if (!isUnit(x)) return false;
    const out = outOf(x);
    if (out === undefined || !zone.has(out)) return false;
    // One without a supply of its own gives nothing.
    const entry = entryOf(ix, tree, x)!;
    const above = explore(ix, [entry], { dev: x }, { closed: true, up: true }).keys();
    return [...above].some((p) => ix.mains.includes(deviceAt(p) ?? ''));
  });
  const all = devicesAt(net([start], (x) => mates.includes(x)));
  // A generator beside them takes a part that is not on the drawing.
  if (ix.mains.some((x) => all.has(x)) || !mates.includes(unit)) return { shared: true };
  const ratings = mates.map((x) => (num(elementOf(ix, x)!.params?.[RATED_KINDS[kindOf(ix, x)].param]) ?? 0) * RATED_KINDS[kindOf(ix, x)].toKVA);
  const share = ratings.every((r) => r > 0) ? ratings[mates.indexOf(unit)] / ratings.reduce((a, b) => a + b, 0) : 1 / mates.length;
  const weight = weightsFrom(ix, [start], all);
  return { sum: sumLoads(ix, all, weight), share, mates, ...factorsOf(ix, all, weight), ...(mates.length > 1 ? { shared: true as const } : {}) };
}

function levelOf(ix: SupplyIndex, at: { id: string; entry: string }, flow: Flow, wires: readonly string[]): SupplyLevel | null {
  const level = levelWith(ix, at, flow, wires);
  if (!level || level.over || !flow.unreduced) return level;
  const { sum: _sum, weight: _weight, factors: _factors, unreduced, ...rest } = flow;
  return levelWith(ix, at, { ...rest, sum: unreduced }, wires)?.over ? { ...level, byFactors: true } : level;
}

function levelWith(ix: SupplyIndex, at: { id: string; entry: string }, flow: Flow, wires: readonly string[]): SupplyLevel | null {
  const { id, entry } = at;
  const re = ix.m.elements.get(id)!;
  const e = re.element;
  const circuit = ix.circuitOf.get(id);
  const { sum, share = 1 } = flow;
  const kva = sum && sum.known > 0 ? sum.kva * share : undefined;
  const base = {
    id,
    name: shownName(e),
    ...sheet(ix, id),
    known: sum?.known ?? 0,
    total: sum?.total ?? 0,
    ...(flow.shared ? { shared: true as const } : {}),
    ...(flow.factors ? { factors: flow.factors } : {}),
  };
  if (LOAD_KINDS.has(e.kind)) {
    if (ix.standIns.has(id)) return null;
    const c = nameplate(e) ?? (kva === undefined ? undefined : currentOf(ix, kva, entry, deviceOfCircuit(ix, circuit)));
    return { ...base, kind: 'load', over: false, ...figures(c) };
  }
  const unit = UNITS[e.kind];
  if (unit) {
    const s = num(e.params?.[unit.param]);
    const ratingKVA = s && s > 0 ? s * unit.toKVA : undefined;
    // Said for the lower side, where its breaker and busbar are.
    const sides = (ix.points.get(id) ?? []).filter((p) => ix.kvAt(p));
    const low = sides.sort((a, b) => ix.kvAt(a)! - ix.kvAt(b)!)[0];
    // Two lower sides carry a current each.
    const c = kva === undefined || !low || e.kind === 'transformer-3w' ? undefined : currentOf(ix, kva, low);
    const kv = low && ix.kvAt(low);
    return {
      ...base,
      kind: e.kind === 'ups' ? 'ups' : 'transformer',
      ...figures(c),
      ...(kva !== undefined ? { kva } : {}),
      ...(ratingKVA ? { ratingKVA } : {}),
      ...(ratingKVA && kv && c ? { rating: ampsOf(ratingKVA, kv * 1000, c.phases) } : {}),
      over: !!ratingKVA && kva !== undefined && kva > ratingKVA,
    };
  }
  const rating = num(e.params?.In);
  const switches = SERIES_PINS[e.kind] || re.libraryDef?.series || e.kind === 'transfer-switch';
  if (!switches) return null;
  const main = circuit?.device?.id === id;
  // A meter or an isolator without a rating has nothing to compare.
  if (!rating && !main && !isOpen(ix.m, id) && re.libraryDef?.category !== 'protection' && !['breaker', 'fuse'].includes(e.kind)) return null;
  // One motor with a nameplate current: that is what flows.
  const only = main && circuit!.loadIds.length === 1 && sum?.total === 1 && share === 1 ? nameplate(elementOf(ix, circuit!.loadIds[0])!) : undefined;
  const c = only ?? (kva === undefined ? undefined : currentOf(ix, kva, entry, e));
  const fuse = FUSES.has(e.kind);
  const spread = only || !c || flow.shared || !flow.loads ? undefined : linesBehind(ix, flow.loads, ix.kvAt(entry), c.phases, flow.weight);
  const lines = spread === 'even' ? undefined : spread;
  const most = lines && Math.max(...lines.amps);
  const amps = most ?? c?.amps;
  const place = only ? currentOf(ix, 1, entry, e) : c;
  const asked = lines
    ? hardestLine(ix, lines, fuse)?.need
    : place?.volts && place.phases && sum
      ? needOf(sum.loads, { standard: ix.d.meta?.symbolStandard, volts: place.volts, phases: place.phases, fuse })
      : undefined;
  // Of parallel units a part each, in the same proportion.
  const whole = lines || only || share === 1 ? amps : amps! / share;
  const need = amps ? needPerAmp(ix, asked, whole!, sum!.known, fuse) : undefined;
  const chosenFor = amps && amps * (need?.design ?? 1);
  const cable = cableOn(ix, [...(circuit?.wireIds ?? []), ...wires], c?.phases ?? 3, chosenFor);
  const above = (x: number | undefined) => !!rating && x !== undefined && x > rating;
  const least = amps && amps * (need?.least ?? 1);
  const over = above(amps) || above(least && least * 0.999);
  return {
    ...base,
    kind: 'device',
    ...(main && circuit!.load ? { feeds: circuit!.load } : {}),
    ...figures(c),
    ...(spread === 'even' ? { spread } : {}),
    ...(lines ? { amps: most, spread: 'lines' as const, line: lines.names[lines.amps.indexOf(most!)], lines: lines.names.map((name, i) => ({ name, amps: lines.amps[i] })) } : {}),
    ...(need ? { need } : {}),
    ...(rating ? { rating } : {}),
    over,
    ...(over && !above(amps) ? { withMargin: chosenFor } : {}),
    ...(cable ? { cable } : {}),
  };
}

/** What the rules of sizing make of the loads behind a device, for each ampere
 *  of their current as it is said here (`amps`). */
function needPerAmp(ix: SupplyIndex, need: LoadNeed | undefined, amps: number, loads: number, fuse: boolean): SupplyLevel['need'] {
  if (!need || !(amps > 0)) return undefined;
  return {
    design: need.design / amps,
    least: leastFor(need, loads, ix.d.meta?.symbolStandard, fuse) / amps,
    ...(need.marginFor ? { marginFor: need.marginFor } : {}),
    ...(need.largest ? { largest: true as const } : {}),
    ...(need.motor ? { motor: { usual: need.motor.usual / amps, limit: need.motor.limit / amps } } : {}),
  };
}

type Current = { amps: number; volts?: number; phases?: 1 | 3; assumed?: boolean };
const figures = (c: Current | undefined) =>
  c
    ? {
        amps: c.amps,
        ...(c.volts ? { volts: c.volts } : {}),
        ...(c.phases ? { phases: c.phases } : {}),
        ...(c.assumed ? { phasesAssumed: true as const } : {}),
      }
    : {};
const nameplate = (e: Element): Current | undefined => {
  const amps = e.kind.endsWith('-motor') ? num(e.params?.In) : undefined;
  return amps && amps > 0 ? { amps } : undefined;
};
const deviceOfCircuit = (ix: SupplyIndex, c: Circuit | undefined) => (c?.device ? elementOf(ix, c.device.id) : undefined);

/** The weakest of these wires that has a cross-section. */
function cableOn(ix: SupplyIndex, ids: readonly string[], phases: 1 | 3, circuitAmps: number | undefined): SupplyLevel['cable'] {
  let best: SupplyLevel['cable'];
  const on = new Set(ids);
  for (const w of ix.d.wires ?? []) {
    if (!on.has(w.id)) continue;
    const text = sizeOf(w);
    if (!text) continue;
    const ampacity = cableAmpacity(text, { phases, type: String(w.params?.cable ?? ''), circuitAmps });
    if (!best || (ampacity ?? Infinity) < (best.ampacity ?? Infinity)) best = { wireId: w.id, text, ...(ampacity ? { ampacity } : {}) };
  }
  return best;
}
const sizeOf = (w: Wire): string => String(w.params?.size ?? '').trim();

/** A load and the device of its circuit are one level: "W6 fan, 51 / 63 A". */
function joinLoad(ix: SupplyIndex, id: string, levels: SupplyLevel[]): void {
  const [load, device] = levels;
  if (load?.id !== id || load.kind !== 'load' || !device) return;
  const c = ix.circuitOf.get(id);
  if (c?.device?.id !== device.id || c.loadIds.length !== 1) return;
  levels.splice(0, 2, { ...device, loadId: id });
}

function sourceLevel(ix: SupplyIndex, id: string, active: boolean): SupplyLevel {
  const e = elementOf(ix, id)!;
  const [p] = ix.points.get(id) ?? [];
  const starts = p ? (ix.edges.get(p) ?? []).filter((x) => x.dev !== id).map((x) => x.to) : [];
  const below = active && p ? devicesAt(flood(ix, starts, { dev: id })) : new Set<string>();
  const alone = active && !ix.mains.some((x) => below.has(x));
  const sum = alone ? sumLoads(ix, below, weightsFrom(ix, starts, below, { dev: id })) : undefined;
  const c = sum && sum.known > 0 && p ? currentOf(ix, sum.kva, p) : undefined;
  const s = num(e.params?.S) ?? (num(e.params?.P) ? num(e.params?.P)! / (num(e.params?.cosphi) || 0.8) : undefined);
  const ratingKVA = e.kind === 'generator' || e.kind === 'genset' ? s : undefined;
  return {
    id,
    kind: 'source',
    name: shownName(e),
    ...sheet(ix, id),
    known: sum?.known ?? 0,
    total: sum?.total ?? 0,
    ...(active && !alone ? { shared: true as const } : {}),
    ...figures(c),
    ...(sum && sum.known > 0 ? { kva: sum.kva } : {}),
    ...(ratingKVA ? { ratingKVA } : {}),
    over: !!ratingKVA && !!sum && sum.kva > ratingKVA,
  };
}

/** Sum over the cables on the way that give a length and a cross-section. */
function dropAlong(
  ix: SupplyIndex,
  wires: readonly { id: string; lower: string; bars: number }[],
  passed: readonly { id: string; entry: string; bars: number }[],
  active: boolean,
  flows: ReadonlyMap<string, Flow>,
): SupplyRoute['drop'] {
  if (!active) return undefined;
  const byId = new Map((ix.d.wires ?? []).map((w) => [w.id, w]));
  let percent = 0;
  let any = false;
  let open = false;
  const measured = new Set<number>();
  // What is entered on several wires of one cable counts once (`cable-runs.ts`).
  const stretches = [...new Set(wires.map((w) => w.bars))].flatMap((bars) => {
    const own = wires.filter((w) => w.bars === bars);
    const drawn = [...new Set(own.map((w) => w.id))].map((id) => byId.get(id)!);
    return cablesAlong(drawn, ix.d.meta?.symbolStandard, joinsOf(ix.d, ix.m)).map((run) => ({ run, bars, lower: own.find((w) => w.id === run.wires[0].id)!.lower }));
  });
  for (const { run, lower, bars } of stretches) {
    const w = run.wires.find((x) => sizeOf(x));
    const length = run.meters;
    open ||= !length;
    if (!w || !length) continue;
    const near = passed.filter((p) => p.bars === bars);
    const device = near.map((p) => elementOf(ix, p.id)).find((e) => phasesOf(e));
    // What the nearest device of the same stretch carries is what it carries.
    // In a chain of sockets that is all of them, as for the size of the cable.
    const loads = near.filter((p) => LOAD_KINDS.has(kindOf(ix, p.id)));
    const flow = (loads.length > 1 ? [...near].reverse() : near).map((p) => flows.get(p.id)).find((f) => f?.sum);
    if (!flow?.sum || !flow.sum.known) continue;
    const load = loads.length === 1 ? elementOf(ix, loads[0].id) : undefined;
    const plate = load && nameplate(load);
    const c = currentOf(ix, flow.sum.kva * (flow.share ?? 1), lower, device);
    if (!c) continue;
    const cosphi = load ? cosphiOf(load, load.kind) : flow.sum.kw / flow.sum.kva;
    const volts = voltageDrop(sizeOf(w), { amps: plate?.amps ?? c.amps, lengthM: length, phases: c.phases, cosphi, type: String(run.wires.find((x) => x.params?.cable)?.params?.cable ?? '') });
    if (volts === undefined) continue;
    percent += (volts / c.volts) * 100;
    any = true;
    measured.add(bars);
  }
  const missing = passed
    .filter((p) => !measured.has(p.bars) && ix.circuitOf.get(p.id)?.device?.id === p.id && !UNITS[kindOf(ix, p.id)])
    .map((p) => p.id);
  return any ? { percent, missing, ...(open ? { open: true as const } : {}) } : undefined;
}

// ── what depends on it ──────────────────────────────────────────────────

/** A supply on the drawing. */
export interface OtherSupply {
  /** The source or UPS; the incoming switch of a line whose source is not drawn. */
  id: string;
  line?: true;
  /** The same source as before: the device the other way goes through. */
  through?: string;
}

export interface SuppliedItem {
  id: string;
  name: string;
  sheetIndex?: number;
  kw?: number;
  /** The protective device of its circuit. */
  deviceId?: string;
  /** A feeder or board with no load on the drawing. */
  noLoad?: true;
}

/** Why a load may stay on. */
export interface MayStay {
  /** What it is still connected to. */
  still: OtherSupply[];
  /** Contactors on that way whose position nobody has set. */
  unset: string[];
  /** Something that changes over by itself. */
  auto?: string;
}

/**
 * What the drawing says about opening `id`. To read the drawing by, and no
 * more: it names no switch to operate and never says that something stays on
 * or is dead. Whatever is not certain is in `mayStay`.
 */
export interface SuppliedBy {
  mayStay: (SuppliedItem & MayStay)[];
  /** Goes off, and the drawing shows no other supply. */
  off: SuppliedItem[];
  /** Goes off; there is another supply behind an open switch. */
  offWithOther: (SuppliedItem & { others: OtherSupply[] })[];
  /** Of `off` and `offWithOther` together. */
  kw: number;
  known: number;
  total: number;
  /** What goes off with them, and what may stay on, to be lit. */
  ids: string[];
  maybeIds: string[];
  links: { from: string; to: string }[];
  /** `open`: it stands open itself. `dead`: the drawing shows no supply. */
  now: 'live' | 'open' | 'dead';
  /** What may keep either side of it live. */
  incoming: OtherSupply[];
  outgoing: OtherSupply[];
  /** Supply may come back by itself. */
  auto: boolean;
  /** Switches of this part of the drawing without a position: taken as closed. */
  unset: number;
  /** Boards whose supply the drawing does not tell. */
  unlinked: number;
  /** Boards on further sheets drawn with a supply of their own that may as well
   *  hang on a feeder of another sheet, without the one `id` is in. */
  ownSupply: number;
  /** Lines on the side that is cut off whose end is not drawn: a supply may
   *  come in there. By the device of the circuit. */
  openEnds: string[];
  /** Loads it has a part in that have a supply of their own besides, and are in
   *  no list. */
  elsewhere: number;
  /** This part of the drawing has no source on it. */
  noSource: boolean;
}

/** Supplies named one by one; past that there is one of them. */
const MAX_NAMED = 8;

const AUTO = /(?<![\p{L}\p{N}])(ATSE?|STS|AMF|BZT|ABT|АВР)(?![\p{L}])|自投|自切|自动|自動|\bauto/iu;
/** Changes over with nobody there, by its kind or by what it is called. */
const isAuto = (ix: SupplyIndex, id: string) => isTransfer(ix.m, id) || AUTO.test(`${elementOf(ix, id)?.name ?? ''} ${elementOf(ix, id)?.note ?? ''}`);

/** The points from `entry` back to the root. */
function wayTo(tree: ReadonlyMap<string, Step>, entry: string): string[] {
  const out: string[] = [];
  for (let p: string | undefined = entry; p !== undefined; p = tree.get(p)!.prev) out.push(p);
  return out;
}

/** What is joined to an earthing switch that is drawn closed: a line that is
 *  earthed is no supply. */
function earthed(ix: SupplyIndex): Set<string> {
  const closed = [...ix.m.elements].filter(([, { element: e }]) => e.kind === 'earthing-switch' && e.state?.open === false).map(([id]) => id);
  return closed.length ? flood(ix, closed.flatMap((id) => ix.points.get(id) ?? [])) : new Set();
}

export function suppliedBy(d: DiagramFile, m: InternalModel, id: string): SuppliedBy {
  const ix = supplyIndex(d, m);
  const { mains: lines, local, on: onLines } = incomingLines(ix);
  // An element and a wire may have one id; elements come first.
  const cut: Cut = ix.points.has(id) ? { dev: id } : ix.edges.has(id) ? { point: id } : { wire: id };
  const isCut = (p: string) => p === cut.point || (!!cut.dev && deviceAt(p) === cut.dev);
  const out: SuppliedBy = {
    mayStay: [], off: [], offWithOther: [], kw: 0, known: 0, total: 0, ids: [], maybeIds: [], links: [],
    now: 'dead', incoming: [], outgoing: [], auto: false, ...countUnset(ix, id), unlinked: unlinkedBoards(ix, id), ownSupply: ownSupplies(ix, partOf(ix, id)).length, openEnds: [], elsewhere: 0,
    noSource: ![...devicesAt(partOf(ix, id))].some((x) => isOrigin(m, x)),
  };
  const ownerOf = (p: string) => deviceAt(p) ?? p;
  const allLines = [...lines, ...local];
  const lineSwitch = new Map(allLines.map((p) => [ownerOf(p), p]));
  /** Where power can come from by itself. A UPS gives it at its output. */
  const embedded = [...m.elements.keys()].filter((x) => isOrigin(m, x) && !ix.mains.includes(x)).concat(local);
  const upsAll = [...m.elements.keys()].filter((x) => kindOf(ix, x) === 'ups').flatMap((x) => (ix.points.get(x) ?? []).filter((p) => p.endsWith('.t_out')));
  const upsOut = upsAll.filter((p) => deviceAt(p) !== id);

  // ── its two sides ──
  const region = rootsOf(ix, id);
  // Its own first: of two that are as near, that is the one it hangs on.
  let roots = [...new Set([...region.filter((r) => r.source || r.handOver).map((r) => r.id), ...ix.mains, ...lines])];
  const reached = explore(ix, cut.wire ? (ix.wires.get(id)?.ends ?? []) : [id], {}, { up: true });
  if (!roots.some((r) => (ix.points.get(r) ?? [r]).some((p) => reached.has(p)))) roots = [...region.map((r) => r.id), ...roots];
  const usual = roots;
  let before = treeFrom(ix, roots, {}, { closed: true });
  let entry = entryOf(ix, before, id);
  if (entry === undefined) {
    // A UPS or a battery may keep it going by itself.
    const own = [...upsAll, ...embedded];
    const tree = treeFrom(ix, own, {}, { closed: true });
    const at = entryOf(ix, tree, id);
    if (at !== undefined) [before, entry, roots] = [tree, at, own];
  }
  const supply = (x: string): OtherSupply => (lineSwitch.has(x) && m.elements.has(x) ? { id: x, line: true } : { id: x });
  /** Supplies that reach these points without what is cut. */
  const feeding = (from: string[], far: boolean): OtherSupply[] => {
    const seen = new Set<string>();
    for (const p of explore(ix, from, cut, { closed: true, up: true }).keys()) {
      const x = ownerOf(p);
      if (x === id) continue;
      // A UPS gives power at its output; at its input nobody can be sure.
      const ups = kindOf(ix, x) === 'ups' && (far || p.endsWith('.t_out'));
      if (ups || isOrigin(m, x) || allLines.includes(p)) seen.add(x);
    }
    return [...seen].map(supply);
  };
  const near = cut.dev ? (ix.points.get(id) ?? []).filter((p) => !allLines.includes(p)) : cut.wire ? [...(ix.wires.get(id)?.ends ?? [])] : (ix.edges.get(id) ?? []).map((e) => e.to);
  const came = cut.point ? before.get(id)?.prev : entry;
  const isIn = (p: string) => (isTransfer(m, id) ? !p.endsWith('.t_load') : !lineSwitch.has(id) && p === came);
  if (lineSwitch.has(id)) out.incoming = [supply(id)];
  else if (!isOrigin(m, id)) out.incoming = feeding(near.filter(isIn), false);
  if (!LOAD_KINDS.has(kindOf(ix, id)) || ix.standIns.has(id)) out.outgoing = feeding(near.filter((p) => !isIn(p)), true);
  /** By the circuit, where no load is on it. */
  const openAmong = (points: Iterable<string>): string[] => [
    ...new Set(
      [...points].flatMap((p) => {
        const x = ownerOf(p);
        if (onLines.has(x) || ix.standIns.has(x) || !endsOpen(ix, p)) return [];
        const c = ix.circuitOf.get(x);
        if (isTransfer(m, x) || kindOf(ix, x) === 'transformer-3w') return [x];
        return [c && !c.loadIds.length && c.device ? c.device.id : x];
      }),
    ),
  ];
  // Sides without a supply that is drawn.
  const blank = () => openAmong(near.filter((b) => !feeding([b], true).length).flatMap((b) => [...explore(ix, [b], cut, { closed: true }).keys()]));
  if (cut.dev && standsOpen(m, id)) return { ...out, now: 'open', openEnds: blank() };
  if (entry === undefined) return { ...out, openEnds: blank() };
  out.now = 'live';

  // ── what hangs on it ──
  const isEnd = (q: string) => isCut(q) || (!!cut.wire && before.get(q)!.edge?.wire === cut.wire);
  const hangs = (x: string): string | undefined => {
    const p = entryOf(ix, before, x);
    return p !== undefined && wayTo(before, p).some(isEnd) ? p : undefined;
  };
  const still = explore(ix, [...roots.filter((r) => ownerOf(r) !== id), ...embedded, ...upsOut], cut, { closed: true });
  const isRow = (x: string) => x !== id && !ix.standIns.has(x) && (isConsumer(m, x) || (isOpenArrow(ix, x) && !onLines.has(x)));
  interface Row {
    id: string;
    entry: string;
    noLoad: boolean;
    /** The points between `id` and it, where it hangs on another supply. */
    over?: string[];
  }
  const rows: Row[] = [...devicesAt(before.keys())].flatMap((x) => {
    const p = isRow(x) ? hangs(x) : undefined;
    return p === undefined ? [] : [{ id: x, entry: p, noLoad: false }];
  });
  const past = new Set<string>();
  for (const [p, step] of before) if (isEnd(p) || (step.prev !== undefined && past.has(step.prev))) past.add(p);
  const taken = new Set(rows.flatMap((x) => wayTo(before, x.entry)));
  for (const x of withoutLoad(ix, id)) {
    const p = x === id ? entry : hangs(x);
    if (p === undefined || (x !== id && taken.has(p))) continue;
    rows.push({ id: x, entry: p, noLoad: true });
    for (const q of wayTo(before, p)) taken.add(q);
  }

  // Held by two supplies and nearer to the other one: `id` has a part in it.
  const listed = new Set(rows.map((x) => x.id));
  const isMain = (x: string) => (isOrigin(m, x) && (MAIN_ORIGIN_KINDS.has(kindOf(ix, x)) || !ORIGIN_KINDS.has(kindOf(ix, x)))) || lines.some((p) => ownerOf(p) === x);
  const ownSection = secured(ix, cut, ix.mains.filter((x) => x !== id && isMain(x)));
  for (const [p, part] of partIn(ix, id, cut, near, new Set([...ix.mains, ...embedded, ...upsAll, ...allLines].flatMap((x) => ix.points.get(x) ?? [x])), isMain)) {
    const x = deviceAt(p);
    const at = x && !listed.has(x) && isRow(x) ? entryOf(ix, before, x) : undefined;
    if (at === undefined) continue;
    listed.add(x!);
    const way = part.way();
    // Only what stays supplied by a source of its own section, and gets
    // nothing through here but over a tie, or from solar or a battery. Past a
    // UPS or a changeover there is no telling.
    const unsure = [id, ...devicesAt(way)].some((q) => kindOf(ix, q) === 'ups' || isTransfer(m, q));
    if (!part.direct && !unsure && (ix.points.get(x!) ?? []).some((q) => ownSection.has(q))) out.elsewhere++;
    else rows.push({ id: x!, entry: at, noLoad: false, over: way });
  }

  const bare = earthed(ix);
  for (const p of before.keys()) bare.delete(p);
  const not = new Set([...bare, ...[...m.elements.keys()].filter((x) => elementOf(ix, x)?.state?.blown === true)]);
  const named = [...new Set([...usual, ...upsOut, ...embedded])].filter((r) => ownerOf(r) !== id).slice(0, MAX_NAMED);
  const trees = new Map<string, Map<string, Step>>();
  const treeOf = (r: string, closed: boolean) => {
    const key = `${closed} ${r}`;
    let tree = trees.get(key);
    if (!tree) trees.set(key, (tree = explore(ix, [r], closed ? cut : { ...cut, not }, { closed })));
    return tree;
  };
  const passes = (way: readonly string[], tree: ReadonlyMap<string, Step>) => way.flatMap((p) => tree.get(p)!.edge?.dev ?? []);
  const maybe = new Set<string>();
  const gone = new Set<string>();
  for (const x of rows) {
    const re = elementOf(ix, x.id);
    const r = re && !x.noLoad ? ratingOfLoad(re) : null;
    const deviceId = ix.circuitOf.get(x.id)?.device?.id;
    const item: SuppliedItem = {
      id: x.id,
      name: nameOf(ix, x.id),
      ...sheet(ix, x.id),
      ...(r ? { kw: r.kw } : {}),
      ...(deviceId ? { deviceId } : {}),
      ...(x.noLoad ? { noLoad: true as const } : {}),
    };
    const was = wayTo(before, x.entry);
    const root = deviceAt(was.at(-1)!) ?? was.at(-1)!;
    const wasThrough = new Set(passes(was, before));
    /** The supplies among `named` that come to it, by the way each takes. */
    const by = (closed: boolean) => {
      const found = new Map<string, { supply: OtherSupply; way: string[]; tree: Map<string, Step> }>();
      // A battery or solar behind an open switch is no supply to speak of.
      for (const n of closed ? named : named.filter((q) => usual.includes(q))) {
        const tree = treeOf(n, closed);
        const at = tree.has(x.entry) ? x.entry : entryOf(ix, tree, x.id);
        if (at === undefined || x.id === id || (!closed && tree.get(at)!.cost >= BACK)) continue;
        const source = deviceAt(n) ?? n;
        const way = wayTo(tree, at);
        const added = way.flatMap((p) => tree.get(p)!.edge ?? []).filter((e) => e.dev && !wasThrough.has(e.dev));
        const through = source === root ? (added.find((e) => e.open) ?? added[0])?.dev : undefined;
        if (!found.has(source)) found.set(source, { supply: { ...supply(source), ...(through ? { through } : {}) }, way, tree });
      }
      const all = [...found.values()];
      // The same source by a detour says little where there is another one.
      return !closed && all.some((w) => !w.supply.through) ? all.filter((w) => !w.supply.through) : all;
    };
    const own = x.over ?? was.slice(0, was.findIndex(isEnd) + 1);
    const switchedBy = (x.over ? [] : passes(own, before)).find((q) => q !== id && isTransfer(m, q));
    if (x.id !== id && still.has(x.entry)) {
      const ways = by(true);
      const at = wayTo(still, x.entry);
      const last = deviceAt(at.at(-1)!) ?? at.at(-1)!;
      const unset = [...new Set((ways.length ? ways.flatMap((w) => passes(w.way, w.tree)) : passes(at, still)).filter((q) => !wasThrough.has(q) && kindOf(ix, q).startsWith('contactor') && positionUnset(m, q)))];
      out.mayStay.push({ ...item, still: ways.length ? ways.map((w) => w.supply) : [supply(last)], unset, ...(switchedBy ? { auto: switchedBy } : {}) });
      if (switchedBy) out.auto = true;
      for (const p of own) maybe.add(p);
      continue;
    }
    const others = x.id === id ? [] : by(false);
    const auto = switchedBy ?? others.flatMap((w) => passes(w.way, w.tree).filter((q) => !wasThrough.has(q) && isAuto(ix, q)))[0];
    if (auto) {
      out.auto = true;
      out.mayStay.push({ ...item, still: [], unset: [], auto });
      // Dashed up to where it changes over.
      const upTo = was.findIndex((p) => deviceAt(p) === auto);
      for (const p of upTo < 0 ? own : was.slice(0, upTo + 1)) maybe.add(p);
      continue;
    }
    if (others.length) out.offWithOther.push({ ...item, others: others.map((w) => w.supply) });
    else out.off.push(item);
    for (const p of own) gone.add(p);
  }
  const endsDrawn = (x: string) => m.buses.has(x) || !!ix.circuitOf.get(x)?.ids.some((q) => SHUNT_KINDS.has(kindOf(ix, q)));
  out.openEnds = [...new Set([...rows.filter((x) => x.noLoad && !endsDrawn(x.id)).map((x) => x.id), ...openAmong(past)])];
  const sum = sumLoads(ix, [...out.off, ...out.offWithOther].map((x) => x.id));
  const noLoads = [...out.off, ...out.offWithOther].filter((x) => x.noLoad).length;

  // ── to be lit ──
  const ids = new Set<string>([id]);
  const lost = new Set([...before.keys()].filter((p) => !still.has(p) && !maybe.has(p)));
  for (const p of gone) lost.add(p);
  const light = (points: ReadonlySet<string>, into: Set<string>) => {
    for (const p of points) {
      into.add(deviceAt(p) ?? p);
      for (const e of ix.edges.get(p) ?? []) {
        if (e.wire && (points.has(e.to) || (e.to === entry && points === lost))) into.add(e.wire);
        // Once, in the direction of the supply.
        if (!e.link || !points.has(e.to) || before.get(e.to)?.prev !== p) continue;
        const c = ix.circuitOf.get(e.link.from);
        const panel = c?.loadIds.find((q) => ix.standIns.has(q));
        if (panel) for (const q of [...c!.ids, ...c!.wireIds]) into.add(q);
        out.links.push({ from: panel ?? e.link.from, to: e.link.to });
      }
    }
  };
  light(lost, ids);
  const maybeIds = new Set<string>();
  light(new Set([...maybe].filter((p) => !gone.has(p))), maybeIds);
  // With one side off and the other not certain it is not certain.
  maybeIds.delete(id);
  for (const x of maybeIds) ids.delete(x);
  return { ...out, kw: sum.kw, known: sum.known, total: sum.total + noLoads, ids: [...ids], maybeIds: [...maybeIds] };
}

/** Points that stay with one of these supplies whatever ties there are: by no
 *  coupler, no contactor without a position, and not back through anything. */
function secured(ix: SupplyIndex, cut: Cut, mains: readonly string[]): Set<string> {
  const not = new Set([...couplersOf(ix), ...[...ix.m.elements.keys()].filter((x) => kindOf(ix, x).startsWith('contactor') && positionUnset(ix.m, x))]);
  return new Set([...explore(ix, mains, { ...cut, not }, { closed: true })].filter(([, s]) => s.cost < BACK).map(([p]) => p));
}

interface Part {
  /** From `id` on to there. */
  way: () => string[];
  /** A main supply comes by here without a tie between the sections. */
  direct: boolean;
}

/** Points that a supply on one side of `id` reaches through it. Never back
 *  over the way it comes by: what hangs on that has no use for `id`. */
function partIn(ix: SupplyIndex, id: string, cut: Cut, near: readonly string[], supplies: ReadonlySet<string>, isMain: (id: string) => boolean): Map<string, Part> {
  const out = new Map<string, Part>();
  const couplers = couplersOf(ix);
  const passed = (a: string, b: string) => {
    if (a === b) return false;
    if (cut.wire) return true;
    if (cut.dev) return (ix.edges.get(a) ?? []).some((e) => e.to === b && e.dev === id && !e.open && !e.never);
    return (ix.edges.get(a) ?? []).some((e) => e.to === id && !e.open && !e.never);
  };
  const from = (b: string, not: readonly string[], direct: boolean) => {
    if (not.includes(b)) return;
    const tree = explore(ix, [b], { ...cut, not: new Set(not) }, { closed: true });
    for (const p of tree.keys()) if (!out.has(p)) out.set(p, { way: () => wayTo(tree, p), direct: false });
    if (direct && !couplers.has(id)) for (const p of explore(ix, [b], { ...cut, not: new Set([...not, ...couplers]) }, { closed: true }).keys()) if (out.has(p)) out.get(p)!.direct = true;
  };
  // It gives power itself: a source, the switch on a line, a UPS.
  if (supplies.has(id) || [...supplies].some((p) => deviceAt(p) === id)) for (const b of near) if (!INPUT_PIN.test(b)) from(b, [], isMain(id));
  for (const a of near) {
    const to = near.filter((b) => passed(a, b));
    if (!to.length) continue;
    const tree = explore(ix, [a], cut, { closed: true, up: true });
    const found = [...tree.keys()].filter((p) => supplies.has(p));
    const apart = explore(ix, [a], { ...cut, not: couplers }, { closed: true, up: true });
    // Of very many the rest is not looked at: then nothing is left out.
    for (const s of found.slice(0, MAX_NAMED)) for (const b of to) from(b, wayTo(tree, s), found.length > MAX_NAMED || (isMain(deviceAt(s) ?? s) && apart.has(s)));
  }
  return out;
}
const INPUT_PIN = /\.t_in$/;

/** Feeders that end without a load, and busbars: by what they are, for the
 *  caller to see whether something hangs on them. */
function withoutLoad(ix: SupplyIndex, id: string): string[] {
  const { m } = ix;
  const lines = incomingLines(ix).on;
  const feeders = ix.circuits.flatMap((c) => {
    const kinds = c.ids.map((x) => kindOf(ix, x));
    const own = c.device?.id ?? c.ids.find((x) => SERIES_PINS[kindOf(ix, x)] ?? m.elements.get(x)?.libraryDef?.series);
    if (!own || c.loadIds.length || c.ids.some((x) => lines.has(x)) || c.ids.some((x) => isOrigin(m, x)) || kinds.some((k) => k === 'pt' || k === 'arrester' || k === 'continuation-out')) return [];
    const onwards = c.ids.some((x) => (ix.points.get(x) ?? []).some((p) => (ix.edges.get(p) ?? []).some((e) => e.link)));
    return onwards || feedsBar(ix, c) || standsOpen(m, own) ? [] : [c.ids.includes(id) ? id : own];
  });
  return [...new Set([...feeders, ...[...m.buses.keys()].filter((b) => b !== id && !lines.has(b) && isFeedingBus(m, b))])];
}

/** The part of the drawing something is in, past open switches. */
const partOf = (ix: SupplyIndex, id: string): Set<string> => flood(ix, ix.points.get(id) ?? ix.wires.get(id)?.ends ?? [id], {}, true);

function countUnset(ix: SupplyIndex, id: string): Pick<SuppliedBy, 'unset'> {
  const around = devicesAt(partOf(ix, id));
  return { unset: [...around].filter((x) => positionUnset(ix.m, x) && (ix.points.get(x)?.length ?? 0) > 1).length };
}

/** Boards in parts of the drawing without any supply symbol, or with one that
 *  only says where it comes from, apart from the one `id` is in. */
function unlinkedBoards(ix: SupplyIndex, id: string): number {
  const met = partOf(ix, id);
  let n = 0;
  const symbols = new Map([...handOvers(ix)].map(([x, h]) => [ix.points.get(x)?.[0] ?? x, h]));
  // Joined by a tie to the board it says it comes from: that way is not drawn.
  for (const [p, h] of symbols) if (met.has(p) && [...h.buses, ...h.circuits.flatMap((x) => ix.points.get(x) ?? [])].some((x) => met.has(x))) n++;
  for (const bar of ix.m.buses.keys()) {
    if (met.has(bar) || !ix.edges.has(bar) || !isFeedingBus(ix.m, bar)) continue;
    const part = flood(ix, [bar], {}, true);
    for (const p of part) met.add(p);
    if ([...symbols.keys()].some((p) => part.has(p)) || !ix.mains.some((x) => (ix.points.get(x) ?? []).some((p) => part.has(p)))) n++;
  }
  for (const p of symbols.keys()) {
    if (met.has(p) || !p.includes('.')) continue;
    for (const x of flood(ix, [p], {}, true)) met.add(x);
    n++;
  }
  return n;
}

const kept = new WeakMap<SupplyIndex, { id: string; part: Set<string> }[]>();

/** Sources at the top of a further sheet that could be the end of a feeder of
 *  another one: nothing in their name says which supply they are, and there is
 *  a feeder without loads, or one that fits. Real ones look the same, so this
 *  is only to be said. */
function ownSupplies(ix: SupplyIndex, but?: ReadonlySet<string>): { id: string; part: Set<string> }[] {
  let all = kept.get(ix);
  if (!all) {
    all = [];
    kept.set(ix, all);
    const spare = new Set<string>();
    for (const x of (ix.d.sheets?.length ?? 0) > 1 ? withoutLoad(ix, '') : []) if (!ix.m.buses.has(x)) spare.add(x);
    for (const [id, { element: e }] of (ix.d.sheets?.length ?? 0) > 1 ? ix.m.elements : []) {
      const [pin] = ix.points.get(id) ?? [];
      if (!pin || !isGridSymbol(e.kind) || !isOrigin(ix.m, id) || !(sheetOf(ix, id)! > 0) || !isAnySupply(e.name) || handOvers(ix).has(id)) continue;
      if ((ix.kvAt(pin) ?? 0) > 1) continue;
      const part = partOfSource(ix, id);
      if (all.some((x) => x.part.has(pin)) || ![...part].some((p) => ix.m.buses.has(p))) continue;
      const fits = upstreamCandidates(ix.d, ix.m, id).some((c) => {
        const own = ix.circuitOf.get(c.upstreamId);
        if (!own || part.has(own.busId) || (ix.kvAt(own.busId) ?? 0) > 1) return false;
        return own.ids.some((x) => spare.has(x)) || own.loadIds.some((x) => kindOf(ix, x) === 'panelboard') || (own.loadIds.length > 0 && c.because.includes('name'));
      });
      if (fits) all.push({ id, part });
    }
  }
  return but ? all.filter((x) => ![...but].some((p) => x.part.has(p))) : all;
}

/** An arrow to a page that is not in the document. */
const isOpenArrow = (ix: SupplyIndex, id: string) =>
  kindOf(ix, id) === 'continuation-out' && !(ix.points.get(id) ?? []).some((p) => (ix.edges.get(p) ?? []).some((e) => e.link));

// ── which circuit feeds a board ─────────────────────────────────────────

export interface UpstreamCandidate {
  /** For `withFedFrom`: the protective device of the circuit. */
  upstreamId: string;
  name: string;
  feeds?: string;
  sheetIndex?: number;
  rating?: number;
  /** What speaks for it. */
  because: ('name' | 'rating')[];
  score: number;
  /** It is the one that the name of the source symbol says. */
  named?: true;
}

/** Loads a circuit may have that are not a board. */
const OWN_LOADS = new Set([...LOAD_KINDS].filter((k) => k !== 'load' && k !== 'panelboard'));

const wordsOf = (...texts: (string | undefined)[]) =>
  new Set(texts.flatMap((t) => normalizeSearch(t ?? '').match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? []));
/** Say nothing about which board it is. */
const COMMON = new Set(
  'board panel distribution db sheet main sub feeder incomer switch q0 qf0 qf qs 配 电 箱 柜 盘 总 图 分 路 回 进 线 开 关 屏 floor level 层 楼 階'.split(' '),
);

/**
 * Circuits that could feed the board behind `incomerId`, the likeliest first:
 * by what the two are called and by their ratings. A guess to choose from; it
 * is never entered on its own.
 */
export function upstreamCandidates(d: DiagramFile, m: InternalModel, incomerId: string): UpstreamCandidate[] {
  const ix = supplyIndex(d, m);
  const self = elementOf(ix, incomerId);
  if (!self) return [];
  const home = sheetOf(ix, incomerId);
  const reach = behindIncomer(ix, incomerId);
  const bars = [...reach].filter((p) => ix.m.buses.has(p));
  const mine = wordsOf(
    shownName(self),
    ...bars.slice(0, 1).map((b) => ix.m.buses.get(b)!.bus.name),
    home === undefined ? undefined : d.sheets![home].title,
    String(self.params?.target ?? ''),
  );
  const first = devicesAt(flood(ix, (ix.points.get(incomerId) ?? []).filter((p) => !p.endsWith('~in')), { point: bars[0] }, true));
  const rating = num(self.params?.In) ?? [...first].map((x) => num(elementOf(ix, x)?.params?.In)).find((v) => v);
  const says: HandOver | undefined = handOvers(ix).get(incomerId);
  const out: UpstreamCandidate[] = [];
  for (const c of ix.circuits) {
    const upstreamId = c.device?.id ?? c.ids.find((x) => ix.m.elements.has(x));
    if (!upstreamId || c.ids.includes(incomerId)) continue;
    // What the drawing names is offered whatever else is on it.
    const named = !!says?.circuits.includes(upstreamId);
    if (!named && (home !== undefined ? c.sheetIndex === home : reach.has(c.busId))) continue;
    const taken = c.ids.some((x) => (ix.points.get(x) ?? []).some((p) => (ix.edges.get(p) ?? []).some((e) => e.link && e.link.to !== incomerId && e.link.from !== incomerId)));
    // Goes on to a bar, another board, or a load of its own.
    if (!named && (taken || feedsBar(ix, c) || c.loadIds.some((x) => OWN_LOADS.has(kindOf(ix, x))))) continue;
    if (makesLoop(ix, incomerId, upstreamId)) continue;
    const device = elementOf(ix, upstreamId)!;
    const theirs = wordsOf(c.load, shownName(device), ...c.loadIds.map((x) => elementOf(ix, x)?.note));
    const common = [...theirs].filter((w) => mine.has(w) && !COMMON.has(w));
    const because: UpstreamCandidate['because'] = [];
    let score = 0;
    const on = !!says && (says.buses.includes(c.busId) || says.sheets.includes(c.sheetIndex ?? -1));
    if (named || common.length) {
      because.push('name');
      score += (named ? 10 : 2) + common.join('').length / 10;
    }
    if (on) score += 1.5;
    const own = num(device.params?.In);
    if (own && rating && own === rating) {
      because.push('rating');
      score += 1;
    } else if (own && rating) score -= Math.min(1, Math.abs(Math.log2(own / rating)) / 3);
    if (c.loadIds.some((x) => kindOf(ix, x) === 'panelboard')) score += 0.3;
    out.push({
      upstreamId,
      name: shownName(device),
      ...(c.load ? { feeds: c.load } : {}),
      ...(c.sheetIndex !== undefined ? { sheetIndex: c.sheetIndex } : {}),
      ...(own ? { rating: own } : {}),
      because,
      score,
      ...(named && says?.circuits.length === 1 ? { named: true as const } : {}),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

const feedsBar = (ix: SupplyIndex, c: Circuit) =>
  (ix.d.wires ?? []).some((w) => w.ends.some((e) => e !== c.busId && ix.m.buses.has(e) && isFeedingBus(ix.m, e)) && w.ends.some((e) => c.ids.includes(deviceAt(e) ?? e)));

/** Everything connected to the incoming device but by its own `fedFrom`. */
function behindIncomer(ix: SupplyIndex, id: string): Set<string> {
  return flood(ix, (ix.points.get(id) ?? []).filter((p) => !p.endsWith('~in')).flatMap((p) => (ix.edges.get(p) ?? []).filter((e) => e.dev !== id).map((e) => e.to)), { dev: id }, true);
}

/** Whether `upstreamId` gets its own supply through `incomerId`. */
function makesLoop(ix: SupplyIndex, incomerId: string, upstreamId: string): boolean {
  if (incomerId === upstreamId) return true;
  const below = devicesAt(behindIncomer(ix, incomerId));
  if (!below.has(upstreamId)) return false;
  // Below it, and fed some other way as well: two boards with a tie.
  const others = ix.mains.filter((x) => x !== incomerId);
  if (others.length) return !devicesAt(flood(ix, others.flatMap((x) => ix.points.get(x) ?? []), { dev: incomerId }, true)).has(upstreamId);
  return true;
}

/** `d` with the board behind `id` fed by the circuit of `upstreamId`; without
 *  one the link is taken off. Null when that would make a loop, or when
 *  either is not there. */
export function withFedFrom(d: DiagramFile, m: InternalModel, id: string, upstreamId: string | undefined): DiagramFile | null {
  const self = d.elements.find((e) => e.id === id);
  if (!self) return null;
  if (upstreamId !== undefined) {
    if (!d.elements.some((e) => e.id === upstreamId) || makesLoop(supplyIndex(d, m), id, upstreamId)) return null;
  }
  if (self.fedFrom === upstreamId) return d;
  return {
    ...d,
    elements: d.elements.map((e) => {
      if (e.id !== id) return e;
      const { fedFrom: _old, ...rest } = e;
      return upstreamId === undefined ? rest : { ...rest, fedFrom: upstreamId };
    }),
  };
}

// ── the main switch, and what would help ────────────────────────────────

export interface RatingAdvice {
  /** The next standard rating that carries the current; absent when there is
   *  none, or when the frame of the device ends below it. */
  next?: number;
  /** Whether the cable of its circuit carries that rating, by the reference
   *  tables. `unknown`: the drawing gives no cross-section, or not copper. */
  cable: 'ok' | 'small' | 'unknown';
  /** What it has to carry behind that rating. */
  cableAmps: number;
  /** Why it is not simply the next rating above the current. */
  because?: LoadNeed['marginFor'];
  /** It is chosen for the largest load alone, at its full power. */
  largest?: true;
}

/** What a device that carries too much would have to become; null when it does
 *  not, or when that is not known. */
export function adviceFor(d: DiagramFile, level: SupplyLevel): RatingAdvice | null {
  if (!level.over || level.kind !== 'device' || level.amps === undefined || (level.volts ?? 0) > 1000) return null;
  const e = d.elements.find((x) => x.id === level.id);
  const frame = num(e?.params?.frame);
  const standard = d.meta?.symbolStandard;
  const fuse = !!e && FUSES.has(e.kind);
  // By the rules a circuit is sized by.
  const { design, motor } = level.need ?? { design: standard === 'ansi' ? 1.25 : 1 };
  const need: Pick<LoadNeed, 'design' | 'motor'> = {
    design: level.amps * design,
    ...(motor ? { motor: { usual: level.amps * motor.usual, limit: level.amps * motor.limit } } : {}),
  };
  const next = ratingFor(need, standard, fuse);
  const fits = next !== undefined && !(frame && next > frame);
  const carries = level.cable?.ampacity;
  const cableAmps = cableNeed(need, next ?? 0, standard, fuse);
  const because = fits && next !== nextRating(level.amps, standard) ? level.need?.marginFor : undefined;
  return {
    ...(fits ? { next } : {}),
    ...(because ? { because } : {}),
    ...(level.need?.largest ? { largest: true as const } : {}),
    cable: carries === undefined ? 'unknown' : carries >= cableAmps * 0.999 ? 'ok' : 'small',
    cableAmps,
  };
}

export interface MainSwitchProblem extends RatingAdvice {
  busId: string;
  switchId: string;
  amps: number;
  rating: number;
  /** The full level, for `fixesFor`. */
  level: SupplyLevel;
}

/** The devices a busbar is fed through, on this side of a transformer. */
function devicesAbove(d: DiagramFile, m: InternalModel, busId: string): SupplyLevel[] {
  const [route] = supplyPath(d, m, busId).routes;
  if (!route?.active) return [];
  const end = route.levels.findIndex((l) => l.kind === 'transformer' || l.kind === 'ups' || l.kind === 'source');
  return (end < 0 ? route.levels : route.levels.slice(0, end)).filter((l) => l.kind === 'device');
}

/** The switch a busbar is fed through: the first with a rating, or the first. */
export function mainSwitchOf(d: DiagramFile, m: InternalModel, busId: string): string | undefined {
  const above = m.buses.has(busId) ? devicesAbove(d, m, busId) : [];
  return (above.find((l) => l.rating) ?? above[0])?.id;
}

/**
 * The first device on the way up from a busbar that carries too much, the main
 * switch or one before it. After the main switch was changed it is the next.
 */
export function overloadAbove(d: DiagramFile, m: InternalModel, busId: string): MainSwitchProblem | null {
  if (!m.buses.has(busId)) return null;
  for (const level of devicesAbove(d, m, busId)) {
    const advice = adviceFor(d, level);
    if (advice) return { ...advice, busId, switchId: level.id, amps: level.amps!, rating: level.rating!, level };
  }
  return null;
}

/**
 * The load on a busbar against the device it is fed through: the first with a
 * rated current above it and on this side of a transformer. Null when it is
 * enough, and when the drawing does not say enough to tell.
 */
export function mainSwitchCheck(d: DiagramFile, m: InternalModel, busId: string): MainSwitchProblem | null {
  if (!m.buses.has(busId)) return null;
  const level = devicesAbove(d, m, busId).find((l) => l.rating);
  const advice = level && adviceFor(d, level);
  return advice ? { ...advice, busId, switchId: level.id, amps: level.amps!, rating: level.rating!, level } : null;
}

type T = (key: LocaleKey, params?: Record<string, string | number>) => string;
const over = (n: number, limit?: number) => String(ampsRounded(n, limit));

/**
 * What can be done about a level that carries too much: one answer for the
 * drawing, the table, the card and the export. A fix is there when a standard
 * rating fits and the cable is not known to be too small; where nobody knows,
 * the fix says so. Otherwise `say` tells what stands in the way.
 */
export function fixesFor(d: DiagramFile, level: SupplyLevel, t: T): { fixes: Fix[]; say?: string } {
  if (!level.over) return { fixes: [] };
  const { name } = level;
  if (level.kind === 'transformer' || level.kind === 'ups' || level.kind === 'source') {
    return { fixes: [], say: t('supply.unitOver', { name, load: over(level.kva ?? 0, level.ratingKVA), rating: level.ratingKVA ?? 0 }) };
  }
  const amps = over(level.amps ?? 0, level.withMargin === undefined ? level.rating : undefined);
  const advice = adviceFor(d, level);
  if (!advice?.next) return { fixes: [], say: t('supply.noRating', { name, amps }) };
  const { next, cable } = advice;
  const ampacity = level.cable?.ampacity ?? 0;
  if (cable === 'small' && advice.cableAmps > next + 0.1) {
    return { fixes: [], say: t('supply.cableFuse', { name, amps, next, cable: level.cable!.text, need: over(advice.cableAmps, ampacity), ampacity }) };
  }
  if (cable === 'small') return { fixes: [], say: t('supply.cableSmall', { name, amps, next, cable: level.cable!.text, ampacity }) };
  const e = d.elements.find((x) => x.id === level.id);
  const curve = e?.params?.tripCurve ?? '';
  const said = (v: number) => (curve && v <= LARGEST_MCB ? `${curve}${v}` : `${v} A`);
  return {
    fixes: [
      {
        id: `rating:${level.id}:${next}`,
        label: t('supply.change', { rating: next }),
        change: `${name}: ${said(level.rating!)} → ${said(next)}`,
        result: cable === 'unknown' ? t('main.cableUnknown') : t('supply.changed', { amps, cable: level.cable!.text, ampacity }),
        targets: [level.id],
        apply: (doc) => withRating(doc, level.id, next),
      },
    ],
  };
}

/** Another rated current, as if entered by hand. A breaker too large for a trip
 *  curve loses the letter. */
export function withRating(d: DiagramFile, id: string, amps: number): DiagramFile {
  const next = {
    ...d,
    elements: d.elements.map((e) => {
      if (e.id !== id || e.params?.In === amps) return e;
      const { tripCurve, ...params } = e.params ?? {};
      return { ...e, params: { ...params, ...(tripCurve !== undefined && amps <= LARGEST_MCB ? { tripCurve } : {}), In: amps } };
    }),
  };
  return withManual(next, id, ['In']);
}
