/**
 * Two fingers inside the editor zoom the drawing, never the web page: one of
 * them on a bar, the library or a menu used to zoom the page, bars and all,
 * and nothing on the canvas brought it back. Lists still scroll.
 *
 * A page that came here zoomed in already keeps its zoom on the bars, or there
 * would be no way out of it. Outside the editor nothing changes.
 */

import { useEffect, type RefObject } from 'react';

const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

export function useNoPageZoom(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => el.toggleAttribute('data-ole-no-page-zoom', !isZoomed());
    // Safari on a phone asks here, whatever `touch-action` says.
    const onGesture = (e: Event) => {
      if (!isZoomed()) e.preventDefault();
    };
    sync();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', sync);
    el.addEventListener('gesturestart', onGesture, { passive: false });
    return () => {
      vv?.removeEventListener('resize', sync);
      el.removeEventListener('gesturestart', onGesture);
      el.removeAttribute('data-ole-no-page-zoom');
    };
  }, [ref]);
}
