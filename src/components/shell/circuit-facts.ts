/** What the card of a circuit needs to know: the tables' word about it, and the
 *  phases, ratings and cross-sections there are to choose from. */

import type { InternalModel } from '../../compiler/internal-model';
import { boardSupply, phasesForLoad } from '../../lib/add-circuits';
import { autoParamsOf } from '../../lib/auto-params';
import { sizingOf, workOut } from '../../lib/auto-size';
import { shownName, type Circuit } from '../../lib/circuit-list';
import { coveredAbove, residualDevice, touchedIn, usualResidual, type Residual, type Touched } from '../../lib/residual';
import { ratingOfLoad } from '../../health/graph';
import { givenParam } from '../../lib/param-labels';
import { lineOf, phaseNames, phaseOf } from '../../lib/phases';
import { cableSections, cableText, isMotor, readCableSize, type SizingResult } from '../../lib/sizing';
import { phasesOf, supplyIndex } from '../../lib/supply-graph';
import type { DiagramFile, Element, ParamValue, SymbolStandard, Wire } from '../../model';
import { withSizeUnit } from '../../model/wire-params';

export interface PhaseChoice {
  /** A phase, or 'three', 'single', 'twoLines': the names of the texts. */
  key: string;
  poles: ParamValue;
  phase?: string;
}

export interface CircuitFacts {
  device?: Element;
  wire?: Wire;
  /** Null where these tables are not for: high voltage, direct current. */
  sized: Exclude<SizingResult, { status: 'notSized' }> | null;
  /** The field the power of the load is in. */
  power: 'P' | 'hp';
  /** What "Auto" would give for values set by hand. */
  auto: { breaker?: string; size?: string };
  sections: { section: string; label: string; text: string }[];
  choices?: PhaseChoice[];
  choice?: string;
  /** Of a single-phase circuit that carries more than is usual on one phase:
   *  the poles it would have with three. */
  toThree?: ParamValue;
  /** The device of the circuit that sees residual current. */
  rcd?: Element;
  /** It has sockets or a charger. */
  touched?: Touched;
  /** What a new circuit like it would get by itself. */
  usual?: Required<Residual>;
  /** The name of one above that protects it already. */
  above?: string;
  ansi: boolean;
}

export const sameSize = (a: string, b: string): boolean => {
  const plain = (s: string) => s.replace(/\s|mm²|mm2/gi, '').replace(/[x×*]/gi, 'x').toLowerCase();
  return plain(a) === plain(b);
};

/** The cable of a circuit: the piece that has a size, else the one nearest the
 *  load. `wires`: all of the drawing, by id. */
export function circuitWire(wires: ReadonlyMap<string, Wire>, c: Circuit): Wire | undefined {
  const own = c.wireIds.flatMap((id) => wires.get(id) ?? []);
  return own.find((w) => givenParam(w.params, 'size') !== undefined || autoParamsOf(w).includes('size')) ?? own.at(-1);
}

/** Every cross-section there is, as a cable of this circuit. */
export function sectionsFor(standard: SymbolStandard | undefined, c: { phases: 1 | 3; motor: boolean; deviceAmps?: number }): CircuitFacts['sections'] {
  const ansi = standard === 'ansi';
  return cableSections(standard).map((section) => ({
    section,
    label: sectionLabel(section, ansi),
    text: withSizeUnit(cableText(section, { standard, phases: c.phases, neutral: !c.motor, deviceAmps: c.deviceAmps }), standard),
  }));
}

