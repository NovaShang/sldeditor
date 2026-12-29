/**
 * The circuits of a drawing as the cells of a table, and the drawing after some
 * of them were written over. One way in for a cell that is typed, for several
 * rows changed at once and for cells that are pasted: `editCells` gives one
 * document for one `dispatch`. All pure.
 */

import type { InternalModel } from '../../compiler/internal-model';
import { num, readFactor } from '../../health/graph';
import { circuitProblem } from '../../health/problems';
import type { Locale } from '../../i18n';
import { decimalText } from '../../i18n/number';
import { ampsRounded } from '../../lib/amps-text';
import { boardSupply, type BoardSupply } from '../../lib/add-circuits';
import { autoParamsOf, setAutoParams } from '../../lib/auto-params';
import { sizingOf } from '../../lib/auto-size';
import { isAutoWord, isBlank, isNone, isUnclear, readBreaker, readCable, readLength, readPhase, readPower, readRcd, readShare } from '../../lib/cell-text';
import { lengthsFor } from '../../lib/cable-runs';
import { circuitLength, lacksPower, shownName, takesPower, type Circuit } from '../../lib/circuit-list';
import type { Trouble } from '../../lib/circuit-trouble';
import { givenParam } from '../../lib/param-labels';
import { lineOf } from '../../lib/phases';
import { convertPower } from '../../lib/power-units';
import { isDecidedWithout, isUsual, residualWay, touchedIn, withResidual, type Residual } from '../../lib/residual';
import { isMotor, type SizingResult, type SizingWarning } from '../../lib/sizing';
import { boardBehind, phasesOf, supplyIndex } from '../../lib/supply-graph';
import type { DiagramFile, Element, LibraryParamField, ParamValue, Wire } from '../../model';
import { wireParams, withSizeUnit } from '../../model/wire-params';
import { circuitWire, phaseChoices, sectionsFor, type PhaseChoice } from '../shell/circuit-facts';

/** In the order they stand in the table. */
export const COLUMNS = ['name', 'load', 'power', 'demand', 'phase', 'breaker', 'rcd', 'cable', 'length', 'current', 'ampacity', 'drop', 'limit', 'check'] as const;
export type Column = (typeof COLUMNS)[number];
/** Worked out, not entered. */
export const COMPUTED: ReadonlySet<Column> = new Set<Column>(['current', 'ampacity', 'drop', 'limit', 'check']);
/** What makes way first when there is little room. */
export const FIRST_TO_GO: readonly Column[] = ['limit', 'ampacity', 'drop', 'demand'];

/** Why a figure is not there. `part`: one piece of the cable has no length;
 *  `atLeast`: neither, and yet what is known is over the limit. `noLoad`:
 *  nothing is drawn at its end; `noUse`: what is there takes no power. */
export type Lack = 'power' | 'voltage' | 'phases' | 'length' | 'breaker' | 'cable' | 'cableUnread' | 'tooBig' | 'notHere' | 'part' | 'atLeast' | 'noLoad' | 'noUse';

export interface PhaseWords {
  three: string;
  single: string;
  twoLines: string;
  /** No residual current protection, on purpose. */
  none: string;
}

export interface TableRow {
  /** The same as that of its circuit. */
  id: string;
  busId: string;
  circuit: Circuit;
  /** As shown; '' for nothing. Without the verdict of the check. */
  cells: Record<Exclude<Column, 'check'>, string>;
  /** Cells that can be written over. */
  open: ReadonlySet<Column>;
  /** Kept up to date by the editor. */
  auto: ReadonlySet<Column>;
  lacks: Partial<Record<Column, Lack>>;
  /** What the sizing tables find wrong with it, and the figures that say so. */
  trouble: readonly SizingWarning[];
  /** The same, told apart. */
  wrong: readonly Trouble[];
  red: ReadonlySet<Column>;
  /** The user looked at the trouble and left it so. */
  accepted: boolean;
  /** Why the check is not complete. */
  unchecked?: Lack;
  standard?: string;
  kw?: number;
  /** How many of its loads have no power (`lacksPower`, as the check counts). */
  bare: number;
  /** It has sockets or a charger. */
  touched: boolean;
}

