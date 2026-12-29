/**
 * Reading what is typed into a rating's field. Whatever the drawing prints for
 * a value can be typed back ("400AF", "uk=6%", "28A FLA"), in any unit of the
 * same quantity ("25000 A" in a kA field). A number alone is in the unit the
 * field shows, always: no unit is remembered from another device.
 */

import type { Locale } from '../i18n';
import type { DiagramFile, LibraryParamField, ParamValue } from '../model';
import { libraryById } from '../element-library';
import { readNumber, splitUnit, type NumberReading } from './number-entry';
import { displayPowerUnit, entryPowerUnit, formatParamValue, powerUnitChoices } from './power-units';

const PREFIXES: [string, number][] = [
  ['G', 1e9],
  ['M', 1e6],
  ['k', 1e3],
  ['', 1],
  ['m', 1e-3],
  ['μ', 1e-6],
  ['n', 1e-9],
];
/** Base unit → the SI prefixes it is written with here. */
const SI: Record<string, string> = { W: 'GMk', VA: 'GMk', var: 'Mk', V: 'Mkm', A: 'kmμ', Ω: 'Mkmμ', F: 'mμn', H: 'mμ', Wh: 'Mk', s: 'm' };

interface Unit {
  base: string;
  factor: number;
}
/** By spelling. A lower-case m is mega for power and milli elsewhere, as
 *  "mw" and "ma" are typed; nothing on these drawings is in milliwatts. */
const UNITS = new Map<string, Unit>();
for (const [base, prefixes] of Object.entries(SI)) {
  for (const [p, factor] of PREFIXES) {
    if (p !== '' && !prefixes.includes(p)) continue;
    UNITS.set(p + base, { base, factor });
    const lower = (p + base).toLowerCase();
    if (!UNITS.has(lower)) UNITS.set(lower, { base, factor });
  }
}
for (const [name, base, factor] of [
  ['hp', 'W', 745.7],
  ['ohm', 'Ω', 1],
  ['ohms', 'Ω', 1],
  ['uf', 'F', 1e-6],
  ['uh', 'H', 1e-6],
  ['min', 's', 60],
  // Interrupting ratings: 65 kAIC.
  ['kaic', 'A', 1e3],
  ['aic', 'A', 1],
  ['amp', 'A', 1],
  ['amps', 'A', 1],
] as [string, string, number][]) {
  UNITS.set(name, { base, factor });
}
/** NFKC has turned the ohm and micro signs into the Greek letters. */
const unitOf = (name: string | undefined): Unit | undefined => {
  const n = name?.normalize('NFKC');
  return n ? (UNITS.get(n) ?? UNITS.get(n.toLowerCase())) : undefined;
};

/** `n` in unit `from` as a number of `to`; null when they measure different
 *  things. */
