/**
 * Which cables the wires of a drawing are, and how long. One rule for the
 * material list, the length of a circuit in its table, and the voltage drop.
 *
 * Every piece counts, and lengths add up, unless pieces are clearly one cable
 * that was entered more than once:
 *
 *  - at a bend (a joint with these two wires and nothing else on it), over a
 *    pair of arrows to another sheet, or over the link of a board to what
 *    feeds it (`fedFrom`), where size and length agree or one of the two
 *    leaves them open;
 *  - at a switching or protective device in the line (a contactor, an overload
 *    relay, an isolator) or a current transformer, only where the same length
 *    stands on both sides, and the list says so (`bothSides`). A piece without
 *    a length there is a cable without a length;
 *  - at a load, the wire to a separate neutral or earth bar with the text and
 *    length of the one that feeds it: a core of that cable, if it has several.
 *
 * A cable ends where the line branches, at a load or a socket in a chain, a
 * UPS, a drive, a transformer, a meter, a panel and a busbar. A piece without
 * a length there is a cable without a length.
 *
 * `joinsOf` finds those places, `cablesAlong` is the rule. The cores of a
 * circuit diagram are put together in `cable-list.ts`.
 */

import type { InternalModel } from '../compiler/internal-model';
import { LOAD_KINDS, ORIGIN_KINDS, SERIES_PINS } from '../health/roles';
import type { DiagramFile, ParamValue, SymbolStandard, Wire } from '../model';
import { wireParams } from '../model/wire-params';
import { isFeedingBus } from './circuit-branches';
import { isContinuation } from './kind-families';
import { givenParam, paramLines } from './param-labels';

/** "3 g 2,5 mm²", "3G2.5" and "3×2.5", "3x2,5" each read the same. */
export const plainCable = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/mm\s*(?:\^?\s*2)?(?![a-z])/g, '')
    .replace(/(\d),(?=\d)/g, '$1.')
    .replace(/(\d|\))\s*[×х*]\s*(?=\d|\()/g, '$1x')
    .replace(/\s+/g, '');

/** Entered as a number, or as text of an older file: "10 m", "12,5". */
export function metresOf(v: ParamValue | undefined): number | undefined {
  // "1,500" may be either.
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*m?\s*$/i.exec(String(v ?? ''));
  if (!m || /^[1-9]\d{0,2},\d{3}$/.test(m[1])) return undefined;
  const n = Number(m[1].replace(',', '.'));
  return n > 0 ? n : undefined;
}

export const lengthOfWire = (w: Pick<Wire, 'params'>): number | undefined => metresOf(givenParam(w.params, 'length'));

/** What stands there as the length: metres, or the text of what cannot be read
 *  as such ("150 ft"), which is still not the same as nothing. */
export const lengthGiven = (w: Pick<Wire, 'params'>): number | string | undefined => {
  const v = givenParam(w.params, 'length');
  return v === undefined ? undefined : (metresOf(v) ?? String(v).trim().toLowerCase());
};

/** Older drawings have the cable as the label of the wire. */
const LABEL_SIZE = /\d\s*mm(?![a-z])|\d\s*mm[²2]|\bawg\b|\bkcmil\b|(?:^|\s)#\d+\s*(?:cu|al|awg)\b|\d\s*[x×]\s*\d|\b\d+\s*g\s*\d/i;

/** What a wire says it is, without its length. Empty: nothing. */
export function cableText(w: Wire, standard: SymbolStandard | undefined): string {
  const shown = wireParams(standard).filter((f) => f.name !== 'length').map((f) => ({ ...f, showOnCanvas: true }));
  const own = paramLines(shown, { params: w.params, labelParams: shown.map((f) => f.name) }).join(' ');
  return own || (LABEL_SIZE.test(w.label ?? '') ? w.label!.trim().replace(/\s*[\r\n]+\s*/g, ' ') : '');
}

/**
 * How many cores a cable has by its size: "4G2.5", "3x95+1x50", "3+N+PE",
 * "4/C 10 AWG", "3#4/0", "2x(4x95)". Undefined where it does not say.
 */
