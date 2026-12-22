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

/** One-off read for code outside React (canvas tools, fit). */
export function isCoarsePointer(): boolean {
  return mql(COARSE_POINTER_QUERY)?.matches ?? false;
}

/**
 * A phone on its side: hardly any height, some width to spare. Panels that
 * are bottom sheets on an upright phone go to the side here. The upper width
 * bound keeps out a tablet whose on-screen keyboard has shrunk the window.
 */
export const PHONE_LANDSCAPE_QUERY =
  '(pointer: coarse) and (max-height: 519px) and (min-width: 520px) and (max-width: 959px)';

export function usePhoneLandscape(): boolean {
  return useMediaQuery(PHONE_LANDSCAPE_QUERY);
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