export function circuitFacts(d: DiagramFile, m: InternalModel, c: Circuit): CircuitFacts {
  const ansi = d.meta?.symbolStandard === 'ansi';
  const ix = supplyIndex(d, m);
  const device = c.device && m.elements.get(c.device.id)?.element;
  const wire = circuitWire(ix.wires, c);
  const load = c.loadIds.length === 1 ? m.elements.get(c.loadIds[0])?.element : undefined;
  const supply = m.buses.has(c.busId) ? boardSupply(ix, c.busId) : { high: false, dc: false };
  const result = supply.dc || supply.high ? null : sizingOf(d, m, device?.id ?? c.ids[0]);
  const sized = result && result.status !== 'notSized' ? result : null;
  const facts: CircuitFacts = {
    device,
    wire,
    rcd: residualDevice(m, c),
    sized,
    power: givenParam(load?.params, 'hp') !== undefined ? 'hp' : 'P',
    auto: {},
    sections: [],
    ansi,
  };
  facts.touched = touchedIn(m, c);
  if (facts.touched && m.buses.has(c.busId)) {
    const above = coveredAbove(ix, c.busId);
    if (above) facts.above = shownName(above);
    else facts.usual = usualResidual(facts.touched, supply, ansi, { kw: load && ratingOfLoad(load)?.kw, breaker: Number(givenParam(device?.params, 'In')) || undefined });
  }
  if (!sized) return facts;

  const phases = phasesOf(device) ?? supply.phases ?? 3;
  const deviceAmps = Number(givenParam(device?.params, 'In')) || (sized.status === 'sized' ? sized.breaker.amps : undefined);
  facts.sections = sectionsFor(d.meta?.symbolStandard, { phases, motor: isMotor(load?.kind), deviceAmps });
  // On the index there is: another one for each of them would be felt with
  // every press on a circuit of a large drawing.
  const auto = (o: Element | Wire | undefined, name: string) => {
    if (!o || autoParamsOf(o).includes(name)) return undefined;
    const of = (x: Element | Wire | undefined) => (x?.id === o.id ? [...autoParamsOf(x), name] : autoParamsOf(x));
    const made = workOut(ix, (x) => x.ids.includes(o.id) || x.wireIds.includes(o.id), of);
    const values = made.devices.get(o.id) ?? made.cables.get(o.id);
    const v = values ? values[name] : givenParam(o.params, name);
    return v === undefined ? undefined : String(v);
  };
  facts.auto = { breaker: auto(device, 'In'), size: auto(wire, 'size') };

  Object.assign(facts, phaseChoices(d, m, c));
  // 32 A is the most a single phase usually gives; in North America, between
  // two lines, 50 A.
  const amps = sized.status === 'sized' ? sized.amps : sized.status === 'outOfRange' ? sized.designAmps : 0;
  const kw = load && ratingOfLoad(load)?.kw;
  const tooBig = ansi ? amps > 50 : !!kw && phasesForLoad({ kind: load.kind, kw }, supply, ansi)?.phases === 3;
  if (phasesOf(device) === 1 && supply.phases === 3 && load && tooBig) facts.toThree = facts.choices?.find((x) => x.key === 'three')?.poles;
  return facts;
}

/** The phases a circuit can be on, and the one it is on. Nothing where its
 *  device has no field for them, or the board only has one. */
export function phaseChoices(d: DiagramFile, m: InternalModel, c: Circuit): Pick<CircuitFacts, 'choices' | 'choice'> {
  const ix = supplyIndex(d, m);
  const ansi = d.meta?.symbolStandard === 'ansi';
  const device = c.device && m.elements.get(c.device.id)?.element;
  const has = (name: string) => m.library.get(device?.kind ?? '')?.params?.some((f) => f.name === name);
  if (!device || !has('poles') || !has('phase') || !m.buses.has(c.busId) || boardSupply(ix, c.busId).phases === 1) return {};
  const others = ix.circuits.flatMap((x) => (x.busId === c.busId && x.id !== c.id && x.device ? (m.elements.get(x.device.id)?.element ?? []) : []));
  // As its neighbours are written: 3 or 4 poles, 1 or 2.
  const polesFor = (n: 1 | 3) => {
    const like = [device, ...others].find((e) => phasesOf(e) === n && !(ansi && n === 1 && Number(e.params?.poles) === 2));
    return like?.params?.poles ?? n;
  };
  const names = phaseNames(d, m.buses.get(c.busId)?.bus, [device, ...others].map(phaseOf));
  const now = phasesOf(device);
  const line = lineOf(phaseOf(device));
  const two = ansi && /^\s*2/.test(String(device.params?.poles ?? ''));
  const choice = now === 3 ? 'three' : two ? 'twoLines' : now === 1 ? (line === undefined ? 'single' : names[line]) : undefined;
  const choices = [
    { key: 'three', poles: polesFor(3) },
    ...names.map((phase) => ({ key: phase, poles: polesFor(1), phase })),
    ...(ansi ? [{ key: 'twoLines', poles: 2 }] : []),
    // Only while it does not say which.
    ...(choice === 'single' ? [{ key: 'single', poles: polesFor(1) }] : []),
  ];
  return { choices, choice };
}

/** Alike wherever one is offered: "2.5", "#12", "250 kcmil". The unit of the
 *  rest is in the name of the field. */
export const sectionLabel = (section: string, ansi: boolean): string =>
  !ansi ? section : /^\d{3}$/.test(section) ? `${section} kcmil` : `#${section}`;

/** A cross-section that was typed: "2.5" is written out, anything else kept. */
export function cableFor(facts: CircuitFacts, typed: string): string {
  const plain = typed.replace(/\s*mm[²2]$/i, '').replace(',', '.').trim();
  const known = facts.sections.find((s) => s.section === plain);
  return known && readCableSize(plain) ? known.text : typed;
}
