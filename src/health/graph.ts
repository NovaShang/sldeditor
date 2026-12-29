/**
 * The drawing as the health check walks it: which device touches which
 * conductor, what passes the supply on, what a load draws. The supply trace
 * (`lib/supply.ts`) reads the same tables, so that the two never disagree.
 */

import type { InternalModel, ResolvedElement } from '../compiler/internal-model';
import type { Element, ParamValue } from '../model';
import { LOAD_KINDS, ORIGIN_KINDS, SERIES_PINS } from './roles';

/** A plain number, also one stored as text. */
export function num(v: ParamValue | undefined): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*$/.exec(v);
    if (m) return Number(m[1]);
  }
  return undefined;
}

/** The factor a busbar (how much of its load runs at the same time) or a load
 *  (how much of its rating it takes) gives; 1 where there is none. Only for
 *  what is added up above it: the circuit itself is there for the full load. */
export function demandOf(params: Record<string, ParamValue> | undefined): number {
  const v = readFactor(params?.demand);
  return typeof v === 'number' ? v : 1;
}

/** A factor as it is stored: a number above 0 up to 1, also as "50 %" or
 *  "0,5". Undefined where there is none; `null` where it cannot be one: 80 may
 *  be 80 % or a slip, and is not guessed at. */
export function readFactor(v: ParamValue | null | undefined): number | null | undefined {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return undefined;
  const m = /^(\d*[.,]?\d+)\s*([%٪]?)$/.exec(String(v).normalize('NFKC').trim());
  if (!m) return null;
  const n = Number(m[1].replace(',', '.')) / (m[2] ? 100 : 1);
  return n > 0 && n <= 1 ? n : null;
}

/** "10/0.4", "10kV/0.4kV", "11000/415", "13.8/0.48 kV" → [hv, lv] in kV.
 *  Unit-less numbers are read as kV unless ≥ 1000 — so "380/220" comes back
 *  as kV here, and the caller also tries it as volts. */
export function parseRatio(text: string): [number, number] | null {
  const m = /(\d+(?:\.\d+)?)\s*(kV|V)?[^/\d]*\/\s*(\d+(?:\.\d+)?)\s*(kV|V)?/i.exec(text);
  if (!m) return null;
  const tail = /\b(kV|V)\b/i.exec(text.slice(m.index + m[0].length))?.[1];
  const toKV = (v: number, unit?: string) =>
    unit ? (unit.toLowerCase() === 'v' ? v / 1000 : v) : v >= 1000 ? v / 1000 : v;
  const u2 = m[4] ?? tail;
  const u1 = m[2] ?? u2;
  let a = toKV(Number(m[1]), u1);
  let b = toKV(Number(m[3]), u2);
  // No units at all and one side in the thousands: both sides are volts
  // ("11000/415"), not 11 kV over 415 kV.
  if (!u1 && !u2 && Math.max(Number(m[1]), Number(m[3])) >= 1000) {
    a = Number(m[1]) / 1000;
    b = Number(m[3]) / 1000;
  }
  if (!(a > 0 && b > 0)) return null;
  return a >= b ? [a, b] : [b, a];
}

export const KW_PER_HP = 0.7457;

/** Of a load, or what is taken where the drawing does not say. A vehicle
 *  charger has a power factor of nearly 1. */
export function cosphiOf(e: Element, kind: string): number {
  const pf = num(e.params?.cosphi);
  return pf && pf > 0 && pf <= 1 ? pf : kind === 'heater' || kind === 'ev-charger' ? 1 : 0.9;
}

type Resolved = Pick<ResolvedElement, 'element' | 'libraryDef'> | undefined;

/** The symbol of a supply that is linked to a circuit of this drawing: the end
 *  of the line from there, and no supply of its own. A generator stays one. */
export function isLinkedSource(m: InternalModel, id: string): boolean {
  const e = m.elements.get(id)?.element;
  return !!e?.fedFrom && e.fedFrom !== id && m.elements.has(e.fedFrom) && (e.kind === 'grid-source' || e.kind === 'supply-3ph' || e.kind.startsWith('custom:'));
}

/** Earthing gear and arresters do not carry the supply on to what is behind. */
export function endsSupply(re: Resolved): boolean {
  const kind = re?.element.kind ?? '';
  return (
    !SERIES_PINS[kind] &&
    (re?.libraryDef?.category === 'grounding' || ['earth', 'earthing-switch', 'arrester'].includes(kind))
  );
}

/** Loads are where it ends; whatever else there is passes it on. */
export function passesSupply(re: Resolved): boolean {
  const kind = re?.element.kind ?? '';
  return ORIGIN_KINDS.has(kind) || (!LOAD_KINDS.has(kind) && !endsSupply(re));
}