function convert(n: number, from: string, to: string | undefined): number | null {
  if (from.toLowerCase() === to?.toLowerCase()) return n;
  const [a, b] = [unitOf(from), unitOf(to)];
  if (!a || !b || a.base !== b.base) return null;
  // A horsepower is no round number of watts: 20 HP is 14.9 kW.
  const digits = (a.factor === 745.7) !== (b.factor === 745.7) ? 3 : 12;
  return Number(((n * a.factor) / b.factor).toPrecision(digits));
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `text` without the words a drawing prints round the value, to either
 *  standard: "400AF" can be typed on an IEC one. */
function bare(text: string, field: LibraryParamField): string {
  let s = text.replace(new RegExp(`^${escape(field.name)}(?:\\s*[=:]\\s*|\\s+(?=\\d))`, 'i'), '');
  if (field.name === 'frame') s = s.replace(/^(?:Inm|Imn)\s*=?\s*/i, '').replace(/(\d\s*)AF$/i, '$1A');
  for (const format of [field.format, field.ansi?.format]) {
    const [before = '', after = ''] = (format ?? '').split('{}').map((w) => w.trim());
    if (before) s = s.replace(new RegExp(`^${escape(before)}\\s*`, 'i'), '');
    if (after) s = s.replace(new RegExp(`\\s*${escape(after)}$`, 'i'), '');
  }
  return s;
}

/** "1/2", "1/3", "7 1/2", "7-1/2", "½": how horsepower is written. */
function readFraction(text: string): number | null {
  const m = /^(?:(\d+)(?:\s+|\s*-\s*))?(\d+)\s*[/⁄]\s*([2-8]|1[0268]|20)$/.exec(text.trim());
  return m ? Number((Number(m[1] ?? 0) + Number(m[2]) / Number(m[3])).toFixed(4)) : null;
}

/**
 * The value `text` gives `field`, in the unit the field stores. A number alone
 * is in `shownUnit`. Null when it cannot be read.
 */
export function readRating(
  text: string,
  field: LibraryParamField,
  shownUnit: string | undefined,
  locale?: Locale,
): NumberReading {
  // "7½" would turn into "71⁄2".
  const s = bare(text.replace(/(\d)\s*([½¼¾⅓⅔⅙⅛⅜⅝⅞])/g, '$1 $2').normalize('NFKC').trim(), field);
  const [number, suffix] = splitUnit(s);
  const fraction = field.unit === 'HP' ? readFraction(number) : null;
  const reading: NumberReading = fraction !== null ? { value: fraction } : readNumber(number, locale);
  if (!reading || 'ambiguous' in reading) return reading;
  // "22k": the prefix alone, of what the field measures.
  const base = /^[kM]$/.test(suffix) && unitOf(field.unit)?.base;
  const from = base ? suffix + base : suffix || shownUnit;
  if (!from) return field.unit ? null : reading;
  const value = convert(reading.value, from, field.unit);
  return value === null ? null : { value };
}

/** The units a field can be switched between, or null for one it always shows. */
export function unitChoices(field: LibraryParamField): readonly string[] | null {
  if (field.oneUnit) return null;
  return isVoltInKv(field) ? ['V', 'kV'] : powerUnitChoices(field.unit);
}
/** A voltage in kV that is written in volts below 1 kV: on ANSI drawings. */
const isVoltInKv = (field: LibraryParamField) => field.unit === 'kV' && !!field.autoUnit;

/** The unit a field shows: the one the drawing prints, or for an empty field
 *  the one most ratings of the kind are given in. */
export function shownUnit(field: LibraryParamField, value: number | undefined): string {
  const unit = field.unit!;
  if (isVoltInKv(field)) return value !== undefined && Math.abs(value) >= 1 ? 'kV' : 'V';
  return value ? displayPowerUnit(value, unit) : entryPowerUnit(unit);
}

/** Whether a rating can have this value at all. */
export function isPossible(field: LibraryParamField, value: number): boolean {
  if (field.name === 'demand') return value > 0 && value <= 1;
  return value >= 0 && (field.name !== 'cosphi' || value <= 1);
}

/** Nominal voltages of low-voltage systems. */
const LOW_VOLTS = new Set([120, 127, 208, 220, 230, 240, 277, 347, 380, 400, 415, 440, 480, 575, 600, 660, 690]);
/** Those that are grid voltages in kV as well. */
const GRID_KV = new Set([220, 230, 380, 400]);
/** Medium voltages as they are said in kV; nothing runs at so many volts. */
const MEDIUM_KV = new Set([2.4, 4.16, 4.8, 6.6, 6.9, 7.2, 11, 12.47, 13.2, 13.8, 20, 22.9, 23, 24.9, 26.4, 33, 34.5, 46, 69]);
/** Highest usual power of one device, in MW or MVA; 200 for the rest. */
const MOST_MW: Record<string, number> = { 'transformer-2w': 1500, 'transformer-3w': 1500, autotransformer: 1500, generator: 2000, inverter: 500, ups: 20 };

/**
 * What was probably meant by a value that is a thousand times off for the
 * device: 750 MW for a load, 480 kV for a 480 V supply. Asked, never changed:
 * the value stands until the user takes the other one.
 *
 * `was`: the value it replaces, when the number was typed without a unit. A
 * 1 MVA transformer corrected to "1250" is not one of 1250 MVA. `volts`: the
 * other voltages on the drawing, in kV.
 */
export function likelyMeant(
  field: LibraryParamField,
  kind: string,
  value: number,
  { was, volts = [] }: { was?: number; volts?: readonly number[] } = {},
): number | null {
  const unit = unitOf(field.unit);
  if (!unit || !(value > 0)) return null;
  const x = value * unit.factor;
  const down = Number((value / 1000).toPrecision(12));
  const up = Number((value * 1000).toPrecision(12));
  switch (unit.base) {
    case 'W':
    case 'VA':
    case 'var':
      if (field.name === 'Sk' || field.name === 'burden') return null;
      // Typed in the unit the old value was shown in.
      if (was && was * unit.factor >= 1e6 && value / was >= 200) return down;
      if (was && was * unit.factor >= 1e5 && x < 1e6 && was / value >= 500) return up;
      return x > (MOST_MW[kind] ?? 200) * 1e6 ? down : null;
    case 'V': {
      if (field.unit === 'V') return ['Uc', 'MCOV', 'VPR'].includes(field.name) && x < 40 ? up : null;
      if (GRID_KV.has(value)) {
        // 400 is a grid's kV or a board's volts: the rest of the drawing says.
        if (volts.some((v) => v >= 60)) return null;
        return kind !== 'grid-source' || volts.some((v) => v < 1) ? down : null;
      }
      if (x > 1.2e6 || LOW_VOLTS.has(value)) return down;
      return field.name === 'Un' && MEDIUM_KV.has(Number(x.toPrecision(12))) ? up : null;
    }
    case 'A':
      return field.unit === 'kA' ? (value > 1000 ? down : null) : x > 1e5 ? down : null;
    default:
      return null;
  }
}

/** A value with the unit it reads best in. */
export const inWords = (field: LibraryParamField, value: number): string => {
  const unit = field.unit === 'kV' ? (value < 1 ? 'V' : 'kV') : unitChoices(field) ? shownUnit(field, value) : field.unit!;
  const n = convert(value, field.unit!, unit);
  return n === null ? formatParamValue(value, field.unit) : `${n} ${unit}`;
};

/** Every voltage on a drawing but those of `except`, in kV. */
export function voltagesOf(d: DiagramFile, except: ReadonlySet<string>): number[] {
  const all: { id: string; kind?: string; params?: Record<string, ParamValue> }[] = [...d.elements, ...(d.buses ?? [])];
  return all.flatMap(({ id, kind = 'busbar', params }) => {
    if (!params || except.has(id)) return [];
    const unit = libraryById[kind]?.params?.find((f) => f.name === 'Un')?.unit;
    const Un = typeof params.Un === 'number' && unit ? [params.Un * (unit === 'V' ? 1e-3 : 1)] : [];
    const ratio = /transformer/.test(kind) && kind in libraryById ? String(params.ratio ?? '') : '';
    const factor = /[\d\s]V\s*$/i.test(ratio) ? 1e-3 : 1;
    return [...Un, ...(ratio.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => Number(n) * factor)];
  });
}
