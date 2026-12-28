/** What the "add a circuit" tool will put at the end of the busbar next: the
 *  values in the strip over the toolbar. Kept from one circuit to the next. */

import { create } from 'zustand';

export interface CircuitDraft {
  /** A library kind, one of `CIRCUIT_LOADS`. */
  load: string;
  powerKw: number;
  lengthM: number;
  /** The busbar the pointer is nearest to; null: the drawing's main one. */
  busId: string | null;
}

export const useCircuitDraft = create<CircuitDraft>(() => ({
  load: 'socket-outlet',
  powerKw: 2.5,
  lengthM: 15,
  busId: null,
}));
