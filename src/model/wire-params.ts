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
const IEC: readonly LibraryParamField[] = [CABLE, { ...SIZE, unit: 'mm²' }];
const ANSI: readonly LibraryParamField[] = [SIZE, CABLE];
