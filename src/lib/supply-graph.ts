/**
 * The drawing as a graph for following the supply: every pin, busbar and joint
 * is a point; wires, devices, off-page connectors and `fedFrom` links join
 * them. What passes the supply on and what a load draws comes from the drawing
 * check (`health/graph.ts`), so the two agree.
 *
 * Unlike the check it knows open switches (a way through one costs 1, so the
 * first way found is one in service if there is any) and boards on other
 * sheets.
 *
 * Built once per document and kept as long as the document is. Every walk
 * marks what it has seen, so a ring ends like anything else.
 */

import type { InternalModel } from '../compiler/internal-model';
import { modelOf } from '../compiler/compile';
import { barNodes, cosphiOf, demandOf, isLinkedSource, loopsOn, num, parseRatio, passesSupply, ratingOfLoad } from '../health/graph';
import { LOAD_KINDS, MAIN_ORIGIN_KINDS, OFF_SUPPLY_CATEGORIES, OFF_SUPPLY_KINDS, ORIGIN_KINDS, SERIES_PINS, VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import type { DiagramFile, Element, Wire } from '../model';
import { sheetIndexAt } from '../model/sheet';
import { endOwner } from '../store/group-move';
import { isConsumer, isCoupler, isFeedingBus } from './circuit-branches';
import { listCircuits, type Circuit } from './circuit-list';
import { continuationKey, isContinuation } from './kind-families';
import { isIncomerName } from './incomer-name';
import { ampsOf } from './load-calc';
import type { SizingLoad } from './sizing';

export interface Edge {
  to: string;
  /** What joins the two: a wire, a device, or a link between sheets. */
  wire?: string;
  dev?: string;
  link?: { from: string; to: string; fed: boolean };
  /** A switch that is open. */
  open?: true;
  /** The supply does not normally go this way (`setDirections`). */
  back?: true;
  /** It does not normally come this way. */
  against?: true;
  /** Nothing goes this way: out of the input of a UPS. */
  never?: true;
  /** Nothing comes this way. */
  neverUp?: true;
}

/** Where one comes from on the way from a source. */
export interface Step {
  /** Open switches passed so far, and `BACK` for each device gone back through. */
  cost: number;
  steps: number;
  prev?: string;
  edge?: Edge;
}

export interface Cut {
  dev?: string;
  wire?: string;
  point?: string;
  /** More devices and points that are no way. */
  not?: ReadonlySet<string>;
}

export interface Root {
  /** Element or busbar. */
  id: string;
  /** False: only where the drawing begins, with no source symbol. */
  source: boolean;
  /** A source symbol that says it comes from elsewhere on the drawing. */
  handOver?: true;
}

export interface Sum {
  kw: number;
  kva: number;
  known: number;
  total: number;
  /** The known ones, each for its own rule in sizing, with their kVA (before
   *  `demand`). */
  loads: (SizingLoad & { kva: number })[];
}

/** The board on the drawing that a load stands for: how many loads are drawn
 *  behind it there, and where it comes in. Null for a load of its own. */
export function boardBehind(ix: SupplyIndex, id: string): { loads: number; incomer?: string } | null {
  if (!ix.standIns.has(id)) return null;
  const own = new Set([id, ...(ix.circuitOf.get(id)?.ids ?? [])]);
  const links = [...own].flatMap((x) => ix.points.get(x) ?? []).flatMap((p) => ix.edges.get(p) ?? []).filter((e) => e.link && !own.has(e.link.to));
  const loads = new Set<string>();
  for (const e of links) {
    for (const x of devicesAt(flood(ix, [e.to], { dev: e.link!.from }))) if (LOAD_KINDS.has(ix.m.elements.get(x)?.element.kind ?? '') && !own.has(x)) loads.add(x);
  }
  return { loads: loads.size, ...(links[0] ? { incomer: links[0].link!.to } : {}) };
}

export interface SupplyIndex {
  d: DiagramFile;
  m: InternalModel;
  edges: Map<string, Edge[]>;
  /** Points of a device: its wired pins, and where links leave and arrive. */
  points: Map<string, string[]>;
  wires: ReadonlyMap<string, Wire>;
  circuits: Circuit[];
  /** The circuit a device, joint or wire is in. */
  circuitOf: Map<string, Circuit>;
  /** Supplies that keep the drawing going: the grid and generators, or
   *  whatever source there is where it has neither. */
  mains: string[];
  /** Panels drawn for a board that is on the drawing itself: its loads are
   *  counted there. */
  standIns: Set<string>;
  trees: Map<string, Map<string, Step>>;
  kvAt: (point: string) => number | undefined;
  regionRoots: Map<string, Root>;
  /** Busbars with a demand factor below 1, by point. */
  demand: ReadonlyMap<string, number>;
  /** A voltage at this point that was entered in V where kV belong. */
  typedVolts: (point: string) => number | undefined;
  /** See `incomingLines`. */
  lines?: IncomingLines;
  /** See `couplersOf`. */
  couplers?: ReadonlySet<string>;
}

const FED_OUT = '~out';
const FED_IN = '~in';

const cache = new WeakMap<DiagramFile, SupplyIndex>();

export function supplyIndex(d: DiagramFile, model?: InternalModel): SupplyIndex {
  const known = cache.get(d);
  if (known) return known;
  const made = build(d, modelOf(d, model));
  cache.set(d, made);
  return made;
}

/** The device a point belongs to; undefined for a busbar or a joint. */
export const deviceAt = (point: string): string | undefined => (point.includes('.') ? endOwner(point) : undefined);

/** Whether a switch is open. The symbol of a contactor always is: that alone
 *  says nothing, and it counts as closed until its position is set. */
export function isOpen(m: InternalModel, id: string): boolean {
  const re = m.elements.get(id);
  const field = re?.libraryDef?.state?.find((s) => s.name === 'open' || s.name === 'blown');
  return !!field && re!.element.state?.[field.name] === true;
}

/** A switch whose position nobody has set on the drawing. */
export function positionUnset(m: InternalModel, id: string): boolean {
  const re = m.elements.get(id);
  const field = re?.libraryDef?.state?.find((s) => s.name === 'open' || s.name === 'position');
  return !!field && re!.element.state?.[field.name] === undefined;
}

export const isTransfer = (m: InternalModel, id: string): boolean => m.elements.get(id)?.element.kind === 'transfer-switch';

/** The way through a transfer switch that is not in use counts as open. */
function throughSwitch(e: Element, a: string, b: string): 'no' | 'open' | 'closed' {
  const pins = [a, b].map((p) => p.slice(e.id.length + 1));
  const input = pins.find((p) => p === 't_normal' || p === 't_emergency');
  if (pins.includes('t_normal') && pins.includes('t_emergency')) return 'no';
  return input === `t_${e.state?.position ?? 'normal'}` || !input ? 'closed' : 'open';
}

/** Its own contacts cut the supply: a switch drawn open, a transfer switch
 *  that is off. */
export const standsOpen = (m: InternalModel, id: string): boolean => isOpen(m, id) || (isTransfer(m, id) && m.elements.get(id)!.element.state?.position === 'off');

/** Where power comes from, a source somebody drew a symbol of their own for
 *  included. */
export function isOrigin(m: InternalModel, id: string): boolean {
  const re = m.elements.get(id);
  return !!re && !isLinkedSource(m, id) && (ORIGIN_KINDS.has(re.element.kind) || (re.element.kind.startsWith('custom:') && re.libraryDef?.category === 'source'));
}

function build(d: DiagramFile, m: InternalModel): SupplyIndex {
  const edges = new Map<string, Edge[]>();
  const points = new Map<string, string[]>();
  const join = (a: string, b: string, e: Omit<Edge, 'to'>, back = e) => {
    for (const [at, edge] of [[a, { ...e, to: b }], [b, { ...back, to: a }]] as const) {
      const list = edges.get(at);
      if (list) list.push(edge);
      else edges.set(at, [edge]);
    }
  };
  const isAux = (end: string) => !!m.terminals.get(end as never)?.role;
  const wired = new Set<string>();
  for (const w of d.wires ?? []) {
    // PE and N pins carry no supply, as in the check.
    if (!m.wireRenders.has(w.id) || w.ends.some(isAux)) continue;
    const [a, b] = w.ends;
    join(a, b, { wire: w.id });
    wired.add(a).add(b);
  }

  // Off-page connectors of one name, the way the compiler joins them.
  const connectors = new Map<string, string[]>();
  for (const [id, re] of m.elements) {
    const key = isContinuation(re.element.kind) ? continuationKey(re.element.name) : null;
    if (key) for (const p of m.elementToTerminals.get(id) ?? []) if (wired.has(p)) connectors.set(key, [...(connectors.get(key) ?? []), p]);
  }
  // Each with each, not all through the first: the board of a third arrow has
  // no part in what goes from one to another.
  for (const pins of connectors.values()) {
    pins.forEach((first, i) => pins.slice(i + 1).forEach((p) => {
      const [a, b] = [endOwner(first), endOwner(p)];
      join(first, p, { link: { from: a, to: b, fed: false } }, { link: { from: b, to: a, fed: false } });
    }));
  }

  const bars = barNodes(m);
  const feeds = new Set<string>();
  for (const [id, re] of m.elements) {
    const up = re.element.fedFrom;
    if (!up || up === id || !m.elements.has(up)) continue;
    feeds.add(up);
    join(`${up}.${FED_OUT}`, `${id}.${FED_IN}`, { link: { from: up, to: id, fed: true } }, { link: { from: id, to: up, fed: true } });
  }
  for (const [id, re] of m.elements) {
    const own = (m.elementToTerminals.get(id) ?? []).filter((p) => wired.has(p));
    const load = LOAD_KINDS.has(re.element.kind);
    const extra = [`${id}.${FED_OUT}`, `${id}.${FED_IN}`].filter((p) => edges.has(p));
    const all = [...own, ...extra];
    points.set(id, all);
    const loops = loopsOn(re, own.map((p) => m.terminalToNode.get(p)));
    // The secondary of a voltage transformer feeds no busbar.
    if (re.element.kind === 'pt' || (!passesSupply(re) && !(load && feeds.has(id)) && !loops)) continue;
    const open = isOpen(m, id);
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        // Nothing goes on through a load but to the board it stands for, or
        // along a chain of sockets.
        const fed = [a, b].some((p) => p.endsWith(FED_OUT));
        if (load && !loops && !fed) continue;
        if (load && !fed) {
          // Never on to a busbar.
          for (const [from, to] of [[a, b], [b, a]]) {
            if (!bars.has(m.terminalToNode.get(to as never) ?? '')) edges.set(from, [...(edges.get(from) ?? []), { dev: id, to }]);
          }
          continue;
        }
        const way = re.element.kind === 'transfer-switch' ? throughSwitch(re.element, a, b) : open ? 'open' : 'closed';
        if (way !== 'no') join(a, b, { dev: id, ...(way === 'open' ? { open: true as const } : {}) });
      }
    });
  }

  const circuits = listCircuits(d, m);
  const circuitOf = new Map<string, Circuit>();
  for (const c of circuits) for (const id of [...c.ids, ...c.wireIds]) if (!circuitOf.has(id)) circuitOf.set(id, c);

  const standIns = new Set<string>();
  for (const c of circuits) {
    const linked = c.ids.some((id) => feeds.has(id));
    const paired = c.ids.some((id) => (edges.get(points.get(id)?.[0] ?? '') ?? []).some((e) => e.link));
    if (!linked && !paired) continue;
    const kindOf = (id: string) => m.elements.get(id)?.element.kind;
    const only = c.loadIds.length === 1 && (kindOf(c.loadIds[0]) === 'load' || kindOf(c.loadIds[0]) === 'panelboard');
    for (const id of c.loadIds) if (kindOf(id) === 'panelboard' || (linked && only)) standIns.add(id);
  }
  for (const id of feeds) if (LOAD_KINDS.has(m.elements.get(id)!.element.kind)) standIns.add(id);

  const origins = [...m.elements].filter(([id]) => isOrigin(m, id));
  const grid = origins.filter(([, re]) => MAIN_ORIGIN_KINDS.has(re.element.kind));
  const mains = (grid.length ? grid : origins).map(([id]) => id);
  const { kvAt, typedVolts } = voltages(d, m, edges);
  setDirections(m, edges, points, new Set(mains), kvAt);
  return {
    d,
    m,
    edges,
    points,
    wires: new Map((d.wires ?? []).map((w) => [w.id, w])),
    circuits,
    circuitOf,
    mains,
    standIns,
    trees: new Map(),
    kvAt,
    typedVolts,
    regionRoots: new Map(),
    demand: demandFactors(m),
  };
}

