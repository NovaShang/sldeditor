/**
 * The quick-start card. An empty canvas stays empty: the card is there only
 * for a host that asks for it with `reset()`. Dismissed, it is remembered in
 * localStorage.
 *
 * Mirrors `usePanels` / `useTheme` patterns: a tiny Zustand store with a
 * boolean and a setter. Once dismissed, the card stays hidden across
 * reloads; clearing storage (or calling `reset`) brings it back.
 */

import { create } from 'zustand';

const STORAGE_KEY = 'ole-onboarding-dismissed';

function readInitial(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function persist(dismissed: boolean): void {
  try {
    if (dismissed) window.localStorage.setItem(STORAGE_KEY, '1');
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore quota / disabled storage
  }
}

interface OnboardingState {
  dismissed: boolean;
  /** `reset()` was called on this page: only then is there a card. */
  asked: boolean;
  dismiss: () => void;
  /** Put it away for this page load only, without remembering it. */
  hide: () => void;
  /** Show the card, also over a drawing. */
  reset: () => void;
}

export const useOnboarding = create<OnboardingState>((set) => ({
  dismissed: readInitial(),
  asked: false,
  dismiss: () => {
    persist(true);
    set({ dismissed: true });
  },
  hide: () => set({ dismissed: true }),
  reset: () => {
    persist(false);
    set({ dismissed: false, asked: true });
  },
}));
