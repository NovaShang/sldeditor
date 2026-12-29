/** Saying once which circuit feeds a board: the incoming device it is asked
 *  for, and whether a press on the drawing answers. */

import { create } from 'zustand';

interface PickUpstream {
  /** The incoming device the card asks about, also when it has an answer. */
  incomer: string | null;
  /** Its circuit is pointed at on the drawing now. */
  picking: boolean;
  ask: (incomer: string | null) => void;
  setPicking: (picking: boolean) => void;
}

export const usePickUpstream = create<PickUpstream>((set) => ({
  incomer: null,
  picking: false,
  ask: (incomer) => set({ incomer, picking: false }),
  setPicking: (picking) => set({ picking }),
}));
