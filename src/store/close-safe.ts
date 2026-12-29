/**
 * May the wire be closed where a device was taken out?
 *
 * A wire that stays open is seen and drawn again. One that closes wrongly is a
 * short, an earthed line or two supplies tied together that nobody asked for.
 * So a gap is closed only when nothing speaks against it, judged on the drawing
 * without the deleted devices:
 *
 *  - the two sides are not joined some other way (a bypass, the other half of
 *    a parallel pair, a ring);
 *  - no device that stays has a terminal on either side: closing would bridge
 *    it, or join two of its poles;
 *  - not one side earth, PE or N and the other not, nor two different phases,
 *    rails, busbars or sources;
 *  - the device was not switched open, nor a tie between two parts that each
 *    have a busbar and a supply of their own.
 *
 * Two cases on a single-line diagram are joined some other way and still close:
 *
 *  - a CT, a meter or a piece of busduct never parted its two sides: without it
 *    everything is connected as it was;
 *  - a switch in a transformer feeder of a double-ended board. The loop runs
 *    through busbars and ties, and the transformer stays in the feeder, so
 *    nothing is bypassed (`inTransformerFeeder`).
 *
 * All gaps of one device close, or none.
 */

import { compile } from '../compiler';
import type { InternalModel } from '../compiler/internal-model';
import { ORIGIN_KINDS, VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import { libraryById } from '../element-library';
import { isContinuation } from '../lib/kind-families';
import { roleOfPin, type DiagramFile, type Element, type LibraryEntry, type WireEnd } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { isWireNumber } from '../model/wire-numbers';
import { polesOf } from './series';

/** The ends that would become one point, for one device or row of devices. */
export type Closing = WireEnd[][];

/** Not marked `series` in the library, since on a circuit diagram their pins
 *  may mean something else (a CT's S1 / S2), but in line on a single-line
 *  diagram: same current, same voltage on both sides. A transformer or a
 *  converter is not among them, nor what makes a supply of its own. */
export const IN_LINE_ON_SLD: ReadonlySet<string> = new Set([
  'ct',
  'energy-meter',
  'series-reactor',
  'soft-starter',
  'busduct',
]);

/** Same potential on both sides and nothing that switches in between. */
const SOLID: ReadonlySet<string> = new Set(['energy-meter', 'series-reactor', 'busduct', 'busduct-tap', 'terminal', 'terminal-block']);
/** Lets power through, whatever it does to it. */
const PASSES: ReadonlySet<string> = new Set([...VOLTAGE_BOUNDARY_KINDS, ...IN_LINE_ON_SLD, 'transfer-switch', 'busduct-tap', 'dc-combiner']);
/** Measures or carries, and never parts anything. */
const PLAIN: ReadonlySet<string> = new Set(['ct', 'energy-meter', 'busduct']);
export const isPlainOnSld = (kind: string): boolean => PLAIN.has(kind);
const TRANSFORMERS: ReadonlySet<string> = new Set(['transformer-2w', 'transformer-3w', 'autotransformer']);
/** Between a conductor and earth, or a meter: not in the way of the power. */
const ACROSS: ReadonlySet<string> = new Set(['pt', 'grounding-transformer']);

/** Switched open, tripped or blown, by the user: a contactor is drawn open. */
export function isSwitchedOpen(el: Element, lib: LibraryEntry | undefined): boolean {
  return ['open', 'tripped', 'blown'].some(
    (name) => el.state?.[name] === true && lib?.state?.find((s) => s.name === name)?.default !== true,
  );
}

/** What a conductor is by its name: a phase, neutral, earth, a DC pole. */
export function classOf(name: string): string | null {
  const s = name.trim().toLowerCase();
  const phase = /^\d*(l[123])(?![0-9a-z])/.exec(s)?.[1];
  if (phase) return phase;
  if (/^(pe|pen|e|gnd|earth|ground|met)(?![a-z])/.test(s) || /接地|保护地/.test(s)) return 'pe';
  if (/^(n|neutral)(?![a-z])/.test(s)) return 'n';
  if (/^(l?\+)/.test(s)) return '+';
  if (/^(0 ?v|m|l?[-−])(?![0-9a-z])/.test(s)) return '-';
  return /^l(?![0-9a-z+-])/.test(s) ? 'l' : null;
}
const PHASES = new Set(['l1', 'l2', 'l3']);
export const clash = (a: string, b: string) => a !== b && !(a === 'l' && PHASES.has(b)) && !(b === 'l' && PHASES.has(a));

/** Sets that grow together. */
class Union {
  private up = new Map<string, string>();
  of(x: string): string {
    let r = x;
    for (let u = this.up.get(r); u !== undefined; u = this.up.get(r)) r = u;
    return r;
  }
  join(a: string, b: string): void {
    const [x, y] = [this.of(a), this.of(b)];
    if (x !== y) this.up.set(x, y);
  }
}

const some = <T>(a: ReadonlySet<T>, b: ReadonlySet<T>) => [...a].some((x) => b.has(x));

/** For each of `closings`, whether it is safe. `plain`: the ones made of
 *  nothing but `isPlainOnSld` devices. */
export function safeToClose(
  d: DiagramFile,
  deleted: ReadonlySet<string>,
  closings: readonly Closing[],
  plain: readonly boolean[] = [],
): boolean[] {
  if (!closings.length) return [];
  const owner = (end: string) => (end.includes('.') ? end.slice(0, end.indexOf('.')) : end);
  const left: DiagramFile = {
    ...d,
    elements: d.elements.filter((e) => !deleted.has(e.id)),
    buses: d.buses?.filter((b) => !deleted.has(b.id)),
    junctions: d.junctions?.filter((j) => !deleted.has(j.id)),
    wires: d.wires?.filter((w) => !w.ends.some((e) => deleted.has(owner(e)))),
  };
  const m: InternalModel = compile(left);
  const circuit = isCircuitDiagram(d);
  const net = (end: string) => m.terminalToNode.get(end as never) ?? `?${end}`;

  // ---- What hangs together ---------------------------------------------
  const solid = new Union();
  const through = new Union();
  interface Device {
    id: string;
    kind: string;
    pins: { net: string; aux: boolean }[];
    open: boolean;
    passes: boolean;
    /** The nets it connects, two by two. */
    pairs: [string, string][];
    /** Two sides, whether it connects them now or not. */
    between: boolean;
  }
  const devices: Device[] = [];
  for (const el of left.elements) {
    const lib = m.library.get(el.kind);
    if (!lib) continue;
    const main = lib.terminals.map((t) => `${el.id}.${t.id}`);
    const open = isSwitchedOpen(el, lib);
    const own = !Object.hasOwn(libraryById, el.kind);
    const isSolid = SOLID.has(el.kind) || (el.kind === 'ct' && !circuit);
    const all = isSolid || own || (!ACROSS.has(el.kind) && PASSES.has(el.kind) && !(el.kind === 'ct' && circuit));
    const pairs: [string, string][] = open
      ? []
      : all
        ? main.slice(1).map((p) => [main[0], p])
        : lib.series
          ? polesOf(lib, { at: [0, 0], rot: 0, mirror: false } as never, false).map((p) => [`${el.id}.${p.a.id}`, `${el.id}.${p.b.id}`])
          : [];
    for (const [a, b] of pairs) {
      through.join(net(a), net(b));
      if (isSolid) solid.join(net(a), net(b));
    }
    const role = (pin: string) => roleOfPin(lib, pin);
    const pins = [...lib.terminals, ...(lib.auxTerminals ?? [])].map((t) => ({
      net: net(`${el.id}.${t.id}`),
      aux: role(t.id) === 'pe' || role(t.id) === 'n',
    }));
    devices.push({ id: el.id, kind: el.kind, pins, open, passes: pairs.length > 0,
      pairs: pairs.map(([a, b]): [string, string] => [net(a), net(b)]),
      between: pairs.length > 0 || (open && main.length > 1),
    });
  }

  // ---- What each net is --------------------------------------------------
  const facts = { buses: new Map<string, Set<string>>(), sources: new Map<string, Set<string>>(), classes: new Map<string, Set<string>>() };
  const note = (of: keyof typeof facts, n: string, what: string | null | undefined) => {
    if (!what) return;
    const set = facts[of].get(n);
    if (set) set.add(what);
    else facts[of].set(n, new Set([what]));
  };
  /** Nets with something on them that is neither earth nor just in between. */
  const live = new Set<string>();
  const earthed = new Set<string>();
  for (const b of left.buses ?? []) {
    note('buses', net(b.id), b.id);
    const c = classOf(b.name ?? '');
    note('classes', net(b.id), c);
    if (c !== 'pe' && c !== 'n') live.add(net(b.id));
  }
  for (const el of left.elements) {
    const dev = devices.find((x) => x.id === el.id);
    const lib = m.library.get(el.kind);
    if (!dev || !lib) continue;
    const earth = el.kind === 'earth';
    if (circuit && isContinuation(el.kind)) dev.pins.forEach((p) => note('classes', p.net, classOf(el.name ?? '')));
    // Two symbols of the three-phase supply are mostly one supply, drawn again.
    if (ORIGIN_KINDS.has(el.kind) && el.kind !== 'supply-3ph') dev.pins.forEach((p) => !p.aux && note('sources', p.net, el.id));
    if (el.kind === 'supply-3ph') {
      for (const t of lib.terminals) note('classes', net(`${el.id}.${t.id}`), t.id.replace(/^t_/, ''));
    }
    for (const p of dev.pins) {
      if (earth || p.aux) earthed.add(p.net);
      else if (!dev.passes) live.add(p.net);
    }
  }
  // On a single-line diagram the text on a wire is its cable.
  if (circuit) for (const w of left.wires ?? []) if (w.label && !isWireNumber(w.label)) note('classes', net(w.ends[0]), classOf(w.label));

  /** All facts of one sort around `n`, as far as `by` reaches. */
  const gather = (of: keyof typeof facts, by: Union, n: string) => {
    const root = by.of(n);
    return new Set([...facts[of]].flatMap(([k, v]) => (by.of(k) === root ? [...v] : [])));
  };
  const reaches = (nets: ReadonlySet<string>, n: string) => [...nets].some((x) => through.of(x) === through.of(n));
  /** Null: nothing there yet that would tell. */
  const isEarth = (n: string): boolean | null => {
    const c = gather('classes', solid, n);
    if (c.has('pe') || c.has('n')) return true;
    return reaches(live, n) ? false : reaches(earthed, n) ? true : null;
  };

  // ---- Transformer feeders -------------------------------------------------
  const at = (n: string) => solid.of(n);
  const holds = (facts_: ReadonlyMap<string, unknown>, v: string) => [...facts_.keys()].some((n) => at(n) === v);
  /** Along the one way on from `n`: to a busbar, to a transformer, or null for
   *  a branch, a source, an open switch or the end. */
  const follow = (n: string, from: Device | null): { bus: string } | { transformer: Device } | null => {
    let v = at(n);
    let last = from;
    for (let i = 0; i <= devices.length; i++) {
      if (holds(facts.sources, v)) return null;
      if (holds(facts.buses, v)) return { bus: v };
      const on = devices.filter((x) => x !== last && x.between && x.pins.some((p) => at(p.net) === v) && x.pins.some((p) => at(p.net) !== v));
      if (on.length !== 1 || on[0].open) return null;
      if (TRANSFORMERS.has(on[0].kind)) return { transformer: on[0] };
      const ways = on[0].pairs.filter((p) => p.some((q) => at(q) === v));
      if (ways.length !== 1) return null;
      last = on[0];
      v = at(ways[0].find((q) => at(q) !== v)!);
    }
    return null;
  };
  /** Whether the way on from `n` is a transformer with a busbar behind it. */
  const feeds = (n: string): string | null => {
    const to = follow(n, null);
    if (!to || !('transformer' in to)) return null;
    const t = to.transformer;
    for (const p of t.pins) {
      const behind = p.aux || at(p.net) === at(n) ? null : follow(p.net, t);
      if (behind && 'bus' in behind) return behind.bus;
    }
    return null;
  };
  /** Closing would lay a wire past a converter, a reactor, a starter, or a
   *  symbol of the drawing's own that does nobody knows what. */
  const bypasses = (a: string, b: string): boolean =>
    devices.some((c) => {
      if (!c.passes || TRANSFORMERS.has(c.kind) || PLAIN.has(c.kind)) return false;
      if (!PASSES.has(c.kind) && Object.hasOwn(libraryById, c.kind)) return false;
      const rest = new Union();
      for (const x of devices) if (x !== c) for (const [p, q] of x.pairs) rest.join(p, q);
      for (const nets of done) for (const n of nets.slice(1)) rest.join(nets[0], n);
      const apart_ = c.pairs.filter(([p, q]) => rest.of(p) !== rest.of(q));
      rest.join(a, b);
      return apart_.some(([p, q]) => rest.of(p) === rest.of(q));
    });
  const inTransformerFeeder = (a: string, b: string): boolean => {
    if (circuit || at(a) === at(b)) return false;
    const one = (x: string, y: string) => {
      const [behind, to] = [feeds(x), follow(y, null)];
      return !!behind && !!to && 'bus' in to && to.bus !== behind;
    };
    return (one(a, b) || one(b, a)) && !bypasses(a, b);
  };

  const done: string[][] = [];
  const pairIsSafe = (a: string, b: string, asBefore: boolean): boolean => {
    const joined = through.of(a) === through.of(b);
    const loop = asBefore || (joined && inTransformerFeeder(a, b));
    if (joined && !loop) return false;
    const bridged = devices.some((dev) => {
      const by = dev.open || loop ? solid : through;
      const on = (n: string) => dev.pins.some((p) => by.of(p.net) === by.of(n));
      return on(a) && on(b);
    });
    const [ea, eb] = [isEarth(a), isEarth(b)];
    if (bridged || (ea !== null && eb !== null && ea !== eb)) return false;
    if (loop && at(a) === at(b)) return false;
    const [ca, cb] = joined ? [new Set<string>(), new Set<string>()] : [gather('classes', through, a), gather('classes', through, b)];
    if ([...ca].some((x) => [...cb].some((y) => clash(x, y)))) return false;
    for (const of of ['buses', 'sources'] as const) {
      const [x, y] = [gather(of, solid, a), gather(of, solid, b)];
      if (x.size && y.size && !some(x, y)) return false;
    }
    const supplied = (n: string) => gather('buses', through, n).size > 0 && gather('sources', through, n).size > 0;
    return loop || !(supplied(a) && supplied(b));
  };

  /** Pins of one device that are apart stay apart, and so do the busbars and
   *  the sources. */
  const apart = [...devices.map((dev) => dev.pins.map((p) => p.net)), [...facts.buses.keys()], [...facts.sources.keys()]].map(
    (nets) => [...new Set(nets)],
  );
  const keepsApart = (joined: readonly string[][]): boolean => {
    const after = new Union();
    for (const nets of joined) for (const n of nets.slice(1)) after.join(nets[0], n);
    return apart.every((nets) => new Set(nets.map((n) => after.of(n))).size === nets.length);
  };

  return closings.map((closing, k) => {
    const nets = closing.map((ends) => ends.map(net));
    const safe =
      nets.every((ns) => ns.every((a, i) => ns.slice(i + 1).every((b) => pairIsSafe(a, b, !circuit && !!plain[k])))) && keepsApart([...done, ...nets]);
    if (safe) {
      done.push(...nets);
      // The next one is judged with this one closed.
      for (const ns of nets) for (const n of ns.slice(1)) {
        through.join(ns[0], n);
        solid.join(ns[0], n);
      }
    }
    return safe;
  });
}
