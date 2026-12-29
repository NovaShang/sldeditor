/**
 * What a param prints on the drawing. One place for devices, busbars and
 * wires, so canvas, SVG, PDF and DXF agree.
 */

import type { LibraryParamField, ParamValue, SymbolStandard } from '../model';
import { formatParamValue, formatParamValueAuto } from './power-units';

type Params = Readonly<Record<string, ParamValue>> | undefined;
/** Whatever carries params: a device, a busbar, a wire. */
export interface ParamHost {
  params?: Record<string, ParamValue>;
  labelParams?: string[];
}

/** The value of a param, or undefined when nobody filled it in. */
export function givenParam(params: Params, name: string): ParamValue | undefined {
  const v = params?.[name] as ParamValue | null | undefined;
  return v === undefined || v === null || v === '' ? undefined : v;
}

export function isParamPrinted(field: LibraryParamField, host: ParamHost): boolean {
  return field.showOnCanvas === 'listed'
    ? host.labelParams?.includes(field.name) === true
    : field.showOnCanvas === true;
}

/** Params that have a value the drawing does not show, only because the file
 *  is older than their declaration. */
export function unlistedParams(fields: readonly LibraryParamField[], host: ParamHost): LibraryParamField[] {
  if (!host.params) return [];
  return fields.filter(
    (f) => f.showOnCanvas === 'listed' && givenParam(host.params, f.name) !== undefined && !isParamPrinted(f, host),
  );
}

/** Three switched poles and a neutral: "3P+N". Says its unit in the middle. */
const POLES_AND_N = /^[1-3]P\+N$/;
/** Whether text in a field with a unit has it already: "16 A" in amps. */
const saysUnit = (v: ParamValue, unit: string | undefined): boolean =>
  typeof v === 'string' && !!unit && (POLES_AND_N.test(v) || /\d\s*\D*$/.exec(v)?.[0].slice(1).trim().toLowerCase() === unit.toLowerCase());

/** Fractional horsepower the way nameplates have it: 1/3, not 0.3333. */
function horsepower(v: number): string {
  if (v > 0 && v < 1) {
    for (const d of [2, 3, 4, 6, 8, 12, 20]) {
      const n = Math.round(v * d);
      if ((n === 1 || (n > 1 && d <= 8)) && Math.abs(v - n / d) < 6e-5) return `${n}/${d}`;
    }
  }
  return String(v);
}

/**
 * What a value prints. `asBefore`: the way it was printed before a value could
 * bring its own unit, and before volts were written in the unit they read best
 * in, for a value that has been on the drawing since then.
 */
function paramText(field: LibraryParamField, v: ParamValue, asBefore = false): string {
  let text: string;
  if (!asBefore && saysUnit(v, field.unit)) text = String(v);
  else if (field.unit === 'HP' && typeof v === 'number') text = `${horsepower(v)}HP`;
  else if (field.oneUnit) text = `${v}${field.unit ?? ''}`;
  else if (field.autoUnit && !asBefore) text = formatParamValueAuto(v, field.unit);
  else text = formatParamValue(v, field.unit);
  if (!field.format) return text;
  // "Class J" typed where the label adds "Class" itself, "NEMA 1" for "Size 1".
  const words = field.format.replace('{}', '').trim().toLowerCase();
  if (typeof v === 'string' && (v.toLowerCase().includes(words) || /^nema/i.test(v))) return text;
  return field.format.replace('{}', () => text);
}

/** An always printed value that prints otherwise when it is entered today. The
 *  object lists it then (`labelParams`), so that the values of an older file
 *  stay as they are on its drawing. */
export function isPrintedAnew(field: LibraryParamField, v: ParamValue | undefined): boolean {
  if (field.showOnCanvas !== true || v === undefined) return false;
  return [field, { ...field, ...field.ansi }].some((f) => paramText(f, v) !== paramText(f, v, true));
}

/** The label lines of an object's params, in the order they are declared. */
export const paramLines = (fields: readonly LibraryParamField[], host: ParamHost): string[] =>
  printedParams(fields, host).map((p) => p.text);

/** The same lines, each with the name of its param. */
export function printedParams(fields: readonly LibraryParamField[], host: ParamHost): { name: string; text: string }[] {
  const { params } = host;
  if (!params) return [];
  const lines: { name: string; text: string }[] = [];
  for (const p of fields) {
    if (!isParamPrinted(p, host)) continue;
    const v = givenParam(params, p.name);
    if (v === undefined) continue;
    // Printed with the value it goes in front of: "C16", the way the device
    // itself is marked, rather than "16A" and a loose "C".
    if (p.prefixes && givenParam(params, p.prefixes) !== undefined) continue;
    const ahead = p.follows && fields.find((q) => q.name === p.follows);
    if (ahead && isParamPrinted(ahead, host) && givenParam(params, ahead.name) !== undefined) continue;
    const behind = fields.filter((q) => q.follows === p.name && isParamPrinted(q, host)).flatMap((q) => givenParam(params, q.name) ?? []);
    const front = fields.find((q) => q.prefixes === p.name && q.showOnCanvas);
    const prefix = front && givenParam(params, front.name);
    const text = prefix !== undefined ? `${prefix}${v}` : paramText(p, v, p.showOnCanvas === true && !host.labelParams?.includes(p.name));
    lines.push({ name: p.name, text: [text, ...behind].join(' ') });
  }
  return lines;
}

/** The fields of `entry` as a drawing to `standard` reads them. */
export function fieldsForStandard(
  fields: LibraryParamField[],
  standard: SymbolStandard | undefined,
): LibraryParamField[] {
  if (standard !== 'ansi' || !fields.some((f) => f.ansi)) return fields;
  return fields.map((f) => (f.ansi ? { ...f, ...f.ansi } : f));
}
