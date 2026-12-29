/** A press on what is selected already, let go where it was: from the circuit it
 *  is part of to the thing itself (`own-card`). However long after the first
 *  one, so it is no double-click. */

import { useEffect, type RefObject } from 'react';
import { useEditorStore } from '../store';
import { showOwn, soleOf } from '../store/own-card';
import { usePickUpstream } from '../store/pick-upstream';
import { isInTextEntry } from '../lib/text-entry';
import { TOUCH_SLOP_PX } from './gesture';

/** How far a mouse may go in a click, px. */
const CLICK_PX = 4;

export function useSecondPress(hostRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let press: { id: string; pointer: number; x: number; y: number; far: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const s = useEditorStore.getState();
      const looks = s.readOnly || s.activeTool === 'select' || s.activeTool === 'pan' || (s.activeTool === 'place' && !s.placeKind);
      const id = soleOf(s);
      // Two fingers move the view.
      const alone = press === null;
      press = null;
      if (!alone || !looks || id === null || e.button !== 0 || e.shiftKey || e.altKey || usePickUpstream.getState().picking) return;
      if (isInTextEntry(e.target) || (e.target instanceof Element && e.target.closest('.ole-health-marker'))) return;
      press = { id, pointer: e.pointerId, x: e.clientX, y: e.clientY, far: e.pointerType === 'touch' ? TOUCH_SLOP_PX : CLICK_PX };
    };
    const onMove = (e: PointerEvent) => {
      if (press && press.pointer === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.far) press = null;
    };
    const onUp = (e: PointerEvent) => {
      onMove(e);
      const id = press?.id;
      press = null;
      // Once the tool in hand has had it: pressed elsewhere, that is selected now.
      if (id !== undefined) setTimeout(() => soleOf(useEditorStore.getState()) === id && showOwn(id));
    };
    const onCancel = () => void (press = null);
    host.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
    return () => {
      host.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
    };
  }, [hostRef]);
}
