/** The tidy menu: laying the drawing out, all of it or what is selected. */

import { fitToContentSoon } from '../../canvas/fit-to-content';
import { revealSoon } from '../../canvas/reveal';
import { useNotice } from '../../hooks/use-notice';
import { useT } from '../../i18n';
import { isCircuitDiagram } from '../../model';
import { useEditorStore } from '../../store';
import { MenuItem } from './ShellMenu';

/** Number every potential (store `numberWires`) and say how many. */
export function useNumberWires(): { run: () => void; disabled: boolean } {
  const t = useT();
  const hasWires = useEditorStore((s) => (s.diagram.wires?.length ?? 0) > 0);
  return {
    disabled: !hasWires,
    run: () => {
      const n = useEditorStore.getState().numberWires();
      useNotice.getState().show(n > 0 ? t('circuit.numbered', { n }) : t('circuit.numberedNone'));
    },
  };
}

/** Lay out and show the result: it may stand somewhere else now. */
export function layoutAll(): void {
  useEditorStore.getState().autoArrangeAll();
  fitToContentSoon();
}
function layoutSelection(): void {
  const s = useEditorStore.getState();
  s.autoArrangeSelection();
  revealSoon(s.selection);
}

export function TidyItems({ done }: { done: () => void }) {
  const t = useT();
  const elements = useEditorStore((s) => s.diagram.elements);
  const layout = useEditorStore((s) => s.diagram.layout) ?? {};
  const selection = useEditorStore((s) => s.selection);
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const number = useNumberWires();
  const run = (action: () => void) => () => {
    done();
    action();
  };
  return (
    <>
      {/* A circuit diagram keeps the places it was drawn in. */}
      {circuit ? (
        <MenuItem icon="number" disabled={number.disabled} onClick={run(number.run)}>
          {t('circuit.numberWires')}
        </MenuItem>
      ) : (
        <>
          <MenuItem icon="tidy" disabled={elements.length === 0} onClick={run(layoutAll)}>
            {t('layout.allAuto')}
          </MenuItem>
          <MenuItem icon="tidy" disabled={selection.length === 0} onClick={run(layoutSelection)}>
            {t('layout.selAuto')}
          </MenuItem>
        </>
      )}
      <hr />
      <MenuItem
        icon="fill"
        disabled={elements.every((el) => layout[el.id])}
        onClick={run(() => useEditorStore.getState().fillUnplacedAll())}
      >
        {t('layout.allFill')}
      </MenuItem>
      <MenuItem
        icon="fill"
        disabled={!selection.some((id) => !layout[id])}
        onClick={run(() => useEditorStore.getState().fillUnplacedSelection())}
      >
        {t('layout.selFill')}
      </MenuItem>
    </>
  );
}
