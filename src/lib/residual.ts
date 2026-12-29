/**
 * Residual current protection of a circuit: what it has, what is above it, and
 * one more or one less. The breaker of the circuit becomes one that has it, or
 * the device that is drawn for it takes the values.
 *
 * What a new circuit gets by itself (`usualResidual`) is an estimate and for
 * IEC drawings at 230/400 V only. ANSI drawings get none and no hint: GFCI
 * protection goes by the place of the receptacle (NEC 210.8), chargers by
 * NEC 625, and a drawing says neither.
 *
 *  - Sockets: 30 mA for those up to 32 A that ordinary persons use
 *    (IEC 60364-4-41, 411.3.3). Type A is the usual choice, not part of that.
 *  - Charging points: 30 mA each (IEC 60364-7-722, 722.531.3), with type B, or
 *    with type A or F and something that switches off above 6 mA of direct
 *    current, which many chargers have built in. So type A is never wrong.
 */

import type { InternalModel } from '../compiler/internal-model';
import { VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import type { DiagramFile, Element, ParamValue, Wire } from '../model';
import { newJunctionId } from '../store/id-allocator';
import type { BoardSupply } from './add-circuits';
import { autoParamsOf, setAutoParams } from './auto-params';
import type { Circuit } from './circuit-list';
import { givenParam } from './param-labels';
import { deviceAt, entryOf, regionRoot, supplyIndex, treeFrom, type SupplyIndex } from './supply-graph';

export interface Residual {
  /** Milliamps. */
  mA?: number;
  type?: string;
}

/** The names of its values on a device. */
export const RESIDUAL_PARAMS = ['IDn', 'rcdType'] as const;
export const RCBO_KIND = 'gfci-breaker';

const seesResidual = (m: InternalModel, id: string): boolean => !!m.elements.get(id)?.libraryDef?.params?.some((f) => f.name === 'IDn');

/** The device of the circuit that sees residual current. */
export const residualDevice = (m: InternalModel, c: Pick<Circuit, 'ids'>): Element | undefined => {
  const id = c.ids.find((x) => seesResidual(m, x));
  return id === undefined ? undefined : m.elements.get(id)!.element;
};

/** Sockets and chargers: people touch what hangs on them. */
export type Touched = 'socket-outlet' | 'ev-charger';
export const isTouched = (kind: string | undefined): kind is Touched => kind === 'socket-outlet' || kind === 'ev-charger';
export const touchedIn = (m: InternalModel, c: Pick<Circuit, 'loadIds'>): Touched | undefined => {
  const kinds = c.loadIds.map((id) => m.elements.get(id)?.element.kind);
  return kinds.includes('ev-charger') ? 'ev-charger' : kinds.includes('socket-outlet') ? 'socket-outlet' : undefined;
};

/** Where these rules are for: 230/400 V, as IEC countries have it. */
const isUsualBoard = (supply: BoardSupply, ansi: boolean): boolean =>
  !ansi && !supply.high && !supply.dc && !!supply.kv && ((supply.kv >= 0.219 && supply.kv <= 0.241) || (supply.kv >= 0.379 && supply.kv <= 0.416));

/** What a new circuit gets when nobody says anything about it. */
export function usualResidual(kind: string | undefined, supply: BoardSupply, ansi: boolean, { kw, breaker }: { kw?: number; breaker?: number } = {}): Required<Residual> | undefined {
  if (!isTouched(kind) || !isUsualBoard(supply, ansi)) return undefined;
  if (kind === 'ev-charger') {
    // The largest AC connection is 63 A three-phase; above that it is a DC
    // charger or a group of them, and no RCBO of 30 mA is made that large.
    return (breaker ?? 0) > 80 || (kw ?? 0) > 44 ? undefined : { mA: 30, type: 'B' };
  }
  // Outlets above 32 A are not among those.
  if ((breaker ?? 0) > 32 || (kw ?? 0) > 22.2) return undefined;
  return { mA: 30, type: 'A' };
}

/** The devices with residual current protection between a busbar and what
 *  supplies it, the nearest first. Not beyond a transformer: the other side of
 *  one does not see what flows to earth here. */
export function residualAbove(ix: SupplyIndex, busId: string): Element[] {
  const root = regionRoot(ix, busId)?.id;
  const out = new Map<string, Element>();
  for (const r of new Set([...ix.mains, ...(root ? [root] : [])])) {
    const tree = treeFrom(ix, [r]);
    for (let p = entryOf(ix, tree, busId); p !== undefined; p = tree.get(p)?.prev) {
      const id = tree.get(p)?.edge?.dev ?? deviceAt(p);
      const e = id === undefined ? undefined : ix.m.elements.get(id)?.element;
      if (!e) continue;
      if (VOLTAGE_BOUNDARY_KINDS.has(e.kind)) break;
      if (seesResidual(ix.m, e.id)) out.set(e.id, e);
    }
  }
  return [...out.values()];
}

const milliamps = (e: Element): number | undefined => Number(givenParam(e.params, 'IDn')) || undefined;

/** One above that protects persons: 30 mA or less. */
export const coveredAbove = (ix: SupplyIndex, busId: string): Element | undefined => residualAbove(ix, busId).find((e) => (milliamps(e) ?? Infinity) <= 30);

const noteOf = (id: string): string => `rcd:${id}`;
/** What the user decided to leave without is remembered by this, with the other
 *  things that are meant to be so (`meta.healthDismissed`). */
export const residualKey = (c: Pick<Circuit, 'device' | 'ids' | 'id'>): string => noteOf(c.device?.id ?? c.ids[0] ?? c.id);
export const isDecidedWithout = (d: DiagramFile, c: Pick<Circuit, 'device' | 'ids' | 'id'>): boolean => !!d.meta?.healthDismissed?.includes(residualKey(c));

/** Circuits with sockets or a charger, for which nothing on the drawing says
 *  how they are protected; also those that were left so on purpose. */
export function residualOpen(d: DiagramFile, m: InternalModel, supplyOf: (busId: string) => BoardSupply): Circuit[] {
  const ansi = d.meta?.symbolStandard === 'ansi';
  if (ansi) return [];
  const ix = supplyIndex(d, m);
  const quiet = new Map<string, boolean>();
  const isQuiet = (busId: string) => {
    if (!quiet.has(busId)) quiet.set(busId, !m.buses.has(busId) || !isUsualBoard(supplyOf(busId), ansi) || residualAbove(ix, busId).length > 0);
    return quiet.get(busId)!;
  };
  return ix.circuits.filter((c) => touchedIn(m, c) && !residualDevice(m, c) && !isQuiet(c.busId));
}

/** How it can be changed: `swap` its breaker, fill in the `device` there is, or
 *  not at all, where a fuse or a symbol with all its poles stands there. */
export function residualWay(m: InternalModel, c: Pick<Circuit, 'ids' | 'device'>): { way: 'swap' | 'device'; id: string; canGo: boolean } | undefined {
  const own = residualDevice(m, c);
  if (own) {
    // A separate one is taken out of the line; not where it is all there is.
    const pins = m.library.get(own.kind)?.terminals.length;
    return { way: 'device', id: own.id, canGo: own.kind === RCBO_KIND || (pins === 2 && own.id !== c.device?.id) };
  }
  const device = c.device && m.elements.get(c.device.id)?.element;
  return device?.kind === 'breaker' ? { way: 'swap', id: device.id, canGo: true } : undefined;
}

/** What the two kinds of breaker call the same thing by another name. */
const OTHER_NAME = { [RCBO_KIND]: ['Icu', 'Icn'], breaker: ['Icn', 'Icu'] } as const;

/** The same pins in the same places: name, values, wires and position stay. */
function swapped(e: Element, kind: 'breaker' | typeof RCBO_KIND): Element {
  if (e.kind === kind) return e;
  const [from, to] = OTHER_NAME[kind];
  const params: Record<string, ParamValue> = {};
  for (const [name, v] of Object.entries(e.params ?? {})) {
    if (kind === 'breaker' && (name === 'IDn' || name === 'rcdType')) continue;
    params[name === from && e.params?.[to] === undefined ? to : name] = v;
  }
  // The poles stand beside a plain breaker anyway, beside the other on request.
  const { labelParams, ...rest } = e;
  const listed = (labelParams ?? []).filter((n) => !['poles', 'Icn', 'rcdType'].includes(n));
  if (kind === RCBO_KIND) for (const n of ['poles', 'Icn']) if (params[n] !== undefined) listed.push(n);
  return {
    ...rest,
    kind,
    params: Object.keys(params).length ? params : undefined,
    ...(listed.length || labelParams ? { labelParams: listed } : {}),
  };
}

function withNote(d: DiagramFile, key: string, on: boolean): DiagramFile {
  const list = d.meta?.healthDismissed ?? [];
  if (list.includes(key) === on) return d;
  const { healthDismissed: _old, ...rest } = d.meta ?? {};
  const next = on ? [...list, key].sort() : list.filter((k) => k !== key);
  const meta = next.length ? { ...rest, healthDismissed: next } : rest;
  return { ...d, meta: Object.keys(meta).length ? meta : undefined };
}

/** `d` with a joint where the device stood: its wires meet there. */
function withoutDevice(d: DiagramFile, m: InternalModel, id: string): DiagramFile {
  const at = m.layout.get(id)?.at;
  if (!at) return d;
  const joint = newJunctionId(d);
  const { [id]: _gone, ...layout } = d.layout ?? {};
  return {
    ...d,
    elements: d.elements.filter((e) => e.id !== id),
    junctions: [...(d.junctions ?? []), { id: joint, layout: { at: [at[0], at[1]] } }],
    wires: d.wires?.map((w): Wire => {
      if (!w.ends.some((e) => deviceAt(e) === id)) return w;
      // By hand it went to the pin.
      const { path: _path, ...rest } = w;
      return { ...rest, ends: w.ends.map((e) => (deviceAt(e) === id ? joint : e)) as Wire['ends'] };
    }),
    layout,
  };
}

/**
 * `d` with this residual current protection in the circuit; `null`: none, which
 * for sockets and chargers counts as decided. `auto`: it is the usual one, not
 * what somebody chose. The same `d` where the circuit has no place for it.
 */
export function withResidual(d: DiagramFile, m: InternalModel, c: Circuit, want: Residual | null, auto = false): DiagramFile {
  const way = residualWay(m, c);
  const noted = withNote(d, residualKey(c), want === null && !!touchedIn(m, c));
  if (!way) return want === null ? noted : d;
  if (want === null) {
    if (way.way === 'swap') return noted;
    if (!way.canGo) return d;
    if (m.elements.get(way.id)!.element.kind !== RCBO_KIND) return withoutDevice(noted, m, way.id);
  }
  return {
    ...noted,
    elements: noted.elements.map((e) => {
      if (e.id !== way.id) return e;
      const kept = autoParamsOf(e).filter((n) => n !== 'IDn' && n !== 'rcdType');
      if (want === null) return setAutoParams(swapped(e, 'breaker'), kept);
      const o = way.way === 'swap' ? swapped(e, RCBO_KIND) : e;
      const params: Record<string, ParamValue> = { ...o.params };
      if (want.mA !== undefined) params.IDn = want.mA;
      if (want.type) params.rcdType = want.type;
      // Also a type that was in the file but not on the drawing: now it is chosen.
      const says = want.type && d.meta?.symbolStandard !== 'ansi' && !o.labelParams?.includes('rcdType');
      const list = says ? { labelParams: [...(o.labelParams ?? []), 'rcdType'] } : {};
      return setAutoParams({ ...o, params, ...list }, auto ? [...kept, ...RESIDUAL_PARAMS] : kept);
    }),
  };
}

/** Whether its values are the usual ones, chosen by nobody. */
export const isUsual = (e: Element | undefined): boolean => autoParamsOf(e).includes('IDn');