/** The figures of a row that do not go together. */
const AGAINST: Partial<Record<SizingWarning, readonly Column[]>> = {
  'device-below-load': ['current', 'breaker'],
  'device-above-limit': ['breaker'],
  'cable-below-device': ['breaker', 'cable', 'ampacity'],
  'drop-above-limit': ['drop', 'limit'],
};

const plain = (n: number, digits: number) => String(Number(n.toFixed(digits)));

/** The devices of circuits the table reads and writes. */
interface Parts {
  device?: Element;
  load?: Element;
  rcd?: Element;
  wire?: Wire;
  field: (e: Element | undefined, name: string) => LibraryParamField | undefined;
}

function partsOf(d: DiagramFile, m: InternalModel, c: Circuit): Parts {
  const el = (id: string | undefined) => (id === undefined ? undefined : m.elements.get(id)?.element);
  const field = (e: Element | undefined, name: string) => (e ? m.library.get(e.kind)?.params?.find((f) => f.name === name) : undefined);
  const wire = circuitWire(supplyIndex(d, m).wires, c);
  return {
    device: el(c.device?.id),
    load: c.loadIds.length === 1 ? el(c.loadIds[0]) : undefined,
    rcd: c.ids.map(el).find((e) => field(e, 'IDn')),
    ...(wire ? { wire } : {}),
    field,
  };
}

/** A circuit can have a demand factor: the drawing knows the field. */
export const hasDemand = (m: InternalModel): boolean => !!m.library.get('load')?.params?.some((f) => f.name === 'demand');

const NOWHERE: BoardSupply = { high: false, dc: false };

/** One row for every circuit given. */
export function tableRows(d: DiagramFile, m: InternalModel, circuits: readonly Circuit[], words: PhaseWords): TableRow[] {
  const supplies = new Map<string, BoardSupply>();
  const withLength = wireParams(d.meta?.symbolStandard).some((f) => f.name === 'length');
  return circuits.map((c) => {
    const { device, load, rcd, wire, field } = partsOf(d, m, c);
    if (!supplies.has(c.busId)) supplies.set(c.busId, m.buses.has(c.busId) ? boardSupply(supplyIndex(d, m), c.busId) : NOWHERE);
    const supply = supplies.get(c.busId)!;
    const sized = supply.high || supply.dc ? null : sizingOf(d, m, device?.id ?? c.ids[0] ?? c.wireIds[0]);
    const given = (o: Element | Wire | undefined, name: string) => {
      const v = givenParam(o?.params, name);
      return v === undefined ? '' : String(v);
    };
    const [amps, curve, size] = [given(device, 'In'), given(device, 'tripCurve'), given(wire, 'size')];
    const phases = phasesOf(device) ?? c.phases;
    const line = given(device, 'phase').trim();
    const twoLines = d.meta?.symbolStandard === 'ansi' && /^\s*2/.test(given(device, 'poles'));
    const residual = rcd && [given(rcd, 'IDn') && `${given(rcd, 'IDn')} mA`, given(rcd, 'rcdType')].filter(Boolean).join(' ');
    // One that stands for a board on the drawing has the sum of what is there.
    const using = c.loadIds.filter((id) => takesPower(m, id));
    const bare = using.filter((id) => lacksPower(m, id) && !boardBehind(supplyIndex(d, m), id));
    const figures = figuresOf(sized, c, !!size, using.length > 0);
    const problem = circuitProblem(d, m, device?.id ?? c.ids[0]);
    const trouble = problem?.trouble ?? [];
    const factor = readFactor(load?.params?.demand);
    const breaker = !!amps || (!field(device, 'In') && !!c.device?.rating);
    const unchecked = figures.lacks.current ?? (!breaker ? 'breaker' : (figures.lacks.ampacity ?? figures.lacks.drop));
    const open = new Set<Column>();
    if (device) open.add('name');
    if (load) open.add('load');
    if (field(load, 'P')) open.add('power');
    if (field(load, 'demand')) open.add('demand');
    if (field(device, 'poles') && field(device, 'phase') && supply.phases !== 1) open.add('phase');
    if (field(device, 'In')) open.add('breaker');
    if (residualWay(m, c) && !supply.high && !supply.dc) open.add('rcd');
    if (wire) open.add('cable');
    if (wire && withLength) open.add('length');
    const auto = new Set<Column>();
    if (autoParamsOf(device).includes('In')) auto.add('breaker');
    if (autoParamsOf(wire).includes('size')) auto.add('cable');
    if (isUsual(rcd)) auto.add('rcd');
    return {
      id: c.id,
      busId: c.busId,
      circuit: c,
      cells: {
        name: c.device?.name ?? '',
        // A load without a name has none here: its id says nothing to anyone.
        load: load && !load.name?.trim() ? '' : (c.load ?? ''),
        power: c.power ? plain(c.power.kw, 3) : '',
        demand: !field(load, 'demand') ? '' : factor === null ? String(load!.params!.demand) : plain(factor ?? 1, 3),
        phase: phases === 3 ? words.three : twoLines ? words.twoLines : line || (phases === 1 ? words.single : ''),
        breaker: amps ? (curve ? `${curve}${amps}` : /[a-z]/i.test(amps) ? amps : `${amps} A`) : field(device, 'In') ? '' : (c.device?.rating ?? ''),
        rcd: residual ?? (isDecidedWithout(d, c) ? words.none : ''),
        // An old drawing has it as the text of its wire.
        cable: size ? [given(wire, 'cable'), size.replace(/\s*mm²$/, '')].filter(Boolean).join(' ') : (c.cable ?? ''),
        length: circuitLength(c, (m) => plain(m, 2)),
        ...figures.cells,
      },
      open,
      auto,
      lacks: figures.lacks,
      trouble,
      wrong: problem?.wrong ?? [],
      red: new Set([...trouble.flatMap((w) => AGAINST[w] ?? []), ...(factor === null ? ['demand' as const] : [])]),
      accepted: !!problem?.dismissed,
      ...(unchecked ? { unchecked } : {}),
      ...(sized?.status === 'sized' ? { standard: sized.assumptions.standard } : {}),
      ...(c.power ? { kw: c.power.kw } : {}),
      bare: bare.length,
      touched: !!touchedIn(m, c),
    };
  });
}

