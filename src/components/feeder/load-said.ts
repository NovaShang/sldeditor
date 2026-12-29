/** What a device carries and how that was counted, in words. */

import type { useT } from '../../i18n';
import type { useNumberText } from '../../i18n/number';
import { ampsRounded } from '../../lib/amps-text';
import type { SupplyLevel } from '../../lib/supply';

type T = ReturnType<typeof useT>;
type N = ReturnType<typeof useNumberText>;
/** "The main switch is at 46.9 A on L3, above 40 A", with how that was found.
 *  Where the current alone would fit, that it is the margin. */
export function overText(t: T, n: N, level: SupplyLevel, name: string): string {
  const amps = t(level.known < level.total ? 'main.least' : 'main.is', { amps: n(ampsRounded(level.amps!, level.withMargin === undefined ? level.rating : undefined), 1) });
  const data = { name, amps, rating: level.rating!, line: level.line ?? '' };
  if (level.withMargin !== undefined) {
    return t('main.overMargin', { ...data, name: [name, level.line].filter(Boolean).join(' '), need: n(ampsRounded(level.withMargin, level.rating), 1) });
  }
  return t(level.spread === 'lines' ? 'main.overLine' : level.spread === 'even' ? 'main.overEven' : 'main.over', data);
}

/** Ways to loads with factors of their own that are named. */
const WAYS = 3;

/** Which factors the load was counted with, as they were entered: "0.9 × 0.8"
 *  for a board behind a board. */
export function factorText(t: T, n: N, { factors: f }: SupplyLevel): string {
  if (!f) return '';
  if (!f.bars.length) return t('main.byLoads');
  const ways = f.bars.slice(0, WAYS).map((way) => way.map((x) => n(x)).join(' × '));
  return t(f.loads ? 'main.byBoth' : 'main.byBars', { factor: [...ways, ...(f.bars.length > WAYS ? ['…'] : [])].join(' / ') });
}
