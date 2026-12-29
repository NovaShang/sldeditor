/**
 * The first press on the drawing can bring something up right where the pointer
 * is: the card, the small bar. The second press of a double click was meant for
 * the drawing all the same, so nothing that came up takes it.
 */

import { useLayoutEffect } from 'react';

/** Two presses within this time and distance are a double click. */
const DOUBLE_MS = 500;
const DOUBLE_PX = 16;

export function useStrayPress(): void {
  useLayoutEffect(() => {
    let last: { x: number; y: number; at: number } | null = null;
    let stray = false;
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const down = (e: PointerEvent) => {
      const now = performance.now();
      stray = false;
      if (e.target instanceof Element && e.target.closest('.ole-canvas-root')) {
        last = { x: e.clientX, y: e.clientY, at: now };
        return;
      }
      stray = last !== null && now - last.at < DOUBLE_MS && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE_PX;
      if (stray) swallow(e);
    };
    const rest = (e: MouseEvent) => {
      // From the keyboard there was no press.
      if (stray && e.detail > 0) swallow(e);
    };
    window.addEventListener('pointerdown', down, true);
    const types = ['mousedown', 'click', 'dblclick'] as const;
    for (const type of types) window.addEventListener(type, rest, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      for (const type of types) window.removeEventListener(type, rest, true);
    };
  }, []);
}
