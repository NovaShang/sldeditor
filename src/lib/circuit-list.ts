/**
 * The circuits (feeders) of a single-line diagram as a table reads them: what
 * protects each one, its cable, its load. Only what the drawing says; a value
 * nobody entered is undefined.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { HealthIssue } from '../health/check';
import { ratingOfLoad } from '../health/graph';
import { LOAD_KINDS, SERIES_PINS, VOLTAGE_BOUNDARY_KINDS } from '../health/roles';
import type { DiagramFile, Element, LibraryParamField, ParamValue, Wire } from '../model';
import { sheetIndexAt } from '../model/sheet';
import { wireParams } from '../model/wire-params';
import { lengthOfCircuit } from './cable-runs';
import { branchesOf, isConsumer, type Branch } from './circuit-branches';
import { givenParam, paramLines } from './param-labels';
import { convertPower } from './power-units';

export interface Circuit {
  /** Id of its first device or load. The same after a move or a rename. */
  id: string;
  busId: string;
  busName?: string;
  /** Elements and junctions, those nearest the bus first. */
  ids: string[];
  wireIds: string[];
  /** The protective device, else the first switch. `name` and `rating` as they
   *  are on the drawing: "QF3", "C16 3P". */
  device?: { id: string; name: string; rating?: string };
  /** Name of what it feeds; several are joined with a comma. */
  load?: string;
  loadIds: string[];
  /** Of all loads together, when every one of them has a rating. */
  power?: { kw: number; text: string };
  /** Of a circuit with one load, in A. `computed`: not entered but worked out
   *  as in the drawing check, three-phase at unity power factor, so the least
   *  it can be. */
  current?: { amps: number; computed: boolean };
  cable?: string;
  /** In m, to the load at the far end (`cable-runs.ts`). */
  length?: number;
  /** `length` is only the part that is known: a piece has none. */
  lengthOpen?: true;
  phases?: 1 | 3;
  /** Page it is on, from 0. */
  sheetIndex?: number;
  problem: boolean;
  /** Open errors and warnings of the drawing check about its members. */
  issueIds: string[];
}

/** Its length as text, without the unit: "3 + ?" where a piece has none. */
export const circuitLength = (c: Pick<Circuit, 'length' | 'lengthOpen'>, text: (metres: number) => string): string =>
  c.length === undefined ? '' : c.lengthOpen ? `${text(c.length)} + ?` : text(c.length);

/** Protective devices, the ones with the rating of the circuit first. */
const PROTECTION: readonly string[][] = [
  ['breaker', 'fuse', 'gfci-breaker', 'fuse-switch-disconnector', 'recloser', 'mcb-1pn', 'breaker-3p', 'fuse-3p', 'motor-breaker-3p', 'motor-starter'],
  ['rcd', 'rcd-4p'],
  ['load-switch', 'disconnector', 'dc-disconnector', 'switch-disconnector-3p', 'contactor', 'contactor-3p', 'contactor-2p', 'selector-switch', 'transfer-switch'],
];

/** The device a circuit goes by; only a protective one with `strict`. One
 *  behind a transformer protects the other side. */
export function deviceOf(m: InternalModel, ids: readonly string[], strict = false): Element | undefined {
  const end = ids.findIndex((x) => m.elements.get(x)?.libraryDef?.category === 'transformer');
  const own = end < 0 ? ids : ids.slice(0, end);
  for (const kinds of strict ? PROTECTION.slice(0, 2) : PROTECTION) {
    const id = own.find((x) => kinds.includes(m.elements.get(x)?.element.kind ?? ''));
    if (id) return m.elements.get(id)!.element;
  }
  return undefined;
}

/** What is written beside a device or bus, on one line. */
export const shownName = (e: { id: string; name?: string }): string => e.name?.trim().replace(/\s*[\r\n]+\s*/g, ' ') || e.id;

const number = (v: ParamValue | undefined): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Every circuit of every busbar: bus by bus from the top left, and along each
 *  bus. None on a circuit diagram. */
export function listCircuits(d: DiagramFile, m: InternalModel, issues: readonly HealthIssue[] = NO_ISSUES): Circuit[] {
  const was = listed.get(issues)?.get(d);
  if (was?.m === m) return was.list;
  const list = findCircuits(d, m, issues);
  if (!listed.has(issues)) listed.set(issues, new WeakMap());
  listed.get(issues)!.set(d, { m, list });
  return list;
}
const NO_ISSUES: readonly HealthIssue[] = [];
/** By the problems they were listed with: several parts of the page ask for the
 *  same. */
const listed = new WeakMap<readonly HealthIssue[], WeakMap<DiagramFile, { m: InternalModel; list: Circuit[] }>>();

