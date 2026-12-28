import { revealSoon } from '../../canvas/reveal';
import { libraryById } from '../../element-library';
import { useNotice } from '../../hooks/use-notice';
import type { useT } from '../../i18n';
import type { useLibT } from '../../i18n/library';
import { planCircuit } from '../../lib/circuits';
import { useEditorStore } from '../../store';
import { useCircuitDraft } from '../../store/circuit-draft';

/** What the strip describes, put at the end of its busbar. */
export function planDraft(libT: ReturnType<typeof useLibT>) {
  const { diagram, internal } = useEditorStore.getState();
  const { load, powerKw, lengthM, busId } = useCircuitDraft.getState();
  return planCircuit(diagram, internal, {
    // One that has been deleted since is no choice any more.
    busId: busId && internal.buses.has(busId) ? busId : undefined,
    loadKind: load,
    name: libT(`${load}.name`, libraryById[load]?.name ?? load),
    powerKw,
    lengthM,
  });
}

/** Adds it, in one undo step. The tool stays in hand for the next one. */
export function addCircuitNow(t: ReturnType<typeof useT>, libT: ReturnType<typeof useLibT>): boolean {
  const plan = planDraft(libT);
  if ('error' in plan) {
    useNotice.getState().show(t('circ.noBus'));
    return false;
  }
  useEditorStore.getState().dispatch(() => plan.diagram);
  revealSoon(plan.ids);
  return true;
}
