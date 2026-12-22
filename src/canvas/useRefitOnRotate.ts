/**
 * Turning a phone or tablet changes the canvas's width. A drawing still at the
 * zoom the last fit gave it is fitted again; one the user has zoomed by hand
 * keeps its zoom, and what was in the middle of the screen stays there.
 *
 * Touch only: a mouse user dragging a window edge does not expect the drawing
 * to move. Height alone is ignored: that is the on-screen keyboard or the
 * browser's address bar coming and going.
 */

import { useEffect, type RefObject } from 'react';
import { isCoarsePointer } from '../hooks/use-media-query';
import { fitToContentWith, isAtFitScale } from './fit-to-content';
import type { ViewportApi } from './useViewport';

export function useRefitOnRotate(
  hostRef: RefObject<HTMLElement | null>,
  api: ViewportApi,
): void {
  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof ResizeObserver === 'undefined') return;
    let w = host.clientWidth;
    let h = host.clientHeight;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      const nw = host.clientWidth;
      const nh = host.clientHeight;
      const [dw, dh] = [nw - w, nh - h];
      const hadSize = w > 0 && h > 0;
      h = nh;
      if (nw === w) return;
      w = nw;
      if (!hadSize || nw === 0 || nh === 0 || !isCoarsePointer()) return;
      if (isAtFitScale(api)) {
        // The bars re-arrange for the new width first; the fit measures them.
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(() => {
          raf = requestAnimationFrame(() => fitToContentWith(api, host));
        });
      } else {
        const vp = api.getViewport();
        api.setViewport({ tx: vp.tx + dw / 2, ty: vp.ty + dh / 2 });
      }
    });
    ro.observe(host);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [hostRef, api]);
}
