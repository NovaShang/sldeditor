import type { LibraryParamField } from './library';
import type { SymbolStandard } from './types';

const CABLE: LibraryParamField = { name: 'cable', label: '电缆型号', type: 'string', showOnCanvas: 'listed' };
const SIZE: LibraryParamField = { name: 'size', label: '截面', type: 'string', showOnCanvas: 'listed' };

/**
 * The params of a wire, declared the way a library entry declares a device's.
 * Printed beside the line as one text, in this order: "YJV22 4×95 mm²", and
 * the American way round, "3#4/0 AWG THHN".
 */
export function wireParams(standard: SymbolStandard | undefined): readonly LibraryParamField[] {
  return standard === 'ansi' ? ANSI : IEC;
}
const IEC: readonly LibraryParamField[] = [CABLE, { ...SIZE, conductor: 'iec' }];
const ANSI: readonly LibraryParamField[] = [{ ...SIZE, conductor: 'ansi' }, CABLE];

/** Cross-sections of IEC 60228 above the AWG numbers and below 250 kcmil. */
const MM2_ONLY: ReadonlySet<number> = new Set([25, 35, 50, 70, 95, 120, 150, 185, 240]);

/**
 * A cross-section with its unit. The unit belongs to the value: `2` typed on an
 * ANSI drawing is 2 AWG for good, and stays so when the drawing goes over to
 * IEC. Text that names a unit, or that this cannot read, is left alone.
 *
 *  - "4/0" is a gauge on any drawing, and so is "#2", which says so already.
 *  - On an ANSI drawing 250 and up is kcmil. Between the two there is only
 *    mm²: "95" is neither a gauge nor a kcmil size.
 */
export function withSizeUnit(value: string, standard: SymbolStandard | undefined): string {
  const text = value.trim().replace(/mm\s*\^?2(?!\d)/gi, 'mm²');
  if (!/\d/.test(text) || /²|mm|sq|awg|cmil|mcm/i.test(text)) return text;
  // The size of the main conductors: after "4×", "4G", "3#", "(3)", or alone.
  const m = /^(?:\(\d+\)\s*|\d+\s*-\s*(?=#|\d+\/0))?(?:\d+\s*[x×*]\s*\(?\s*)*(?:\d+\s*(?:[x×*g]|(?=#))\s*)?(#?)\s*(\d+(?:[.,]\d+)?)(\/0)?(?=$|[\s+)/,])/i.exec(text);
  if (!m) return text;
  const n = Number(m[2].replace(',', '.'));
  if (m[3]) return m[1] ? text : `${text} AWG`;
  if (m[1]) return n >= 250 ? `${text} kcmil` : text;
  if (!(n > 0)) return text;
  if (standard !== 'ansi' || MM2_ONLY.has(n) || !Number.isInteger(n)) return `${text} mm²`;
  return n >= 250 ? `${text} kcmil` : n <= 40 ? `${text} AWG` : text;
}