function figuresOf(sized: SizingResult | null, c: Circuit, cable: boolean, loaded: boolean) {
  const lacks: TableRow['lacks'] = {};
  const all = (why: Lack | undefined) => {
    if (why) for (const col of ['current', 'ampacity', 'drop', 'limit'] as const) lacks[col] = why;
  };
  const cells = { current: c.current ? decimalText(c.current.amps.toFixed(1)) : '', ampacity: '', drop: '', limit: '' };
  // An arrester, a capacitor, a voltage transformer or the next busbar takes no
  // power that anyone could enter.
  // Nor is there anywhere to enter the phases of a way to the next busbar that
  // has no device to switch it, a UPS alone.
  if (!loaded && (!sized || (sized.status === 'missing' && (sized.missing.includes('power') || !c.device)))) all(c.load ? 'noUse' : 'noLoad');
  else if (!sized || sized.status === 'notSized') all('notHere');
  else if (sized.status === 'missing') all((['power', 'voltage', 'phases'] as const).find((x) => sized.missing.includes(x)) ?? 'power');
  else {
    cells.current = decimalText(ampsRounded(sized.amps, sized.status === 'sized' ? sized.breaker.amps : undefined).toFixed(1));
    if (sized.status === 'outOfRange') all('tooBig');
    // Of the cable that is drawn, not of the one it could have.
    else if (!cable) all('cable');
    else if (!sized.cable) all('cableUnread');
    else {
      cells.ampacity = decimalText(plain(sized.cable.ampacity, 1));
      if (sized.drop) {
        cells.drop = `${sized.drop.atLeast ? '≥ ' : ''}${decimalText(sized.drop.percent.toFixed(1))}`;
        if (sized.drop.atLeast) lacks.drop = 'atLeast';
        cells.limit = decimalText(plain(sized.drop.limit, 1));
      } else lacks.drop = lacks.limit = c.lengthOpen ? 'part' : 'length';
    }
  }
  if (cells.current) delete lacks.current;
  if (c.lengthOpen) lacks.length = lacks.drop === 'atLeast' ? 'atLeast' : 'part';
  return { cells, lacks };
}

