/** The way back once nothing of the drawing is to be seen. */

import { useEffect, useState } from 'react';
import { fitToSheetSoon } from '../../canvas/sheet-nav';
import { anythingInView } from '../../canvas/undo-in-view';
import { getViewportApi } from '../../canvas/viewport-bus';
import { usePanels } from '../../hooks/use-panels';
import { useT } from '../../i18n';
import { hasContent } from '../../model';
import { useEditorStore } from '../../store';

/** The view has come to rest. */
const REST_MS = 250;

export function BackToDrawing() {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const table = usePanels((s) => s.mainView === 'table');
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (table) return setLost(false);
    let timer = 0;
    const look = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const root = document.querySelector('.ole-canvas-root');
        const { diagram: d } = useEditorStore.getState();
        setLost(!!root && root.getBoundingClientRect().width > 0 && (hasContent(d) || !!d.sheets?.length) && !anythingInView(root));
      }, REST_MS);
    };
    look();
    const off = getViewportApi()?.subscribe(look);
    return () => {
      window.clearTimeout(timer);
      off?.();
    };
  }, [diagram, table]);
  if (!lost) return null;
  return (
    <button
      type="button"
      className="ole-glass ole-f ole-back"
      onClick={() => {
        setLost(false);
        fitToSheetSoon();
      }}
    >
      {t('view.backToDrawing')}
    </button>
  );
}