function findCircuits(d: DiagramFile, m: InternalModel, issues: readonly HealthIssue[]): Circuit[] {
  const open = issues.filter((i) => !i.dismissed && i.severity !== 'info');
  const wires = new Map((d.wires ?? []).map((w) => [w.id, w]));
  const used = new Set<string>();
  return [...branchesOf(d, m).values()].flat().map((b) => {
    const c = describe(d, m, b, wires, open);
    // One device can stand between two buses that both feed it.
    if (used.has(c.id)) c.id = `${c.id}@${c.busId}`;
    used.add(c.id);
    return c;
  });
}

/** The circuit an element, junction or wire is part of. */
export function circuitOf(d: DiagramFile, m: InternalModel, id: string): Circuit | null {
  return listCircuits(d, m).find((c) => c.ids.includes(id) || c.wireIds.includes(id)) ?? null;
}

function describe(d: DiagramFile, m: InternalModel, b: Branch, wireById: Map<string, Wire>, issues: readonly HealthIssue[]): Circuit {
  const elements = b.ids.flatMap((id) => m.elements.get(id)?.element ?? []);
  const wires = b.wireIds.map((id) => wireById.get(id)!);
  const device = deviceOf(m, b.ids);
  const loads = elements.filter((e) => isConsumer(m, e.id));
  const bus = m.buses.get(b.busId)!.bus;
  const poles = device && Number(/^[1-4]/.exec(String(device.params?.poles ?? ''))?.[0]);
  const members = new Set([...b.ids, ...b.wireIds]);
  const issueIds = issues.filter((i) => i.targets.some((t) => members.has(t)) || (i.wire && members.has(i.wire.id))).map((i) => i.id);
  const rating = device && paramLines(fieldsOf(m, device), device).join(' ');
  const cable = cableOf(d, wires);
  const lengthField = wireParams(d.meta?.symbolStandard).find((f) => f.name === 'length');
  const length = lengthField && lengthOfCircuit(d, m, { busId: b.busId, wires });
  const sheet = elements.length ? sheetIndexAt(d.sheets, m.layout.get(elements[0].id)?.at ?? [NaN, NaN]) : -1;
  const names = [
    ...(loads.length ? loads : b.feeds.length ? [] : ends(m, elements)).map(shownName),
    ...b.feeds.map((id) => shownName(m.buses.get(id)!.bus)),
  ];
  const power = powerOf(m, loads);
  const current = loads.length === 1 && !b.feeds.length ? currentOf(m, b, loads[0], power?.kw, poles) : undefined;
  return {
    id: elements[0]?.id ?? b.wireIds[0],
    busId: b.busId,
    ...(bus.name?.trim() ? { busName: shownName(bus) } : {}),
    ids: b.ids,
    wireIds: b.wireIds,
    ...(device ? { device: { id: device.id, name: shownName(device), ...(rating ? { rating } : {}) } } : {}),
    ...(names.length ? { load: [...new Set(names)].join(', ') } : {}),
    loadIds: loads.map((e) => e.id),
    ...(power && !b.feeds.length ? { power } : {}),
    ...(current ? { current } : {}),
    ...(cable ? { cable } : {}),
    ...(length?.meters ? { length: length.meters, ...(length.open ? { lengthOpen: true as const } : {}) } : {}),
    // Two poles are a phase and its neutral, or two phases.
    ...(poles === 1 ? { phases: 1 as const } : poles === 3 || poles === 4 ? { phases: 3 as const } : {}),
    ...(sheet >= 0 ? { sheetIndex: sheet } : {}),
    problem: issueIds.length > 0,
    issueIds,
  };
}

const fieldsOf = (m: InternalModel, e: Element): readonly LibraryParamField[] => m.elements.get(e.id)?.libraryDef?.params ?? [];

/** What stands at the end of a circuit without a load: an arrester, a voltage
 *  transformer, an arrow to another page, a symbol of the user's own. */
function ends(m: InternalModel, elements: readonly Element[]): Element[] {
  return elements
    .filter((e) => {
      const lib = m.elements.get(e.id)?.libraryDef;
      return !SERIES_PINS[e.kind] && !lib?.series &&
        !['earth', 'ct', 'continuation-in', 'terminal', 'terminal-block'].includes(e.kind) && lib?.category !== 'measurement';
    })
    .slice(0, 1);
}

/** A load whose power belongs on the drawing. */
export const takesPower = (m: InternalModel, id: string): boolean =>
  LOAD_KINDS.has(m.elements.get(id)?.element.kind ?? '') && !!m.elements.get(id)!.libraryDef?.params?.some((f) => f.name === 'P');

/** Whether nobody has entered it. What its name says is not counted with, so
 *  it is not taken for entered. For the table and for the check: both give the
 *  same number. */