/** A socket or heater with a wire on both pins: the line goes on through it, to
 *  the next one, but not to a busbar: a board behind a heater has no supply.
 *  A motor with two has two feeds, not a line through it. */
export function loopsOn(re: Resolved, wired: readonly (string | undefined)[]): boolean {
  const kind = re?.element.kind ?? '';
  return LOAD_KINDS.has(kind) && !kind.endsWith('motor') && new Set(wired.filter(Boolean)).size > 1;
}

/** Rated power of a load with the apparent power that goes with it, at full
 *  load; null when the drawing does not say. */
export function ratingOfLoad(e: Element): { kw: number; kva: number } | null {
  const k = e.kind;
  const p = num(e.params?.P);
  if (p === undefined || !(p > 0)) {
    // A motor rated in horsepower, where the drawing says so.
    const hp = k.endsWith('-motor') && e.labelParams?.includes('hp') ? num(e.params?.hp) : undefined;
    if (!hp || !(hp > 0)) return null;
    const kw = hp * KW_PER_HP;
    return { kw, kva: kw / cosphiOf(e, k) };
  }
  // load.P is MW, the rest kW. Motors and EV chargers had no P before
  // 2026-10-24 and the AI sometimes wrote one in MW (0.0075 for 7.5 kW);
  // nothing in those kinds is rated under 50 W, so read that as MW.
  const legacyMW = (k.endsWith('-motor') || k === 'ev-charger') && p < 0.05;
  const kw = k === 'load' || legacyMW ? p * 1000 : p;
  return { kw, kva: kw / cosphiOf(e, k) };
}

/** Where the busbars are: a chain of loads does not feed one. */
export function barNodes(m: InternalModel): Set<string> {
  const ends = [...m.buses.keys(), ...[...m.elements].flatMap(([id, re]) => (re.element.kind === 'busbar' ? (m.elementToTerminals.get(id) ?? []) : []))];
  return new Set(ends.flatMap((e) => m.terminalToNode.get(e) ?? []));
}

export interface Graph {
  /** device id → node ids its wired pins sit on (pin order kept, may repeat). */
  devNodes: Map<string, (string | undefined)[]>;
  /** node id → device ids touching it. */
  nodeDevs: Map<string, string[]>;
  /** bus id → node id. */
  busNode: Map<string, string>;
}

/**
 * A name that marks protective earth / earthing: "PE", "PE bar", "C1 cabin
 * PE", "MET", "Earth bar", "Tierra", "Земля", "接地排". Matched as a whole
 * word, so "PEN" counts but "PEDESTAL" or "open" do not. A bar named after all
 * its conductors ("L1 L2 L3 N PE", "3P+N+PE") carries the supply.
 */
const EARTH_WORD =
  /(?<![\p{L}\p{N}])(pe|pen|met|meb|cpc|earth\w*|ground\w*|gnd|terra|tierra|terre|erde|erdung|aterramento|puesta a tierra|mise à la terre|земл\p{L}*|заземл\p{L}*|пэ|אדמה|הארקה|ارت|زمین|أرضي|تأريض)(?![\p{L}\p{N}])|接地|地线|地排|保护地|等电位|アース/iu;

const PHASES = /(?<![\p{L}\p{N}])(l[123]?|3(p|l|n|ph|~)|abc)(?![\p{L}\p{N}])/iu;

export function isEarthName(name: string | undefined): boolean {
  return !!name && EARTH_WORD.test(name) && !PHASES.test(name);
}

export function buildGraph(m: InternalModel): Graph {
  const devNodes = new Map<string, (string | undefined)[]>();
  const nodeDevs = new Map<string, string[]>();
  for (const [id] of m.elements) {
    // PE / N pins (`auxTerminals`) are left out of the graph: a PE net is
    // never a supply path, and the neutral bar every circuit shares would
    // otherwise join all of them into one supply and one voltage zone (an
    // outgoing feeder "supplied" through its N, two transformers' LV sides
    // "mixed" through a common earth). A device whose only wire is its PE is,
    // for every rule here, not wired.
    const refs = (m.elementToTerminals.get(id) ?? []).filter((r) => !m.terminals.get(r)?.role);
    const nodes = refs.map((r) => m.terminalToNode.get(r));
    devNodes.set(id, nodes);
    for (const n of nodes) {
      if (!n) continue;
      const list = nodeDevs.get(n) ?? [];
      if (!list.includes(id)) list.push(id);
      nodeDevs.set(n, list);
    }
  }
  const busNode = new Map<string, string>();
  for (const [id] of m.buses) {
    const n = m.terminalToNode.get(id);
    if (n) busNode.set(id, n);
  }
  return { devNodes, nodeDevs, busNode };
}
