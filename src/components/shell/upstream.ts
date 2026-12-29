/** Linking the incoming device of a board to the circuit that feeds it. */

import { fitToContent } from '../../canvas/fit-to-content';
import { getViewportApi } from '../../canvas/viewport-bus';
import { useNotice } from '../../hooks/use-notice';
import { t } from '../../i18n';
import { supplyIndex } from '../../lib/supply-graph';
import { upstreamCandidates, withFedFrom, type UpstreamCandidate } from '../../lib/supply';
import { useEditorStore } from '../../store';
import { usePickUpstream } from '../../store/pick-upstream';

export interface PickCircuit extends UpstreamCandidate {
  /** Its devices, joints and wires. */
  ids: string[];
}

let kept: { of: object; incomer: string; list: PickCircuit[] } | null = null;

/** The circuits that can feed the board behind `incomer`, likeliest first. */
export function circuitsToPick(incomer: string): PickCircuit[] {
  const { diagram, internal } = useEditorStore.getState();
  if (kept?.of === diagram && kept.incomer === incomer) return kept.list;
  const { circuitOf } = supplyIndex(diagram, internal);
  const list = upstreamCandidates(diagram, internal, incomer).map((c) => {
    const own = circuitOf.get(c.upstreamId);
    return { ...c, ids: own ? [...own.ids, ...own.wireIds] : [c.upstreamId] };
  });
  kept = { of: diagram, incomer, list };
  return list;
}

/** One undo step. Without `upstream` the link is taken off. */
export function linkUpstream(incomer: string, upstream: string | undefined): boolean {
  const s = useEditorStore.getState();
  if (s.readOnly) return false;
  const next = withFedFrom(s.diagram, s.internal, incomer, upstream);
  if (!next) {
    useNotice.getState().show(t('trace.notThis'), 4000);
    return false;
  }
  if (next !== s.diagram) s.dispatch(() => next);
  stopPicking();
  usePickUpstream.getState().ask(null);
  if (upstream !== undefined) useNotice.getState().show(t('trace.linked'), 4000);
  return true;
}

let back: (() => void) | null = null;

/** Point at it on the drawing: all of it is shown, and the view comes back. */
export function startPicking(incomer: string): void {
  const s = useEditorStore.getState();
  if (s.activeTool !== 'select' && s.activeTool !== 'pan') s.setActiveTool('select');
  back = keepView(fitToContent);
  usePickUpstream.setState({ incomer, picking: true });
}

export function stopPicking(): void {
  if (!usePickUpstream.getState().picking) return;
  usePickUpstream.getState().setPicking(false);
  back?.();
  back = null;
}

/** Runs `move`. Returns the way back, for where the user has not moved the
 *  view since. */
export function keepView(move: () => void): (() => void) | null {
  const api = getViewportApi();
  if (!api) return null;
  const before = api.getViewport();
  move();
  const after = api.getViewport();
  return () => {
    const now = api.getViewport();
    if (now.scale === after.scale && now.tx === after.tx && now.ty === after.ty) api.setViewport(before);
  };
}
