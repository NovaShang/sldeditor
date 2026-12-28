/**
 * The card of what is selected: what can be changed, then what follows from
 * it, then what only this kind of thing can do. On a wide screen it floats at
 * the top end; on a phone it takes the toolbar's place, one row that scrolls
 * sideways, and unfolds from there.
 */

import { useEffect } from 'react';
import { deleteSelected } from '../canvas/delete-selection';
import { duplicateHere } from '../canvas/duplicate';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { useT } from '../i18n';
import { useEditorStore } from '../store';
import { CircuitCard, useSelectedCircuit } from './shell/CircuitCard';
import { selectionTitle } from './shell/selection-title';
import { ShortFields } from './shell/ShortFields';
import { Sm, SmDots, Ti } from './shell/icons';
import { useMoreMenu } from './shell/more-menu';
import { trackPointers, useInspectorWaits } from './inspector-sheet';
import { useInspectorSubject } from './inspector-subject';
import { InspectorSheet } from './InspectorSheet';
import { useKeepSelectionClear } from './keep-selection-clear';
import { PropertyPanel } from './PropertyPanel';
import { SheetInspector } from './SheetInspector';

/** Room the card keeps while the checks stand below it, px. */
const MIN_ABOVE_CHECKS = 200;

export function RightPanel() {
  const t = useT();
  const subject = useInspectorSubject();
  const circuit = useSelectedCircuit();
  const phone = usePhoneShell();
  const waits = useInspectorWaits();
  const readOnly = useEditorStore((s) => s.readOnly);
  const clear = useEditorStore((s) => s.clearSelection);
  const table = usePanels((s) => s.mainView === 'table');
  const open = usePanels((s) => s.inspectorOpen);
  const healthHeight = usePanels((s) => (s.healthOpen ? s.healthHeight : 0));
  const none = subject === null || waits || table;
  const covers = phone && !none;

  useEffect(() => trackPointers(), []);
  // The next thing selected starts with its line again.
  useEffect(() => {
    if (none) usePanels.getState().setInspectorOpen(false);
  }, [none]);
  useEffect(() => {
    usePanels.setState({ cardCoversBar: covers });
    return () => usePanels.setState({ cardCoversBar: false });
  }, [covers]);
  useKeepSelectionClear(none ? null : !phone ? 'column' : open ? 'sheet' : 'line');

  if (none) return null;
  const { sheetId } = subject;
  const title = selectionTitle(t, subject, circuit);
  const body = sheetId ? (
    // Keyed so a half-typed title-block field can never commit into the
    // next sheet the user clicks.
    <SheetInspector key={sheetId} sheetId={sheetId} />
  ) : circuit ? (
    <CircuitCard key={circuit.circuit.id} circuit={circuit.circuit} />
  ) : (
    <PropertyPanel />
  );
  // A drawing that is only looked at: the same rows, and nothing to press.
  const shown = readOnly ? (
    <fieldset disabled className="ole-ro">
      {body}
    </fieldset>
  ) : (
    body
  );

  if (phone) {
    if (open) {
      return (
        <InspectorSheet title={title} count={null}>
          <div className="ole-card-body">{shown}</div>
        </InspectorSheet>
      );
    }
    return (
      <aside aria-label={title} data-ole-bottom-chrome="card" className="ole-glass ole-f ole-card phone ole-inspector-peek">
        <header>
          <h2 dir="auto">{title}</h2>
          {!readOnly && !sheetId && <Acts />}
          <button type="button" className="x" aria-label={t('card.unselect')} onClick={clear}>
            <Sm name="close" />
          </button>
        </header>
        <div className="fs">
          {circuit ? <CircuitCard circuit={circuit.circuit} row /> : <ShortFields />}
          {!readOnly && (
            <button type="button" className="ole-b" onClick={() => usePanels.getState().setInspectorOpen(true)}>
              {t('card.all')}
            </button>
          )}
        </div>
      </aside>
    );
  }

  const top = '72px + var(--ole-safe-top, 0px)';
  return (
    <aside
      aria-label={title}
      // Fit view keeps the drawing out from under it.
      data-ole-occludes=""
      className="ole-glass ole-f ole-card ole-right-panel"
      // While the checks are open they stand at its foot, and it ends there.
      style={{
        maxHeight: healthHeight
          ? `max(${MIN_ABOVE_CHECKS}px, calc(100% - (${top}) - ${healthHeight}px - 8px))`
          : `calc(100% - (${top}) - 78px - var(--ole-bottom-inset, 0px) - var(--ole-safe-bottom, 0px))`,
      }}
    >
      <header>
        <h2 dir="auto">{title}</h2>
        <button type="button" className="x" aria-label={t('card.unselect')} title={t('card.unselect')} onClick={clear}>
          <Sm name="close" />
        </button>
      </header>
      <div className="ole-card-body">{shown}</div>
    </aside>
  );
}

/** What the bar beside the selection has, on a phone: in the card's head. */
function Acts() {
  const t = useT();
  const more = useMoreMenu();
  const s = useEditorStore();
  const wire = s.selection.length + s.selectedAnnotations.length === 0;
  const turns = s.selection.some((id) => s.internal.elements.get(id)?.libraryDef);
  const del = () => (s.selectedWire && wire ? s.deleteSelectedWire() : s.selectedNode && wire ? s.deleteSelectedNode() : deleteSelected());
  return (
    <span className="acts">
      {!wire && (
        <button type="button" aria-label={t('menu.duplicate')} onClick={duplicateHere}>
          <Sm name="copy" />
        </button>
      )}
      {turns && (
        <button type="button" aria-label={t('ctx.rotate')} onClick={() => s.rotateSelection(90)}>
          <Sm name="rotate" />
        </button>
      )}
      <button type="button" aria-label={t('ctx.delete')} onClick={del}>
        <Sm name="bin" />
      </button>
      {!wire && (
        <button type="button" aria-label={t('tool.more')} aria-haspopup="menu" onClick={(e) => more(e.currentTarget)}>
          <SmDots />
        </button>
      )}
      <button type="button" aria-label={t('tool.undo')} onClick={s.undo} disabled={s.past.length === 0}>
        <Ti name="undo" />
      </button>
    </span>
  );
}
