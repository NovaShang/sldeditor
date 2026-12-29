/** What the "add a circuit" tool is about to put on the drawing, and where. The
 *  tool is in hand from the pull at a busbar's end, or the press on the
 *  toolbar, until something is picked. */

import { create } from 'zustand';
import { useEditorStore } from './store';

export interface CircuitDraft {
  /** A busbar, or a DC input of a converter ("INV1.t_dc"). */
  spot: string | null;
  /** Still being pulled out of it: nothing is asked yet. */
  pulling: boolean;
  /** As typed: "EV charger 11 kW 25 m". */
  text: string;
  /** Place in the list. */
  at: number;
}

const REST: CircuitDraft = { spot: null, pulling: false, text: '', at: 0 };
export const useCircuitDraft = create<CircuitDraft>(() => REST);
export const resetDraft = (): void => useCircuitDraft.setState(REST);

/** The board somebody is adding to or changing: what its supply no longer
 *  carries is said beside the switch. */
export interface BoardWatch {
  busId: string | null;
  /** Switches that were given another rating, and which: whether their cable
   *  carries it is still to be said. */
  changed: readonly { id: string; rating: number }[];
  /** The device whose card opens with the power to be filled in. */
  fresh: string | null;
  /** What was said and has been closed. Something else is said again. */
  closed: string | null;
}
const QUIET: BoardWatch = { busId: null, changed: [], fresh: null, closed: null };
export const useBoardWatch = create<BoardWatch>(() => QUIET);
/** To be called after circuits were added or changed, whoever did it. */
export const watchBoard = (busId: string): void =>
  useBoardWatch.setState((s) => (s.busId === busId ? s : { busId, changed: [], closed: null }));

// Another document is on the canvas, one without a past: its busbars may have
// the same ids, and mean others.
useEditorStore.subscribe((s, before) => {
  if (s.diagram === before.diagram || s.past.length || s.future.length) return;
  useBoardWatch.setState(QUIET);
  if (useCircuitDraft.getState().spot === null) return;
  resetDraft();
  if (s.activeTool === 'circuit') s.setActiveTool('select');
});