function demandFactors(m: InternalModel): Map<string, number> {
  const out = new Map<string, number>();
  const note = (point: string, v: number) => v < 1 && out.set(point, v);
  for (const [id, { bus }] of m.buses) note(id, demandOf(bus.params));
  for (const [id, { element: e }] of m.elements) if (e.kind === 'busbar') for (const p of m.elementToTerminals.get(id) ?? []) note(p, demandOf(e.params));
  return out;
}

// ── which way it goes ───────────────────────────────────────────────────

/** Pins that are fed, of what lets power through in one direction only. */
const INPUT: Readonly<Record<string, string>> = {
  ups: 't_in', vfd: 't_in', 'soft-starter': 't_in', rectifier: 't_ac', 'power-supply': 't_ac', 'dc-dc-converter': 't_in', mppt: 't_pv', diode: 't1',
};
/** Of what can work in both, the side that is usually fed. */
const USUAL_INPUT: Readonly<Record<string, string>> = { inverter: 't_dc', 'converter-bidir': 't_ac' };
const TRANSFORMERS = new Set(['transformer-2w', 'transformer-3w', 'autotransformer']);

/**
 * Marks the ways a supply does not normally take (`back`): up through a
 * transformer or an inverter, back through a transfer switch. Physically it
 * can, so what hangs on them may be live. And the ways there are not
 * (`never`): out of the input of a UPS or a rectifier. A generator with a transformer of its own steps up, and
 * where nothing else feeds the upper side there is no telling: neither is marked.
 */
