/**
 * The inspector (property panel) as a bottom sheet on phones.
 *
 * On a wide screen the inspector floats at the top end of the canvas. On a
 * phone that column is half the screen and sits right on top of what was just
 * tapped, so there a selection only puts its name and ratings on a line above
 * the bottom bar (`InspectorPeek`); the fields come up from it as a sheet.
 *
 * The rules here; the components are `RightPanel` and `InspectorPeek`.
 */

import { isSyntheticPointerCancel } from '../canvas/synthetic-pointer-cancel';
import { atLeast, useEditorTier, type Tier } from '../hooks/editor-tier';
import { useCoarsePointer, usePhoneLandscape } from '../hooks/use-media-query';
import { useEditorStore } from '../store';

/** Line and sheet, or floating column: a column takes 240 px, too much of
 *  anything narrower than the `compact` breakpoint. */
export function inspectorAsSheet(tier: Tier): boolean {
  return atLeast(tier, 'compact');
}

/** The same, and a phone on its side, which has the width but no height. */
export function usePhoneInspector(): boolean {
  const tier = useEditorTier();
  return usePhoneLandscape() || inspectorAsSheet(tier);
}

/** A drawing tool is in hand, and what it has just made is selected: where the
 *  drawing has little room the properties wait until the tool is put down. */
export function useInspectorWaits(): boolean {
  const phone = usePhoneInspector();
  const tier = useEditorTier();
  const coarse = useCoarsePointer();
  const tool = useEditorStore((s) => s.activeTool);
  // The library stands on the other side.
  if (tool === 'place') return phone || atLeast(tier, 'tight');
  return phone && coarse && (tool === 'wire' || tool === 'busbar' || tool === 'junction');
}

export interface KeyboardInset {
  /** Px of the layout viewport the visual viewport no longer shows at the
   *  bottom — the on-screen keyboard. 0 when it is closed. */
  bottom: number;
  /** Height of what is still visible. */
  visible: number;
}

/**
 * How much of the bottom of the page the on-screen keyboard covers.
 *
 * iOS Safari (and Android without `interactive-widget=resizes-content`)
 * shrinks the VISUAL viewport for the keyboard and leaves the layout viewport
 * — the one `bottom: 0` is measured from — alone, so a sheet anchored to the
 * bottom ends up under the keys. With `resizes-content` the layout viewport
 * shrinks too, the two agree, and this reports 0.
 */
export function keyboardInset(
  layoutHeight: number,
  vv: { height: number; offsetTop: number; scale?: number } | null | undefined,
): KeyboardInset {
  // Pinch-zoomed: the visual viewport is smaller for a reason that is not the
  // keyboard. Leave the sheet where it is rather than chase the zoom.
  if (!vv || (vv.scale ?? 1) > 1.01) return { bottom: 0, visible: layoutHeight };
  const bottom = Math.max(0, Math.round(layoutHeight - vv.height - vv.offsetTop));
  // A few px of difference is browser chrome settling, not a keyboard.
  if (bottom < 40) return { bottom: 0, visible: layoutHeight };
  return { bottom, visible: Math.round(vv.height) };
}

// Fingers / buttons down anywhere on the page, so the view only moves out from
// under a panel (`useKeepSelectionClear`) when the press that selected is over:
// moving the canvas under a drag in progress would throw the drag off.
const pointersDown = new Set<number>();

export function arePointersDown(): boolean {
  return pointersDown.size > 0;
}

/** Start counting; returns the stop function. */
export function trackPointers(): () => void {
  const down = (e: PointerEvent) => {
    pointersDown.add(e.pointerId);
  };
  const up = (e: PointerEvent) => {
    // Sent to stop a tool: the finger is still down.
    if (isSyntheticPointerCancel(e)) return;
    pointersDown.delete(e.pointerId);
  };
  window.addEventListener('pointerdown', down, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  return () => {
    pointersDown.clear();
    window.removeEventListener('pointerdown', down, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
  };
}
