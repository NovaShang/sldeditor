/** The room the bars and cards share: how wide the editor is, and what a host's
 *  panels take of it at the sides. */

import { useLayoutEffect, type RefObject } from 'react';
import { create } from 'zustand';

interface Room {
  width: number;
  /** Taken at the start and at the end, px. */
  start: number;
  end: number;
}

export const useRoom = create<Room>(() => ({ width: 0, start: 0, end: 0 }));

/** `ref`: laid between the two edges. */
export function useMeasuredRoom(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const measure = () => {
      const [r, all] = [el.getBoundingClientRect(), root.getBoundingClientRect()];
      if (!all.width) return;
      const [left, right] = [Math.round(r.left - all.left), Math.round(all.right - r.right)];
      const rtl = getComputedStyle(el).direction === 'rtl';
      const now = { width: Math.round(all.width), start: rtl ? right : left, end: rtl ? left : right };
      const was = useRoom.getState();
      if (now.width !== was.width || now.start !== was.start || now.end !== was.end) useRoom.setState(now);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    sizes.observe(root);
    return () => sizes.disconnect();
  }, [ref]);
}