function setDirections(m: InternalModel, edges: Map<string, Edge[]>, points: Map<string, string[]>, mains: ReadonlySet<string>, kvAt: (p: string) => number | undefined): void {
  /** Whether a walk out of `starts`, by whatever way but `id`, meets one. */
  const meets = (id: string, starts: readonly string[], is: (dev: string) => boolean) => {
    const seen = new Set(starts);
    for (const p of seen) {
      const own = deviceAt(p);
      if (own && own !== id && is(own)) return true;
      for (const e of edges.get(p) ?? []) if (e.dev !== id) seen.add(e.to);
    }
    return false;
  };
  const isMain = (x: string) => mains.has(x);
  for (const [id, { element: e }] of m.elements) {
    const pins = points.get(id) ?? [];
    let up: string[];
    if (e.kind === 'transfer-switch') up = pins.filter((p) => !p.endsWith('.t_load'));
    else if (INPUT[e.kind] ?? USUAL_INPUT[e.kind]) up = pins.filter((p) => p === `${id}.${INPUT[e.kind] ?? USUAL_INPUT[e.kind]}`);
    else if (TRANSFORMERS.has(e.kind)) {
      const kv = pins.map(kvAt);
      const most = Math.max(...kv.map((v) => v ?? 0));
      const told = kv.every((v) => v !== undefined) && Math.min(...(kv as number[])) < most;
      // Without voltages the symbol has its high side on the first pin.
      up = told ? pins.filter((_, i) => kv[i] === most) : pins.filter((p) => p === `${id}.t1`);
    } else continue;
    const down = pins.filter((p) => !up.includes(p));
    if (!up.length || !down.length) continue;
    if (TRANSFORMERS.has(e.kind)) {
      if (!meets(id, up, isMain)) continue;
      if (!meets(id, down, (x) => LOAD_KINDS.has(m.elements.get(x)?.element.kind ?? '')) && meets(id, down, isMain)) continue;
    }
    const one = !!INPUT[e.kind];
    for (const p of down) for (const x of edges.get(p) ?? []) if (x.dev === id) x[one ? 'never' : 'back'] = true;
    for (const p of pins) for (const x of edges.get(p) ?? []) if (x.dev === id && down.includes(x.to)) x[one ? 'neverUp' : 'against'] = true;
  }
}

// ── voltages ────────────────────────────────────────────────────────────

/** Devices with the same voltage on both sides, though the check does not
 *  count on it. */
const SAME_SIDES = new Set(['ups', 'vfd', 'voltage-regulator', 'soft-starter']);

/** Nominal voltage in kV at every point: from the busbars and supplies in the
 *  same part of the drawing, else through the ratio of a transformer. */
function voltages(d: DiagramFile, m: InternalModel, edges: Map<string, Edge[]>): Pick<SupplyIndex, 'kvAt' | 'typedVolts'> {
  const zone = new Map<string, number>();
  const isBoundary = (id: string) => {
    const kind = m.elements.get(id)?.element.kind ?? '';
    return VOLTAGE_BOUNDARY_KINDS.has(kind) && kind !== 'ct';
  };
  let zones = 0;
  // Also a busbar nothing is wired to yet.
  for (const start of [...edges.keys(), ...m.buses.keys()]) {
    if (zone.has(start)) continue;
    const z = zones++;
    zone.set(start, z);
    const stack = [start];
    while (stack.length) {
      for (const e of edges.get(stack.pop()!) ?? []) {
        if (zone.has(e.to) || (e.dev && isBoundary(e.dev))) continue;
        zone.set(e.to, z);
        stack.push(e.to);
      }
    }
  }
  const kv = new Map<number, number>();
  const note = (point: string | undefined, v: number | undefined) => {
    const z = point === undefined ? undefined : zone.get(point);
    if (z !== undefined && v !== undefined && v > 0) kv.set(z, Math.max(kv.get(z) ?? 0, v));
  };
  const pinsOf = (id: string) => (m.elementToTerminals.get(id) ?? []).filter((p) => zone.has(p));
  for (const b of d.buses ?? []) note(b.id, num(b.params?.Un));
  for (const [id, { element: e }] of m.elements) {
    const v = num(e.params?.Un);
    if (e.kind === 'busbar') note(pinsOf(id)[0], v);
    if (e.kind === 'busduct') note(pinsOf(id)[0], v && v / 1000);
  }
  // A supply says its voltage only where no busbar beside it does.
  for (const [id, { element: e }] of m.elements) {
    const [p] = pinsOf(id);
    if (isOrigin(m, id) && p && !kv.has(zone.get(p)!)) note(p, num(e.params?.Un));
  }
  const close = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) <= 0.15;
  const across = [...m.elements].filter(([, { element: e }]) => SAME_SIDES.has(e.kind) || e.kind === 'transformer-2w' || e.kind === 'autotransformer');
  for (let changed = true, guess = false; changed || !guess; ) {
    if (!changed) guess = true;
    changed = false;
    for (const [id, { element: e }] of across) {
      const [a, b] = pinsOf(id).map((p) => zone.get(p)!);
      if (a === undefined || b === undefined || (kv.has(a) && kv.has(b))) continue;
      const set = (z: number, v: number) => {
        kv.set(z, v);
        changed = true;
      };
      if (SAME_SIDES.has(e.kind)) {
        const v = kv.get(a) ?? kv.get(b);
        if (v !== undefined) set(kv.has(a) ? b : a, v);
        continue;
      }
      const ratio = typeof e.params?.ratio === 'string' ? parseRatio(e.params.ratio) : null;
      if (!ratio) continue;
      const [hv, lv] = ratio;
      const v = kv.get(a) ?? kv.get(b);
      if (v !== undefined) {
        if (close(v, hv)) set(kv.has(a) ? b : a, lv);
        else if (close(v, lv)) set(kv.has(a) ? b : a, hv);
      } else if (guess) {
        // Neither side is given: the symbol has its high side on the first pin.
        set(a, hv);
        set(b, lv);
      }
    }
  }
  // "400" on a busbar with a 16 A breaker is 400 V: nothing that small is
  // made for 100 kV.
  const small = new Set<number>();
  for (const [id, { element: e }] of m.elements) {
    const rated = num(e.params?.In);
    if (rated && rated <= 250 && SERIES_PINS[e.kind] && e.kind !== 'fuse') for (const p of pinsOf(id)) small.add(zone.get(p)!);
  }
  const at = (p: string) => {
    const z = zone.get(p);
    return z === undefined ? undefined : kv.get(z);
  };
  return {
    kvAt: at,
    typedVolts: (p) => {
      const v = at(p);
      return v !== undefined && v >= 100 && small.has(zone.get(p)!) ? v : undefined;
    },
  };
}

