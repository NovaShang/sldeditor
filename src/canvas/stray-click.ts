/** The click a browser sends after a finger has lifted goes to what is there by
 *  then. A tap that brought up the card under the finger pressed its Delete. */

import { useEffect, type RefObject } from 'react';

/** The click follows within this, ms. */
const SOON_MS = 500;
const SENT = ['mousedown', 'mouseup', 'click'] as const;

export function useNoStrayClick(hostRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let lifted = -Infinity;
    /** The next touch is meant for what it is on. */
    const onDown = () => void (lifted = -Infinity);
    const onUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') lifted = e.timeStamp;
    };
    const onSent = (e: MouseEvent) => {
      if (e.timeStamp - lifted > SOON_MS || (e.target instanceof Node && host.contains(e.target))) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('pointerdown', onDown, true);
    host.addEventListener('pointerup', onUp, true);
    for (const type of SENT) window.addEventListener(type, onSent, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      host.removeEventListener('pointerup', onUp, true);
      for (const type of SENT) window.removeEventListener(type, onSent, true);
    };
  }, [hostRef]);
}
