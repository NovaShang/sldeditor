import { sheetInView } from '../../canvas/sheet-nav';
import { getViewportApi } from '../../canvas/viewport-bus';
import { finishDrawingOnPhone, isPhoneUx } from '../../canvas/touch';
import { comeBackOnUndo } from '../../canvas/come-back';
import { revealSoon } from '../../canvas/reveal';
import { branchesOf } from '../../lib/circuit-branches';
import { circuitOf } from '../../lib/circuits';
import { connect, isInput, type Connected, type Pick } from '../../lib/feeder-plan';
import { sheetIndexAt } from '../../model/sheet';
import { useNotice } from '../../hooks/use-notice';
import { t } from '../../i18n';
import { useEditorStore } from '../../store';
import { gapText } from '../feeder/room-said';
import { useBoardWatch, useCircuitDraft } from '../../store/circuit-draft';

/** The busbar that is meant when none was pointed at: that of the selection,
 *  else the longest one on the sheet the view is on, one in view before the
 *  others. */
export function defaultSpot(): string | null {
  const { diagram, internal, selection } = useEditorStore.getState();
  const all = branchesOf(diagram, internal);
  for (const id of selection) {
    if (all.has(id)) return id;
    for (const [bus, list] of all) if (list.some((b) => b.ids.includes(id))) return bus;
  }
  const api = getViewportApi();
  const canvas = document.querySelector('.ole-canvas-root')?.getBoundingClientRect();
  const { tx = 0, ty = 0, scale = 1 } = api?.getViewport() ?? {};
  const sheet = sheetInView();
  let best: { id: string; here: boolean; seen: boolean; span: number } | null = null;
  for (const id of all.keys()) {
    const { at, span } = internal.buses.get(id)!.geometry;
    const [x, y] = [tx + at[0] * scale, ty + at[1] * scale];
    const seen = !!canvas && x > 0 && x < canvas.width && y > 0 && y < canvas.height;
    // What stands beside the sheets goes with the first, as in the table.
    const here = Math.max(0, sheetIndexAt(diagram.sheets, at)) === Math.max(0, sheet);
    const better = Number(here) - Number(best?.here) || Number(seen) - Number(best?.seen) || span - (best?.span ?? 0);
    if (!best || better > 0) best = { id, here, seen, span };
  }
  return best?.id ?? null;
}

/** Asks what is to be connected at `spot`. */
export function startAdding(spot: string | null, pulling = false): void {
  const s = useEditorStore.getState();
  s.clearSelection();
  s.setActiveTool('circuit');
  useCircuitDraft.setState({ spot, pulling, text: '', at: 0 });
}

export function stopAdding(): void {
  if (isPhoneUx()) finishDrawingOnPhone();
  else useEditorStore.getState().setActiveTool('select');
}

/** Connects it, in one undo step, and leaves the new circuit selected.
 *  `planned`: the same as it was shown, so that it is not worked out again. */
export function connectNow(spot: string, pick: Pick, planned?: Connected | null): boolean {
  const { diagram: before, internal, dispatch } = useEditorStore.getState();
  const view = getViewportApi()?.getViewport();
  let ids: string[] = [];
  let gap = '';
  dispatch((d) => {
    const made = planned ?? connect(d, internal, spot, pick);
    if ('error' in made) return d;
    ids = made.ids;
    if (made.circuit?.before) gap = gapText(t, [made.circuit.before], internal.buses.get(spot)?.geometry.axis === 'y');
    return made.diagram;
  });
  if (!ids.length) return false;
  stopAdding();
  const s = useEditorStore.getState();
  const circuit = isInput(spot) ? null : circuitOf(s.diagram, s.internal, ids[0]);
  s.setSelection(circuit && ids.every((id) => circuit.ids.includes(id)) ? circuit.ids : ids);
  if (!isInput(spot)) useBoardWatch.setState({ busId: circuit?.busId ?? spot, changed: [], fresh: ids[0], closed: null });
  comeBackOnUndo(before, view, spot, ids[0]);
  revealSoon(ids, { readable: isPhoneUx() });
  // What was said of the one before does not hold for this one.
  const notice = useNotice.getState();
  if (gap) notice.show(gap, 6000);
  else if (notice.text) notice.done(notice.text);
  return true;
}
