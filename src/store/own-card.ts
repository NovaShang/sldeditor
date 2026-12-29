/** A press on a part of a circuit shows the circuit; a second one, or its name
 *  in that card, shows the part itself. The selection is that part both times:
 *  only what is said about it changes. */

import { create } from 'zustand';
import { useEditorStore } from './index';

/** The element or wire that is shown by itself. */
export const useOwnCard = create<{ id: string | null }>(() => ({ id: null }));

type Selected = Pick<ReturnType<typeof useEditorStore.getState>, 'selection' | 'selectedWire' | 'selectedAnnotations'>;

/** The one element, busbar or wire that is selected, and nothing with it. */
export const soleOf = (s: Selected): string | null =>
  s.selectedAnnotations.length ? null : s.selection.length === 1 ? s.selection[0] : s.selection.length ? null : s.selectedWire;

/** Select it, and show it by itself. */
export function showOwn(id: string): void {
  const s = useEditorStore.getState();
  if (soleOf(s) !== id) {
    if (s.diagram.wires?.some((w) => w.id === id)) s.setSelectedWire(id);
    else s.setSelection([id]);
  }
  useOwnCard.setState({ id });
}

export const backToCircuit = (): void => useOwnCard.setState({ id: null });

useEditorStore.subscribe((s) => {
  const { id } = useOwnCard.getState();
  if (id !== null && soleOf(s) !== id) backToCircuit();
});