/** Poles say it; a symbol that is drawn with its phases does as well. */
export function phasesOf(e: Element | undefined): 1 | 3 | undefined {
  if (!e) return undefined;
  const poles = Number(/^\s*([1-4])/.exec(String(e.params?.poles ?? ''))?.[1]);
  if (poles) return poles >= 3 ? 3 : 1;
  if (/-3p$|^motor-3ph|^rcd-4p$|^supply-3ph$/.test(e.kind)) return 3;
  return e.kind === 'mcb-1pn' ? 1 : undefined;
}

const PHASE_VOLTS: Readonly<Record<number, number>> = {
  // Nominal pairs of IEC 60038 and, on ANSI drawings, ANSI C84.1.
  380: 220, 400: 230, 415: 240, 690: 400, 208: 120, 240: 120, 480: 277, 600: 347,
};

/** The voltage a load sees in a part of the drawing with `kv`: between the
 *  lines for three phases, else from one line to the neutral, or on an ANSI
 *  drawing between two lines for a device with two poles. */
export function voltsFor(d: DiagramFile, kv: number, phases: 1 | 3, device?: Element): number {
  const v = Math.round(kv * 1e6) / 1e3;
  if (phases === 3) return v;
  const ansi = d.meta?.symbolStandard === 'ansi';
  if (ansi ? v < 200 : v < 300) return v;
  if (ansi && /^\s*2/.test(String(device?.params?.poles ?? ''))) return v;
  return PHASE_VOLTS[v] ?? v / Math.sqrt(3);
}

/** Current of `kva`, or undefined where voltage or phases leave it open. */
export function currentOf(
  ix: SupplyIndex,
  kva: number,
  point: string,
  device?: Element,
): { amps: number; volts: number; phases: 1 | 3; assumed: boolean } | undefined {
  const kv = ix.kvAt(point);
  if (!kv || ix.typedVolts(point)) return undefined;
  const given = phasesOf(device);
  // Below 0.3 kV it may be the voltage of one phase; 208 V never is.
  if (!given && kv < 0.3 && Math.abs(kv - 0.208) > 0.001) return undefined;
  const phases = given ?? 3;
  const volts = voltsFor(ix.d, kv, phases, device);
  return { amps: ampsOf(kva, volts, phases), volts, phases, assumed: !given };
}

// ── walks ───────────────────────────────────────────────────────────────

/** Points fed from `starts` over closed ways; with `any` all that are connected,
 *  in either direction and past open switches. Never into a transfer switch
 *  and out of its other input. */
export function flood(ix: SupplyIndex, starts: Iterable<string>, cut: Cut = {}, any = false): Set<string> {
  const seen = new Set<string>();
  /** The device a point was reached through. */
  const by = new Map<string, string>();
  for (const s of starts) if (s !== cut.point) seen.add(s);
  for (const p of seen) {
    for (const e of ix.edges.get(p) ?? []) {
      if ((!any && (e.open || e.never)) || (e.dev && by.get(p) === e.dev) || (cut.dev && e.dev === cut.dev) || (cut.wire && e.wire === cut.wire) || e.to === cut.point) continue;
      if (cut.dev && deviceAt(e.to) === cut.dev) continue;
      if (e.dev && !seen.has(e.to)) by.set(e.to, e.dev);
      seen.add(e.to);
    }
  }
  return seen;
}

/** The devices among points. */
export function devicesAt(points: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const p of points) {
    const id = deviceAt(p);
    if (id) out.add(id);
  }
  return out;
}

/** Added to the cost of a way that goes back through a device (`Edge.back`):
 *  more than any number of open switches. */
export const BACK = 1000;

export interface Walk {
  /** Only what is live as the switches stand. */
  closed?: boolean;
  /** From a load up: ways are taken against the direction of supply. */
  up?: boolean;
}

/** The ways from the roots to every point: those that go back through nothing,
 *  then with the fewest open switches, then the shortest. */
export function treeFrom(ix: SupplyIndex, roots: readonly string[], cut: Cut = {}, walk: Walk = {}): Map<string, Step> {
  const plain = !cut.dev && !cut.wire && !cut.point && !cut.not;
  const key = `${walk.closed ? 'closed ' : ''}${roots.join('|')}`;
  const kept = plain ? ix.trees.get(key) : undefined;
  if (kept) return kept;
  const tree = explore(ix, roots, cut, walk);
  if (plain) ix.trees.set(key, tree);
  return tree;
}

/** The same, not kept. With `up` it gives, from a load, the distance to every
 *  supply. */