export const lacksPower = (m: InternalModel, id: string): boolean => takesPower(m, id) && !ratingOfLoad(m.elements.get(id)!.element);

/** Rated power of a load in kW, read the way the drawing check reads it. */
function kwOf(m: InternalModel, e: Element): { kw: number; text: string } | undefined {
  const text = (name: string) =>
    paramLines(fieldsOf(m, e).filter((f) => f.name === name).map((f) => ({ ...f, showOnCanvas: true })), e)[0];
  const field = fieldsOf(m, e).find((f) => f.name === 'P');
  const p = number(e.params?.P);
  if (field && p !== undefined) {
    // Motors and chargers of old drawings may have it in MW.
    const inMW = (e.kind.endsWith('-motor') || e.kind === 'ev-charger') && p < 0.05;
    const kw = convertPower(p, inMW ? 'MW' : (field.unit ?? 'kW'), 'kW');
    return { kw, text: inMW ? `${kw}kW` : text('P') };
  }
  const hp = e.kind.endsWith('-motor') && e.labelParams?.includes('hp') ? number(e.params?.hp) : undefined;
  return hp === undefined ? undefined : { kw: Number((hp * 0.7457).toPrecision(3)), text: text('hp') };
}

function powerOf(m: InternalModel, loads: readonly Element[]): Circuit['power'] {
  const each = loads.map((e) => kwOf(m, e));
  if (!each.length || each.some((p) => !p)) return undefined;
  if (each.length === 1) return each[0];
  const kw = Number(each.reduce((s, p) => s + p!.kw, 0).toPrecision(12));
  return { kw, text: `${kw}kW` };
}

function currentOf(m: InternalModel, b: Branch, load: Element, kw: number | undefined, poles: number | undefined): Circuit['current'] {
  // Behind a transformer the load's own current is not that of the circuit.
  const sameVoltage = !b.ids.some((id) => m.elements.get(id)?.libraryDef?.category === 'transformer');
  const entered = load.kind.endsWith('-motor') && sameVoltage ? number(load.params?.In) : undefined;
  if (entered) return { amps: entered, computed: false };
  if (!kw || poles === 1 || poles === 2 || load.kind === 'dc-motor') return undefined;
  const kv = voltageAt(m, b.busId);
  // Below, it may be the phase voltage of a 230/400 V system.
  if (kv < 0.3) return undefined;
  return { amps: Number((kw / (Math.sqrt(3) * kv)).toPrecision(3)), computed: true };
}

/** Every circuit of a busbar asks for the same one. */
const voltages = new WeakMap<InternalModel, Map<string, number>>();
function voltageAt(m: InternalModel, busId: string): number {
  const known = voltages.get(m) ?? new Map<string, number>();
  voltages.set(m, known);
  if (!known.has(busId)) known.set(busId, findVoltage(m, busId));
  return known.get(busId)!;
}

/** Highest voltage given for the part of the drawing a bus is in, in kV; 0
 *  when there is none. */
function findVoltage(m: InternalModel, busId: string): number {
  const start = m.terminalToNode.get(busId);
  const nodes = new Set(start ? [start] : []);
  let kv = 0;
  for (const n of nodes) {
    for (const end of m.nodes.get(n)?.terminals ?? []) {
      const bus = m.buses.get(end)?.bus;
      if (bus) kv = Math.max(kv, number(bus.params?.Un) ?? 0);
      const pin = m.terminals.get(end as never);
      const re = pin && !pin.role ? m.elements.get(pin.elementId) : undefined;
      if (!re?.libraryDef || VOLTAGE_BOUNDARY_KINDS.has(re.element.kind)) continue;
      for (const ref of m.elementToTerminals.get(pin!.elementId) ?? []) {
        const next = m.terminals.get(ref)?.role ? undefined : m.terminalToNode.get(ref);
        if (next) nodes.add(next);
      }
    }
  }
  return kv;
}

/** Type and size of its cables, printed or not. Before wires had fields for
 *  them, they were written as the wire's label. */
function cableOf(d: DiagramFile, wires: readonly Wire[]): string | undefined {
  const fields = wireParams(d.meta?.symbolStandard);
  const labelParams = fields.map((f) => f.name);
  const own = wires
    .filter((w) => fields.some((f) => f.name !== 'length' && givenParam(w.params, f.name) !== undefined))
    .map((w) => paramLines(fields.filter((f) => f.name !== 'length'), { params: w.params, labelParams }).join(' '));
  const texts = own.length ? own : wires.flatMap((w) => (/mm|awg|kcmil|\d\s*[x×]\s*\d/i.test(w.label ?? '') ? [w.label!.trim()] : []));
  return texts.length ? [...new Set(texts)].join(', ') : undefined;
}