export interface CellEdit {
  /** Of the circuit. */
  id: string;
  col: Column;
  text: string;
}
export interface Refused extends CellEdit {
  /** `noPlace`: the drawing has nothing in this circuit to write it to. */
  why:
    | 'unread'
    | 'noPlace'
    | 'computed'
    /** The circuit has several loads: which of them? */
    | 'several'
    /** The total does not say what goes on which piece of the cable. */
    | 'pieces'
    /** Written, but another circuit is called so already. */
    | 'twice';
  /** Two numbers it could be. */
  either?: readonly [string, string];
}
export interface Edited {
  /** The same one when nothing changes. */
  diagram: DiagramFile;
  refused: Refused[];
  /** Buses with a circuit that changed. */
  buses: string[];
}

/** What is to be written to one device or wire. */
interface Patch {
  name?: string | null;
  params: Record<string, ParamValue | undefined>;
  auto: string[];
  byHand: string[];
}

/** `d` with these cells written over. An empty text takes a value off; "Auto",
 *  or nothing, lets breaker and cable be worked out again. What cannot be read
 *  changes nothing and is handed back. `at`: the same drawing as `circuits` and
 *  `m` are of, where `d` has its lines written down: it is not read again. */
export function editCells(d: DiagramFile, m: InternalModel, circuits: readonly Circuit[], edits: readonly CellEdit[], locale: Locale, at: DiagramFile = d): Edited {
  const byId = new Map(circuits.map((c) => [c.id, c]));
  const [onElements, onWires] = [new Map<string, Patch>(), new Map<string, Patch>()];
  const refused: Refused[] = [];
  const named: CellEdit[] = [];
  /** Residual current by circuit: another kind of breaker may come with it. */
  const residuals = new Map<string, Residual | null>();
  const buses = new Set<string>();
  const patch = (o: Element | Wire): Patch => {
    const all = 'ends' in o ? onWires : onElements;
    const p = all.get(o.id) ?? { params: {}, auto: [], byHand: [] };
    all.set(o.id, p);
    return p;
  };
  const ansi = at.meta?.symbolStandard === 'ansi';
  const sizedOn = new Map<string, boolean>();
  const isSized = (busId: string) => {
    if (!sizedOn.has(busId)) {
      const s = m.buses.has(busId) ? boardSupply(supplyIndex(at, m), busId) : NOWHERE;
      sizedOn.set(busId, !s.high && !s.dc);
    }
    return sizedOn.get(busId)!;
  };
  for (const e of edits) {
    const c = byId.get(e.id);
    if (!c) continue;
    const no = (why: Refused['why'], either?: readonly [string, string]) => void refused.push({ ...e, why, ...(either ? { either } : {}) });
    if (COMPUTED.has(e.col)) {
      no('computed');
      continue;
    }
    const { device, load, rcd, wire, field } = partsOf(at, m, c);
    const text = e.text.trim();
    const empty = text === '' || (e.col !== 'name' && e.col !== 'load' && isBlank(text));
    const set = (o: Element | Wire, params: Patch['params'], byHand: string[] = []) => {
      const p = patch(o);
      Object.assign(p.params, params);
      p.byHand.push(...byHand);
    };
    const restore = (o: Element | Wire, names: string[]) => {
      set(o, Object.fromEntries(names.map((n) => [n, undefined])));
      // What is automatic already keeps its value until the circuit changes.
      if (isSized(c.busId)) patch(o).auto.push(...names);
    };
    const count = refused.length;
    switch (e.col) {
      case 'name':
      case 'load': {
        const o = e.col === 'name' ? device : load;
        if (!o) no(e.col === 'load' && c.loadIds.length > 1 ? 'several' : 'noPlace');
        else if (!(!o.name?.trim() && (text === '' || text === o.id)) && text !== shownName(o)) {
          patch(o).name = text || null;
          if (e.col === 'name' && text) named.push(e);
        }
        break;
      }
      case 'power': {
        const f = field(load, 'P');
        if (!load || !f) no(c.loadIds.length > 1 ? 'several' : 'noPlace');
        else if (empty) set(load, { P: undefined, hp: undefined });
        else {
          const p = readPower(text, locale);
          if (!p || isUnclear(p)) no('unread', p?.ambiguous);
          // An American motor has its horsepower on the drawing.
          else if (p.hp !== undefined && ansi && field(load, 'hp')) set(load, { hp: p.hp, P: undefined });
          else if (c.power === undefined || plain(c.power.kw, 3) !== plain(p.kw, 3)) set(load, { P: convertPower(p.kw, 'kW', f.unit ?? 'kW'), hp: undefined });
        }
        break;
      }
      case 'demand': {
        if (!load || !field(load, 'demand')) no(c.loadIds.length > 1 ? 'several' : 'noPlace');
        else if (empty) set(load, { demand: undefined });
        else {
          const v = readShare(text, locale);
          if (v === null) no('unread');
          else set(load, { demand: v === 1 ? undefined : v });
        }
        break;
      }
      case 'phase': {
        const { choices, choice } = phaseChoices(at, m, c);
        if (!device || !choices) no('noPlace');
        else if (empty) set(device, { phase: undefined });
        else {
          const p = readPhase(text, locale);
          const pick = p && phaseOfText(p, choices, ansi);
          if (!pick) no('unread');
          else if (pick.key !== choice) set(device, { poles: pick.poles, phase: pick.phase });
        }
        break;
      }
      case 'breaker': {
        if (!device || !field(device, 'In')) no('noPlace');
        else if (empty || isAutoWord(text)) restore(device, ['In', ...(field(device, 'tripCurve') && !ansi ? ['tripCurve'] : [])]);
        else {
          const b = readBreaker(text, locale);
          // A residual current typed here goes where the device has it, or nowhere.
          if (!b || b.rest || (b.curve && !field(device, 'tripCurve')) || ((b.mA !== undefined || b.rcdType) && !residualWay(m, c))) no('unread');
          else {
            set(device, { In: b.amps, ...(b.curve ? { tripCurve: b.curve } : {}) }, ['In', ...(b.curve ? ['tripCurve'] : [])]);
            if (b.mA !== undefined) residuals.set(c.id, { mA: b.mA, ...(b.rcdType ? { type: b.rcdType } : {}) });
            if (b.poles && field(device, 'poles') && Number(device.params?.poles) !== b.poles) set(device, { poles: b.poles });
          }
        }
        break;
      }
      case 'rcd': {
        const way = residualWay(m, c);
        // "无", "none", or the cell emptied.
        const none = empty || isNone(text);
        if (!way) no('noPlace');
        else if (none && way.way === 'device' && !way.canGo) {
          if (text) no('noPlace');
          else set(rcd!, { IDn: undefined, rcdType: undefined });
        } else if (none) residuals.set(c.id, null);
        else {
          const r = readRcd(text, locale);
          if (!r || r.rest) no('unread');
          else residuals.set(c.id, r);
        }
        break;
      }
      case 'cable': {
        if (!wire) no('noPlace');
        else if (empty || isAutoWord(text)) restore(wire, ['size']);
        else {
          const r = readCable(text);
          if (!r || r.rest) no('unread');
          else set(wire, { size: cableOfText(r.size, at, device, load), ...(r.type ? { cable: r.type } : {}) }, ['size', ...(r.type ? ['cable'] : [])]);
        }
        break;
      }
      case 'length': {
        if (!wire || !wireParams(at.meta?.symbolStandard).some((f) => f.name === 'length')) no('noPlace');
        else {
          // As it stands there, "3 + ?".
          if (c.lengthOpen && text.replace(/\s/g, '') === circuitLength(c, (m) => plain(m, 2)).replace(/\s/g, '')) break;
          const v = empty ? undefined : readLength(text, locale);
          if (isUnclear(v)) no('unread', v.ambiguous);
          else if (v === null) no('unread');
          else {
            // Everywhere the cable has one already, where it is in several pieces.
            const lengths = lengthsFor(at, m, c, wire.id, v);
            if (!lengths) no('pieces');
            else for (const [id, metres] of lengths) set(supplyIndex(at, m).wires.get(id)!, { length: metres });
          }
        }
      }
    }
    if (refused.length === count) buses.add(c.busId);
  }
  for (const e of named) {
    const own = partsOf(at, m, byId.get(e.id)!).device;
    const nameOf = ({ id, name }: { id: string; name: string }) => {
      const p = onElements.get(id)?.name;
      return p === undefined ? name : p;
    };
    if (circuits.some((c) => c.device && c.device.id !== own?.id && nameOf(c.device) === e.text.trim())) refused.push({ ...e, why: 'twice' });
  }
  const elements = d.elements.map((o) => written(o, onElements.get(o.id)));
  const wires = d.wires?.map((o) => written(o, onWires.get(o.id)));
  let diagram = elements.every((o, i) => o === d.elements[i]) && (wires ?? []).every((o, i) => o === d.wires![i]) ? d : { ...d, elements, ...(wires ? { wires } : {}) };
  for (const [id, want] of residuals) diagram = withResidual(diagram, m, byId.get(id)!, want);
  const same = diagram === d;
  return { diagram, refused, buses: same ? [] : [...buses] };
}

