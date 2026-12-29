/**
 * What the card and the drawing say about a supply path (`supply.ts`): figures
 * as they are read, the labels, and what stops gathered by circuit. No text of
 * its own: words come from the caller.
 */

import type { InternalModel } from '../compiler/internal-model';
import { LOAD_KINDS } from '../health/roles';
import { decimalText } from '../i18n/number';
import type { DiagramFile } from '../model';
import type { Circuit } from './circuit-list';
import { shownName } from './circuit-list';
import { tableFormat, toCsv } from './csv';
import { deviceAt, entryOf, explore, supplyIndex } from './supply-graph';
import { ampsRounded } from './amps-text';
import { suppliedBy, type MayStay, type OtherSupply, type SuppliedBy, type SuppliedItem, type SupplyLevel, type SupplyRoute } from './supply';

/** Whom to ask about: up from the load of a circuit, down from its device. */
export function asked(circuit: Circuit | null, ids: readonly string[]): { up?: string; down?: string } {
  if (!circuit) return { up: ids[0], down: ids[0] };
  const first = circuit.device?.id ?? circuit.ids[0];
  return { up: circuit.loadIds.length === 1 ? circuit.loadIds[0] : first, down: first };
}

/** A figure with its unit reads left to right, also in the middle of Arabic. */
export const ltr = (s: string): string => `\u2066${s}\u2069`;

const whole = (n: number) => String(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);
/** `n`, never rounded to where it seems to fit in `limit`. */
export function figure(n: number, limit?: number): string {
  const s = whole(n);
  if (limit === undefined || n <= limit || Number(s) > limit) return decimalText(s);
  return decimalText(String(Math.ceil(n * 10 - 1e-6) / 10));
}

/** Part of the rating that is used; undefined where one of the two is open. */
export function loading(l: SupplyLevel): number | undefined {
  if (l.kva !== undefined && l.ratingKVA) return l.kva / l.ratingKVA;
  return l.amps !== undefined && l.rating ? l.amps / l.rating : undefined;
}
export function percent(l: SupplyLevel): string | undefined {
  const p = loading(l);
  return p === undefined ? undefined : `${figure(p * 100, l.over ? 100 : undefined)}%`;
}

export interface Figures {
  text: string;
  /** Some loads have no figure: it is this or more. */
  atLeast: boolean;
  /** Only what it is made for is known. */
  ratingOnly?: true;
}
export function figuresOf(l: SupplyLevel): Figures | null {
  const atLeast = l.known < l.total;
  if (l.amps !== undefined) {
    const own = ampsRounded(l.amps, l.over && l.withMargin === undefined ? l.rating : undefined).toFixed(1);
    return { text: l.rating ? `${own} / ${figure(l.rating)} A` : `${own} A`, atLeast };
  }
  if (l.kva !== undefined && l.ratingKVA) return { text: `${figure(l.kva, l.ratingKVA)} / ${figure(l.ratingKVA)} kVA`, atLeast };
  return l.rating ? { text: `${figure(l.rating)} A`, atLeast: false, ratingOnly: true } : null;
}

/** "P7 Floor 5 offices": the device and what its circuit feeds. */
export const levelName = (l: SupplyLevel): string => (l.feeds && l.feeds !== l.name ? `${l.name} ${l.feeds}` : l.name);

/** Why figures are missing on this way. */
export interface Gaps {
  /** Loads without a power. */
  loads: { id: string; name: string }[];
  /** Loads there are, but no voltage or phases to turn kW into A. */
  voltage: boolean;
  /** A voltage in V that stands where kV belong. */
  typedVolts?: number;
  /** Several supplies, and nobody can tell who carries what: `unknown`. Or
   *  transformers side by side, and their shares go by their ratings. */
  shared?: 'unknown' | 'byRating';
  /** No poles are given: worked out as three-phase. */
  phases: boolean;
}
export function gapsOf(d: DiagramFile, m: InternalModel, route: SupplyRoute): Gaps {
  const short = [...route.levels].reverse().find((l) => l.known < l.total);
  let loads: Gaps['loads'] = [];
  if (short) {
    const seen = new Set<string>();
    const own = m.elements.get(short.loadId ?? short.id)?.element;
    const s = suppliedBy(d, m, short.id);
    loads = [...s.mayStay, ...s.off, ...s.offWithOther].filter((x) => x.kw === undefined && !x.noLoad && !seen.has(x.id) && seen.add(x.id));
    if (!loads.length && own && LOAD_KINDS.has(own.kind)) loads = [{ id: own.id, name: shownName(own) }];
  }
  // Of a transformer with two lower sides kVA are all there is to say.
  const without = route.levels.filter((l) => l.amps === undefined && l.kind !== 'bus' && m.elements.get(l.id)?.element.kind !== 'transformer-3w');
  const ix = supplyIndex(d, m);
  const typedVolts = route.ids.flatMap((id) => ix.points.get(id) ?? [id]).map(ix.typedVolts).find((v) => v !== undefined);
  const shares = route.active ? route.levels.filter((l) => l.shared) : [];
  return {
    loads: loads.map(({ id, name }) => ({ id, name })),
    voltage: typedVolts === undefined && route.active && without.some((l) => l.known > 0 && !l.shared),
    ...(typedVolts !== undefined ? { typedVolts } : {}),
    ...(shares.length ? { shared: shares.some((l) => l.amps !== undefined || l.kva !== undefined) ? ('byRating' as const) : ('unknown' as const) } : {}),
    // High voltage and transformers are three-phase anyway.
    phases: route.levels.some((l) => l.phasesAssumed && l.amps !== undefined && (l.kind === 'device' || l.kind === 'load') && (l.volts ?? 0) <= 1000),
  };
}

