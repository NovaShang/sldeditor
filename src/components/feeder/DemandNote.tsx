/** Beside a demand or simultaneity factor: that it cannot be read, or what the
 *  standards want for vehicle chargers. */

import { readFactor } from '../../health/graph';
import { useT } from '../../i18n';
import type { ParamValue } from '../../model';
import { useEditorStore } from '../../store';

export function DemandNote({ params, kind }: { params: Record<string, ParamValue> | undefined; kind?: string }) {
  const t = useT();
  const ansi = useEditorStore((s) => s.diagram.meta?.symbolStandard === 'ansi');
  const factor = readFactor(params?.demand);
  if (factor === null) return <p className="warn">{t('feed.factorUnread')}</p>;
  if (kind !== 'ev-charger' || factor === undefined || factor >= 1) return null;
  return <p className="how">{t('feed.evNoManagement', { standard: ansi ? 'NEC\u00a0625.42' : 'IEC\u00a060364-7-722' })}</p>;
}
