/**
 * Power-rating units: W / kW / MW, VA / kVA / MVA, var / kvar / Mvar.
 *
 * A library param keeps ONE unit for what is stored (`LibraryParamField.unit`:
 * the generic load's `P` is in MW, a transformer's `S` in MVA) — that is the
 * document's meaning and never changes, so no existing drawing changes value.
 * What changes is how the number is shown and typed:
 *
 *  - Display: a value below 1 in a mega-unit is spelled out in the smaller
 *    unit (`0.006` MVA → `6kVA`, `0.0005` MW → `500W`). Values of 1 and more
 *    stay as they were (`2.5MVA`), as do kilo- and base-unit params, so the
 *    labels of drawings with sensible ratings render exactly as before.
 *  - Entry: the property panel offers the family's units and converts what is
 *    typed back to the stored unit (`6` kW → `0.006` MW); a typed suffix
 *    (`6 kW`) works too.
 */

import type { Locale } from '../i18n';
import { readNumber, splitUnit, type NumberReading } from './number-entry';

export interface PowerUnitFamily {
  /** Units smallest first: base, kilo, mega. */
  units: readonly [string, string, string];
}

const FAMILIES: readonly PowerUnitFamily[] = [
  { units: ['W', 'kW', 'MW'] },
  { units: ['VA', 'kVA', 'MVA'] },
  { units: ['var', 'kvar', 'Mvar'] },
];

/** Volts: typed in either unit ("480 V" in a kV field), but the field and the
 *  label keep the unit they have. */
const VOLTAGE: PowerUnitFamily = { units: ['V', 'kV', 'MV'] };

/** Spellings accepted for each unit (lower-cased), beyond the canonical one. */
const ALIASES: Record<string, string> = {
  w: 'W',
  kw: 'kW',
  mw: 'MW',
  va: 'VA',
  kva: 'kVA',
  mva: 'MVA',
  var: 'var',
  kvar: 'kvar',
  mvar: 'Mvar',
};

interface Located {
  family: PowerUnitFamily;
  /** Power of 1000: 0 base, 1 kilo, 2 mega. */
  step: number;
  unit: string;
}

function locate(unit: string | undefined): Located | null {
  if (!unit) return null;
  const name = unit.trim().toLowerCase();
  if (name === 'v' || name === 'kv') {
    return { family: VOLTAGE, step: name === 'v' ? 0 : 1, unit: name === 'v' ? 'V' : 'kV' };
  }
  const canon = ALIASES[name];
  if (!canon) return null;
  for (const family of FAMILIES) {
    const step = family.units.indexOf(canon);
    if (step >= 0) return { family, step, unit: canon };
  }
  return null;
}

/** The units a param stored in `unit` can be shown / typed in, or null. */
export function powerUnitChoices(unit: string | undefined): readonly string[] | null {
  const at = locate(unit);
  return at && at.family !== VOLTAGE ? at.family.units : null;
}

/** Whether a number typed for `unit` may carry another unit of its kind. */
export function hasUnitFamily(unit: string | undefined): boolean {
  return locate(unit) !== null;
}

/** Whether two params measure the same thing, whatever unit each stores. */
export function sameQuantity(a: string | undefined, b: string | undefined): boolean {
  if ((a ?? '') === (b ?? '')) return true;
  const [x, y] = [locate(a), locate(b)];
  return !!x && !!y && x.family === y.family;
}

/** Twelve significant digits: enough for any rating, none of the float dust. */
function clean(n: number): number {
  return Number(n.toPrecision(12));
}

/** `value` stored in `from`, expressed in `to` (same family). */
export function convertPower(value: number, from: string, to: string): number {
  const a = locate(from);
  const b = locate(to);
  if (!a || !b || a.family !== b.family || a.step === b.step) return value;
  return clean(value * 1000 ** (a.step - b.step));
}

/**
 * The unit a stored value reads best in: a mega-unit value below 1 drops to
 * kilo (or base below 0.001). Anything else keeps its stored unit.
 */
export function displayPowerUnit(value: number | undefined, unit: string): string {
  const at = locate(unit);
  if (!at || at.step !== 2 || value === undefined || !Number.isFinite(value) || value === 0) {
    return unit;
  }
  const abs = Math.abs(value);
  if (abs >= 1) return unit;
  return abs >= 0.001 ? at.family.units[1] : at.family.units[0];
}

/** The unit an empty rating field starts in: kW, kVA or kvar for the params
 *  stored in mega-units, the stored unit for the rest. */
export function entryPowerUnit(unit: string): string {
  const at = locate(unit);
  return at && at.step === 2 ? at.family.units[1] : unit;
}

/**
 * Canvas / export label text for a param value: `${value}${unit}`, with a
 * small mega-unit power spelled out in the smaller unit.
 */
export function formatParamValue(value: unknown, unit: string | undefined): string {
  if (typeof value === 'number' && unit && locate(unit)) {
    const shown = displayPowerUnit(value, unit);
    return `${convertPower(value, unit, shown)}${shown}`;
  }
  return `${value}${unit ?? ''}`;
}

/**
 * The same for a param marked `autoUnit`: also up. Volts change to kV at 1000,
 * power at 10 000 (a 2500 kVA genset is not a 2.5 MVA one).
 */
export function formatParamValueAuto(value: unknown, unit: string | undefined): string {
  const at = locate(unit);
  if (typeof value !== 'number' || !at || !Number.isFinite(value) || value === 0) return formatParamValue(value, unit);
  const up = at.family === VOLTAGE ? 1000 : 10_000;
  const top = at.family === VOLTAGE ? 1 : 2;
  let step = at.step;
  let v = value;
  while (step < top && Math.abs(v) >= up) {
    v = clean(v / 1000);
    step++;
  }
  while (step > 0 && Math.abs(v) < 1) {
    v = clean(v * 1000);
    step--;
  }
  return `${v}${at.family.units[step]}`;
}

/**
 * Read what a user typed into a power field: a number (`readNumber` has the
 * rules for commas and points), optionally followed by a unit of the same
 * family (`6`, `6kW`, `7,5 kva`). The number is read in `typedUnit` when no
 * suffix is given. The value comes back in `storedUnit`; null when the text
 * is not a number, or names a unit of another family.
 */
export function readPowerInput(
  text: string,
  typedUnit: string,
  storedUnit: string,
  locale?: Locale,
): NumberReading {
  const stored = locate(storedUnit);
  if (!stored) return null;
  const [number, suffix] = splitUnit(text);
  let from = typedUnit;
  if (suffix) {
    const typed = locate(suffix);
    if (!typed || typed.family !== stored.family) return null;
    from = typed.unit;
  }
  const reading = readNumber(number, locale);
  if (!reading || 'ambiguous' in reading) return reading;
  return { value: convertPower(reading.value, from, stored.unit) };
}

/** `readPowerInput`, with an ambiguous entry ("1,250") refused like any other
 *  text that cannot be read: the value in `storedUnit`, or null. */
export function parsePowerInput(
  text: string,
  typedUnit: string,
  storedUnit: string,
): number | null {
  const reading = readPowerInput(text, typedUnit, storedUnit);
  return reading && 'value' in reading ? reading.value : null;
}
