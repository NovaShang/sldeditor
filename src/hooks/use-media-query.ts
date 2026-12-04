/**
 * Live `matchMedia` reads for components that adapt to the input device.
 *
 * `(pointer: coarse)` is the primary pointer being a finger: the hover-only
 * affordances (tooltips, "click" wording) and the mouse-sized controls need a
 * touch alternative there. A read, not a guess from the width: a narrow
 * desktop window is still driven by a mouse, a tablet is wide and touched.
 */

import { useSyncExternalStore } from 'react';

export const COARSE_POINTER_QUERY = '(pointer: coarse)';

function mql(query: string): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  try {
    return window.matchMedia(query);
  } catch {
    return null;
  }
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = mql(query);
      if (!m) return () => {};
      m.addEventListener?.('change', onChange);
      return () => m.removeEventListener?.('change', onChange);
    },
    () => mql(query)?.matches ?? false,
    () => false,
  );
}

/** The primary pointer is a finger (phone, tablet). */
export function useCoarsePointer(): boolean {
  return useMediaQuery(COARSE_POINTER_QUERY);
}
