/** The host's card for the places of a picture that could not be read: a host
 *  that has one sets `open`. Without it the checks do not speak of them. */

import { create } from 'zustand';

interface UnsureCard {
  open: (() => void) | null;
}

export const useUnsureCard = create<UnsureCard>(() => ({ open: null }));
