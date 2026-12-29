/** What the list under a cell offers. Anything else can be typed. */

import type { useT } from '../../i18n';
import type { InternalModel } from '../../compiler/internal-model';
import { cableSections, ratingsFor } from '../../lib/sizing';
import type { DiagramFile, SymbolStandard } from '../../model';
import { phaseChoices } from '../shell/circuit-facts';
import type { CellOption } from './CellInput';
import type { Column, TableRow } from './cells';

/** Residual currents to choose from. An American breaker has no such types, and
 *  5 mA where it protects persons. */
export const residualOptions = (standard: SymbolStandard | undefined): readonly string[] =>
  standard === 'ansi' ? ['5 mA', '30 mA', '100 mA'] : ['30 mA A', '30 mA F', '30 mA B', '30 mA AC', '100 mA A', '300 mA A'];

/** A phase as the cell shows it, and reads it. */
export const phaseCell = (t: ReturnType<typeof useT>, key: string): string =>
  key === 'three' ? t('tbl.three') : key === 'single' ? t('tbl.one') : key === 'twoLines' ? t('feed.twoLines') : key;

export function optionsFor(t: ReturnType<typeof useT>, d: DiagramFile, m: InternalModel, row: TableRow, col: Column): CellOption[] {
  if (!row.open.has(col)) return [];
  const standard = d.meta?.symbolStandard;
  const auto = row.lacks.current === 'notHere' ? [] : [{ text: t('feed.auto'), label: t('feed.auto') }];
  switch (col) {
    case 'phase':
      return (phaseChoices(d, m, row.circuit).choices ?? []).map(({ key }) => {
        const label = phaseCell(t, key);
        return { text: label, label };
      });
    case 'breaker':
      return [...auto, ...ratingsFor(standard).map((n) => ({ text: `${n} A`, label: `${n} A` }))];
    case 'cable':
      return [...auto, ...cableSections(standard).map((s) => ({ text: s, label: standard === 'ansi' ? (/^\d{3}/.test(s) ? `${s} kcmil` : `#${s} AWG`) : `${s} mm²` }))];
    case 'rcd':
      return [...(row.circuit.ids.some((id) => m.library.get(m.elements.get(id)?.element.kind ?? '')?.params?.some((f) => f.name === 'IDn')) || row.touched ? [{ text: t('circ.rcdNone'), label: t('circ.rcdNone') }] : []), ...residualOptions(standard).map((x) => ({ text: x, label: x }))];
    default:
      return [];
  }
}