export function explore(ix: SupplyIndex, roots: readonly string[], cut: Cut = {}, { closed, up }: Walk = {}): Map<string, Step> {
  const tree = new Map<string, Step>();
  /** Points to go on from, by cost. */
  const waiting = new Map<number, Map<string, Step>>([[0, new Map()]]);
  for (const r of roots) {
    if (r === cut.dev || r === cut.point) continue;
    for (const p of ix.points.get(r) ?? [r]) waiting.get(0)!.set(p, { cost: 0, steps: 0 });
  }
  while (waiting.size) {
    const cost = Math.min(...waiting.keys());
    const now: string[] = [];
    for (const [p, step] of waiting.get(cost)!) {
      if (tree.has(p)) continue;
      tree.set(p, step);
      now.push(p);
    }
    waiting.delete(cost);
    for (let i = 0; i < now.length; i++) {
      const p = now[i];
      const at = tree.get(p)!;
      for (const e of ix.edges.get(p) ?? []) {
        if (tree.has(e.to) || (e.open && closed) || (up ? e.neverUp : e.never) || (e.dev && at.edge?.dev === e.dev)) continue;
        if (cut.not && (cut.not.has(e.to) || (e.dev && cut.not.has(e.dev)))) continue;
        if ((cut.dev && (e.dev === cut.dev || deviceAt(e.to) === cut.dev)) || (cut.wire && e.wire === cut.wire) || e.to === cut.point) continue;
        const more = (e.open ? 1 : 0) + ((up ? e.against : e.back) ? BACK : 0);
        const step = { cost: cost + more, steps: at.steps + 1, prev: p, edge: e };
        if (more) {
          const later = waiting.get(cost + more) ?? new Map<string, Step>();
          if (!later.has(e.to)) later.set(e.to, step);
          waiting.set(cost + more, later);
          continue;
        }
        tree.set(e.to, step);
        now.push(e.to);
      }
    }
  }
  return tree;
}

/** The points `id` is reached by: a pin nearest to the root, the busbar or
 *  joint itself, the nearer end of a wire. */
export function entryOf(ix: SupplyIndex, tree: Map<string, Step>, id: string): string | undefined {
  const wire = ix.points.has(id) || ix.edges.has(id) ? undefined : ix.d.wires?.find((w) => w.id === id);
  const own = wire ? wire.ends : (ix.points.get(id) ?? [id]);
  let best: string | undefined;
  for (const p of own) {
    const s = tree.get(p);
    const b = best === undefined ? undefined : tree.get(best)!;
    if (s && (!b || s.cost < b.cost || (s.cost === b.cost && s.steps < b.steps))) best = p;
  }
  return best;
}

/** The part of a load that counts where one looks from. */
export interface Weights {
  (id: string): number;
  /** By the factor of the load itself alone. */
  own: (id: string) => number;
  /** The factors of the busbars on the way, as entered, the upper one first;
   *  without those that have nothing to reduce. */
  bars: (id: string) => readonly number[];
}

/**
 * The part of each of `loads` that counts: the simultaneity factors of the
 * busbars on the way to it, multiplied. Sections of one board joined by a
 * switch are one busbar: the load on the far one has that one's factor only.
 * Times the factor of the load itself, but for those of `own`: a circuit
 * carries its load in full. `starts`: where the way to the loads begins.
 *
 * A busbar never carries less than the largest load on it: one load has
 * nothing to be simultaneous with. Its factor is raised to where that holds.
 */
export function weightsFrom(ix: SupplyIndex, starts: Iterable<string>, loads: ReadonlySet<string>, cut: Cut = {}, own?: Circuit): Weights {
  const ofLoad = (id: string) => (own && ix.circuitOf.get(id) === own ? 1 : demandOf(ix.m.elements.get(id)?.element.params));
  if (!ix.demand.size) return Object.assign((id: string) => ofLoad(id), { own: ofLoad, bars: () => [] });
  interface Board {
    /** As entered, and as it counts. */
    factor: number;
    counts: number;
    up?: Board;
    /** kW and kVA: together and of the largest. */
    sum: number[];
    most: number[];
  }
  interface At {
    on?: Board;
    /** The busbar one is on, and what was passed since. */
    bar?: string;
    between: readonly string[];
    /** Over to another sheet since: whatever comes is another board. */
    jumped?: boolean;
  }
  const boards: Board[] = [];
  const seen = new Map<string, At>();
  const enter = (p: string, from: At, e?: Edge): At => {
    const between = e?.dev ? [...from.between, e.dev] : from.between;
    const jumped = from.jumped || !!e?.link;
    const isBus = ix.m.buses.has(p);
    // The two ends of a busbar drawn as a symbol are one busbar.
    if (!isBus && (!ix.demand.has(p) || (e?.dev && e.dev === deviceAt(p)))) return { ...from, between, jumped };
    const same = from.bar !== undefined && isBus && !jumped && isCoupler(ix.m, between, from.bar, p);
    const factor = ix.demand.get(p) ?? 1;
    const on: Board = { factor, counts: factor, up: same ? from.on?.up : from.on, sum: [0, 0], most: [0, 0] };
    boards.push(on);
    return { on, ...(isBus ? { bar: p } : {}), between: [] };
  };
  for (const s of starts) if (s !== cut.point) seen.set(s, enter(s, { between: [] }));
  for (const [p, at] of seen) {
    for (const e of ix.edges.get(p) ?? []) {
      if (e.open || e.never || seen.has(e.to) || (cut.dev && (e.dev === cut.dev || deviceAt(e.to) === cut.dev)) || (cut.wire && e.wire === cut.wire) || e.to === cut.point) continue;
      seen.set(e.to, enter(e.to, at, e));
    }
  }
  const boardOf = (id: string) => (ix.points.get(id) ?? []).map((p) => seen.get(p)).find((at) => at)?.on;
  const put = (b: Board, sum: number[], most: number[]) => {
    b.sum = b.sum.map((x, i) => x + sum[i]);
    b.most = b.most.map((x, i) => Math.max(x, most[i]));
  };
  for (const id of loads) {
    const e = ix.m.elements.get(id)?.element;
    const r = e && LOAD_KINDS.has(e.kind) && !ix.standIns.has(id) ? ratingOfLoad(e) : null;
    const b = r && boardOf(id);
    if (!b) continue;
    const takes = [r.kw, r.kva].map((x) => x * ofLoad(id));
    put(b, takes, takes);
  }
  // The lower boards first: they were met later.
  for (const b of [...boards].reverse()) {
    if (b.factor < 1) b.counts = Math.min(1, Math.max(b.factor, ...b.sum.map((x, i) => (x > 0 ? b.most[i] / x : 0))));
    if (b.up) put(b.up, b.sum.map((x) => x * b.counts), b.most);
  }
  const chain = (id: string) => {
    const out: Board[] = [];
    for (let b = boardOf(id); b; b = b.up) out.unshift(b);
    return out;
  };
  return Object.assign((id: string) => chain(id).reduce((f, b) => f * b.counts, 1) * ofLoad(id), {
    own: ofLoad,
    bars: (id: string) => chain(id).flatMap((b) => (b.counts < 1 ? [b.factor] : [])),
  });
}

