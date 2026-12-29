/** Brings what a preview changes into view, near enough to read it. */

import type { FixPreview } from '../store/fix-preview';
import { fitToWorldRect } from './fit-to-content';
import { FULL_SIZE } from './full-size';
import { boxOf } from './lit';
import { revealBox } from './reveal';
import { getViewportApi } from './viewport-bus';

/** Names and ratings can be read from here on. */
const READABLE = 0.6 * FULL_SIZE;
/** Shown around it, drawing units. */
const AROUND = 160;

/** Returns the way back to the view as it was, where the user has not moved it
 *  since; null when it only slid. */
export function showTargets({ store, targets }: Pick<FixPreview, 'store' | 'targets'>): (() => void) | null {
  const api = getViewportApi();
  const { internal } = store.getState();
  const boxes = targets.flatMap((id) => boxOf(internal, id) ?? []);
  if (!api || !boxes.length) return null;
  const box = {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
  const before = api.getViewport();
  if (before.scale < READABLE) {
    const [w, h] = [box.maxX - box.minX + 2 * AROUND, box.maxY - box.minY + 2 * AROUND];
    fitToWorldRect({ x: box.minX - AROUND, y: box.minY - AROUND, w, h }, READABLE);
    const near = api.getViewport();
    if (near.scale > before.scale) {
      return () => {
        const now = api.getViewport();
        if (now.scale === near.scale && now.tx === near.tx && now.ty === near.ty) api.setViewport(before);
      };
    }
    api.setViewport(before);
  }
  revealBox(box);
  return null;
}
