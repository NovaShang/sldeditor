/** The bar of the views as wide as it is with all its words, never seen. What
 *  shares the top row with it decides by this width and not by the folded one,
 *  so that nothing swings back and forth. */

import { useRef, type RefObject } from 'react';
import { useT } from '../../i18n';
import { useWidthOnPage } from './page-width';

export function ViewsRuler({ there, own }: { there: boolean; own?: RefObject<HTMLDivElement | null> }) {
  const t = useT();
  const mine = useRef<HTMLDivElement>(null);
  const ref = own ?? mine;
  useWidthOnPage(ref, '--ole-nav-full', there);
  return (
    <div ref={ref} aria-hidden className="ole-f ole-bar ole-nav-ruler">
      {/* Bold, as the one that is chosen is. */}
      <span className="on">{t('viewbar.drawing')}</span>
      <span className="on">{t('viewbar.table')}</span>
    </div>
  );
}