/** What sizing goes by for one load; its power is rated kW. */
export function sizingLoadOf(e: Element): SizingLoad {
  const r = ratingOfLoad(e);
  const motor = e.kind.endsWith('-motor');
  const plate = motor ? num(e.params?.In) : undefined;
  const hp = motor && e.labelParams?.includes('hp') ? num(e.params?.hp) : undefined;
  return {
    loadKind: e.kind,
    ...(num(e.params?.cosphi) ? { cosphi: cosphiOf(e, e.kind) } : {}),
    ...(r ? { kw: r.kw } : {}),
    ...(plate && plate > 0 ? { ratedAmps: plate } : {}),
    ...(hp && hp > 0 ? { hp } : {}),
  };
}

/** Of a load at full power, for the current it draws. */
export const drawnKva = (e: Element): number | undefined => ratingOfLoad(e)?.kva;

export function sumLoads(ix: SupplyIndex, devices: Iterable<string>, weight: (id: string) => number = () => 1): Sum {
  const s: Sum = { kw: 0, kva: 0, known: 0, total: 0, loads: [] };
  for (const id of devices) {
    const e = ix.m.elements.get(id)?.element;
    if (!e || !LOAD_KINDS.has(e.kind) || ix.standIns.has(id)) continue;
    s.total++;
    const r = ratingOfLoad(e);
    if (!r) continue;
    s.known++;
    const share = weight(id);
    s.kw += r.kw * share;
    s.kva += r.kva * share;
    s.loads.push({ ...sizingLoadOf(e), kva: r.kva, demand: share });
  }
  return s;
}

/** Points behind a device, coming to it at `entry`. */
export const behind = (ix: SupplyIndex, id: string, entry: string): Set<string> => flood(ix, startsBehind(ix, id, entry), { dev: id });

/** The first of them. */
export function startsBehind(ix: SupplyIndex, id: string, entry: string): Set<string> {
  const starts = new Set<string>();
  for (const e of ix.edges.get(entry) ?? []) {
    if (e.dev === id && !e.open) for (const n of ix.edges.get(e.to) ?? []) if (n.dev !== id) starts.add(n.to);
  }
  return starts;
}

export const sheetOf = (ix: SupplyIndex, id: string): number | undefined => {
  if (!ix.d.sheets?.length) return undefined;
  const at = ix.m.layout.get(id)?.at ?? ix.m.buses.get(id)?.geometry.at ?? ix.m.junctions.get(id)?.world;
  const i = at ? sheetIndexAt(ix.d.sheets, at) : -1;
  return i >= 0 ? i : undefined;
};

// ── where a drawing without a source begins ─────────────────────────────

const MAIN_WORD =
  /(?<![\p{L}\p{N}])(q[fs]?0*|q[fs]?\.?0|main|incom\w*|incoming|haupt\p{L}*|einspeis\p{L}*|general|principal|acometida|entrada|arriv[ée]e|ввод\p{L}*|вводн\p{L}*|ورودی|اصلی|رئيسي|ראשי)(?![\p{L}\p{N}])|进线|总开关|主开关|总断路器|主断路器|主幹|受電|引込/iu;

/**
 * The incoming device of the part of the drawing `around` is in: an off-page
 * arrow that comes in, or the switch above the busbar that nothing hangs on.
 * Only a branch that uses no power and leads to one busbar can be it; a spare
 * feeder looks the same and is told apart by its side of the bar and its name.
 */
export const incomerOf = (ix: SupplyIndex, around: string): string | undefined => incomersOf(ix, around).find((x) => x.score > 0)?.id;

interface Incomer {
  id: string;
  score: number;
  /** What comes in at its open end is not drawn, and may be live. */
  line: boolean;
  /** All that is on its way. */
  devices: ReadonlySet<string>;
}

/** Devices whose open side is one for a source: a battery or solar panels are
 *  left out more often than not. */
const LOCAL_SOURCE = new Set(['inverter', 'converter-bidir', 'mppt', 'dc-combiner']);
const ARROWS = new Set(['continuation-in', 'continuation-out']);
const TERMINALS = new Set(['terminal', 'terminal-block']);
/** So many open ends above a busbar are its feeders. */
const MANY = 4;

/** Something in the way of the current, not beside it like an instrument. */
function inLine(m: InternalModel, id: string): boolean {
  const re = m.elements.get(id);
  const kind = re?.element.kind ?? '';
  if (SERIES_PINS[kind] || re?.libraryDef?.series) return true;
  return passesSupply(re) && !['pt', 'ct'].includes(kind) && !OFF_SUPPLY_KINDS.has(kind) && !OFF_SUPPLY_CATEGORIES.has(re?.libraryDef?.category ?? '');
}

/** To earth: an end that is drawn. */
export const SHUNT_KINDS: ReadonlySet<string> = new Set(['shunt-capacitor', 'shunt-reactor']);

/** Whether the line ends at this point with nothing drawn on it: the open side
 *  of a switch or a transformer, a joint, an arrow or a terminal with one wire. */
export function endsOpen(ix: SupplyIndex, p: string): boolean {
  const { m } = ix;
  const edges = ix.edges.get(p) ?? [];
  if (m.junctions.has(p)) return edges.length === 1;
  const id = deviceAt(p);
  if (!id || !inLine(m, id) || isOrigin(m, id)) return false;
  const pins = (m.elementToTerminals.get(id) ?? []).filter((x) => !m.terminals.get(x)?.role);
  const wired = ix.points.get(id) ?? [];
  const kind = m.elements.get(id)!.element.kind;
  if (TERMINALS.has(kind) || ARROWS.has(kind)) return wired.flatMap((x) => ix.edges.get(x) ?? []).filter((e) => !e.dev).length === 1;
  if (SHUNT_KINDS.has(kind)) return false;
  // Somebody's own symbol at the end of a line may stand for anything.
  if (pins.length === 1) return kind.startsWith('custom:') && wired.length < 2;
  // An unused winding or input is an open end too; an unused pole is not.
  return wired.length === 1 || (wired.length < pins.length && ['transfer-switch', 'transformer-3w'].includes(kind));
}

