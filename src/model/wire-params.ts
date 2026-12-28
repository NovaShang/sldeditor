import type { LibraryParamField } from './library';
import type { SymbolStandard } from './types';

const CABLE: LibraryParamField = { name: 'cable', label: '电缆型号', type: 'string', showOnCanvas: 'listed' };
const SIZE: LibraryParamField = { name: 'size', label: '截面', type: 'string', showOnCanvas: 'listed' };

/** How long the cable is: for the table and the circuit's card, not printed. */
const LENGTH: LibraryParamField = { name: 'length', label: '长度', type: 'number', unit: 'm' };

/**
 * The params of a wire, declared the way a library entry declares a device's.
 * Printed beside the line as one text, in this order: "YJV22 4×95 mm²", and
 * the American way round, "3#4/0 AWG THHN".
 */
export function wireParams(standard: SymbolStandard | undefined): readonly LibraryParamField[] {
  return standard === 'ansi' ? ANSI : IEC;
}
const IEC: readonly LibraryParamField[] = [CABLE, { ...SIZE, conductor: 'iec' }, LENGTH];
const ANSI: readonly LibraryParamField[] = [{ ...SIZE, conductor: 'ansi' }, CABLE, LENGTH];

/** Cross-sections of IEC 60228 above the AWG numbers and below 250 kcmil. */
const MM2_ONLY: ReadonlySet<number> = new Set([25, 35, 50, 70, 95, 120, 150, 185, 240]);
const KCMIL: ReadonlySet<number> = new Set([250, 300, 350, 400, 500, 600, 700, 750, 800, 900, 1000, 1250, 1500, 1750, 2000]);

/** "2 sets of", "(3)", "2-" before a gauge or "3/C". */
const SETS = String.raw`(?:\(\s*\d+\s*\)\s*|\d+\s*(?:sets?|runs?)\s*(?:of\s+)?|\d+\s*-\s*(?=#|\d+\s*/\s*[0c]))?`;
/** "4×", "4×(3×", "4G", "3#", "3/C", "3C-". */
const CORES = String.raw`(?:\d+\s*[x×х*]\s*\(?\s*)*(?:\d+\s*(?:[x×х*g]|/\s*c\b\s*[-,]?|c\s*-|-?\s*(?=#))\s*)?`;
const SIZE_OF = String.raw`(#?)\s*(\d+(?:[.,]\d+)?)(\s*/\s*0)?(?![\d.])`;
const FIRST = new RegExp(`^${SETS}${CORES}${SIZE_OF}`, 'i');
/** What may follow: smaller conductors, "+1×50", "/25", "+ 1#4 G". */
const NEXT = new RegExp(String.raw`^[\s)]*[+/,&]\s*\(?${CORES}${SIZE_OF}\)*(?:\s*(?:PEN|PE|EGC|N|G|E)\b)?`, 'i');

type SizeUnit = 'mm²' | 'AWG' | 'kcmil' | '#';

/** The unit of one conductor's number, or null when it can be read two ways. */
function unitOfSize([, gauge, number, aught]: RegExpExecArray, ansi: boolean): SizeUnit | null {
  if (aught) return gauge ? '#' : 'AWG';
  const n = Number(number.replace(',', '.'));
  if (gauge) return KCMIL.has(n) ? 'kcmil' : '#';
  if (!(n > 0)) return null;
  if (!ansi || MM2_ONLY.has(n) || !Number.isInteger(n)) return 'mm²';
  return KCMIL.has(n) ? 'kcmil' : n <= 40 ? 'AWG' : null;
}

/**
 * A cross-section with its unit, as it is stored when it is entered. The unit
 * belongs to the value: `2` typed on an ANSI drawing is 2 AWG for good, and
 * stays so when the drawing goes over to IEC.
 *
 *  - "4/0" is a gauge on any drawing, and so is "#2", which says so already.
 *  - AWG ends at 4/0. From 250 up an ANSI drawing means kcmil. Between the two
 *    there is only mm²: "95" is neither a gauge nor a kcmil size.
 *  - Whatever is not certain gets nothing, and then nowhere: `100` on an ANSI
 *    drawing, text that cannot be read to its end, sizes in two units.
 */
export function withSizeUnit(value: string, standard: SymbolStandard | undefined): string {
  const text = value.trim().replace(/mm\s*\^?2(?!\d)/gi, 'mm²');
  if (!/\d/.test(text) || /²|mm|sq|awg|cmil|mcm/i.test(text)) return text;
  const ansi = standard === 'ansi';
  const first = FIRST.exec(text);
  if (!first) return text;
  const units = new Set([unitOfSize(first, ansi)]);
  let rest = text.slice(first[0].length);
  for (let m = NEXT.exec(rest); m; m = NEXT.exec(rest)) {
    units.add(unitOfSize(m, ansi));
    rest = rest.slice(m[0].length);
  }
  if (/[^\s)]/.test(rest)) return text;
  // "3×25+1×16": one of them can only be mm², so the other is as well.
  if (ansi && units.has('mm²') && !/#|\/\s*0/.test(text)) units.delete('AWG');
  const [unit] = units;
  // "3/C 4" is not how an IEC cable is written, whatever the drawing says.
  if (units.size !== 1 || !unit || unit === '#' || (unit === 'mm²' && /\d\s*\/?\s*c\b/i.test(text))) return text;
  return `${text} ${unit}`;
}
