/**
 * ID minting for new elements / buses / annotations / wires. Element and bus
 * prefixes follow real-schematic conventions; wires use a deterministic
 * content hash so the same pair of endpoints always maps to the same id.
 */

import { libraryById } from '../element-library';
import { normalizeTag, OPERATED_KINDS, OPERATOR_KINDS } from '../health/roles';
import type { DiagramFile, ElementId, ParamValue, WireEnd, WireId } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';

/**
 * Designations with a settled short form on single-line diagrams. Every other
 * kind takes its IEC 81346 letter from `LETTER_CODE`, so no device is ever
 * printed under its library id ("energy-meter1").
 */
const PREFIX: Record<string, string> = {
  earth: 'GND',
  breaker: 'QF',
  disconnector: 'QS',
  'earthing-switch': 'QE',
  'load-switch': 'QL',
  fuse: 'FU',
  'transformer-2w': 'T',
  'transformer-3w': 'T',
  autotransformer: 'AT',
  ct: 'CT',
  pt: 'PT',
  generator: 'G',
  'sync-motor': 'M',
  'async-motor': 'M',
  // Not L: "L1" beside a supply reads as the phase.
  'grid-source': 'GRID',
  load: 'L',
  battery: 'BAT',
  'shunt-reactor': 'LR',
  'series-reactor': 'LR',
  'shunt-capacitor': 'C',
  arrester: 'FBL',
  'grounding-transformer': 'TG',
  ngr: 'NGR',
  'arc-suppression-coil': 'ASC',
  pv: 'PV',
  'wind-turbine': 'WT',
  rectifier: 'RT',
  inverter: 'INV',
  'converter-bidir': 'PCS',
};

const BUS_PREFIX = 'B';
const JUNCTION_PREFIX = 'J';

function usedIds(diagram: DiagramFile): Set<string> {
  return new Set([
    ...diagram.elements.map((e) => e.id),
    ...(diagram.buses ?? []).map((b) => b.id),
    ...(diagram.junctions ?? []).map((j) => j.id),
  ]);
}

/** Designations the drawing shows: what each device's name starts with. An
 *  id alone is not enough — a motor renamed "M2" makes a new "M2" a double. */
function shownDesignations(diagram: DiagramFile): Set<string> {
  const out = new Set<string>();
  for (const el of diagram.elements) {
    const m = /^-?([A-Z]+\d+)/i.exec((el.name ?? '').trim());
    if (m) out.add(m[1].toUpperCase());
  }
  return out;
}

/** Id of a new element, which is also what it is labelled until it is named:
 *  the kind's letter code and the lowest number nothing else uses. */