/** What joins the sections of one board, by `isCoupler`. */
export function couplersOf(ix: SupplyIndex): ReadonlySet<string> {
  if (ix.couplers) return ix.couplers;
  const { m } = ix;
  const out = new Set<string>();
  const isBar = (p: string) => m.buses.has(p) && isFeedingBus(m, p);
  for (const bar of m.buses.keys()) {
    if (!isBar(bar)) continue;
    for (const first of ix.edges.get(bar) ?? []) {
      const branch = new Set([first.to]);
      const met = new Set<string>();
      for (const p of branch) {
        if (isBar(p)) {
          if (p !== bar) met.add(p);
          continue;
        }
        for (const e of ix.edges.get(p) ?? []) branch.add(e.to);
      }
      if (met.size !== 1) continue;
      const devices = devicesAt(branch);
      if (isCoupler(m, devices, bar, [...met][0])) for (const id of devices) out.add(id);
    }
  }
  return (ix.couplers = out);
}

function incomersOf(ix: SupplyIndex, around: string): Incomer[] {
  const region = flood(ix, ix.points.get(around) ?? [around], {}, true);
  if (region.size === 0) return [];
  const { m } = ix;
  const kindOf = (id: string) => m.elements.get(id)?.element.kind ?? '';
  const isBar = (p: string) => m.buses.has(p) && isFeedingBus(m, p);
  const seen = new Set<string>();
  const found: Incomer[] = [];
  const now = flood(ix, ix.points.get(around) ?? [around]);
  const loadSide = new Map<string, number>();
  const branches: { bar: string; far: string; known: boolean; devices: Set<string>; open: boolean; intoIt: boolean }[] = [];
  for (const bar of region) {
    if (!isBar(bar)) continue;
    for (const first of ix.edges.get(bar) ?? []) {
      if (isBar(first.to) || seen.has(first.to)) continue;
      const branch = new Set([first.to]);
      const bars = new Set<string>();
      let fed = false;
      let far: string | undefined;
      /** Where there is no switch: the arrow or the terminal itself. */
      let end: string | undefined;
      for (const p of branch) {
        const id = deviceAt(p);
        const kind = id ? kindOf(id) : '';
        if (id && (SERIES_PINS[kind] || kind === 'continuation-in' || kind === 'transfer-switch')) far = id;
        else if (id && inLine(m, id)) end = id;
        for (const e of ix.edges.get(p) ?? []) {
          if (isBar(e.to)) bars.add(e.to);
          else branch.add(e.to);
          if (e.link?.fed) fed = true;
        }
      }
      for (const p of branch) seen.add(p);
      const devices = devicesAt(branch);
      if ([...devices].some((id) => isConsumer(m, id))) {
        for (const id of devices) if (isConsumer(m, id)) loadSide.set(bar, (loadSide.get(bar) ?? 0) + sideOf(m, bar, id));
        continue;
      }
      if (fed || bars.size !== 1 || !(far ?? end) || [...devices].some((id) => isOrigin(m, id))) continue;
      const loosePins = [...devices].filter((id) => inLine(m, id)).flatMap((id) => (m.elementToTerminals.get(id) ?? []).filter((p) => !TERMINALS.has(kindOf(id)) && !ARROWS.has(kindOf(id)) && !ix.edges.has(p) && !m.terminals.get(p)?.role));
      const wiresAt = (id: string) => (ix.points.get(id) ?? []).flatMap((p) => (ix.edges.get(p) ?? []).filter((e) => e.wire)).length;
      const open =
        loosePins.length > 0 ||
        [...devices].some((id) => (ARROWS.has(kindOf(id)) || TERMINALS.has(kindOf(id))) && wiresAt(id) === 1) ||
        [...branch].some((p) => m.junctions.has(p) && ix.edges.get(p)?.length === 1);
      const intoIt = loosePins.some((p) => LOCAL_SOURCE.has(kindOf(endOwner(p))) || p === `${endOwner(p)}.${INPUT[kindOf(endOwner(p))]}`);
      const outward = [...devices].some((id) => kindOf(id) === 'continuation-out');
      branches.push({ bar, far: (far ?? end)!, known: !!far && !outward, devices, open, intoIt });
    }
  }
  const ends = new Map<string, number>();
  for (const { bar, far } of branches) ends.set(bar, (ends.get(bar) ?? 0) + sideOf(m, bar, far));
  const isAcross = (bar: string, far: string) => {
    // Without a load to go by, where most of the feeders are; below, if even.
    const loads = loadSide.get(bar) || (Math.abs(ends.get(bar) ?? 0) >= MANY ? ends.get(bar)! : 1);
    return sideOf(m, bar, far) === -Math.sign(loads);
  };
  const above = new Map<string, number>();
  for (const { bar, far, open } of branches) if (open && isAcross(bar, far)) above.set(bar, (above.get(bar) ?? 0) + 1);
  for (const { bar, far, known, devices, open, intoIt } of branches) {
    const across = isAcross(bar, far);
    const names = [...devices].map((id) => m.elements.get(id)?.element.name?.trim() || id);
    const arrow = kindOf(far) === 'continuation-in';
    const score = (arrow ? 4 : 0) + (across ? 2 : 0) + (names.some((n) => MAIN_WORD.test(n)) ? 1 : 0);
    // Of two incoming lines the one that is switched on.
    const on = (ix.points.get(far) ?? []).every((p) => p.endsWith('.t_emergency') || p.endsWith('.t_normal') || now.has(p));
    // A feeder taken for an incomer does no harm here, the other way round it
    // does: the name alone is enough.
    const line = open && (arrow || intoIt || (across && above.get(bar)! < MANY) || names.some((n) => isIncomerName(n, (ix.kvAt(bar) ?? 0) > 1)));
    if (score > 0 || line) found.push({ id: far, score: known && score > 0 ? score + (on ? 8 : 0) : 0, line, devices });
  }
  return found.sort((a, b) => b.score - a.score);
}

