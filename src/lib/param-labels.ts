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

/** A size that says its own unit: "95mm²", "2 AWG", "500 kcmil", "#4/0". */
const NAMES_SIZE = /mm|²|awg|kcmil|mcm|#/i;

function paramText(field: LibraryParamField, v: ParamValue): string {
  let text: string;
  if (field.unit === 'mm²') text = NAMES_SIZE.test(String(v)) ? String(v) : `${v} mm²`;
  else if (field.oneUnit) text = `${v}${field.unit ?? ''}`;
  else if (field.autoUnit) text = formatParamValueAuto(v, field.unit);
  else text = formatParamValue(v, field.unit);
  if (!field.format) return text;
  // "Class J" typed where the label adds "Class" itself.
  const words = field.format.replace('{}', '').trim().toLowerCase();
  if (typeof v === 'string' && v.toLowerCase().includes(words)) return text;
  return field.format.replace('{}', () => text);
}

/** The label lines of an object's params, in the order they are declared. */
export function paramLines(fields: readonly LibraryParamField[], host: ParamHost): string[] {
  const { params } = host;
  if (!params) return [];
  const lines: string[] = [];
  for (const p of fields) {
    if (!isParamPrinted(p, host)) continue;
    const v = givenParam(params, p.name);
    if (v === undefined) continue;
    // Printed with the value it goes in front of: "C16", the way the device
    // itself is marked, rather than "16A" and a loose "C".
    if (p.prefixes && givenParam(params, p.prefixes) !== undefined) continue;
    const front = fields.find((q) => q.prefixes === p.name && q.showOnCanvas);
    const prefix = front && givenParam(params, front.name);
    lines.push(prefix !== undefined ? `${prefix}${v}` : paramText(p, v));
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