export function newElementId(diagram: DiagramFile, kind: string): ElementId {
  const prefix = PREFIX[kind] ?? LETTER_CODE[kind] ?? OTHER_CODE;
  const used = usedIds(diagram);
  const shown = shownDesignations(diagram);
  let n = 1;
  while (used.has(`${prefix}${n}`) || shown.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** Symbols the document defines itself: what they are is not known, and the
 *  standard's class for "two or more purposes" says as much. */
const OTHER_CODE = 'A';

/**
 * Letter code (IEC 81346-2, in the form circuit diagrams are drawn with) a
 * newly placed device is tagged by on a circuit diagram. Kinds without one
 * (earth, continuation arrows, single-line blocks) are not tagged there.
 *
 * A contact's tag is its operator's, which placing one cannot know. It gets a
 * free one of the operator's class: the drawing check then says that no coil
 * carries it, and a coil placed next takes it (see `orphanTag`).
 */
const CIRCUIT_TAG_CODE: Record<string, string> = {
  // Switching power: breakers, switch-disconnectors, motor-protection breaker.
  breaker: 'Q',
  'breaker-3p': 'Q',
  'motor-breaker-3p': 'Q',
  'switch-disconnector-3p': 'Q',
  disconnector: 'Q',
  'dc-disconnector': 'Q',
  'load-switch': 'Q',
  'fuse-switch-disconnector': 'Q',
  'earthing-switch': 'Q',
  'transfer-switch': 'Q',
  'motor-starter': 'Q',
  // Protection: fuses, MCB, RCD, overload relays, protective relays.
  fuse: 'F',
  'fuse-3p': 'F',
  'mcb-1pn': 'F',
  rcd: 'F',
  'rcd-4p': 'F',
  'gfci-breaker': 'F',
  'overload-relay-3p': 'F',
  'thermal-overload': 'F',
  'protective-relay': 'F',
  'phase-failure-relay': 'F',
  arrester: 'F',
  contactor: 'KM',
  'contactor-2p': 'KM',
  'contactor-3p': 'KM',
  'relay-coil': 'K',
  plc: 'K',
  'plc-inputs-8': 'K',
  'plc-outputs-8': 'K',
  'time-relay': 'KT',
  // Manual control.
  'push-button': 'S',
  'push-button-break': 'S',
  'emergency-stop': 'S',
  'selector-switch': 'S',
  // Position / proximity switches and sensors detect rather than get pressed.
  'limit-switch': 'B',
  'limit-switch-break': 'B',
  'proximity-switch': 'B',
  photocell: 'B',
  thermocouple: 'B',
  'indicator-light': 'H',
  bell: 'H',
  buzzer: 'H',
  siren: 'H',
  'async-motor': 'M',
  'sync-motor': 'M',
  'dc-motor': 'M',
  // Solenoid (valve) coil: IEC 81346-2:2019 MB, "electromagnetic drive".
  'solenoid-valve': 'MB',
  'motor-3ph': 'M',
  'motor-3ph-6t': 'M',
  terminal: 'X',
  'terminal-block': 'X',
  'socket-outlet': 'X',
  'supply-3ph': 'X',
  'transformer-2w': 'T',
  'transformer-3w': 'T',
  autotransformer: 'T',
  ct: 'T',
  pt: 'T',
  'voltage-regulator': 'T',
  rectifier: 'T',
  inverter: 'T',
  'dc-dc-converter': 'T',
  'converter-bidir': 'T',
  mppt: 'T',
  vfd: 'T',
  'soft-starter': 'T',
  'power-supply': 'G',
  generator: 'G',
  genset: 'G',
  battery: 'G',
  ups: 'G',
  pv: 'G',
  'wind-turbine': 'G',
  ammeter: 'P',
  voltmeter: 'P',
  wattmeter: 'P',
  varmeter: 'P',
  'energy-meter': 'P',
  'frequency-meter': 'P',
  'power-factor-meter': 'P',
  synchronoscope: 'P',
  heater: 'E',
  luminaire: 'E',
  resistor: 'R',
  capacitor: 'C',
  'shunt-capacitor': 'C',
  inductor: 'L',
  'shunt-reactor': 'L',
  'series-reactor': 'L',
  diode: 'V',
  'zener-diode': 'V',
  thyristor: 'V',
  triac: 'V',
  igbt: 'V',
  // Contacts, by what operates them.
  'make-contact': 'K',
  'break-contact': 'K',
  'changeover-contact': 'K',
  'on-delay-make-contact': 'KT',
  'on-delay-break-contact': 'KT',
  'off-delay-make-contact': 'KT',
  'off-delay-break-contact': 'KT',
  'overload-contact-break': 'F',
  'overload-contact-make': 'F',
};

/** Letter codes of every kind: the circuit-diagram ones, plus what only a
 *  single-line diagram draws or what a circuit diagram leaves untagged. */
const LETTER_CODE: Record<string, string> = {
  ...CIRCUIT_TAG_CODE,
  recloser: 'Q',
  'overcurrent-relay': 'F',
  'undervoltage-relay': 'F',
  'reverse-power-relay': 'F',
  'distance-relay': 'F',
  'buchholz-relay': 'F',
  // Assemblies: a board or a charging station does several jobs in one.
  panelboard: 'A',
  'ev-charger': 'A',
  // Conducting and connecting.
  busduct: 'W',
  'busduct-tap': 'W',
  'dc-combiner': 'X',
  'continuation-out': 'X',
  'continuation-in': 'X',
};

/** The letter code `kind` is tagged by on a circuit diagram, if it has one. */
export function circuitTagCode(kind: string): string | undefined {
  return CIRCUIT_TAG_CODE[kind];
}

/**
 * Id and name for a device placed on a circuit diagram: the next free tag of
 * its letter code, numbered per code (-KM1, -KM2…), e.g. `{ id: 'KM2', name:
 * '-KM2' }`. A tag counts as taken when any element's name starts with it
 * (contacts carry their operator's tag, terminals "-X1:3") or an unnamed
 * element's id is it. `null` for kinds without a code.
 */
export function newCircuitTag(
  diagram: DiagramFile,
  kind: string,
): { id: ElementId; name: string } | null {
  const code = CIRCUIT_TAG_CODE[kind];
  if (!code) return null;
  const orphan = orphanTag(diagram, kind);
  if (orphan) {
    const used = usedIds(diagram);
    const base = orphan.replace(/^-/, '');
    let id = base;
    for (let k = 2; used.has(id); k++) id = `${base}_${k}`;
    return { id, name: orphan };
  }
  const taken = new Set<number>();
  const byName = new RegExp(`^-?${code}(\\d+)`);
  const byId = new RegExp(`^${code}(\\d+)$`);
  for (const el of diagram.elements) {
    const m = el.name !== undefined ? byName.exec(el.name.trim()) : byId.exec(el.id);
    if (m) taken.add(Number(m[1]));
  }
  let n = 1;
  while (taken.has(n)) n++;
  const used = usedIds(diagram);
  let id = `${code}${n}`;
  for (let k = 2; used.has(id); k++) id = `${code}${n}_${k}`;
  return { id, name: `-${code}${n}` };
}

/**
 * The tag a coil (or overload relay) placed now should carry: one that
 * contacts already on the drawing have and no coil does. Drawing the main
 * contacts of -KM1 first and its coil second is the normal order, and a coil
 * tagged -K1 beside them is a second device. Main contacts come first, then
 * auxiliary ones; a timer coil only answers to delayed contacts, an overload
 * relay to 95-96 / 97-98, a plain coil to neither.
 */
function orphanTag(diagram: DiagramFile, kind: string): string | null {
  const family = OPERATOR_KINDS[kind];
  if (!family) return null;
  const owned = new Set<string>();
  for (const el of diagram.elements) {
    if (OPERATOR_KINDS[el.kind]) owned.add(normalizeTag(el.name));
  }
  const fits = (k: string): boolean => {
    if (!OPERATED_KINDS[k]?.includes(family)) return false;
    if (family === 'protection') return k.startsWith('overload-contact');
    return k.includes('-delay-') === (kind === 'time-relay');
  };
  const orphans = diagram.elements.filter((el) => {
    const tag = normalizeTag(el.name);
    // A plain tag only: "-K1:13" names a pin of something else. And one of
    // this kind's own class; a relay coil answers to any (-K1, -KM1, -KA1).
    const letters = /^([a-z]+)\d+$/.exec(tag)?.[1].toUpperCase();
    if (!letters || (kind !== 'relay-coil' && letters !== CIRCUIT_TAG_CODE[kind])) return false;
    return fits(el.kind) && !owned.has(tag);
  });
  const pick = orphans.find((el) => el.kind.startsWith('contactor')) ?? orphans[0];
  return pick ? (pick.name ?? '').split(/\r\n|\r|\n/)[0].trim() : null;
}

/** Ratings a new device starts with: the library's defaults that print on the
 *  drawing (an RCD's 30 mA). Written into the device rather than implied, so
 *  the panel and the drawing agree and older drawings gain no text. */
function initialParams(kind: string): Record<string, ParamValue> | undefined {
  const out: Record<string, ParamValue> = {};
  for (const p of libraryById[kind]?.params ?? []) {
    if (p.showOnCanvas && p.default !== undefined) out[p.name] = p.default;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Identity of an element the user is placing: the circuit-diagram tag when
 * the drawing is one and the kind has a letter code, else the single-line id
 * with no name; plus the ratings it starts with. Every placement path (free drop, bus tap, drag from a pin)
 * goes through here so they agree.
 */
export function newPlacedElement(
  diagram: DiagramFile,
  kind: string,
): { id: ElementId; name?: string; params?: Record<string, ParamValue> } {
  const params = initialParams(kind);
  return {
    ...((isCircuitDiagram(diagram) && newCircuitTag(diagram, kind)) || { id: newElementId(diagram, kind) }),
    ...(params ? { params } : {}),
  };
}

export function newBusId(diagram: DiagramFile): ElementId {
  const used = usedIds(diagram);
  let n = 1;
  while (used.has(`${BUS_PREFIX}${n}`)) n++;
  return `${BUS_PREFIX}${n}`;
}

export function newJunctionId(diagram: DiagramFile): ElementId {
  const used = usedIds(diagram);
  let n = 1;
  while (used.has(`${JUNCTION_PREFIX}${n}`)) n++;
  return `${JUNCTION_PREFIX}${n}`;
}

export function newAnnotationId(diagram: DiagramFile): string {
  const used = new Set((diagram.annotations ?? []).map((a) => a.id));
  let n = 1;
  while (used.has(`a${n}`)) n++;
  return `a${n}`;
}

/**
 * Content-hashed wire id. Two wires with the same pair of endpoints collide
 * intentionally — duplicate `addWire` is a no-op, and migration / save
 * round-trips produce stable diffs.
 */
export function wireIdFromEnds(a: WireEnd, b: WireEnd): WireId {
  const sorted = [a, b].sort();
  const text = `${sorted[0]}|${sorted[1]}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `w_${(h >>> 0).toString(36)}`;
}
