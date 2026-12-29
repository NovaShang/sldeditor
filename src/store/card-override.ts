/** A card of a block's own in the place of the selection's: what to look at
 *  before exporting, places that could not be read, several rows of the table. */

import type { ReactNode } from 'react';
import { create } from 'zustand';
import { onOtherDocument } from './on-document';

export interface OwnCard {
  id: string;
  /** A function for one that follows the language. */
  title: string | (() => string);
  body: ReactNode;
  /** Makes way for the card of whatever is selected, and comes back after. By
   *  default it stays, so that a press on what it lists can select it. */
  yields?: boolean;
  /** Closed by the user, or by another card in its place. */
  onClose?: () => void;
}

interface CardOverrideState {
  card: OwnCard | null;
  /** Opens it, or draws it anew when it is open. */
  open: (card: OwnCard) => void;
  /** With an id, only when that one is open. */
  close: (id?: string) => void;
}

export const useCardOverride = create<CardOverrideState>((set, get) => ({
  card: null,
  open: (card) => {
    const before = get().card;
    set({ card });
    if (before && before.id !== card.id) before.onClose?.();
  },
  close: (id) => {
    const { card } = get();
    if (!card || (id !== undefined && card.id !== id)) return;
    set({ card: null });
    card.onClose?.();
  },
}));

// It is about the drawing that was open.
onOtherDocument(() => useCardOverride.getState().close());
