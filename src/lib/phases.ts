/**
 * Which phase the single-phase circuits of a board are on (`phase` on their
 * protective device), and what that makes of the load on each line. Added up
 * as amounts: single-phase loads of different power factor are not turned
 * against each other, which is slightly on the safe side.
 */

import { LOAD_KINDS, VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import type { Bus, DiagramFile, Element } from '../model';
import type { InternalModel } from '../compiler/internal-model';
import { givenParam } from './param-labels';
import { ampsOf } from './load-calc';
import { needOf, type LoadNeed, type SizingLoad } from './sizing';
import { drawnKva, phasesOf, sizingLoadOf, voltsFor, type SupplyIndex, type Weights } from './supply-graph';
import type { Circuit } from './circuit-list';

export type PhaseNames = readonly [string, string, string];

const SETS: readonly PhaseNames[] = [['L1', 'L2', 'L3'], ['A', 'B', 'C'], ['U', 'V', 'W'], ['R', 'S', 'T']];
const WRITTEN = SETS.map(([a, b, c]) => new RegExp(String.raw`(?<![\p{L}\p{N}])${a}[\s,./|、，-]*${b}[\s,./|、，-]*${c}(?!\p{L})`, 'iu'));

/** The phases as this busbar calls them: "L1 L2 L3 N PE", "A/B/C". One that
 *  does not say has the names its circuits use already, else the usual ones. */
export function phaseNames(d: DiagramFile, bus: Bus | undefined, used: readonly (string | undefined)[] = []): PhaseNames {
  const written = WRITTEN.findIndex((re) => re.test(bus?.name ?? ''));
  if (written >= 0) return SETS[written];
  const inUse = SETS.find((set) => used.some((p) => p && set.includes(p.trim().toUpperCase())));
  return inUse ?? SETS[d.meta?.symbolStandard === 'ansi' ? 1 : 0];
}

/** 0, 1 or 2, whatever the names. */
export function lineOf(phase: string | undefined): 0 | 1 | 2 | undefined {
  const p = phase?.trim().toUpperCase();
  for (const set of SETS) {
    const i = p ? set.indexOf(p) : -1;
    if (i >= 0) return i as 0 | 1 | 2;
  }
  return undefined;
}

export const phaseOf = (e: Element | undefined): string | undefined => {
  const v = givenParam(e?.params, 'phase');
  return v === undefined ? undefined : String(v);
};

/** The device of a circuit that says its phase, and the phases it has. */
function linesOf(m: InternalModel, c: Circuit | undefined, load: Element): { phases?: 1 | 3; line?: 0 | 1 | 2; twoPoles?: boolean } {
  const members = (c?.ids ?? []).flatMap((id) => m.elements.get(id)?.element ?? []);
  const device = c?.device && m.elements.get(c.device.id)?.element;
  const phases = phasesOf(device) ?? phasesOf(load);
  const line = [device, ...members].map((e) => lineOf(phaseOf(e))).find((l) => l !== undefined);
  return { phases, line, twoPoles: /^\s*2/.test(String(device?.params?.poles ?? '')) };
}

export interface LineLoad {
  /** By the names of the busbar. */
  names: PhaseNames;
  /** In A, on each line. */
  amps: [number, number, number];
  /** Single-phase circuits that do not say their phase, or how many phases
   *  they have: with any, the lines are not known. */
  unknown: number;
  /** Single-phase circuits there are at all. */
  single: number;
  /** What hangs on each line, to size by. */
  loads: [SizingLoad[], SizingLoad[], SizingLoad[]];
}

/**
 * What these loads put on each line of a three-phase board. `weight`: the part
 * of a load that counts (demand factors, its own and those of the busbars on the way).
 */
export function lineLoad(ix: SupplyIndex, loads: Iterable<string>, kv: number, bus: Bus | undefined, weight?: Weights): LineLoad {
  const { d, m } = ix;
  const amps: LineLoad['amps'] = [0, 0, 0];
  /** The largest single load on each line, which no simultaneity takes from. */
  const most: LineLoad['amps'] = [0, 0, 0];
  const on: LineLoad['loads'] = [[], [], []];
  const used: (string | undefined)[] = [];
  let [unknown, single] = [0, 0];
  for (const id of loads) {
    const e = m.elements.get(id)?.element;
    if (!e || !LOAD_KINDS.has(e.kind) || ix.standIns.has(id)) continue;
    const c = ix.circuitOf.get(id);
    const at = linesOf(m, c, e);
    if (at.phases !== 3) single++;
    // Between two lines of an American board: neither one phase nor three.
    if (at.phases !== 3 && (at.line === undefined || !at.phases || (at.twoPoles && d.meta?.symbolStandard === 'ansi'))) {
      unknown++;
      continue;
    }
    if (at.phases === 1) used.push(phaseOf(c?.device && m.elements.get(c.device.id)?.element));
    const kva = drawnKva(e);
    if (!kva) continue;
    const to = at.phases === 3 ? ({ volts: kv * 1000, phases: 3 } as const) : ({ volts: voltsFor(d, kv, 1), phases: 1 } as const);
    const full = ampsOf(kva, to.volts, to.phases);
    const demand = weight?.(id) ?? 1;
    for (const i of at.phases === 3 ? ([0, 1, 2] as const) : [at.line!]) {
      amps[i] += full * demand;
      most[i] = Math.max(most[i], full * (weight?.own(id) ?? 1));
      on[i].push({ ...sizingLoadOf(e), at: to, demand });
    }
  }
  for (const i of [0, 1, 2] as const) {
    if (amps[i] >= most[i]) continue;
    const up = most[i] / amps[i];
    on[i] = on[i].map((l) => ({ ...l, demand: l.demand! * up }));
    amps[i] = most[i];
  }
  return { names: phaseNames(d, bus, used), amps, unknown, single, loads: on };
}

/** The lines of a feeder with single-phase circuits behind it; `even` where not
 *  all of them say their phase, undefined where there are none to spread. Not
 *  past a transformer: on its other side the phases are others. */
export function linesBehind(ix: SupplyIndex, loads: Iterable<string>, kv: number | undefined, phases: 1 | 3 | undefined, weight?: Weights): LineLoad | 'even' | undefined {
  if (!kv || phases !== 3) return undefined;
  const kindOf = (id: string) => ix.m.elements.get(id)?.element.kind ?? '';
  const all = [...loads];
  if (all.some((x) => VOLTAGE_BOUNDARY_KINDS.has(kindOf(x)) && kindOf(x) !== 'ct')) return undefined;
  const own = all.map((x) => ix.circuitOf.get(x)?.busId).find((b) => b);
  const lines = lineLoad(ix, all, kv, own ? ix.m.buses.get(own)?.bus : undefined, weight);
  return !lines.single ? undefined : lines.unknown ? 'even' : lines;
}

/** What the lines ask of the device they share: the need of the one that asks
 *  most, and its loads. */
export function hardestLine(ix: SupplyIndex, lines: LineLoad, fuse: boolean): { loads: SizingLoad[]; need: LoadNeed } | undefined {
  const standard = ix.d.meta?.symbolStandard;
  // Every load says what it is connected to.
  const of = lines.loads.map((loads) => ({ loads, need: needOf(loads, { standard, fuse, volts: 400, phases: 3 }) }));
  if (of.some((x) => !x.need)) return undefined;
  return (of as { loads: SizingLoad[]; need: LoadNeed }[]).reduce((a, b) => (b.need.design > a.need.design ? b : a));
}
