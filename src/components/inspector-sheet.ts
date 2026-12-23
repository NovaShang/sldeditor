/**
 * The inspector (property panel) as a bottom sheet on phones.
 *
 * On a wide screen the inspector floats at the top end of the canvas. On a
 * phone that column is half the screen and sits right on top of what was just
 * tapped, so there it becomes a sheet along the bottom edge instead: at most
 * half the height, collapsible to its title row, and the canvas pans so the
 * selection stays in the part of the screen the sheet leaves free.
 *
 * Pure helpers here (tested without a DOM); the component is `RightPanel`.
 */

import { isSyntheticPointerCancel } from '../canvas/synthetic-pointer-cancel';
import { atLeast, type Tier } from '../hooks/editor-tier';

/**
 * Sheet or floating panel. Every editor narrower than the `dense` breakpoint
 * gets the sheet (the library is a sheet there too); a finger-driven one gets
 * it below `compact` as well, i.e. a phone held either way — a mouse-driven
 * window that wide still has room for the floating column.
 */
export function inspectorAsSheet(tier: Tier, coarse: boolean): boolean {
  return atLeast(tier, 'dense') || (coarse && atLeast(tier, 'compact'));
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

export interface Band {
  top: number;
  bottom: number;
}

/**
 * Vertical screen px to pan the canvas by (positive = content moves up) so
 * `box` lies inside `free`, the band between the top chrome and the sheet.
 * 0 when it already does. A box taller than the band is aligned to the
 * band's top, so its upper part — usually where the symbol's label and the
 * selection toolbar are — stays in view.
 */
export function revealDelta(box: Band, free: Band): number {
  const room = free.bottom - free.top;
  if (room <= 0) return 0;
  if (box.bottom - box.top > room) return box.top - free.top;
  if (box.bottom > free.bottom) return box.bottom - free.bottom;
  if (box.top < free.top) return box.top - free.top;
  return 0;
}

// The sheet's top edge in client px while it is open, for chrome that has to
// stay clear of it (the selection toolbar). A module value read each frame by
// the toolbar's rAF loop — the same shape as `viewport-bus`.
let sheetTop: number | null = null;

export function setInspectorSheetTop(top: number | null): void {
  sheetTop = top;
}

export function getInspectorSheetTop(): number | null {
  return sheetTop;
}

// Fingers / buttons down anywhere on the page, so the sheet's auto-pan can
// wait for a drag that began with the selecting tap to end: moving the canvas
// under a drag in progress would throw the drag off. Tracked for as long as
// the editor is up, not from the sheet's first mount: the press that opens the
// very first sheet comes before it.
const pointersDown = new Set<number>();
const pointerListeners = new Set<() => void>();

export function arePointersDown(): boolean {
  return pointersDown.size > 0;
}

/** Runs when the first one goes down and the last one is up. */
export function subscribePointers(fn: () => void): () => void {
  pointerListeners.add(fn);
  return () => {
    pointerListeners.delete(fn);
  };
}

/** Start counting; returns the stop function. */
export function trackPointers(): () => void {
  const tell = () => {
    for (const l of pointerListeners) l();
  };
  const down = (e: PointerEvent) => {
    pointersDown.add(e.pointerId);
    tell();
  };
  const up = (e: PointerEvent) => {
    // Sent to stop a tool: the finger is still down.
    if (isSyntheticPointerCancel(e)) return;
    pointersDown.delete(e.pointerId);
    tell();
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