/** "2.5" is written out for the circuit, "3×2.5" stays as it is. */
export function cableOfText(size: string, d: DiagramFile, device: Element | undefined, load: Element | undefined): string {
  const standard = d.meta?.symbolStandard;
  // Live and neutral, and a thinner earth: "2.5/1.5".
  const flat = standard === 'ansi' ? null : /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(size);
  if (flat) return `${phasesOf(device) === 3 ? 4 : 2}×${flat[1]}+1×${flat[2]}`;
  const alone = size.replace(/^#|\s*(?:awg|kcmil|mcm)$/gi, '').trim();
  // Nobody knows how many cores while the phases are open.
  const phases = phasesOf(device) ?? phasesOf(load) ?? (standard === 'ansi' ? 3 : undefined);
  const known = phases && /^[\d./]+$/.test(alone)
    ? sectionsFor(standard, { phases, motor: isMotor(load?.kind), deviceAmps: num(device?.params?.In) }).find((s) => s.section === alone)
    : undefined;
  return known?.text ?? withSizeUnit(size, standard);
}

function phaseOfText(p: NonNullable<ReturnType<typeof readPhase>>, choices: readonly PhaseChoice[], ansi: boolean): PhaseChoice | undefined {
  const pick = (key: string) => choices.find((x) => x.key === key);
  if (p.phases === 3) return pick('three');
  if (p.line !== undefined) return choices.find((x) => lineOf(x.phase) === p.line);
  if (ansi && p.poles === 2) return pick('twoLines');
  // One phase, and which one is not said.
  const one = choices.find((x) => x.phase);
  return pick('single') ?? (one && { key: 'single', poles: one.poles });
}

function written<O extends Element | Wire>(o: O, p: Patch | undefined): O {
  if (!p) return o;
  let next: O = o;
  if (p.name !== undefined) {
    const { name: _old, ...rest } = o as Element;
    next = (p.name === null ? rest : { ...rest, name: p.name }) as O;
  }
  const marks = autoParamsOf(o);
  // Back to automatic: a value that is so already stays as it is.
  const params = { ...o.params };
  let changed = false;
  for (const [name, v] of Object.entries(p.params)) {
    if (v === undefined && p.auto.includes(name) && marks.includes(name)) continue;
    if (givenParam(params, name) === v) continue;
    if (v === undefined) delete params[name];
    else params[name] = v;
    changed = true;
  }
  if (changed) next = { ...next, params: Object.keys(params).length ? params : undefined };
  return setAutoParams(next, [...new Set([...marks.filter((n) => !p.byHand.includes(n)), ...p.auto])]);
}
