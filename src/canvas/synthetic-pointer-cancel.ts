/**
 * Dispatch a synthetic `pointercancel` on the canvas host. Used by the
 * pinch-zoom hijack (useViewport) and the long-press → context-menu path
 * (CanvasSvg) to interrupt the active tool's in-progress gesture so it
 * runs its cancel cleanup instead of committing on the next pointerup.
 *
 * The finger is still down when this fires, so listeners that track which
 * pointers are physically on the screen (the viewport's multi-touch map)
 * must ignore it — `isSyntheticPointerCancel` tells them apart. Without that
 * check the pinch hijack's own cancel removed the first finger from the map,
 * and a two-finger pinch could only pan.
 *
 * Best-effort: the `PointerEvent` constructor is missing on some older
 * touch browsers; failing silently is fine because the only downside is
 * the tool gesture lingering until the user lifts the finger naturally.
 */

const synthetic = new WeakSet<Event>();

export function dispatchSyntheticPointerCancel(
  host: EventTarget,
  pointerId: number,
): void {
  try {
    const e = new PointerEvent('pointercancel', {
      pointerId,
      bubbles: true,
      cancelable: true,
      pointerType: 'touch',
    });
    synthetic.add(e);
    host.dispatchEvent(e);
  } catch {
    /* PointerEvent constructor unsupported — leave the gesture to time out */
  }
}

/** True for a cancel sent by `dispatchSyntheticPointerCancel`: the pointer it
 *  names has not actually left the screen. */
export function isSyntheticPointerCancel(e: Event): boolean {
  return synthetic.has(e);
}