/** Whether any figure on this way was worked out, and not only read. */
export const calculated = (route: SupplyRoute): boolean =>
  (!!route.drop && !route.drop.open) ||
  route.levels.some((l) => {
    const f = figuresOf(l);
    return !!f && !f.ratingOnly;
  });

// ── what stops, by circuit ──────────────────────────────────────────────

export interface StopGroup {
  /** To go to: the device of the circuit, or the load itself. */
  id: string;
  name: string;
  kw: number;
  known: number;
  /** The loads there are, on this circuit and the boards behind it. */
  items: SuppliedItem[];
  sheets: number[];
}

/** The loads by the first circuit they hang on below `id`: a floor board is
 *  one line, not its forty sockets. */
export function byCircuit(d: DiagramFile, m: InternalModel, id: string, items: readonly SuppliedItem[]): StopGroup[] {
  if (!items.length) return [];
  const ix = supplyIndex(d, m);
  const wire = ix.points.has(id) || ix.edges.has(id) ? undefined : d.wires?.find((w) => w.id === id);
  const tree = explore(ix, wire ? wire.ends : [id]);
  const own = ix.circuitOf.get(id);
  const groups = new Map<string, StopGroup>();
  for (const item of items) {
    let top: Circuit | undefined;
    for (let p = entryOf(ix, tree, item.id); p !== undefined; p = tree.get(p)!.prev) {
      const c = ix.circuitOf.get(deviceAt(p) ?? p);
      if (c && c !== own) top = c;
    }
    const key = top?.id ?? item.id;
    let g = groups.get(key);
    if (!g) {
      const device = top?.device?.id;
      const e = device ? m.elements.get(device)?.element : undefined;
      const name = [e && shownName(e), top?.load ?? (e ? undefined : item.name)].filter(Boolean).join(' ');
      groups.set(key, (g = { id: device ?? item.id, name: name || item.name, kw: 0, known: 0, items: [], sheets: [] }));
    }
    g.items.push(item);
    if (item.kw !== undefined) {
      g.kw += item.kw;
      g.known++;
    }
    if (item.sheetIndex !== undefined && !g.sheets.includes(item.sheetIndex)) g.sheets.push(item.sheetIndex);
  }
  // As the circuits stand on the busbar, whatever way the walk took.
  const order = new Map(ix.circuits.map((c, i) => [c.id, i]));
  return [...groups].sort(([a], [b]) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity) || 0).map(([, g]) => g);
}

export const kwText = (kw: number): string => `${decimalText(String(kw >= 100 ? Math.round(kw) : Math.round(kw * 10) / 10))} kW`;

/** Loads the drawing says the same about. In `mayStay` that is why they may
 *  stay on, else what other supply there is. */
export type AffectedGroup =
  | ({ kind: 'mayStay'; items: SuppliedItem[] } & MayStay)
  | { kind: 'off'; items: SuppliedItem[] }
  | { kind: 'offWithOther'; items: SuppliedItem[]; others: OtherSupply[] };

/** What may stay on comes first: that is what somebody could be hurt by. */
export function affectedGroups(s: SuppliedBy): AffectedGroup[] {
  const out = new Map<string, AffectedGroup>();
  const add = (g: AffectedGroup) => {
    const { items, ...same } = g;
    const key = JSON.stringify(same);
    const was = out.get(key);
    if (was) was.items.push(...items);
    else out.set(key, g);
  };
  for (const x of s.mayStay) add({ kind: 'mayStay', items: [x], still: x.still, unset: x.unset, ...(x.auto ? { auto: x.auto } : {}) });
  for (const x of s.off) add({ kind: 'off', items: [x] });
  for (const x of s.offWithOther) add({ kind: 'offWithOther', items: [x], others: x.others });
  return [...out.values()];
}

/** The list as a table for Excel. `above`: what it is about and what to mind,
 *  a line each, for the page to say so when it is printed. */
export function affectedCsv(
  groups: readonly AffectedGroup[],
  { above, head, said, noPower, noLoad }: { above: readonly string[]; head: readonly string[]; said: (g: AffectedGroup) => string; noPower: string; noLoad: string },
  nameOf: (id: string) => string,
): string {
  const rows = groups.flatMap((g) =>
    g.items.map((x) => [
      x.deviceId ? nameOf(x.deviceId) : '',
      x.noLoad && x.id === x.deviceId ? '' : x.name,
      x.sheetIndex === undefined ? '' : String(x.sheetIndex + 1),
      x.noLoad ? noLoad : x.kw === undefined ? noPower : Math.round(x.kw * 100) / 100,
      said(g),
    ]),
  );
  return toCsv([...above.map((n) => [n]), [], ...(rows.length ? [head, ...rows] : [])], tableFormat());
}