/** On which side of a busbar something is. */
function sideOf(m: InternalModel, bar: string, id: string): number {
  const { at, axis } = m.buses.get(bar)!.geometry;
  const c = axis === 'x' ? 1 : 0;
  return Math.sign(((m.layout.get(id)?.at ?? m.buses.get(id)?.geometry.at)?.[c] ?? at[c]) - at[c]);
}

/**
 * Busbars that feed others and have no supply drawn themselves: the upper ones
 * of the drawing, where nothing comes in from a source, a line or a sheet.
 * One is above another when it lies across from the loads of that one.
 */
function upperBars(ix: SupplyIndex, isLine: ReadonlySet<string>): string[] {
  const { m } = ix;
  const isBar = (p: string) => m.buses.has(p) && isFeedingBus(m, p);
  const bars = [...m.buses.keys()].filter((b) => ix.edges.has(b) && isBar(b));
  /** Bars that a way without another bar joins, and what is on it. */
  const next = new Map<string, Set<string>>();
  /** Those only an open switch keeps apart. */
  const parted = new Map<string, Set<string>>();
  const loads = new Map<string, number>();
  /** With a supply of its own, by whatever switch. */
  const supplied = new Set<string>();
  for (const bar of bars) {
    const to = new Set<string>();
    const over = new Set<string>();
    for (const first of ix.edges.get(bar)!) {
      const branch = new Set([first.to]);
      const met = new Set<string>();
      const live = new Set([first.to]);
      for (const p of branch) {
        if (isBar(p)) {
          if (p !== bar) met.add(p);
          continue;
        }
        const own = deviceAt(p);
        if (own && (isOrigin(m, own) || isLine.has(own))) supplied.add(bar);
        for (const e of ix.edges.get(p) ?? []) {
          // Fed from another sheet: this is no place to begin.
          if (e.link) supplied.add(bar);
          else {
            branch.add(e.to);
            if (!e.open && live.has(p)) live.add(e.to);
          }
        }
      }
      if (!met.size) for (const id of devicesAt(branch)) if (isConsumer(m, id)) loads.set(bar, (loads.get(bar) ?? 0) + sideOf(m, bar, id));
      for (const x of met) (live.has(x) ? to : over).add(x);
    }
    next.set(bar, to);
    parted.set(bar, over);
  }
  const isAbove = (a: string, b: string) => {
    const [p, q] = [m.buses.get(a)!.geometry, m.buses.get(b)!.geometry];
    const c = q.axis === 'x' ? 1 : 0;
    return Math.abs(p.at[c] - q.at[c]) > 20 && sideOf(m, b, a) === -(Math.sign(loads.get(b) ?? 1) || 1);
  };
  const done = new Set<string>();
  return bars.flatMap((bar) => {
    if (done.has(bar)) return [];
    // Those it is joined to on its own height, and whatever is above them.
    const group = new Set([bar]);
    let feeds = false;
    for (const a of group) {
      for (const b of next.get(a)!) {
        if (isAbove(a, b)) feeds = true;
        else group.add(b);
      }
      if ([...parted.get(a)!].some((b) => isAbove(a, b))) feeds = true;
    }
    const top = [...group].every((a) => !supplied.has(a) && [...next.get(a)!].every((b) => !isAbove(b, a)));
    if (!top) return [];
    for (const a of group) done.add(a);
    return feeds ? [...group].filter((a) => [...next.get(a)!, ...parted.get(a)!].some((b) => isAbove(a, b))) : [];
  });
}

const LINE = '~line';

/** Points a supply that is not drawn may come in at. */
export interface IncomingLines {
  /** Lines from elsewhere, and busbars at the top without a source. */
  mains: string[];
  /** The open side of an inverter or the like. */
  local: string[];
  /** What is drawn on these lines: no feeders. */
  on: Set<string>;
}

/**
 * Where a supply may come in though the drawing has none there. A device gets
 * a point past its switch, so one that is open is open. Taken generously: what
 * is missed here would be said to go off.
 */
export function incomingLines(ix: SupplyIndex): IncomingLines {
  if (ix.lines) return ix.lines;
  const { m } = ix;
  const met = new Set<string>();
  const ids = new Set<string>();
  const out: IncomingLines = { mains: [], local: [], on: new Set() };
  for (const bar of m.buses.keys()) {
    if (met.has(bar) || !ix.edges.has(bar)) continue;
    for (const p of flood(ix, [bar], {}, true)) met.add(p);
    for (const x of incomersOf(ix, bar)) {
      if (!x.line || isTransfer(m, x.id)) continue;
      ids.add(x.id);
      for (const id of x.devices) out.on.add(id);
    }
  }
  const upper = upperBars(ix, ids);
  for (const id of ids) {
    const point = `${id}.${LINE}`;
    const open = isOpen(m, id) ? { open: true as const } : {};
    const pins = ix.points.get(id) ?? [];
    ix.edges.set(point, pins.map((to) => ({ to, dev: id, ...open })));
    for (const p of pins) ix.edges.get(p)!.push({ to: point, dev: id, ...open });
    out[LOCAL_SOURCE.has(m.elements.get(id)!.element.kind) ? 'local' : 'mains'].push(point);
  }
  for (const bar of upper) {
    out.mains.push(bar);
    out.on.add(bar);
  }
  return (ix.lines = out);
}

/** Where a part of the drawing without any source is taken to begin. */
export function regionRoot(ix: SupplyIndex, id: string): Root | undefined {
  const wire = ix.points.has(id) || ix.edges.has(id) ? undefined : ix.d.wires?.find((w) => w.id === id);
  const start = wire ? wire.ends[0] : (ix.points.get(id)?.[0] ?? id);
  if (!ix.edges.has(start)) return undefined;
  const known = ix.regionRoots.get(start);
  if (known) return known;
  const region = flood(ix, [start], {}, true);
  const incomer = incomerOf(ix, start);
  // Else the uppermost busbar, or the uppermost device.
  const y = (p: string) => ix.m.buses.get(p)?.geometry.at[1] ?? ix.m.terminals.get(p as never)?.world[1] ?? Infinity;
  const top = (list: string[]) => list.sort((a, b) => y(a) - y(b))[0];
  const bars = [...region].filter((p) => ix.m.buses.has(p));
  const first = top(bars.length ? bars : [...region]);
  const root: Root = { id: incomer ?? deviceAt(first) ?? first, source: false };
  ix.regionRoots.set(start, root);
  return root;
}