export function coresIn(size: string): number | undefined {
  const s = size.normalize('NFKC').toLowerCase().replace(/[×х*]/g, 'x').replace(/(\d),(?=\d)/g, '$1.');
  // "2x(3x70+1x35)", "2x(4x(1x35))": as often all that is in the brackets.
  const all = /^\s*(\d+)\s*x\s*\(((?:[^()]|\([^()]*\))+)\)\s*(\+.*|\/.*)?$/.exec(s);
  if (all) {
    const [one, more] = [coresIn(all[2]), all[3]?.startsWith('+') ? coresIn(`1x1${all[3]}`) : 1];
    return one && more ? Number(all[1]) * one + more - 1 : undefined;
  }
  const sets = Number(/^\s*\(?\s*(\d+)\s*\)?\s*(?:sets?|runs?)\b/.exec(s)?.[1] ?? /^\s*\(\s*(\d+)\s*\)/.exec(s)?.[1] ?? /^\s*(\d+)\s*-\s*(?=\d+\s*(?:\/\s*c|#))/.exec(s)?.[1] ?? 1);
  let total = 0;
  for (const [i, term] of s.split('+').entries()) {
    const twice = /(?<![\d.\p{L}])(\d+)\s*x\s*\(?\s*(\d+)\s*[xg]\s*\d/u.exec(term);
    const once = /(?<![\d.\p{L}])(\d+)\s*(?:[xg]\s*(?=\d)|\/\s*c\b|c(?=\s*(?:-|#|\d|awg|$))|#\s*\d)/u.exec(term);
    if (twice) total += Number(twice[1]) * Number(twice[2]);
    else if (once) total += Number(once[1]);
    else if (/^\s*(?:n|pen?|e|g|gnd)(?:\b|\d)/.test(term)) total += 1;
    // "3+1" are cores, and "3x95+50" is one of 50 mm².
    else if (/^\s*\d\s*(?:x|$)/.test(term) && s.includes('+') && !(i && /[x#]\s*\d/.test(s))) total += Number.parseInt(term, 10);
    else if (i && total && /^\s*#?\d/.test(term)) total += 1;
    else return undefined;
  }
  return total ? sets * total : undefined;
}

/** By its size, or by the label of older drawings. */
export function coresOf(w: Pick<Wire, 'params' | 'label'>): number | undefined {
  const size = givenParam(w.params, 'size');
  return coresIn(String(size ?? w.label ?? ''));
}

export interface CableRun {
  /** As it is written the first time; empty where only a length is given. */
  spec: string;
  wires: Wire[];
  meters?: number;
  /** The same length stood on both sides of a device, and counts once. */
  bothSides?: true;
  /** Several wires side by side, and how many cores the cable has is not said:
   *  taken as one. */
  coresOpen?: true;
}

/** What can be between two pieces of one cable. */
export interface Join {
  to: string;
  by: 'bend' | 'device' | 'link' | 'core';
}
export type Joins = ReadonlyMap<string, readonly Join[]>;

/** Devices that a cable is drawn through. */
const IN_LINE: ReadonlySet<string> = new Set([
  'breaker', 'breaker-3p', 'mcb-1pn', 'gfci-breaker', 'recloser', 'motor-breaker-3p', 'motor-starter',
  'fuse', 'fuse-3p', 'fuse-switch-disconnector', 'rcd', 'rcd-4p',
  'disconnector', 'dc-disconnector', 'load-switch', 'switch-disconnector-3p',
  'contactor', 'contactor-2p', 'contactor-3p', 'thermal-overload', 'overload-relay-3p', 'ct',
]);

const joined = new WeakMap<DiagramFile, { m: InternalModel; joins: Joins }>();
export function joinsOf(d: DiagramFile, m: InternalModel): Joins {
  const was = joined.get(d);
  if (was?.m === m) return was.joins;
  const joins = findJoins(m, (d.wires ?? []).filter((w) => m.wireRenders.has(w.id)));
  joined.set(d, { m, joins });
  return joins;
}

function findJoins(m: InternalModel, wires: readonly Wire[]): Joins {
  const out = new Map<string, Join[]>();
  const put = (a: Wire, b: Wire, by: Join['by']) => {
    for (const [x, y] of [[a, b], [b, a]]) out.set(x.id, [...(out.get(x.id) ?? []), { to: y.id, by }]);
  };
  const kindOf = (id: string) => m.elements.get(id)?.element.kind ?? '';
  const at = new Map<string, Wire[]>();
  for (const w of wires) for (const p of new Set(w.ends.map((e) => pointOf(m, e)))) at.set(p, [...(at.get(p) ?? []), w]);
  for (const [p, [a, b, more]] of at) {
    if (LOAD_KINDS.has(kindOf(p))) {
      const on = at.get(p)!;
      const back = on.filter((w) => w.ends.some((e) => m.buses.has(e) && !isFeedingBus(m, e)));
      const feeds = on.filter((w) => !back.includes(w));
      if (feeds.length === 1) for (const w of back) out.set(w.id, [...(out.get(w.id) ?? []), { to: feeds[0].id, by: 'core' }]);
    }
    if (!b || more || m.buses.has(p)) continue;
    if (p.startsWith('~')) put(a, b, 'link');
    else if (m.junctions.has(p)) put(a, b, 'bend');
    else if (IN_LINE.has(kindOf(p)) && a.ends.find((e) => ownerOf(e) === p) !== b.ends.find((e) => ownerOf(e) === p)) put(a, b, 'device');
  }
  // The far end of what goes out of a device or comes to it: away from the
  // busbar, as long as nothing branches off.
  const endAt = (id: string): Wire | undefined => {
    const own = at.get(id) ?? [];
    if (own.length === 1 && !SERIES_PINS[kindOf(id)]) return own[0];
    const ways = own.flatMap((first) => {
      const seen = new Set([id]);
      for (let w = first, from = id; ; ) {
        const next: string | undefined = w.ends.map((e) => pointOf(m, e)).find((x) => x !== from);
        if (next === undefined || seen.has(next) || m.buses.has(next)) return [];
        const on: Wire[] = at.get(next)!.filter((x) => x !== w);
        if (!on.length) return [w];
        if (on.length > 1) return [];
        seen.add(next);
        [w, from] = [on[0], next];
      }
    });
    return ways.length === 1 ? ways[0] : undefined;
  };
  const linked = new Set<Wire>();
  for (const [id, { element }] of m.elements) {
    if (typeof element.fedFrom !== 'string' || !m.elements.has(element.fedFrom)) continue;
    const [a, b] = [endAt(element.fedFrom), endAt(id)];
    if (!a || !b || a === b || linked.has(a) || linked.has(b)) continue;
    linked.add(a).add(b);
    put(a, b, 'link');
  }
  return out;
}

/** The cables of these wires, those of them that are one put together. */
export function cablesAlong(wires: readonly Wire[], standard: SymbolStandard | undefined, joins: Joins): CableRun[] {
  const byId = new Map(wires.map((w) => [w.id, w]));
  const nextTo = (w: Wire) => (joins.get(w.id) ?? []).filter((j) => j.by !== 'core' && byId.has(j.to));
  const done = new Set<string>();
  const runs: CableRun[] = [];
  /** Wires that are only another core of the one that feeds the load. */
  const cores = new Map<string, Wire[]>();
  for (const w of wires) {
    const main = byId.get((joins.get(w.id) ?? []).find((j) => j.by === 'core')?.to ?? '');
    const text = cableText(w, standard);
    if (!main || !text || plainCable(text) !== plainCable(cableText(main, standard)) || lengthGiven(w) !== lengthGiven(main) || !(coresOf(w)! > 1)) continue;
    cores.set(main.id, [...(cores.get(main.id) ?? []), w]);
    done.add(w.id);
  }
  const follow = (first: Wire) => {
    let run: (CableRun & { key: string; given?: number | string }) | undefined;
    let device = false;
    for (let w: Wire | undefined = first; w; ) {
      done.add(w.id);
      const spec = cableText(w, standard);
      const key = plainCable(spec);
      const meters = lengthOfWire(w);
      const given = lengthGiven(w);
      if (spec || given !== undefined) {
        const same = run && (!run.key || !key || run.key === key) && (run.given === given ? !device || given !== undefined : !device && (run.given === undefined || given === undefined));
        if (run && same) {
          run.wires.push(w);
          if (device) run.bothSides = true;
          if (!run.key) [run.spec, run.key] = [spec, key];
          if (meters !== undefined) run.meters = meters;
          run.given ??= given;
        } else {
          run = { spec, key, given, wires: [w], ...(meters !== undefined ? { meters } : {}) };
          runs.push(run);
        }
        device = false;
      }
      const on: Join | undefined = nextTo(w).find((j) => !done.has(j.to));
      device ||= on?.by === 'device';
      w = on && byId.get(on.to);
    }
  };
  // From the ends of each line, and then what goes round.
  for (const ends of [true, false]) for (const w of wires) if (!done.has(w.id) && (!ends || nextTo(w).length < 2)) follow(w);
  const at = new Map(wires.map((w, i) => [w.id, i]));
  return runs
    .map((r) => {
      const { key: _key, given: _given, ...run } = r as CableRun & { key: string; given?: unknown };
      return { ...run, wires: run.wires.flatMap((w) => [w, ...(cores.get(w.id) ?? [])]).sort((a, b) => at.get(a.id)! - at.get(b.id)!) };
    })
    .sort((a, b) => at.get(a.wires[0].id)! - at.get(b.wires[0].id)!);
}

/** All of it, the parts of different size one after the other. */
export function metresAlong(runs: readonly CableRun[]): number | undefined {
  const known = runs.flatMap((r) => r.meters ?? []);
  return known.length ? round(known.reduce((a, b) => a + b, 0)) : undefined;
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;

interface Tree {
  /** Of each wire, the one before it on the way from the root. */
  before: Map<string, string | undefined>;
  /** At the end of a way. */
  ends: string[];
}

export const ownerOf = (end: string) => end.split('.')[0];
/** What a wire ends at. Arrows of one name are one point. */
function pointOf(m: InternalModel, end: string): string {
  const id = ownerOf(end);
  const kind = m.elements.get(id)?.element.kind;
  return kind && isContinuation(kind) ? `~${m.terminalToNode.get(end) ?? id}` : id;
}

/** The wires as ways from `roots` on. */
function treeOf(m: InternalModel, wires: readonly Wire[], roots: readonly string[]): Tree {
  const point = (end: string) => pointOf(m, end);
  const at = new Map<string, Wire[]>();
  for (const w of wires) for (const p of new Set(w.ends.map(point))) at.set(p, [...(at.get(p) ?? []), w]);
  const before = new Map<string, string | undefined>();
  const parents = new Set<string>();
  const go = (root: string) => {
    const seen = new Set([root]);
    const queue: [string, string | undefined][] = [[root, undefined]];
    for (const [p, from] of queue) {
      for (const w of at.get(p) ?? []) {
        if (before.has(w.id)) continue;
        before.set(w.id, from);
        if (from) parents.add(from);
        const next = w.ends.map(point).find((x) => x !== p);
        // Nothing goes on behind a busbar.
        if (next === undefined || seen.has(next) || m.buses.has(next)) continue;
        seen.add(next);
        queue.push([next, w.id]);
      }
    }
  };
  for (const r of roots) if (at.has(r)) go(r);
  const first = (test: (p: string) => boolean) => [...at.keys()].find((p) => test(p) && at.get(p)!.some((w) => !before.has(w.id)));
  for (;;) {
    const root =
      first((p) => ORIGIN_KINDS.has(m.elements.get(p)?.element.kind ?? '')) ??
      first((p) => !m.buses.has(p) && at.get(p)!.length === 1) ??
      first(() => true);
    if (root === undefined) break;
    go(root);
  }
  return { before, ends: wires.map((w) => w.id).filter((id) => !parents.has(id)) };
}

/** From the root to a wire. */
function wayTo(tree: Tree, id: string): string[] {
  const way: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = tree.before.get(at)) way.push(at);
  return way.reverse();
}

/** A circuit from its busbar to its loads. Its length is that of the longest
 *  way (`way`): what the load at the far end has before it. `blank`: the cables
 *  that have no length yet, any of which may make it longer. */
export function cablesOfCircuit(
  d: DiagramFile,
  m: InternalModel,
  c: { busId: string; wires: readonly Wire[] },
  joins = joinsOf(d, m),
): { runs: CableRun[]; way: CableRun[]; blank: CableRun[]; meters?: number } {
  const tree = treeOf(m, c.wires, [c.busId]);
  const runs = cablesAlong(c.wires, d.meta?.symbolStandard, joins);
  let best: { way: CableRun[]; meters?: number } = { way: [] };
  for (const id of tree.ends) {
    const on = new Set(wayTo(tree, id));
    const way = runs.filter((r) => r.wires.some((w) => on.has(w.id)));
    const meters = metresAlong(way);
    if (meters !== undefined && !(best.meters! >= meters)) best = { way, meters };
  }
  // The neutral from a load to its bar is not on the way there.
  const back = (w: Wire) => (joins.get(w.id) ?? []).some((j) => j.by === 'core');
  return { runs, blank: runs.filter((r) => r.meters === undefined && !r.wires.every(back)), ...best };
}

/** In m. `open`: that is only the part that is known, for one of its cables
 *  has no length. */
export function lengthOfCircuit(d: DiagramFile, m: InternalModel, c: { busId: string; wires: readonly Wire[] }): { meters?: number; open?: true } {
  if (!c.wires.some((w) => lengthOfWire(w) !== undefined)) return {};
  const { meters, blank } = cablesOfCircuit(d, m, c);
  return meters === undefined ? {} : { meters, ...(blank.length ? { open: true as const } : {}) };
}

/**
 * What to enter on which wires for a circuit to be `metres` long: everywhere
 * the cable has its length already, or on `wire`. With several cables one
 * after the other the longest takes the difference, and one that has no length
 * yet takes what the others leave of it. Null when that cannot be: the others
 * are longer than that alone, or another way is, or several have none.
 */
export function lengthsFor(
  d: DiagramFile,
  m: InternalModel,
  c: { busId: string; wireIds: readonly string[] },
  wire: string,
  metres: number | undefined,
): Map<string, number | undefined> | null {
  const own = new Set(c.wireIds);
  const wiresOf = (x: DiagramFile) => ({ busId: c.busId, wires: (x.wires ?? []).filter((w) => own.has(w.id)) });
  const { runs, way, meters, blank } = cablesOfCircuit(d, m, wiresOf(d));
  const written = (r: CableRun) => r.wires.filter((w) => givenParam(w.params, 'length') !== undefined).map((w) => w.id);
  if (metres === undefined) return meters === undefined ? new Map([[wire, undefined]]) : new Map(runs.filter((r) => r.meters !== undefined).flatMap(written).map((id) => [id, undefined]));
  // The wires are the same, and so is what joins them.
  const fits = (lengths: Map<string, number | undefined>) => {
    const now = cablesOfCircuit(d, m, wiresOf(withLengths(d, lengths)), joinsOf(d, m));
    return now.meters === metres && !now.blank.length ? lengths : null;
  };
  // Nothing yet: on the one wire, or on each piece of the line where they are
  // one after the other, as a cable through a switch that is entered twice.
  if (meters === undefined) return fits(new Map([[wire, metres]])) ?? fits(new Map(blank.map((r) => [r.wires[0].id, metres])));
  if (blank.length) {
    // One that says "150 ft" is not to be written over.
    const [open, more] = blank;
    if (more || metres <= meters || open.wires.some((w) => lengthGiven(w) !== undefined)) return null;
    const at = open.wires[0].id;
    const before = cablesOfCircuit(d, m, wiresOf(withLengths(d, new Map([[at, metres]]))), joinsOf(d, m)).meters!;
    return fits(new Map([[at, round(metres - (before - metres))]]));
  }
  const longest = way.filter((r) => r.meters !== undefined).reduce((a, b) => (b.meters! > a.meters! ? b : a));
  const length = round(metres - (meters - longest.meters!));
  if (length <= 0) return null;
  return fits(new Map(written(longest).map((id) => [id, length])));
}

/** The drawing with these lengths on its wires. */
export function withLengths(d: DiagramFile, lengths: ReadonlyMap<string, number | undefined>): DiagramFile {
  return {
    ...d,
    wires: d.wires?.map((w) => {
      if (!lengths.has(w.id)) return w;
      const { length: _old, ...rest } = w.params ?? {};
      const metres = lengths.get(w.id);
      const params: Record<string, ParamValue> = metres === undefined ? rest : { ...rest, length: metres };
      return { ...w, params: Object.keys(params).length ? params : undefined };
    }),
  };
}
